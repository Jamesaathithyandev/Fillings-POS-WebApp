import { Router } from 'express';
import { requireOwner } from '../../auth/routes';
import { getPostgresPool } from '../../database';
import {
  createPaidBill,
  getSalesWorkspace,
  refundPaidBill,
  SalesError,
  setWalkInDayStatus,
} from './service';
import type { WalkInDayStatus } from './types';

export function createSalesRouter(): Router {
  const router = Router();
  router.use(requireOwner);

  router.get('/', async (req, res) => {
    const dateParam = typeof req.query.date === 'string' ? req.query.date : undefined;
    const pool = getPostgresPool();
    const payload = await getSalesWorkspace(pool, dateParam);
    res.json(payload);
  });

  router.post('/bills', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const result = await createPaidBill(pool, req.body ?? {});
      res.status(result.idempotentReplay ? 200 : 201).json(result);
    } catch (err) {
      if (err instanceof SalesError) {
        return res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
          changes: err.changes,
        });
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Checkout failed.' });
    }
  });

  router.post('/bills/:id/refund', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const bill = await refundPaidBill(pool, req.params.id, req.body ?? {});
      res.json({ ok: true, bill });
    } catch (err) {
      if (err instanceof SalesError) {
        return res.status(err.statusCode).json({ error: err.message, code: err.code });
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Refund failed.' });
    }
  });

  router.post('/day-status', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    const businessDate = typeof req.body?.businessDate === 'string' ? req.body.businessDate : '';
    const status = req.body?.status as WalkInDayStatus;
    if (!businessDate) return res.status(400).json({ error: 'businessDate is required.' });
    try {
      await setWalkInDayStatus(pool, businessDate, status);
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof SalesError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Could not update day status.' });
    }
  });

  return router;
}
