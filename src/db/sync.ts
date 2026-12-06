import { desc, eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  appSettings,
  attendanceSessions,
  auditLogs,
  billingBaselines,
  charges,
  creditApplications,
  credits,
  expenses,
  inflows,
  payments,
  prospects,
  refunds,
  schools,
  students,
} from './schema.ts';
import type { TeamRole } from './users.ts';

export type SyncDomain = 'students' | 'attendance' | 'operations' | 'settings';

export const SYNC_DOMAINS: readonly SyncDomain[] = [
  'students',
  'attendance',
  'operations',
  'settings',
];

export const ROLE_WRITE_DOMAINS: Record<TeamRole, readonly SyncDomain[]> = {
  direction: ['students', 'attendance', 'operations', 'settings'],
  secretariat: ['students', 'attendance', 'operations'],
  enseignant: ['attendance'],
};

export class SyncAuthorizationError extends Error {
  status = 403;
}

export interface AppSyncPayload {
  students: Array<Record<string, any>>;
  attendance: Array<Record<string, any>>;
  settings?: Record<string, any> | null;
  operations: {
    charges: Array<Record<string, any>>;
    payments: Array<Record<string, any>>;
    refunds: Array<Record<string, any>>;
    credits: Array<Record<string, any>>;
    creditApplications: Array<Record<string, any>>;
    expenses: Array<Record<string, any>>;
    inflows: Array<Record<string, any>>;
    prospects: Array<Record<string, any>>;
    billingBaselines: Array<Record<string, any>>;
  };
}

export const EMPTY_OPERATIONS = (): AppSyncPayload['operations'] => ({
  charges: [],
  payments: [],
  refunds: [],
  credits: [],
  creditApplications: [],
  expenses: [],
  inflows: [],
  prospects: [],
  billingBaselines: [],
});

export function isValidSyncDomain(value: unknown): value is SyncDomain {
  return typeof value === 'string' && (SYNC_DOMAINS as readonly string[]).includes(value);
}

