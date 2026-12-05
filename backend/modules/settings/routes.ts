import { Router } from 'express';
import { requireOwner } from '../../auth/routes';
import { checkDatabaseHealth, getPostgresPool, getStorageUsage } from '../../database';
import { getDeliveryWorkspace, updatePlatformSetting } from '../delivery/service';
import { getLoyaltySettings, updateLoyaltySettings } from '../loyalty/service';
import { getReceiptSettings, updateReceiptSettings } from '../receipt/service';

export function createSettingsRouter(): Router {
  const router = Router();
  router.use(requireOwner);

  router.get('/', async (_req, res) => {
    const pool = getPostgresPool();
    const health = await checkDatabaseHealth(pool);
    const [loyalty, delivery, receiptState, storage] = await Promise.all([
      getLoyaltySettings(pool),
      getDeliveryWorkspace(pool),
      getReceiptSettings(pool),
      health.connected && pool ? getStorageUsage(pool) : Promise.resolve(null),
    ]);

    res.json({
      databaseStatus: health.connected ? 'connected' : 'unavailable',
      timezone: 'Asia/Kolkata',
      loyalty,
      deliveryPlatforms: delivery.platforms,
      receipt: receiptState.settings,
      receiptMigrationApplied: receiptState.migrationApplied,
      storage,
    });
  });

  router.post('/receipt', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const updated = await updateReceiptSettings(pool, req.body ?? {});
      res.json({ ok: true, receipt: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid receipt settings.' });
    }
  });

  router.post('/loyalty', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const updated = await updateLoyaltySettings(pool, req.body ?? {});
      res.json({ ok: true, loyalty: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid loyalty settings.' });
    }
  });

  router.post('/delivery-platform', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      await updatePlatformSetting(pool, req.body ?? {});
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid platform setting.' });
    }
  });

  return router;
}
