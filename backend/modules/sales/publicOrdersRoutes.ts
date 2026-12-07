import { Router } from 'express';
import { getPostgresPool } from '../../database';
import {
  buildUpdatedGuestCookieHeader,
  parseAuthorizedGuestOrders,
} from './guestSession';
import {
  appendGuestOrderItems,
  loadAuthorizedGuestOrder,
  loadAuthorizedGuestOrders,
  submitGuestQrOrder,
  validatePublicGuestPromoCode,
} from './qrOrderService';
import { SalesError } from './service';

export function createPublicOrdersRouter(): Router {
  const router = Router();

  // Retrieve the caller's own active/closed QR order via signed httpOnly cookie only.
  // A table code or order number alone grants ZERO access.
  router.get('/active', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const pool = getPostgresPool();
    if (!pool) return res.json({ order: null, orders: [] });

    const entries = parseAuthorizedGuestOrders(req.headers.cookie);
    if (entries.length === 0) return res.json({ order: null, orders: [] });

    const preferredId = typeof req.query.orderId === 'string' ? req.query.orderId : undefined;
    try {
      const payload = await loadAuthorizedGuestOrders(pool, entries, preferredId);
      return res.json(payload);
    } catch {
      return res.json({ order: null, orders: [] });
    }
  });

  // Validate a promo code against the guest's current basket before submit
  router.post('/promo/validate', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Counter connection unavailable.' });

    try {
      const result = await validatePublicGuestPromoCode(pool, req.body ?? {});
      return res.json({ ok: true, promo: result });
    } catch (err) {
      if (err instanceof SalesError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      return res.status(400).json({ error: 'Could not validate promo code.' });
    }
  });

  // Private fetch for a specific order: rejected unless signed httpOnly cookie owns it
  router.get('/:id', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });

    const entries = parseAuthorizedGuestOrders(req.headers.cookie);
    const owns = entries.some((e) => e.orderId === req.params.id);
    if (!owns) {
      return res.status(403).json({ error: 'Order access requires the originating guest session.' });
    }

    const order = await loadAuthorizedGuestOrder(pool, entries, req.params.id);
    if (!order) {
      return res.status(403).json({ error: 'Order unavailable for this session.' });
    }
    return res.json({ order });
  });

  // Submit initial QR order directly to Counter (sales_held_orders)
  router.post('/', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Counter connection unavailable.' });

    const existingEntries = parseAuthorizedGuestOrders(req.headers.cookie);
    try {
      const result = await submitGuestQrOrder(pool, req.body ?? {}, existingEntries);
      if (result.guestToken) {
        res.setHeader(
          'Set-Cookie',
          buildUpdatedGuestCookieHeader(existingEntries, {
            orderId: result.order.orderId,
            token: result.guestToken,
          }),
        );
      }
      return res.status(result.idempotentReplay ? 200 : 201).json({
        ok: true,
        order: result.order,
        idempotentReplay: result.idempotentReplay,
      });
    } catch (err) {
      if (err instanceof SalesError) {
        return res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
          changes: err.changes,
        });
      }
      return res.status(500).json({ error: 'Could not send order to counter.' });
    }
  });

  // Add more items onto the guest's existing unpaid QR bill
  router.post('/:id/items', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Counter connection unavailable.' });

    const entries = parseAuthorizedGuestOrders(req.headers.cookie);
    const entry = entries.find((e) => e.orderId === req.params.id);
    if (!entry) {
      return res.status(403).json({ error: 'Order access requires the originating guest session.' });
    }

    try {
      const result = await appendGuestOrderItems(pool, {
        orderId: req.params.id,
        guestToken: entry.token,
        additionIdempotencyKey:
          typeof req.body?.additionIdempotencyKey === 'string'
            ? req.body.additionIdempotencyKey
            : '',
        guestName: typeof req.body?.guestName === 'string' ? req.body.guestName : null,
        items: Array.isArray(req.body?.items) ? req.body.items : [],
      });
      return res.json({
        ok: true,
        order: result.order,
        discountNotice: result.discountNotice,
      });
    } catch (err) {
      if (err instanceof SalesError) {
        return res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
          changes: err.changes,
        });
      }
      return res.status(500).json({ error: 'Could not add items to active order.' });
    }
  });

  return router;
}
