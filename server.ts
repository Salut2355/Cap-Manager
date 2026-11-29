import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getOrCreateUser } from './src/db/users.ts';
import {
  getUserSnapshot,
  replaceUserSnapshot,
  type AppSyncPayload,
} from './src/db/sync.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = Number(process.env.PORT) || 3000;
const host = '0.0.0.0';
const rootDir = __dirname;

const allowedRootFiles = new Set([
  '/index.html',
  '/manifest.json',
  '/service-worker.js',
  '/favicon.ico',
  '/favicon.svg',
]);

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

function isValidSyncPayload(body: unknown): body is AppSyncPayload {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
  const candidate = body as Record<string, unknown>;
  if (!Array.isArray(candidate.students) || !Array.isArray(candidate.attendance)) {
    return false;
  }
  if (
    candidate.settings !== undefined &&
    candidate.settings !== null &&
    (typeof candidate.settings !== 'object' || Array.isArray(candidate.settings))
  ) {
    return false;
  }
  const ops = candidate.operations;
  if (!ops || typeof ops !== 'object' || Array.isArray(ops)) return false;
  const opsObj = ops as Record<string, unknown>;
  return operationArrays.every((key) => Array.isArray(opsObj[key]));
}

app.disable('x-powered-by');
app.use(express.json({ limit: '10mb' }));

app.get('/api/sync', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (!req.user?.uid) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const dbUser = await getOrCreateUser(req.user.uid, req.user.email || '');
    const snapshot = await getUserSnapshot(dbUser.id);
    res.json(snapshot);
  } catch (error) {
    console.error('Failed to fetch user snapshot:', error);
    res.status(500).json({ error: 'Unable to load records.' });
  }
});

app.put('/api/sync', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (!req.user?.uid) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (!isValidSyncPayload(req.body)) {
      res.status(400).json({ error: 'Invalid sync payload structure.' });
      return;
    }
    const dbUser = await getOrCreateUser(req.user.uid, req.user.email || '');
    await replaceUserSnapshot(dbUser.id, req.body);
    res.json({ ok: true });
  } catch (error) {
    console.error('Failed to persist user snapshot:', error);
    res.status(500).json({ error: 'Unable to save records.' });
  }
});

app.get('/api/time', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const current = new Date();
  res.json({
    epochMs: current.getTime(),
    nowIso: current.toISOString(),
    timeZone: 'Africa/Abidjan',
    locale: 'fr-CI',
  });
});

app.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

app.get('/', (_req, res) => {
  res.sendFile(path.join(rootDir, 'index.html'));
});

app.use('/css', express.static(path.join(rootDir, 'css')));
app.use('/js', express.static(path.join(rootDir, 'js')));
app.use('/assets', express.static(path.join(rootDir, 'assets')));
app.use('/dist', express.static(path.join(rootDir, 'dist')));

app.get(
  ['/index.html', '/manifest.json', '/service-worker.js', '/favicon.ico', '/favicon.svg'],
  (req, res) => {
    if (!allowedRootFiles.has(req.path)) {
      res.status(404).send('Not found');
      return;
    }
    res.sendFile(path.join(rootDir, req.path.slice(1)));
  }
);

app.use((_req, res) => {
  res.status(404).send('Not found');
});

app.listen(port, host, () => {
  console.log(`CAP SAVOIR MANAGER listening on http://${host}:${port}`);
});
