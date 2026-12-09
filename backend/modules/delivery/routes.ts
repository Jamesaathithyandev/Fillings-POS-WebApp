import { Router } from 'express';
import { requireOwner } from '../../auth/routes';
import { getPostgresPool } from '../../database';
import {
  DeliveryError,
  getDeliveryWorkspace,
  updatePlatformSetting,
  upsertDeliveryDailyEntry,
} from './service';
import { getZomatoWorkspace, importZomatoOrders } from './zomatoImport';

export function createDeliveryRouter(): Router {
  const router = Router();
  router.use(requireOwner);

  router.get('/', async (req, res) => {
    const monthParam = typeof req.query.month === 'string' ? req.query.month : undefined;
    const pool = getPostgresPool();
    const payload = await getDeliveryWorkspace(pool, monthParam);
    res.json(payload);
  });

  router.get('/zomato', async (req, res) => {
    const monthParam = typeof req.query.month === 'string' ? req.query.month : undefined;
    const pool = getPostgresPool();
    const payload = await getZomatoWorkspace(pool, monthParam);
    res.json(payload);
  });

  router.post('/zomato/import', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const result = await importZomatoOrders(pool, req.body ?? {});
      res.status(201).json({ ok: true, ...result });
    } catch (err) {
      if (err instanceof DeliveryError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not import Zomato orders.',
      });
    }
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
