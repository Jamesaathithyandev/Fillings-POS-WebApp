import express, { Router } from 'express';
import { requireOwner } from '../../auth/routes';
import { getPostgresPool } from '../../database';
import { buildPublicQrCatalog } from './qrCatalog';
import {
  deleteFestiveEvent,
  duplicateMenuCombo,
  getMenuData,
  parseIstDateTimeInput,
  regenerateDailyPicks,
  reorderCategories,
  reorderOffers,
  setComboState,
  setDailyPickState,
  setFestivePaused,
  setItemArchived,
  setItemAvailability,
  setOfferState,
  updateDailyPickManual,
  upsertAddon,
  upsertCategory,
  upsertDailyRule,
  upsertFestiveEvent,
  upsertMenuItem,
  upsertOffer,
} from './service';
import {
  downloadMenuPhoto,
  MAX_PHOTO_BYTES,
  removeItemPhoto,
  removeOfferPhoto,
  uploadItemPhoto,
  uploadOfferPhoto,
} from './storage';
import type { AvailabilityMode } from './types';

export function createMenuRouter(): Router {
  const router = Router();
  router.use(requireOwner);

  router.get('/', async (_req, res) => {
    const pool = getPostgresPool();
    const payload = await getMenuData(pool);
    res.json(payload);
  });

  router.get('/preview', async (req, res) => {
    const pool = getPostgresPool();
    const asOfRaw = typeof req.query.asOf === 'string' ? req.query.asOf : null;
    const asOfDate = asOfRaw ? parseIstDateTimeInput(asOfRaw) : new Date();
    const menu = await getMenuData(pool, asOfDate);
    res.json(buildPublicQrCatalog(menu, asOfDate, { previewAsOfIst: asOfRaw }));
  });

  router.post('/categories', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const id = await upsertCategory(pool, req.body ?? {});
      res.json({ ok: true, id });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid category.' });
    }
  });

  router.post('/categories/reorder', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      await reorderCategories(pool, req.body?.orderedIds ?? []);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not reorder categories.' });
    }
  });

  router.post('/addons', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const id = await upsertAddon(pool, req.body ?? {});
      res.json({ ok: true, id });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid add-on.' });
    }
  });

  router.post('/items', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const id = await upsertMenuItem(pool, req.body ?? {});
      res.json({ ok: true, id });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid menu item.' });
    }
  });

  router.post('/items/:id/duplicate', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const id = await duplicateMenuCombo(pool, req.params.id);
      res.json({ ok: true, id });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not duplicate combo.' });
    }
  });

  router.post('/items/:id/combo-state', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      await setComboState(pool, req.params.id, {
        isPaused: req.body?.isPaused,
        isPinned: req.body?.isPinned,
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update combo state.' });
    }
  });

  router.post('/items/:id/availability', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const mode = req.body?.availabilityMode as AvailabilityMode;
      const until = typeof req.body?.soldOutUntil === 'string' ? req.body.soldOutUntil : null;
      await setItemAvailability(pool, req.params.id, mode, until);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update availability.' });
    }
  });

  router.post('/items/:id/archive', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      await setItemArchived(pool, req.params.id, Boolean(req.body?.archived));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update archive state.' });
    }
  });

  async function handleDeletePhoto(
    removeFn: typeof removeItemPhoto,
    id: string,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const pool = getPostgresPool();
    if (!pool) return { status: 503, body: { error: 'Database unavailable.' } };
    try {
      await removeFn(pool, id);
      return { status: 200, body: { ok: true } };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Photo removal failed.';
      return { status: msg.includes('not found') ? 404 : 400, body: { error: msg } };
    }
  }

  router.post(
    '/items/:id/photo',
    express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: MAX_PHOTO_BYTES }),
    async (req, res) => {
      const pool = getPostgresPool();
      if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
      const mimeType = req.headers['content-type']?.split(';')[0].trim() || '';
      const bodyBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      try {
        const result = await uploadItemPhoto(pool, req.params.id, mimeType, bodyBuffer);
        res.json({ ok: true, ...result });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Photo upload failed.';
        res.status(400).json({ error: msg });
      }
    },
  );

  router.delete('/items/:id/photo', async (req, res) => {
    const result = await handleDeletePhoto(removeItemPhoto, req.params.id);
    res.status(result.status).json(result.body);
  });

  router.post('/offers', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const id = await upsertOffer(pool, req.body ?? {});
      res.json({ ok: true, id });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid offer.' });
    }
  });

  router.post('/offers/reorder', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      await reorderOffers(pool, req.body?.orderedIds ?? []);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not reorder offers.' });
    }
  });

  router.post('/offers/:id/state', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      await setOfferState(pool, req.params.id, {
        isPinned: req.body?.isPinned,
        isPaused: req.body?.isPaused,
        isArchived: req.body?.isArchived,
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update offer state.' });
    }
  });

  router.post(
    '/offers/:id/photo',
    express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: MAX_PHOTO_BYTES }),
    async (req, res) => {
      const pool = getPostgresPool();
      if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
      const mimeType = req.headers['content-type']?.split(';')[0].trim() || '';
      const bodyBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      try {
        const result = await uploadOfferPhoto(pool, req.params.id, mimeType, bodyBuffer);
        res.json({ ok: true, ...result });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Offer photo upload failed.' });
      }
    },
  );

  router.delete('/offers/:id/photo', async (req, res) => {
    const result = await handleDeletePhoto(removeOfferPhoto, req.params.id);
    res.status(result.status).json(result.body);
  });

  // Stage 3: Daily Rules & Picks + Festive Calendar routes
  router.post('/daily-rules', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const id = await upsertDailyRule(pool, req.body ?? {});
      res.json({ ok: true, id });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid pairing rule.' });
    }
  });

  router.post('/daily-picks', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      await updateDailyPickManual(pool, req.body ?? {});
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update daily pick.' });
    }
  });

  router.post('/daily-picks/:id/state', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      await setDailyPickState(pool, req.params.id, {
        status: req.body?.status,
        isPinned: req.body?.isPinned,
        featuredInOffers: req.body?.featuredInOffers,
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update pick state.' });
    }
  });

  router.post('/daily-picks/regenerate', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      await regenerateDailyPicks(pool, String(req.body?.businessDate ?? ''));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not regenerate picks.' });
    }
  });

  router.post('/festivals', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const id = await upsertFestiveEvent(pool, req.body ?? {});
      res.json({ ok: true, id });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid festive event.' });
    }
  });

  router.post('/festivals/:id/state', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      await setFestivePaused(pool, req.params.id, Boolean(req.body?.isPaused));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update festive event.' });
    }
  });

  router.delete('/festivals/:id', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      await deleteFestiveEvent(pool, req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not delete festive event.' });
    }
  });

  router.get('/photos/:storageId', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    const file = await downloadMenuPhoto(pool, req.params.storageId, false);
    if (!file) return res.status(404).json({ error: 'Photo not found.' });
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(file.buffer);
  });

  return router;
}
