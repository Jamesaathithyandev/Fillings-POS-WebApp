import { importExpenses } from './import';
import { Router } from 'express';
import { requireOwner } from '../../auth/routes';
import { getPostgresPool } from '../../database';
import { correctExpense, createExpense, getExpensesWorkspace } from './service';

export function createExpensesRouter(): Router {
  const router = Router();
  router.use(requireOwner);

  router.get('/', async (req, res) => {
    const month = typeof req.query.month === 'string' ? req.query.month : undefined;
    const payload = await getExpensesWorkspace(getPostgresPool(), month);
    res.json(payload);
  });

  router.post('/import', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      res.status(201).json(await importExpenses(pool, req.body ?? {}));
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Import failed.';
      res.status(message.includes('already has') ? 409 : 400).json({ error: message });
    }
  });

  router.post('/', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const id = await createExpense(pool, req.body ?? {});
      res.status(201).json({ ok: true, id });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid expense.' });
    }
  });

  router.post('/:id/correct', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const id = await correctExpense(pool, req.params.id, req.body ?? {});
      res.json({ ok: true, id });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not correct expense.' });
    }
  });

  return router;
}
