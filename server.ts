import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditRouter } from './src/routes/audit.ts';
import { syncRouter } from './src/routes/sync.ts';
import { systemRouter } from './src/routes/system.ts';
import { teamRouter } from './src/routes/team.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const port = Number(process.env.PORT) || 3000;
const host = '0.0.0.0';
const rootDir = __dirname;
const isProduction = process.env.NODE_ENV === 'production';

const allowedRootFiles = new Set([
  '/manifest.json',
  '/service-worker.js',
  '/favicon.ico',
  '/favicon.svg',
]);

async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10mb' }));

  app.use('/api/sync', syncRouter);
  app.use('/api/team', teamRouter);
  app.use('/api/audit', auditRouter);
  app.use('/api', systemRouter);

  app.use('/assets', express.static(path.join(rootDir, 'assets')));
  app.get(
    ['/manifest.json', '/service-worker.js', '/favicon.ico', '/favicon.svg'],
    (req, res) => {
      if (!allowedRootFiles.has(req.path)) {
        res.status(404).send('Not found');
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(path.join(rootDir, req.path.slice(1)));
    }
  );

  if (isProduction) {
    const clientDistDir = path.join(rootDir, 'dist', 'client');
    app.use('/assets', express.static(path.join(clientDistDir, 'assets')));
    app.use(express.static(clientDistDir, { index: false }));
    app.get('/{*path}', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexFile = path.join(clientDistDir, 'index.html');
      if (!fs.existsSync(indexFile)) {
        res.status(500).send('Client build missing.');
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(indexFile);
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      root: rootDir,
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.use('/api/{*path}', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  app.use((_req, res) => {
    res.status(404).send('Not found');
  });

  return app;
}

const app = await createApp();

app.listen(port, host, () => {
  console.log(`CAP SAVOIR MANAGER listening on http://${host}:${port} (${isProduction ? 'production' : 'development'})`);
});
