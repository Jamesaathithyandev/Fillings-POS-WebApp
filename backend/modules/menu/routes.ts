import express, { Router } from 'express';
import { requireOwner } from '../../auth/routes';
import { getPostgresPool } from '../../database';
import {
  getMenuData,
  setItemArchived,
  setItemAvailability,
  upsertAddon,
  upsertCategory,
  upsertMenuItem,
} from './service';
import { downloadMenuPhoto, MAX_PHOTO_BYTES, uploadItemPhoto } from './storage';
import type { AvailabilityMode } from './types';

export function createMenuRouter(): Router {
  const router = Router();
  router.use(requireOwner);

  router.get('/', async (_req, res) => {
    const pool = getPostgresPool();
    const payload = await getMenuData(pool);
    res.json(payload);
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
        const status = msg.includes('not configured') ? 503 : 400;
        res.status(status).json({ error: msg });
      }
    },
  );

  router.get('/photos/:storageId', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    const file = await downloadMenuPhoto(pool, req.params.storageId);
    if (!file) return res.status(404).json({ error: 'Photo not found.' });
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(file.buffer);
  });

  return router;
}
