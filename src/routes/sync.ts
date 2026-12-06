import { Router, type Response } from 'express';
import {
  EMPTY_OPERATIONS,
  getUserSnapshot,
  isValidSyncDomain,
  mergeWorkspaceSnapshot,
  ROLE_WRITE_DOMAINS,
  sanitizeSnapshotForRole,
  SyncAuthorizationError,
  type AppSyncPayload,
  type SyncDomain,
} from '../db/sync.ts';
import { resolveWorkspaceForUser } from '../db/users.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';

const operationArrays = [
  'charges',
  'payments',
  'refunds',
  'credits',
  'creditApplications',
  'expenses',
  'inflows',
  'prospects',
  'billingBaselines',
] as const;

function isValidOperationsObject(ops: unknown): ops is AppSyncPayload['operations'] {
  if (!ops || typeof ops !== 'object' || Array.isArray(ops)) return false;
  const opsObj = ops as Record<string, unknown>;
  return operationArrays.every((key) => Array.isArray(opsObj[key]));
}

function parseSyncRequest(
  body: unknown,
  defaultDomains: readonly SyncDomain[]
): {
  valid: boolean;
  domains: SyncDomain[];
  fullRestore: boolean;
  payload: Partial<AppSyncPayload>;
} {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { valid: false, domains: [], fullRestore: false, payload: {} };
  }
  const candidate = body as Record<string, unknown>;
  const fullRestore = candidate.fullRestore === true;

  let domains: SyncDomain[];
  if (Array.isArray(candidate.domains)) {
    const validList = candidate.domains.filter(isValidSyncDomain);
    if (validList.length === 0 || validList.length !== candidate.domains.length) {
      return { valid: false, domains: [], fullRestore: false, payload: {} };
    }
    domains = [...new Set(validList)];
  } else {
    domains = [...defaultDomains];
  }

  if ((fullRestore || domains.includes('students')) && !Array.isArray(candidate.students)) {
    return { valid: false, domains: [], fullRestore: false, payload: {} };
  }
  if ((fullRestore || domains.includes('attendance')) && !Array.isArray(candidate.attendance)) {
    return { valid: false, domains: [], fullRestore: false, payload: {} };
  }
  if (
    (fullRestore || domains.includes('operations')) &&
    !isValidOperationsObject(candidate.operations)
  ) {
    return { valid: false, domains: [], fullRestore: false, payload: {} };
  }
  if (
    domains.includes('settings') &&
    candidate.settings !== undefined &&
    candidate.settings !== null &&
    (typeof candidate.settings !== 'object' || Array.isArray(candidate.settings))
  ) {
    return { valid: false, domains: [], fullRestore: false, payload: {} };
  }

  return {
    valid: true,
    domains,
    fullRestore,
    payload: {
      students: Array.isArray(candidate.students) ? candidate.students : undefined,
      attendance: Array.isArray(candidate.attendance) ? candidate.attendance : undefined,
      operations: isValidOperationsObject(candidate.operations)
        ? candidate.operations
        : EMPTY_OPERATIONS(),
      settings:
        candidate.settings && typeof candidate.settings === 'object' && !Array.isArray(candidate.settings)
          ? (candidate.settings as Record<string, unknown>)
          : undefined,
    },
  };
}

async function handleSyncWrite(req: AuthRequest, res: Response) {
  try {
    if (!req.user?.uid) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const ws = await resolveWorkspaceForUser(req.user.uid, req.user.email || '');
    const parsed = parseSyncRequest(req.body, ROLE_WRITE_DOMAINS[ws.role]);
    if (!parsed.valid) {
      res.status(400).json({ error: 'Invalid sync payload structure.' });
      return;
    }
    const result = await mergeWorkspaceSnapshot(
      ws.schoolId,
      ws.ownerUserId,
      ws.role,
      parsed.payload,
      parsed.domains,
      { fullRestore: parsed.fullRestore, actorEmail: ws.dbUser.email }
    );
    res.json({
      ok: true,
      workspace: {
        schoolId: ws.schoolId,
        schoolName: ws.schoolName,
        ownerEmail: ws.ownerEmail,
        role: ws.role,
        syncRevision: result.syncRevision,
      },
      snapshot: result.snapshot,
    });
  } catch (error) {
    if (error instanceof SyncAuthorizationError) {
      res.status(403).json({ error: error.message });
      return;
    }
    console.error('Failed to persist workspace snapshot:', error);
    res.status(500).json({ error: 'Unable to save records.' });
  }
}

export const syncRouter = Router();

syncRouter.get('/', requireAuth, async (req: AuthRequest, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!req.user?.uid) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const ws = await resolveWorkspaceForUser(req.user.uid, req.user.email || '');
    const snapshot = sanitizeSnapshotForRole(
      await getUserSnapshot(ws.ownerUserId),
      ws.role
    );
    res.json({
      ...snapshot,
      workspace: {
        schoolId: ws.schoolId,
        schoolName: ws.schoolName,
        ownerEmail: ws.ownerEmail,
        role: ws.role,
        syncRevision: ws.syncRevision,
      },
    });
  } catch (error) {
    console.error('Failed to fetch workspace snapshot:', error);
    res.status(500).json({ error: 'Unable to load records.' });
  }
});

syncRouter.get('/revision', requireAuth, async (req: AuthRequest, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!req.user?.uid) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const ws = await resolveWorkspaceForUser(req.user.uid, req.user.email || '');
    res.json({
      schoolId: ws.schoolId,
      role: ws.role,
      syncRevision: ws.syncRevision,
    });
  } catch (error) {
    console.error('Failed to read workspace revision:', error);
    res.status(500).json({ error: 'Unable to check workspace revision.' });
  }
});

syncRouter.put('/', requireAuth, handleSyncWrite);
syncRouter.patch('/', requireAuth, handleSyncWrite);
