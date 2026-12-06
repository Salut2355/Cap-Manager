import { Router } from 'express';
import { recordAuditLog } from '../db/sync.ts';
import {
  inviteTeamMember,
  isValidEmail,
  isValidTeamRole,
  listTeamMembers,
  normalizeEmail,
  removeTeamMember,
  resolveWorkspaceForUser,
  updateTeamMember,
} from '../db/users.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';

export const teamRouter = Router();

teamRouter.get('/', requireAuth, async (req: AuthRequest, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!req.user?.uid) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const ws = await resolveWorkspaceForUser(req.user.uid, req.user.email || '');
    const members =
      ws.role === 'direction'
        ? await listTeamMembers(ws.schoolId, ws.ownerUserId)
        : [];
    res.json({
      workspace: {
        schoolId: ws.schoolId,
        schoolName: ws.schoolName,
        ownerEmail: ws.ownerEmail,
        role: ws.role,
        syncRevision: ws.syncRevision,
      },
      members,
    });
  } catch (error) {
    console.error('Failed to load team members:', error);
    res.status(500).json({ error: 'Impossible de charger l’équipe.' });
  }
});

teamRouter.post('/', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (!req.user?.uid) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const ws = await resolveWorkspaceForUser(req.user.uid, req.user.email || '');
    if (ws.role !== 'direction') {
      res.status(403).json({ error: 'Seule la Direction peut inviter des membres.' });
      return;
    }
    const email = normalizeEmail(req.body?.email);
    const role = req.body?.role;
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Adresse e-mail invalide.' });
      return;
    }
    if (!isValidTeamRole(role)) {
      res.status(400).json({ error: 'Rôle invalide (direction, secretariat ou enseignant).' });
      return;
    }
    const member = await inviteTeamMember(ws.schoolId, ws.dbUser.id, email, role);
    await recordAuditLog({
      schoolId: ws.schoolId,
      actorEmail: ws.dbUser.email,
      actorRole: ws.role,
      domain: 'team',
      action: 'invite_member',
      summary: `Invitation / rôle ${role} attribué à ${email}`,
    });
    const members = await listTeamMembers(ws.schoolId, ws.ownerUserId);
    res.status(201).json({ member, members });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invitation impossible.';
    res.status(400).json({ error: message });
  }
});

teamRouter.patch('/:memberId', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (!req.user?.uid) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const ws = await resolveWorkspaceForUser(req.user.uid, req.user.email || '');
    if (ws.role !== 'direction') {
      res.status(403).json({ error: 'Seule la Direction peut modifier les rôles.' });
      return;
    }
    const memberId = Number(req.params.memberId);
    if (!Number.isInteger(memberId) || memberId <= 0) {
      res.status(400).json({ error: 'Identifiant membre invalide.' });
      return;
    }
    const role = req.body?.role;
    const status = req.body?.status;
    if (role !== undefined && !isValidTeamRole(role)) {
      res.status(400).json({ error: 'Rôle invalide.' });
      return;
    }
    if (status !== undefined && status !== 'active' && status !== 'revoked') {
      res.status(400).json({ error: 'Statut invalide.' });
      return;
    }
    await updateTeamMember(ws.schoolId, ws.ownerUserId, memberId, { role, status });
    await recordAuditLog({
      schoolId: ws.schoolId,
      actorEmail: ws.dbUser.email,
      actorRole: ws.role,
      domain: 'team',
      action: 'update_member',
      summary: `Membre #${memberId} modifié (${[role ? `rôle=${role}` : '', status ? `statut=${status}` : ''].filter(Boolean).join(', ')})`,
    });
    const members = await listTeamMembers(ws.schoolId, ws.ownerUserId);
    res.json({ members });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Mise à jour impossible.';
    res.status(400).json({ error: message });
  }
});

teamRouter.delete('/:memberId', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (!req.user?.uid) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const ws = await resolveWorkspaceForUser(req.user.uid, req.user.email || '');
    if (ws.role !== 'direction') {
      res.status(403).json({ error: 'Seule la Direction peut retirer un membre.' });
      return;
    }
    const memberId = Number(req.params.memberId);
    if (!Number.isInteger(memberId) || memberId <= 0) {
      res.status(400).json({ error: 'Identifiant membre invalide.' });
      return;
    }
    await removeTeamMember(ws.schoolId, ws.ownerUserId, memberId);
    await recordAuditLog({
      schoolId: ws.schoolId,
      actorEmail: ws.dbUser.email,
      actorRole: ws.role,
      domain: 'team',
      action: 'remove_member',
      summary: `Retrait du membre #${memberId} de l’espace partagé`,
    });
    const members = await listTeamMembers(ws.schoolId, ws.ownerUserId);
    res.json({ members });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Suppression impossible.';
    res.status(400).json({ error: message });
  }
});
