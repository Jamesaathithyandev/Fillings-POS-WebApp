import { Router } from 'express';
import { requireOwner } from '../../auth/routes';
import { getPostgresPool } from '../../database';
import {
  DeliveryError,
  getDeliveryWorkspace,
  updatePlatformSetting,
  upsertDeliveryDailyEntry,
} from './service';

export function createDeliveryRouter(): Router {
  const router = Router();
  router.use(requireOwner);

  router.get('/', async (req, res) => {
    const monthParam = typeof req.query.month === 'string' ? req.query.month : undefined;
    const pool = getPostgresPool();
    const payload = await getDeliveryWorkspace(pool, monthParam);
    res.json(payload);
  });

  router.post('/entries', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const record = await upsertDeliveryDailyEntry(pool, req.body ?? {});
      res.json({ ok: true, record });
    } catch (err) {
      if (err instanceof DeliveryError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Could not save delivery entry.' });
    }
  });

  router.post('/platforms', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      await updatePlatformSetting(pool, req.body ?? {});
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof DeliveryError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Could not update platform setting.' });
    }
  });

  return router;
}
