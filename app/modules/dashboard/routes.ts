import { Router } from 'express';
import { requireOwner } from '../../auth/routes.js';
import { getPostgresPool } from '../../database.js';
import { getDashboardData } from './service.js';
import type { ChannelFilter, DataMode } from './types.js';

export function createDashboardRouter(): Router {
  const router = Router();

  router.get('/', requireOwner, async (request, response) => {
    const modeParam = typeof request.query.mode === 'string' ? request.query.mode : 'live';
    const dateParam = typeof request.query.date === 'string' ? request.query.date : undefined;
    const channelParam = typeof request.query.channel === 'string' ? request.query.channel : 'all';

    const mode: DataMode = modeParam === 'preview' ? 'preview' : 'live';
    const channel: ChannelFilter =
      channelParam === 'walk_in' || channelParam === 'swiggy' || channelParam === 'zomato'
        ? channelParam
        : 'all';

    const pool = getPostgresPool();
    const payload = await getDashboardData(pool, {
      mode,
      businessDate: dateParam,
      channel,
    });

    response.json(payload);
  });

  return router;
}
