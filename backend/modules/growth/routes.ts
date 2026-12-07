import { Router } from 'express';
import { requireOwner } from '../../auth/routes';
import { getPostgresPool } from '../../database';
import { getQrGrowthAnalytics } from './qrAnalytics';
import {
  createAdCampaign,
  deleteAdCampaign,
  getGrowthWorkspace,
  updateAdRoiSettings,
} from './service';

export function createGrowthRouter(): Router {
  const router = Router();
  router.use(requireOwner);

  router.get('/', async (_req, res) => {
    const payload = await getGrowthWorkspace(getPostgresPool());
    res.json(payload);
  });

  router.get('/qr', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const preset = typeof req.query.preset === 'string' ? req.query.preset : undefined;
    const fromDate = typeof req.query.from === 'string' ? req.query.from : undefined;
    const toDate = typeof req.query.to === 'string' ? req.query.to : undefined;
    const payload = await getQrGrowthAnalytics(getPostgresPool(), {
      preset,
      fromDate,
      toDate,
    });
    res.json(payload);
  });

  router.post('/', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const id = await createAdCampaign(pool, req.body ?? {});
      res.json({ ok: true, id });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid campaign.' });
    }
  });

  router.delete('/:id', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      await deleteAdCampaign(pool, req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not delete campaign.' });
    }
  });

  router.put('/settings', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const settings = await updateAdRoiSettings(pool, req.body ?? {});
      res.json({ ok: true, settings });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid settings.' });
    }
  });

  return router;
}
