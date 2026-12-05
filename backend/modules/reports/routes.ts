import { Router } from 'express';
import { requireOwner } from '../../auth/routes';
import { getPostgresPool } from '../../database';
import type { ChannelFilter } from '../dashboard/types';
import { buildReportsCsv, getReportsData } from './service';

export function createReportsRouter(): Router {
  const router = Router();
  router.use(requireOwner);

  router.get('/', async (req, res) => {
    const fromDate = typeof req.query.from === 'string' ? req.query.from : undefined;
    const toDate = typeof req.query.to === 'string' ? req.query.to : undefined;
    const channel = (typeof req.query.channel === 'string' ? req.query.channel : 'all') as ChannelFilter;
    const payload = await getReportsData(getPostgresPool(), { fromDate, toDate, channel });
    res.json(payload);
  });

  router.get('/export.csv', async (req, res) => {
    const fromDate = typeof req.query.from === 'string' ? req.query.from : undefined;
    const toDate = typeof req.query.to === 'string' ? req.query.to : undefined;
    const channel = (typeof req.query.channel === 'string' ? req.query.channel : 'all') as ChannelFilter;
    const payload = await getReportsData(getPostgresPool(), { fromDate, toDate, channel });
    const csv = buildReportsCsv(payload);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="fillings-report-${payload.fromDate}-to-${payload.toDate}.csv"`);
    res.send(csv);
  });

  return router;
}
