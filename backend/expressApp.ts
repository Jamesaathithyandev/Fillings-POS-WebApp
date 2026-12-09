import express, { type Express } from 'express';
import { createAuthRouter } from './auth/routes';
import { getSyncedPostgresPool } from './database';
import { isDemoModeEnabled } from './modules/demo/service';
import { createDashboardRouter } from './modules/dashboard/routes';
import { createMenuRouter } from './modules/menu/routes';
import { createPublicMenuRouter } from './modules/menu/publicRoutes';
import { createSalesRouter } from './modules/sales/routes';
import { createPublicOrdersRouter } from './modules/sales/publicOrdersRoutes';
import { createDeliveryRouter } from './modules/delivery/routes';
import { createCustomersRouter } from './modules/customers/routes';
import { createExpensesRouter } from './modules/expenses/routes';
import { createGrowthRouter } from './modules/growth/routes';
import { createInventoryRouter } from './modules/inventory/routes';
import { createReportsRouter } from './modules/reports/routes';
import { createSettingsRouter } from './modules/settings/routes';

export function createApiApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use('/api/delivery/zomato/import', express.json({ limit: '6mb' }));
  app.use('/api/expenses/import', express.json({ limit: '4mb' }));
  app.use('/api/growth', express.json({ limit: '512kb' }));
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'fillings-web-pos', demoMode: isDemoModeEnabled() });
  });

  app.use('/api', async (_req, _res, next) => {
    await getSyncedPostgresPool();
    next();
  });

  app.use('/api/auth', createAuthRouter());
  app.use('/api/dashboard', createDashboardRouter());
  app.use('/api/menu', createMenuRouter());
  app.use('/api/public/menu', createPublicMenuRouter());
  app.use('/api/public/orders', createPublicOrdersRouter());
  app.use('/api/sales', createSalesRouter());
  app.use('/api/delivery', createDeliveryRouter());
  app.use('/api/customers', createCustomersRouter());
  app.use('/api/expenses', createExpensesRouter());
  app.use('/api/growth', createGrowthRouter());
  app.use('/api/inventory', createInventoryRouter());
  app.use('/api/reports', createReportsRouter());
  app.use('/api/settings', createSettingsRouter());

  // Prevent any unmatched /api/* route from falling through to Next.js pages
  app.all('/api/{*path}', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}
