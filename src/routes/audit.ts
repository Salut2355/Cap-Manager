import { Router } from 'express';
import { listAuditLogs } from '../db/sync.ts';
import { resolveWorkspaceForUser } from '../db/users.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';

export const auditRouter = Router();

auditRouter.get('/', requireAuth, async (req: AuthRequest, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!req.user?.uid) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const ws = await resolveWorkspaceForUser(req.user.uid, req.user.email || '');
    if (ws.role !== 'direction') {
      res.status(403).json({ error: 'Seule la Direction peut consulter le journal d’audit.' });
      return;
    }
    const limitParam = Number(req.query?.limit || 120);
    const logs = await listAuditLogs(ws.schoolId, limitParam);
    res.json({ logs });
  } catch (error) {
    console.error('Failed to load audit logs:', error);
    res.status(500).json({ error: 'Impossible de charger le journal d’audit.' });
  }
});