export async function getUserSnapshot(userId: number): Promise<AppSyncPayload> {
  try {
    const [
      studentRows,
      attendanceRows,
      chargeRows,
      paymentRows,
      refundRows,
      creditRows,
      creditApplicationRows,
      expenseRows,
      inflowRows,
      prospectRows,
      baselineRows,
      settingsRows,
    ] = await Promise.all([
      db.select().from(students).where(eq(students.userId, userId)),
      db.select().from(attendanceSessions).where(eq(attendanceSessions.userId, userId)),
      db.select().from(charges).where(eq(charges.userId, userId)),
      db.select().from(payments).where(eq(payments.userId, userId)),
      db.select().from(refunds).where(eq(refunds.userId, userId)),
      db.select().from(credits).where(eq(credits.userId, userId)),
      db.select().from(creditApplications).where(eq(creditApplications.userId, userId)),
      db.select().from(expenses).where(eq(expenses.userId, userId)),
      db.select().from(inflows).where(eq(inflows.userId, userId)),
      db.select().from(prospects).where(eq(prospects.userId, userId)),
      db.select().from(billingBaselines).where(eq(billingBaselines.userId, userId)),
      db.select().from(appSettings).where(eq(appSettings.userId, userId)),
    ]);

    return {
      settings: settingsRows[0]?.settings ?? null,
      students: studentRows.map((row) => ({
        id: row.id,
        ...(row.matricule ? { matricule: row.matricule } : {}),
        name: row.name,
        level: row.level,
        parent: row.parent,
        phone: row.phone,
        ...(row.neighborhood ? { neighborhood: row.neighborhood } : {}),
        group: row.group,
        startDate: row.startDate,
        createdAt: row.createdAt,
        levelHistory: row.levelHistory,
        groupHistory:
          Array.isArray(row.groupHistory) && row.groupHistory.length > 0
            ? row.groupHistory
            : [{ group: row.group, effectiveFrom: row.startDate }],
        billingHistoryVerified: row.billingHistoryVerified,
        archived: row.archived,
        archivedAt: row.archivedAt,
        departureDate: row.departureDate,
        departureReason: row.departureReason,
        ...(row.originProspectId ? { originProspectId: row.originProspectId } : {}),
        registrationExempted: row.registrationExempted,
        discountType: row.discountType || 'none',
        discountValue: Number(row.discountValue || 0),
        ...(row.paymentPromiseDate ? { paymentPromiseDate: row.paymentPromiseDate } : {}),
        ...(row.paymentPromiseNote ? { paymentPromiseNote: row.paymentPromiseNote } : {}),
        ...(row.updatedByEmail ? { updatedByEmail: row.updatedByEmail } : {}),
        ...(row.deletedAt ? { deletedAt: row.deletedAt } : {}),
      })),
      attendance: attendanceRows.map((row) => ({
        id: row.id,
        date: row.date,
        group: row.group,
        sessionStatus: row.sessionStatus,
        entries: row.entries,
        revisions: row.revisions,
        createdAt: row.createdAt ?? undefined,
        updatedAt: row.updatedAtText ?? undefined,
        ...(row.updatedByEmail ? { updatedByEmail: row.updatedByEmail } : {}),
        ...(row.deletedAt ? { deletedAt: row.deletedAt } : {}),
      })),
      operations: {
        charges: chargeRows.map((row) => ({
          id: row.id,
          studentId: row.studentId,
          studentName: row.studentName,
          kind: row.kind,
          label: row.label,
          amount: row.amount,
          periodStart: row.periodStart,
          dueDate: row.dueDate,
          graceUntil: row.graceUntil,
          ...(row.level ? { level: row.level } : {}),
          ...(row.evidence ? { evidence: row.evidence } : {}),
          ...(row.deletedAt ? { deletedAt: row.deletedAt } : {}),
          createdAt: row.createdAt,
        })),
        payments: paymentRows.map((row) => ({
          id: row.id,
          chargeId: row.chargeId,
          studentId: row.studentId,
          studentName: row.studentName,
          amount: row.amount,
          appliedAmount: row.appliedAmount,
          creditAmount: row.creditAmount,
          ...(Array.isArray(row.allocations) && row.allocations.length > 0 ? { allocations: row.allocations } : {}),
          date: row.date,
          method: row.method,
          reference: row.reference,
          paperReceipt: row.paperReceipt,
          receiptPrintCount: Number(row.receiptPrintCount || 0),
          ...(row.lastPrintedAt ? { lastPrintedAt: row.lastPrintedAt } : {}),
          ...(row.createdByEmail ? { createdByEmail: row.createdByEmail } : {}),
          ...(row.deletedAt ? { deletedAt: row.deletedAt } : {}),
          receivedAt: row.receivedAt,
        })),
        refunds: refundRows.map((row) => ({
          id: row.id,
          paymentId: row.paymentId,
          creditId: row.creditId,
          chargeId: row.chargeId,
          studentId: row.studentId,
          studentName: row.studentName,
          amount: row.amount,
          creditAmount: row.creditAmount,
          chargeAmount: row.chargeAmount,
          date: row.date,
          method: row.method,
          reference: row.reference,
          reason: row.reason,
          ...(row.createdByEmail ? { createdByEmail: row.createdByEmail } : {}),
          ...(row.deletedAt ? { deletedAt: row.deletedAt } : {}),
          createdAt: row.createdAt,
        })),
        credits: creditRows.map((row) => ({
          id: row.id,
          paymentId: row.paymentId,
          studentId: row.studentId,
          studentName: row.studentName,
          amount: row.amount,
          createdAt: row.createdAt,
        })),
        creditApplications: creditApplicationRows.map((row) => ({
          id: row.id,
          creditId: row.creditId,
          studentId: row.studentId,
          chargeId: row.chargeId,
          amount: row.amount,
          appliedAt: row.appliedAt,
        })),
        expenses: expenseRows.map((row) => ({
          id: row.id,
          label: row.label,
          category: row.category,
          amount: row.amount,
          date: row.date,
          method: row.method,
          ...(row.reference ? { reference: row.reference } : {}),
          ...(row.createdByEmail ? { createdByEmail: row.createdByEmail } : {}),
          ...(row.deletedAt ? { deletedAt: row.deletedAt } : {}),
          createdAt: row.createdAt,
        })),
        inflows: inflowRows.map((row) => ({
          id: row.id,
          label: row.label,
          amount: row.amount,
          date: row.date,
          source: row.source,
          ...(row.reference ? { reference: row.reference } : {}),
          ...(row.createdByEmail ? { createdByEmail: row.createdByEmail } : {}),
          ...(row.deletedAt ? { deletedAt: row.deletedAt } : {}),
          createdAt: row.createdAt,
        })),
        prospects: prospectRows.map((row) => ({
          id: row.id,
          name: row.name,
          phone: row.phone,
          level: row.level,
          group: row.group,
          status: row.status,
          ...(row.contactDate ? { contactDate: row.contactDate } : {}),
          ...(row.source ? { source: row.source } : {}),
          ...(row.notes ? { notes: row.notes } : {}),
          ...(Array.isArray(row.followUps) ? { followUps: row.followUps } : {}),
          ...(row.convertedStudentId ? { convertedStudentId: row.convertedStudentId } : {}),
          ...(row.createdByEmail ? { createdByEmail: row.createdByEmail } : {}),
          ...(row.deletedAt ? { deletedAt: row.deletedAt } : {}),
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        })),
        billingBaselines: baselineRows.map((row) => ({
          id: row.id,
          studentId: row.studentId,
          studentName: row.studentName,
          anchorDate: row.anchorDate,
          firstBillPeriod: row.firstBillPeriod,
          level: row.level,
          registrationStatus: row.registrationStatus,
          openingBalance: row.openingBalance,
          evidence: row.evidence,
          reconciledAt: row.reconciledAt,
        })),
      },
    };
  } catch (error) {
    console.error('Database query failed in getUserSnapshot:', error);
    throw new Error('Failed to load records from database.', { cause: error });
  }
}

export function sanitizeSnapshotForRole(
  snapshot: AppSyncPayload,
  role: TeamRole
): AppSyncPayload {
  if (role === 'enseignant') {
    return {
      students: snapshot.students,
      attendance: snapshot.attendance,
      settings: snapshot.settings ?? null,
      operations: EMPTY_OPERATIONS(),
    };
  }
  return snapshot;
}

export interface AuditLogRow {
  id: number;
  actorEmail: string;
  actorRole: string;
  domain: string;
  action: string;
  summary: string;
  createdAt: string;
}

