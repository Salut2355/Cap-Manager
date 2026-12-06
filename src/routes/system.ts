import { Router } from 'express';

export const systemRouter = Router();

systemRouter.get('/time', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const current = new Date();
  res.json({
    epochMs: current.getTime(),
    nowIso: current.toISOString(),
    timeZone: 'Africa/Abidjan',
    locale: 'fr-CI',
  });
});
