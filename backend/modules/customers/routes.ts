import { Router } from 'express';
import { requireOwner } from '../../auth/routes';
import { getPostgresPool } from '../../database';
import {
  createCustomer,
  CustomerError,
  getCustomerDirectory,
  getCustomerHistory,
  lookupCustomers,
} from './service';

export function createCustomersRouter(): Router {
  const router = Router();
  router.use(requireOwner);

  router.get('/', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const pool = getPostgresPool();
    const payload = await getCustomerDirectory(pool, q);
    res.json(payload);
  });

  router.get('/lookup', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    const matches = await lookupCustomers(pool, q);
    res.json({ customers: matches });
  });

  router.post('/', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const customer = await createCustomer(pool, req.body ?? {});
      res.status(201).json({ ok: true, customer });
    } catch (err) {
      if (err instanceof CustomerError) {
        return res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
          existingCustomer: err.existingCustomer,
        });
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Could not save customer.' });
    }
  });

  router.get('/:id/history', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    const history = await getCustomerHistory(pool, req.params.id);
    if (!history) return res.status(404).json({ error: 'Customer not found.' });
    res.json(history);
  });

  return router;
}