export async function recordAuditLog(params: {
  schoolId: number;
  actorEmail: string;
  actorRole: TeamRole | string;
  domain: string;
  action: string;
  summary: string;
}): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      schoolId: params.schoolId,
      actorEmail: String(params.actorEmail || 'système').slice(0, 254),
      actorRole: String(params.actorRole || 'direction').slice(0, 32),
      domain: String(params.domain || 'system').slice(0, 64),
      action: String(params.action || 'update').slice(0, 64),
      summary: String(params.summary || '').slice(0, 500),
    });
  } catch (error) {
    console.warn('Unable to write audit log:', error);
  }
}

export async function listAuditLogs(schoolId: number, limit = 120): Promise<AuditLogRow[]> {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 300);
  const rows = await db
    .select()
    .from(auditLogs)
    .where(eq(auditLogs.schoolId, schoolId))
    .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
    .limit(safeLimit);

  return rows.map((row) => ({
    id: row.id,
    actorEmail: row.actorEmail,
    actorRole: row.actorRole,
    domain: row.domain,
    action: row.action,
    summary: row.summary,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function mergeWorkspaceSnapshot(
  schoolId: number,
  ownerUserId: number,
  role: TeamRole,
  payload: Partial<AppSyncPayload>,
  domains: SyncDomain[],
  options: { fullRestore?: boolean; actorEmail?: string } = {}
): Promise<{ syncRevision: number; snapshot: AppSyncPayload }> {
  const allowedDomains = ROLE_WRITE_DOMAINS[role];
  const unauthorized = domains.filter((domain) => !allowedDomains.includes(domain));
  if (unauthorized.length > 0) {
    throw new SyncAuthorizationError(
      `Accès refusé : le rôle « ${role} » ne peut pas modifier (${unauthorized.join(', ')}).`
    );
  }
  if (options.fullRestore && role !== 'direction') {
    throw new SyncAuthorizationError(
      'Seule la Direction peut restaurer une sauvegarde complète de l’établissement.'
    );
  }
  const actorEmail = String(options.actorEmail || 'membre').slice(0, 254);

  try {
    if (options.fullRestore) {
      await replaceUserSnapshot(ownerUserId, {
        students: Array.isArray(payload.students) ? payload.students : [],
        attendance: Array.isArray(payload.attendance) ? payload.attendance : [],
        settings: payload.settings ?? null,
        operations: payload.operations ?? EMPTY_OPERATIONS(),
      });
      const [schoolRow] = await db
        .update(schools)
        .set({ syncRevision: sql`${schools.syncRevision} + 1` })
        .where(eq(schools.id, schoolId))
        .returning({ syncRevision: schools.syncRevision });
      await recordAuditLog({
        schoolId,
        actorEmail,
        actorRole: role,
        domain: 'all',
        action: 'full_restore',
        summary: `Restauration complète (${Array.isArray(payload.students) ? payload.students.length : 0} élève(s), ${Array.isArray(payload.attendance) ? payload.attendance.length : 0} séance(s))`,
      });
      const snapshot = sanitizeSnapshotForRole(await getUserSnapshot(ownerUserId), role);
      return { syncRevision: schoolRow?.syncRevision ?? 1, snapshot };
    }

    const nextRevision = await db.transaction(async (tx) => {
      if (
        domains.includes('settings') &&
        payload.settings &&
        typeof payload.settings === 'object' &&
        !Array.isArray(payload.settings)
      ) {
        await tx
          .insert(appSettings)
          .values({
            userId: ownerUserId,
            settings: payload.settings,
          })
          .onConflictDoUpdate({
            target: appSettings.userId,
            set: {
              settings: payload.settings,
              updatedAt: new Date(),
            },
          });

        const nextName = String(payload.settings?.school?.name || '').trim();
        if (nextName) {
          await tx
            .update(schools)
            .set({ name: nextName })
            .where(eq(schools.id, schoolId));
        }
      }

      if (domains.includes('students') && Array.isArray(payload.students)) {
        for (const s of payload.students) {
          if (!s?.id) continue;
          const discountType =
            s.discountType === 'percent' || s.discountType === 'fixed' ? s.discountType : 'none';
          const discountValue = Number.isFinite(Number(s.discountValue))
            ? Math.max(0, Math.round(Number(s.discountValue)))
            : 0;
          const record = {
            id: String(s.id),
            userId: ownerUserId,
            matricule: s.matricule ? String(s.matricule).slice(0, 40) : null,
            name: String(s.name || ''),
            level: String(s.level || ''),
            parent: String(s.parent || ''),
            phone: String(s.phone || ''),
            neighborhood: s.neighborhood ? String(s.neighborhood).slice(0, 120) : null,
            group: String(s.group || ''),
            startDate: String(s.startDate || ''),
            levelHistory: Array.isArray(s.levelHistory)
              ? s.levelHistory
              : [{ level: String(s.level || ''), effectiveFrom: String(s.startDate || '') }],
            groupHistory:
              Array.isArray(s.groupHistory) && s.groupHistory.length > 0
                ? s.groupHistory
                : [{ group: String(s.group || ''), effectiveFrom: String(s.startDate || '') }],
            billingHistoryVerified: s.billingHistoryVerified !== false,
            archived: Boolean(s.archived),
            archivedAt: s.archivedAt ? String(s.archivedAt) : null,
            departureDate: s.departureDate ? String(s.departureDate).slice(0, 20) : null,
            departureReason: s.departureReason ? String(s.departureReason).slice(0, 240) : null,
            originProspectId: s.originProspectId ? String(s.originProspectId).slice(0, 80) : null,
            registrationExempted: Boolean(s.registrationExempted),
            discountType,
            discountValue,
            paymentPromiseDate: s.paymentPromiseDate ? String(s.paymentPromiseDate).slice(0, 20) : null,
            paymentPromiseNote: s.paymentPromiseNote ? String(s.paymentPromiseNote).slice(0, 240) : null,
            updatedByEmail: s.updatedByEmail ? String(s.updatedByEmail).slice(0, 254) : actorEmail,
            deletedAt: s.deletedAt ? String(s.deletedAt).slice(0, 40) : null,
            createdAt: String(s.createdAt || new Date().toISOString()),
          };
          await tx
            .insert(students)
            .values(record)
            .onConflictDoUpdate({
              target: [students.userId, students.id],
              set: {
                matricule: sql`COALESCE(${record.matricule}, ${students.matricule})`,
                name: record.name,
                level: record.level,
                parent: record.parent,
                phone: record.phone,
                neighborhood: record.neighborhood,
                group: record.group,
                levelHistory: record.levelHistory,
                groupHistory: record.groupHistory,
                billingHistoryVerified: record.billingHistoryVerified,
                archived: record.archived,
                archivedAt: record.archivedAt,
                departureDate: record.departureDate,
                departureReason: record.departureReason,
                originProspectId: sql`COALESCE(${record.originProspectId}, ${students.originProspectId})`,
                discountType: record.discountType,
                discountValue: record.discountValue,
                paymentPromiseDate: record.paymentPromiseDate,
                paymentPromiseNote: record.paymentPromiseNote,
                updatedByEmail: record.updatedByEmail,
                deletedAt: sql`COALESCE(${record.deletedAt}, ${students.deletedAt})`,
                updatedAt: new Date(),
              },
            });
        }
      }

      if (domains.includes('attendance') && Array.isArray(payload.attendance)) {
        for (const a of payload.attendance) {
          if (!a?.id) continue;
          const record = {
            id: String(a.id),
            userId: ownerUserId,
            date: String(a.date || ''),
            group: String(a.group || ''),
            sessionStatus: String(a.sessionStatus || 'completed'),
            entries: Array.isArray(a.entries) ? a.entries : [],
            revisions: Array.isArray(a.revisions) ? a.revisions : [],
            createdAt: a.createdAt ? String(a.createdAt) : null,
            updatedAtText: a.updatedAt ? String(a.updatedAt) : null,
            updatedByEmail: a.updatedByEmail ? String(a.updatedByEmail).slice(0, 254) : actorEmail,
            deletedAt: a.deletedAt ? String(a.deletedAt).slice(0, 40) : null,
          };
          await tx
            .insert(attendanceSessions)
            .values(record)
            .onConflictDoUpdate({
              target: [attendanceSessions.userId, attendanceSessions.id],
              set: {
                sessionStatus: record.sessionStatus,
                entries: record.entries,
                revisions: record.revisions,
                updatedAtText: record.updatedAtText,
                updatedByEmail: record.updatedByEmail,
                deletedAt: sql`COALESCE(${record.deletedAt}, ${attendanceSessions.deletedAt})`,
                updatedAt: new Date(),
              },
              setWhere: sql`COALESCE(${attendanceSessions.updatedAtText}, ${attendanceSessions.createdAt}, '') <= ${record.updatedAtText || record.createdAt || ''}`,
            });
        }
      }

      if (domains.includes('operations') && payload.operations) {
        const ops = payload.operations;

        if (Array.isArray(ops.charges)) {
          for (const c of ops.charges) {
            if (!c?.id) continue;
            await tx
              .insert(charges)
              .values({
                id: String(c.id),
                userId: ownerUserId,
                studentId: String(c.studentId || ''),
                studentName: String(c.studentName || ''),
                kind: String(c.kind || ''),
                label: String(c.label || ''),
                amount: Number(c.amount || 0),
                periodStart: String(c.periodStart || ''),
                dueDate: String(c.dueDate || ''),
                graceUntil: String(c.graceUntil || ''),
                level: c.level ? String(c.level) : null,
                evidence: c.evidence ? String(c.evidence) : null,
                deletedAt: c.deletedAt ? String(c.deletedAt).slice(0, 40) : null,
                createdAt: String(c.createdAt || new Date().toISOString()),
              })
              .onConflictDoNothing({ target: [charges.userId, charges.id] });
          }
        }

        if (Array.isArray(ops.payments)) {
          for (const p of ops.payments) {
            if (!p?.id) continue;
            const printCount = Number.isFinite(Number(p.receiptPrintCount))
              ? Math.max(0, Math.round(Number(p.receiptPrintCount)))
              : 0;
            const lastPrintedAt = p.lastPrintedAt ? String(p.lastPrintedAt).slice(0, 40) : null;
            const payDeletedAt = p.deletedAt ? String(p.deletedAt).slice(0, 40) : null;
            await tx
              .insert(payments)
              .values({
                id: String(p.id),
                userId: ownerUserId,
                chargeId: String(p.chargeId || ''),
                studentId: String(p.studentId || ''),
                studentName: String(p.studentName || ''),
                amount: Number(p.amount || 0),
                appliedAmount: Number(p.appliedAmount ?? p.amount ?? 0),
                creditAmount: Number(p.creditAmount || 0),
                allocations: Array.isArray(p.allocations) ? p.allocations : null,
                date: String(p.date || ''),
                method: String(p.method || ''),
                reference: String(p.reference || ''),
                paperReceipt: String(p.paperReceipt || ''),
                receiptPrintCount: printCount,
                lastPrintedAt,
                createdByEmail: p.createdByEmail ? String(p.createdByEmail).slice(0, 254) : actorEmail,
                deletedAt: payDeletedAt,
                receivedAt: String(p.receivedAt || new Date().toISOString()),
              })
              .onConflictDoUpdate({
                target: [payments.userId, payments.id],
                set: {
                  receiptPrintCount: sql`GREATEST(${payments.receiptPrintCount}, ${printCount})`,
                  lastPrintedAt: sql`COALESCE(${lastPrintedAt}, ${payments.lastPrintedAt})`,
                  deletedAt: sql`COALESCE(${payDeletedAt}, ${payments.deletedAt})`,
                },
              });
          }
        }

        if (Array.isArray(ops.refunds)) {
          for (const r of ops.refunds) {
            if (!r?.id) continue;
            await tx
              .insert(refunds)
              .values({
                id: String(r.id),
                userId: ownerUserId,
                paymentId: String(r.paymentId || ''),
                creditId: r.creditId ? String(r.creditId) : null,
                chargeId: String(r.chargeId || ''),
                studentId: String(r.studentId || ''),
                studentName: String(r.studentName || ''),
                amount: Number(r.amount || 0),
                creditAmount: Number(r.creditAmount || 0),
                chargeAmount: Number(r.chargeAmount || 0),
                date: String(r.date || ''),
                method: String(r.method || ''),
                reference: String(r.reference || ''),
                reason: String(r.reason || ''),
                createdByEmail: r.createdByEmail ? String(r.createdByEmail).slice(0, 254) : actorEmail,
                deletedAt: r.deletedAt ? String(r.deletedAt).slice(0, 40) : null,
                createdAt: String(r.createdAt || new Date().toISOString()),
              })
              .onConflictDoNothing({ target: [refunds.userId, refunds.id] });
          }
        }

        if (Array.isArray(ops.credits)) {
          for (const c of ops.credits) {
            if (!c?.id) continue;
            await tx
              .insert(credits)
              .values({
                id: String(c.id),
                userId: ownerUserId,
                paymentId: String(c.paymentId || ''),
                studentId: String(c.studentId || ''),
                studentName: String(c.studentName || ''),
                amount: Number(c.amount || 0),
                createdAt: String(c.createdAt || new Date().toISOString()),
              })
              .onConflictDoNothing({ target: [credits.userId, credits.id] });
          }
        }

        if (Array.isArray(ops.creditApplications)) {
          for (const ca of ops.creditApplications) {
            if (!ca?.id) continue;
            await tx
              .insert(creditApplications)
              .values({
                id: String(ca.id),
                userId: ownerUserId,
                creditId: String(ca.creditId || ''),
                studentId: String(ca.studentId || ''),
                chargeId: String(ca.chargeId || ''),
                amount: Number(ca.amount || 0),
                appliedAt: String(ca.appliedAt || new Date().toISOString()),
              })
              .onConflictDoNothing({ target: [creditApplications.userId, creditApplications.id] });
          }
        }

        if (Array.isArray(ops.expenses)) {
          for (const e of ops.expenses) {
            if (!e?.id) continue;
            const expDeletedAt = e.deletedAt ? String(e.deletedAt).slice(0, 40) : null;
            await tx
              .insert(expenses)
              .values({
                id: String(e.id),
                userId: ownerUserId,
                label: String(e.label || ''),
                category: String(e.category || ''),
                amount: Number(e.amount || 0),
                date: String(e.date || ''),
                method: String(e.method || ''),
                reference: e.reference ? String(e.reference).slice(0, 120) : null,
                createdByEmail: e.createdByEmail ? String(e.createdByEmail).slice(0, 254) : actorEmail,
                deletedAt: expDeletedAt,
                createdAt: String(e.createdAt || new Date().toISOString()),
              })
              .onConflictDoUpdate({
                target: [expenses.userId, expenses.id],
                set: {
                  deletedAt: sql`COALESCE(${expDeletedAt}, ${expenses.deletedAt})`,
                },
              });
          }
        }

        if (Array.isArray(ops.inflows)) {
          for (const i of ops.inflows) {
            if (!i?.id) continue;
            const inflowDeletedAt = i.deletedAt ? String(i.deletedAt).slice(0, 40) : null;
            await tx
              .insert(inflows)
              .values({
                id: String(i.id),
                userId: ownerUserId,
                label: String(i.label || ''),
                amount: Number(i.amount || 0),
                date: String(i.date || ''),
                source: String(i.source || ''),
                reference: i.reference ? String(i.reference).slice(0, 120) : null,
                createdByEmail: i.createdByEmail ? String(i.createdByEmail).slice(0, 254) : actorEmail,
                deletedAt: inflowDeletedAt,
                createdAt: String(i.createdAt || new Date().toISOString()),
              })
              .onConflictDoUpdate({
                target: [inflows.userId, inflows.id],
                set: {
                  deletedAt: sql`COALESCE(${inflowDeletedAt}, ${inflows.deletedAt})`,
                },
              });
          }
        }

        if (Array.isArray(ops.prospects)) {
          for (const p of ops.prospects) {
            if (!p?.id) continue;
            const record = {
              id: String(p.id),
              userId: ownerUserId,
              name: String(p.name || ''),
              phone: String(p.phone || ''),
              level: String(p.level || ''),
              group: String(p.group || ''),
              status: String(p.status || ''),
              contactDate: p.contactDate ? String(p.contactDate).slice(0, 20) : null,
              source: p.source ? String(p.source).slice(0, 80) : null,
              notes: p.notes ? String(p.notes).slice(0, 1000) : null,
              followUps: Array.isArray(p.followUps) ? p.followUps : [],
              convertedStudentId: p.convertedStudentId ? String(p.convertedStudentId).slice(0, 80) : null,
              createdByEmail: p.createdByEmail ? String(p.createdByEmail).slice(0, 254) : actorEmail,
              deletedAt: p.deletedAt ? String(p.deletedAt).slice(0, 40) : null,
              createdAt: String(p.createdAt || new Date().toISOString()),
              updatedAt: String(p.updatedAt || new Date().toISOString()),
            };
            await tx
              .insert(prospects)
              .values(record)
              .onConflictDoUpdate({
                target: [prospects.userId, prospects.id],
                set: {
                  name: record.name,
                  phone: record.phone,
                  level: record.level,
                  group: record.group,
                  status: record.status,
                  contactDate: record.contactDate,
                  source: record.source,
                  notes: record.notes,
                  followUps: record.followUps,
                  convertedStudentId: record.convertedStudentId,
                  deletedAt: sql`COALESCE(${record.deletedAt}, ${prospects.deletedAt})`,
                  updatedAt: record.updatedAt,
                },
                setWhere: sql`${prospects.updatedAt} <= ${record.updatedAt}`,
              });
          }
        }

        if (Array.isArray(ops.billingBaselines)) {
          for (const b of ops.billingBaselines) {
            if (!b?.id) continue;
            await tx
              .insert(billingBaselines)
              .values({
                id: String(b.id),
                userId: ownerUserId,
                studentId: String(b.studentId || ''),
                studentName: String(b.studentName || ''),
                anchorDate: String(b.anchorDate || ''),
                firstBillPeriod: String(b.firstBillPeriod || ''),
                level: String(b.level || ''),
                registrationStatus: String(b.registrationStatus || ''),
                openingBalance: Number(b.openingBalance || 0),
                evidence: b.evidence ? String(b.evidence) : null,
                reconciledAt: String(b.reconciledAt || new Date().toISOString()),
              })
              .onConflictDoNothing({ target: [billingBaselines.userId, billingBaselines.id] });
          }
        }
      }

      const [schoolRow] = await tx
        .update(schools)
        .set({ syncRevision: sql`${schools.syncRevision} + 1` })
        .where(eq(schools.id, schoolId))
        .returning({ syncRevision: schools.syncRevision });

      const summaryParts: string[] = [];
      if (domains.includes('students')) {
        summaryParts.push(`Élèves (${Array.isArray(payload.students) ? payload.students.length : 0})`);
      }
      if (domains.includes('attendance')) {
        summaryParts.push(`Présences (${Array.isArray(payload.attendance) ? payload.attendance.length : 0})`);
      }
      if (domains.includes('operations')) {
        const ops = payload.operations;
        summaryParts.push(
          `Finances & contacts (${ops?.payments?.length ?? 0} paiem., ${ops?.expenses?.length ?? 0} dép., ${ops?.refunds?.length ?? 0} remb., ${ops?.prospects?.length ?? 0} prosp.)`
        );
      }
      if (domains.includes('settings')) {
        summaryParts.push('Paramètres');
      }

      await tx.insert(auditLogs).values({
        schoolId,
        actorEmail,
        actorRole: role,
        domain: domains.join(','),
        action: 'sync_merge',
        summary: `Synchronisation : ${summaryParts.join(' · ') || 'mise à jour'}`,
      });

      return schoolRow?.syncRevision ?? 1;
    });

    const snapshot = sanitizeSnapshotForRole(await getUserSnapshot(ownerUserId), role);
    return { syncRevision: nextRevision, snapshot };
  } catch (error) {
    if (error instanceof SyncAuthorizationError) throw error;
    console.error('Database query failed in mergeWorkspaceSnapshot:', error);
    throw new Error('Failed to merge workspace records.', { cause: error });
  }
}

export async function replaceUserSnapshot(
  userId: number,
  payload: AppSyncPayload
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      await Promise.all([
        tx.delete(students).where(eq(students.userId, userId)),
        tx.delete(attendanceSessions).where(eq(attendanceSessions.userId, userId)),
        tx.delete(charges).where(eq(charges.userId, userId)),
        tx.delete(payments).where(eq(payments.userId, userId)),
        tx.delete(refunds).where(eq(refunds.userId, userId)),
        tx.delete(credits).where(eq(credits.userId, userId)),
        tx.delete(creditApplications).where(eq(creditApplications.userId, userId)),
        tx.delete(expenses).where(eq(expenses.userId, userId)),
        tx.delete(inflows).where(eq(inflows.userId, userId)),
        tx.delete(prospects).where(eq(prospects.userId, userId)),
        tx.delete(billingBaselines).where(eq(billingBaselines.userId, userId)),
      ]);

      if (payload.settings && typeof payload.settings === 'object' && !Array.isArray(payload.settings)) {
        await tx
          .insert(appSettings)
          .values({
            userId,
            settings: payload.settings,
          })
          .onConflictDoUpdate({
            target: appSettings.userId,
            set: {
              settings: payload.settings,
              updatedAt: new Date(),
            },
          });
      }

      if (payload.students.length > 0) {
        await tx.insert(students).values(
          payload.students.map((s) => ({
            id: String(s.id),
            userId,
            matricule: s.matricule ? String(s.matricule).slice(0, 40) : null,
            name: String(s.name || ''),
            level: String(s.level || ''),
            parent: String(s.parent || ''),
            phone: String(s.phone || ''),
            neighborhood: s.neighborhood ? String(s.neighborhood).slice(0, 120) : null,
            group: String(s.group || ''),
            startDate: String(s.startDate || ''),
            levelHistory: Array.isArray(s.levelHistory)
              ? s.levelHistory
              : [{ level: String(s.level || ''), effectiveFrom: String(s.startDate || '') }],
            groupHistory:
              Array.isArray(s.groupHistory) && s.groupHistory.length > 0
                ? s.groupHistory
                : [{ group: String(s.group || ''), effectiveFrom: String(s.startDate || '') }],
            billingHistoryVerified: s.billingHistoryVerified !== false,
            archived: Boolean(s.archived),
            archivedAt: s.archivedAt ? String(s.archivedAt) : null,
            departureDate: s.departureDate ? String(s.departureDate).slice(0, 20) : null,
            departureReason: s.departureReason ? String(s.departureReason).slice(0, 240) : null,
            originProspectId: s.originProspectId ? String(s.originProspectId).slice(0, 80) : null,
            registrationExempted: Boolean(s.registrationExempted),
            discountType: s.discountType === 'percent' || s.discountType === 'fixed' ? s.discountType : 'none',
            discountValue: Number.isFinite(Number(s.discountValue))
              ? Math.max(0, Math.round(Number(s.discountValue)))
              : 0,
            paymentPromiseDate: s.paymentPromiseDate ? String(s.paymentPromiseDate).slice(0, 20) : null,
            paymentPromiseNote: s.paymentPromiseNote ? String(s.paymentPromiseNote).slice(0, 240) : null,
            updatedByEmail: s.updatedByEmail ? String(s.updatedByEmail).slice(0, 254) : null,
            deletedAt: s.deletedAt ? String(s.deletedAt).slice(0, 40) : null,
            createdAt: String(s.createdAt || new Date().toISOString()),
          }))
        );
      }

      if (payload.attendance.length > 0) {
        await tx.insert(attendanceSessions).values(
          payload.attendance.map((a) => ({
            id: String(a.id),
            userId,
            date: String(a.date || ''),
            group: String(a.group || ''),
            sessionStatus: String(a.sessionStatus || 'completed'),
            entries: Array.isArray(a.entries) ? a.entries : [],
            revisions: Array.isArray(a.revisions) ? a.revisions : [],
            createdAt: a.createdAt ? String(a.createdAt) : null,
            updatedAtText: a.updatedAt ? String(a.updatedAt) : null,
            updatedByEmail: a.updatedByEmail ? String(a.updatedByEmail).slice(0, 254) : null,
            deletedAt: a.deletedAt ? String(a.deletedAt).slice(0, 40) : null,
          }))
        );
      }

      const ops = payload.operations;

      if (ops.charges.length > 0) {
        await tx.insert(charges).values(
          ops.charges.map((c) => ({
            id: String(c.id),
            userId,
            studentId: String(c.studentId || ''),
            studentName: String(c.studentName || ''),
            kind: String(c.kind || ''),
            label: String(c.label || ''),
            amount: Number(c.amount || 0),
            periodStart: String(c.periodStart || ''),
            dueDate: String(c.dueDate || ''),
            graceUntil: String(c.graceUntil || ''),
            level: c.level ? String(c.level) : null,
            evidence: c.evidence ? String(c.evidence) : null,
            deletedAt: c.deletedAt ? String(c.deletedAt).slice(0, 40) : null,
            createdAt: String(c.createdAt || new Date().toISOString()),
          }))
        );
      }

      if (ops.payments.length > 0) {
        await tx.insert(payments).values(
          ops.payments.map((p) => ({
            id: String(p.id),
            userId,
            chargeId: String(p.chargeId || ''),
            studentId: String(p.studentId || ''),
            studentName: String(p.studentName || ''),
            amount: Number(p.amount || 0),
            appliedAmount: Number(p.appliedAmount ?? p.amount ?? 0),
            creditAmount: Number(p.creditAmount || 0),
            allocations: Array.isArray(p.allocations) ? p.allocations : null,
            date: String(p.date || ''),
            method: String(p.method || ''),
            reference: String(p.reference || ''),
            paperReceipt: String(p.paperReceipt || ''),
            receiptPrintCount: Number.isFinite(Number(p.receiptPrintCount))
              ? Math.max(0, Math.round(Number(p.receiptPrintCount)))
              : 0,
            lastPrintedAt: p.lastPrintedAt ? String(p.lastPrintedAt).slice(0, 40) : null,
            createdByEmail: p.createdByEmail ? String(p.createdByEmail).slice(0, 254) : null,
            deletedAt: p.deletedAt ? String(p.deletedAt).slice(0, 40) : null,
            receivedAt: String(p.receivedAt || new Date().toISOString()),
          }))
        );
      }

      if (ops.refunds.length > 0) {
        await tx.insert(refunds).values(
          ops.refunds.map((r) => ({
            id: String(r.id),
            userId,
            paymentId: String(r.paymentId || ''),
            creditId: r.creditId ? String(r.creditId) : null,
            chargeId: String(r.chargeId || ''),
            studentId: String(r.studentId || ''),
            studentName: String(r.studentName || ''),
            amount: Number(r.amount || 0),
            creditAmount: Number(r.creditAmount || 0),
            chargeAmount: Number(r.chargeAmount || 0),
            date: String(r.date || ''),
            method: String(r.method || ''),
            reference: String(r.reference || ''),
            reason: String(r.reason || ''),
            createdByEmail: r.createdByEmail ? String(r.createdByEmail).slice(0, 254) : null,
            deletedAt: r.deletedAt ? String(r.deletedAt).slice(0, 40) : null,
            createdAt: String(r.createdAt || new Date().toISOString()),
          }))
        );
      }

      if (ops.credits.length > 0) {
        await tx.insert(credits).values(
          ops.credits.map((c) => ({
            id: String(c.id),
            userId,
            paymentId: String(c.paymentId || ''),
            studentId: String(c.studentId || ''),
            studentName: String(c.studentName || ''),
            amount: Number(c.amount || 0),
            createdAt: String(c.createdAt || new Date().toISOString()),
          }))
        );
      }

      if (ops.creditApplications.length > 0) {
        await tx.insert(creditApplications).values(
          ops.creditApplications.map((ca) => ({
            id: String(ca.id),
            userId,
            creditId: String(ca.creditId || ''),
            studentId: String(ca.studentId || ''),
            chargeId: String(ca.chargeId || ''),
            amount: Number(ca.amount || 0),
            appliedAt: String(ca.appliedAt || new Date().toISOString()),
          }))
        );
      }

      if (ops.expenses.length > 0) {
        await tx.insert(expenses).values(
          ops.expenses.map((e) => ({
            id: String(e.id),
            userId,
            label: String(e.label || ''),
            category: String(e.category || ''),
            amount: Number(e.amount || 0),
            date: String(e.date || ''),
            method: String(e.method || ''),
            reference: e.reference ? String(e.reference).slice(0, 120) : null,
            createdByEmail: e.createdByEmail ? String(e.createdByEmail).slice(0, 254) : null,
            deletedAt: e.deletedAt ? String(e.deletedAt).slice(0, 40) : null,
            createdAt: String(e.createdAt || new Date().toISOString()),
          }))
        );
      }

      if (ops.inflows.length > 0) {
        await tx.insert(inflows).values(
          ops.inflows.map((i) => ({
            id: String(i.id),
            userId,
            label: String(i.label || ''),
            amount: Number(i.amount || 0),
            date: String(i.date || ''),
            source: String(i.source || ''),
            reference: i.reference ? String(i.reference).slice(0, 120) : null,
            createdByEmail: i.createdByEmail ? String(i.createdByEmail).slice(0, 254) : null,
            deletedAt: i.deletedAt ? String(i.deletedAt).slice(0, 40) : null,
            createdAt: String(i.createdAt || new Date().toISOString()),
          }))
        );
      }

      if (ops.prospects.length > 0) {
        await tx.insert(prospects).values(
          ops.prospects.map((p) => ({
            id: String(p.id),
            userId,
            name: String(p.name || ''),
            phone: String(p.phone || ''),
            level: String(p.level || ''),
            group: String(p.group || ''),
            status: String(p.status || ''),
            contactDate: p.contactDate ? String(p.contactDate).slice(0, 20) : null,
            source: p.source ? String(p.source).slice(0, 80) : null,
            notes: p.notes ? String(p.notes).slice(0, 1000) : null,
            followUps: Array.isArray(p.followUps) ? p.followUps : [],
            convertedStudentId: p.convertedStudentId ? String(p.convertedStudentId).slice(0, 80) : null,
            createdByEmail: p.createdByEmail ? String(p.createdByEmail).slice(0, 254) : null,
            deletedAt: p.deletedAt ? String(p.deletedAt).slice(0, 40) : null,
            createdAt: String(p.createdAt || new Date().toISOString()),
            updatedAt: String(p.updatedAt || new Date().toISOString()),
          }))
        );
      }

      if (ops.billingBaselines.length > 0) {
        await tx.insert(billingBaselines).values(
          ops.billingBaselines.map((b) => ({
            id: String(b.id),
            userId,
            studentId: String(b.studentId || ''),
            studentName: String(b.studentName || ''),
            anchorDate: String(b.anchorDate || ''),
            firstBillPeriod: String(b.firstBillPeriod || ''),
            level: String(b.level || ''),
            registrationStatus: String(b.registrationStatus || ''),
            openingBalance: Number(b.openingBalance || 0),
            evidence: b.evidence ? String(b.evidence) : null,
            reconciledAt: String(b.reconciledAt || new Date().toISOString()),
          }))
        );
      }
    });
  } catch (error) {
    console.error('Database query failed in replaceUserSnapshot:', error);
    throw new Error('Failed to save records to database.', { cause: error });
  }
}
