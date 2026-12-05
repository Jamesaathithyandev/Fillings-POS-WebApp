import { Router } from 'express';
import { requireOwner } from '../../auth/routes';
import { getPostgresPool } from '../../database';
import { getGrowthWorkspace, upsertGrowthCampaign } from './service';

export function createGrowthRouter(): Router {
  const router = Router();
  router.use(requireOwner);

  router.get('/', async (req, res) => {
    const month = typeof req.query.month === 'string' ? req.query.month : undefined;
    const payload = await getGrowthWorkspace(getPostgresPool(), month);
    res.json(payload);
  });

  router.post('/', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const id = await upsertGrowthCampaign(pool, req.body ?? {});
      res.json({ ok: true, id });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid campaign.' });
    }
  });

  return router;
}
