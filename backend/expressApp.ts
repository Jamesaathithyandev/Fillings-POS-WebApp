import express, { type Express } from 'express';
import { createAuthRouter } from './auth/routes';
import { createDashboardRouter } from './modules/dashboard/routes';
import { createMenuRouter } from './modules/menu/routes';
import { createSalesRouter } from './modules/sales/routes';
import { createDeliveryRouter } from './modules/delivery/routes';
import { createCustomersRouter } from './modules/customers/routes';

export function createApiApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'fillings-web-pos' });
  });

  app.use('/api/auth', createAuthRouter());
  app.use('/api/dashboard', createDashboardRouter());
  app.use('/api/menu', createMenuRouter());
  app.use('/api/sales', createSalesRouter());
  app.use('/api/delivery', createDeliveryRouter());
  app.use('/api/customers', createCustomersRouter());

  // Prevent any unmatched /api/* route from falling through to Next.js pages
  app.all('/api/{*path}', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}
