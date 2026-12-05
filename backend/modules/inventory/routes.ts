import { Router } from 'express';
import { requireOwner } from '../../auth/routes';
import { getPostgresPool } from '../../database';
import {
  getInventoryWorkspace,
  recordStockMovement,
  saveMenuItemRecipe,
  upsertIngredient,
} from './service';

export function createInventoryRouter(): Router {
  const router = Router();
  router.use(requireOwner);

  router.get('/', async (_req, res) => {
    const payload = await getInventoryWorkspace(getPostgresPool());
    res.json(payload);
  });

  router.post('/ingredients', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const id = await upsertIngredient(pool, req.body ?? {});
      res.json({ ok: true, id });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid ingredient.' });
    }
  });

  router.post('/movements', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      await recordStockMovement(pool, req.body ?? {});
      res.status(201).json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid stock movement.' });
    }
  });

  router.post('/recipes', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      await saveMenuItemRecipe(pool, req.body?.menuItemId, req.body?.lines ?? []);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid recipe.' });
    }
  });

  return router;
}
