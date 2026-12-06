import { and, asc, eq, ne, or } from 'drizzle-orm';
import { db } from './index.ts';
import { schoolMemberships, schools, users } from './schema.ts';

export const TEAM_ROLES = ['direction', 'secretariat', 'enseignant'] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

export interface ResolvedWorkspace {
  dbUser: {
    id: number;
    uid: string;
    email: string;
  };
  schoolId: number;
  schoolName: string;
  ownerUserId: number;
  ownerEmail: string;
  role: TeamRole;
  syncRevision: number;
}

export function isValidTeamRole(value: unknown): value is TeamRole {
  return typeof value === 'string' && (TEAM_ROLES as readonly string[]).includes(value);
}

export function normalizeEmail(email: unknown): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

export async function getOrCreateUser(uid: string, email: string) {
  try {
    const cleanEmail = normalizeEmail(email);
    const result = await db
      .insert(users)
      .values({
        uid,
        email: cleanEmail || email,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: cleanEmail || email,
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database query failed in getOrCreateUser:', error);
    throw new Error('Failed to resolve user account.', { cause: error });
  }
}

export async function resolveWorkspaceForUser(
  uid: string,
  email: string
): Promise<ResolvedWorkspace> {
  try {
    const dbUser = await getOrCreateUser(uid, email);
    const emailLower = normalizeEmail(email || dbUser.email);

    const matchCondition = emailLower
      ? or(eq(schoolMemberships.userId, dbUser.id), eq(schoolMemberships.email, emailLower))
      : eq(schoolMemberships.userId, dbUser.id);

    const memberships = await db
      .select({
        membership: schoolMemberships,
        school: schools,
        ownerEmail: users.email,
      })
      .from(schoolMemberships)
      .innerJoin(schools, eq(schoolMemberships.schoolId, schools.id))
      .innerJoin(users, eq(schools.ownerUserId, users.id))
      .where(and(matchCondition, ne(schoolMemberships.status, 'revoked')))
      .orderBy(asc(schoolMemberships.id));

    // Prioritize invited/shared memberships over personal fallback workspace so invited staff join the shared school immediately
    const invitedMatch = memberships.find((m) => m.membership.status === 'invited');
    const sharedActive = memberships.find(
      (m) => m.membership.status === 'active' && m.school.ownerUserId !== dbUser.id
    );
    const chosen = invitedMatch || sharedActive || memberships[0];

    if (chosen) {
      if (chosen.membership.status === 'invited' || chosen.membership.userId !== dbUser.id) {
        await db
          .update(schoolMemberships)
          .set({
            userId: dbUser.id,
            status: 'active',
            updatedAt: new Date(),
          })
          .where(eq(schoolMemberships.id, chosen.membership.id));
      }

      const role: TeamRole = isValidTeamRole(chosen.membership.role)
        ? chosen.membership.role
        : 'direction';

      return {
        dbUser,
        schoolId: chosen.school.id,
        schoolName: chosen.school.name,
        ownerUserId: chosen.school.ownerUserId,
        ownerEmail: chosen.ownerEmail,
        role,
        syncRevision: chosen.school.syncRevision,
      };
    }

    // Create default school workspace owned by this user
    const [school] = await db
      .insert(schools)
      .values({
        name: 'CAP SAVOIR',
        ownerUserId: dbUser.id,
      })
      .onConflictDoUpdate({
        target: schools.ownerUserId,
        set: { name: 'CAP SAVOIR' },
      })
      .returning();

    await db.insert(schoolMemberships).values({
      schoolId: school.id,
      userId: dbUser.id,
      email: emailLower || `user-${dbUser.id}@local`,
      role: 'direction',
      status: 'active',
      invitedByUserId: dbUser.id,
    });

    return {
      dbUser,
      schoolId: school.id,
      schoolName: school.name,
      ownerUserId: school.ownerUserId,
      ownerEmail: dbUser.email,
      role: 'direction',
      syncRevision: school.syncRevision,
    };
  } catch (error) {
    console.error('Failed to resolve workspace for user:', error);
    throw new Error('Failed to resolve workspace.', { cause: error });
  }
}

export async function listTeamMembers(schoolId: number, ownerUserId: number) {
  const rows = await db
    .select({
      id: schoolMemberships.id,
      email: schoolMemberships.email,
      role: schoolMemberships.role,
      status: schoolMemberships.status,
      userId: schoolMemberships.userId,
      createdAt: schoolMemberships.createdAt,
    })
    .from(schoolMemberships)
    .where(eq(schoolMemberships.schoolId, schoolId))
    .orderBy(asc(schoolMemberships.id));

  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    role: isValidTeamRole(row.role) ? row.role : 'direction',
    status: row.status,
    isOwner: row.userId === ownerUserId,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function inviteTeamMember(
  schoolId: number,
  invitedByUserId: number,
  rawEmail: string,
  role: TeamRole
) {
  const email = normalizeEmail(rawEmail);
  if (!isValidEmail(email)) {
    throw new Error('Adresse e-mail invalide.');
  }

  const existingUsers = await db.select().from(users).where(eq(users.email, email));
  const matchedUser = existingUsers[0] || null;

  const existingMembership = await db
    .select()
    .from(schoolMemberships)
    .where(and(eq(schoolMemberships.schoolId, schoolId), eq(schoolMemberships.email, email)));

  if (existingMembership[0]) {
    const [updated] = await db
      .update(schoolMemberships)
      .set({
        role,
        status: matchedUser ? 'active' : 'invited',
        userId: matchedUser ? matchedUser.id : existingMembership[0].userId,
        invitedByUserId,
        updatedAt: new Date(),
      })
      .where(eq(schoolMemberships.id, existingMembership[0].id))
      .returning();
    return updated;
  }

  const [inserted] = await db
    .insert(schoolMemberships)
    .values({
      schoolId,
      userId: matchedUser ? matchedUser.id : null,
      email,
      role,
      status: matchedUser ? 'active' : 'invited',
      invitedByUserId,
    })
    .returning();

  return inserted;
}

export async function updateTeamMember(
  schoolId: number,
  ownerUserId: number,
  memberId: number,
  updates: { role?: TeamRole; status?: 'active' | 'revoked' }
) {
  const rows = await db
    .select()
    .from(schoolMemberships)
    .where(and(eq(schoolMemberships.schoolId, schoolId), eq(schoolMemberships.id, memberId)));

  const current = rows[0];
  if (!current) {
    throw new Error('Membre introuvable.');
  }
  if (current.userId === ownerUserId) {
    throw new Error('Le compte propriétaire de l’établissement ne peut pas être modifié.');
  }

  const nextRole = updates.role && isValidTeamRole(updates.role) ? updates.role : current.role;
  const nextStatus =
    updates.status === 'active' || updates.status === 'revoked'
      ? updates.status
      : current.status;

  const [updated] = await db
    .update(schoolMemberships)
    .set({
      role: nextRole,
      status: nextStatus,
      updatedAt: new Date(),
    })
    .where(eq(schoolMemberships.id, memberId))
    .returning();

  return updated;
}

export async function removeTeamMember(
  schoolId: number,
  ownerUserId: number,
  memberId: number
) {
  const rows = await db
    .select()
    .from(schoolMemberships)
    .where(and(eq(schoolMemberships.schoolId, schoolId), eq(schoolMemberships.id, memberId)));

  const current = rows[0];
  if (!current) {
    throw new Error('Membre introuvable.');
  }
  if (current.userId === ownerUserId) {
    throw new Error('Le compte propriétaire ne peut pas être supprimé.');
  }

  await db.delete(schoolMemberships).where(eq(schoolMemberships.id, memberId));
}
