import { Router } from 'express';
import { requireOwner } from '../../auth/routes';
import { getPostgresPool } from '../../database';
import { isDemoModeEnabled } from '../demo/service';
import {
  acceptQrOrderAlert,
  applyHeldOrderCustomerDiscount,
  listPendingQrOrderAlerts,
  updateHeldOrderKitchenAndPrint,
} from './qrOrderService';
import {
  createPaidBill,
  deleteHeldOrder,
  getSalesWorkspace,
  refundPaidBill,
  resumeHeldOrder,
  SalesError,
  saveHeldOrder,
  searchBillHistory,
  setWalkInDayStatus,
} from './service';
import type { WalkInDayStatus } from './types';

export function createSalesRouter(): Router {
  const router = Router();
  router.use(requireOwner);

  router.get('/packaging', async (_req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.json({ deviceOnly: true });
    try {
      const { rows } = await pool.query('SELECT takeaway_options FROM receipt_settings WHERE id=1');
      res.json({ options: rows[0]?.takeaway_options });
    } catch (error) {
      if (['42703', '42P01'].includes((error as { code: string }).code))
        return res.json({ deviceOnly: true });
      res.status(503).json({ error: 'Cannot load packaging options.' });
    }
  });

  router.post('/packaging', async (req, res) => {
    const options = req.body?.options;
    if (
      !Array.isArray(options) ||
      options.length > 50 ||
      options.some(
        (o) =>
          !o ||
          typeof o.label !== 'string' ||
          !o.label.trim() ||
          o.label.length > 40 ||
          !Number.isSafeInteger(o.paise) ||
          o.paise < 1 ||
          o.paise > 10000000,
      ) ||
      new Set(options.map((o) => o.paise)).size !== options.length
    )
      return res.status(400).json({ error: 'Use named options with distinct positive charges.' });
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    await pool.query(
      `INSERT INTO receipt_settings (id,takeaway_options) VALUES (1,$1::jsonb)
      ON CONFLICT(id) DO UPDATE SET takeaway_options=EXCLUDED.takeaway_options`,
      [JSON.stringify(options.map((o) => ({ label: o.label.trim(), paise: o.paise })))],
    );
    res.json({ ok: true });
  });

  router.get('/', async (req, res) => {
    const dateParam = typeof req.query.date === 'string' ? req.query.date : undefined;
    const payload = await getSalesWorkspace(getPostgresPool(), dateParam);
    res.json(payload);
  });

  router.get('/qr-alerts', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const pool = getPostgresPool();
    const demoMode = isDemoModeEnabled();
    if (!pool) return res.json({ alerts: [], receiptSettings: null, demoMode });
    try {
      const payload = await listPendingQrOrderAlerts(pool);
      return res.json({ ...payload, demoMode });
    } catch {
      return res.status(500).json({ error: 'Could not check QR order alerts.' });
    }
  });

  router.get('/history', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const date = typeof req.query.date === 'string' ? req.query.date : undefined;
    const bills = await searchBillHistory(pool, {
      query: q,
      businessDate: date,
      allDates: req.query.scope === 'all',
    });
    res.json({ bills });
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
          existingCustomer: err.existingCustomer,
        });
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Checkout failed.' });
    }
  });

  router.post('/held', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const heldOrder = await saveHeldOrder(pool, req.body ?? {});
      res.json({ ok: true, heldOrder });
    } catch (err) {
      if (err instanceof SalesError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Could not hold order.' });
    }
  });

  router.post('/held/:id/resume', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const result = await resumeHeldOrder(pool, req.params.id);
      res.json(result);
    } catch (err) {
      if (err instanceof SalesError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Could not resume held order.' });
    }
  });

  router.delete('/held/:id', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    const version = req.query.version;
    if (typeof version !== 'string' || !Number.isFinite(Date.parse(version)))
      return res.status(400).json({ error: 'Reload Orders before deleting.' });
    if (!(await deleteHeldOrder(pool, req.params.id, version)))
      return res.status(409).json({ error: 'Order changed or is no longer active. Refresh Orders.' });
    res.json({ ok: true });
  });

  router.post('/held/:id/accept-alert', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const result = await acceptQrOrderAlert(
        pool,
        req.params.id,
        typeof req.body?.alertEventId === 'string' ? req.body.alertEventId : undefined,
      );
      res.json(result);
    } catch (err) {
      if (err instanceof SalesError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Could not accept order alert.' });
    }
  });

  router.post('/held/:id/discount', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    const heldVersion = typeof req.body?.heldVersion === 'string' ? req.body.heldVersion : '';
    if (!heldVersion) return res.status(400).json({ error: 'Missing order version.' });
    try {
      const result = await applyHeldOrderCustomerDiscount(pool, {
        heldOrderId: req.params.id,
        heldVersion,
        ruleId: typeof req.body?.ruleId === 'string' && req.body.ruleId.trim() ? req.body.ruleId.trim() : null,
        approvedReason: typeof req.body?.approvedReason === 'string' ? req.body.approvedReason : '',
        approvedBy: (req as { ownerEmail?: string }).ownerEmail || 'Owner',
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      if (err instanceof SalesError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Discount approval failed.' });
    }
  });

  router.post('/held/:id/kitchen', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    const heldVersion = typeof req.body?.heldVersion === 'string' ? req.body.heldVersion : '';
    if (!heldVersion) return res.status(400).json({ error: 'Missing order version.' });
    try {
      const result = await updateHeldOrderKitchenAndPrint(pool, {
        heldOrderId: req.params.id,
        heldVersion,
        kitchenStatus: req.body?.kitchenStatus,
        cancelReason: req.body?.cancelReason,
        printedLines: req.body?.printedLines,
        markPrintFailed: Boolean(req.body?.markPrintFailed),
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      if (err instanceof SalesError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Could not update kitchen status.' });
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
