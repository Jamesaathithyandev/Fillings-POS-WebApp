import { Router } from 'express';
import { requireOwner } from '../../auth/routes';
import { checkDatabaseHealth, getPostgresPool, getStorageUsage } from '../../database';
import { getDeliveryWorkspace, updatePlatformSetting } from '../delivery/service';
import { getLoyaltySettings, updateLoyaltySettings } from '../loyalty/service';
import { getQrCheckoutSettings, updateQrCheckoutSettings } from '../qrCheckout/service';
import {
  createQrCode,
  getQrOrderingSettings,
  listQrCodes,
  replaceQrCode,
  updateQrCodeDetails,
  updateQrOrderingSettings,
} from '../qrManagement/service';
import { getReceiptSettings, updateReceiptSettings } from '../receipt/service';
import {
  deleteQrDiscountRule,
  listQrDiscountRules,
  upsertQrDiscountRule,
} from '../sales/qrDiscountService';

export function createSettingsRouter(): Router {
  const router = Router();
  router.use(requireOwner);

  router.get('/', async (_req, res) => {
    const pool = getPostgresPool();
    const health = await checkDatabaseHealth(pool);
    const [
      loyalty,
      delivery,
      receiptState,
      qrCheckoutState,
      qrDiscountState,
      qrOrderingState,
      qrCodesState,
      storage,
      campaignsRes,
    ] = await Promise.all([
      getLoyaltySettings(pool),
      getDeliveryWorkspace(pool),
      getReceiptSettings(pool),
      getQrCheckoutSettings(pool),
      listQrDiscountRules(pool),
      getQrOrderingSettings(pool),
      listQrCodes(pool),
      health.connected && pool ? getStorageUsage(pool) : Promise.resolve(null),
      health.connected && pool
        ? pool
            .query<{ id: string; channel: string; start_date: string; end_date: string; notes: string }>(
              'SELECT id, channel, start_date::text AS start_date, end_date::text AS end_date, notes FROM ad_campaigns ORDER BY start_date DESC',
            )
            .catch(() => ({ rows: [] }))
        : Promise.resolve({ rows: [] }),
    ]);

    res.json({
      databaseStatus: health.connected ? 'connected' : 'unavailable',
      timezone: 'Asia/Kolkata',
      loyalty,
      deliveryPlatforms: delivery.platforms,
      receipt: receiptState.settings,
      receiptMigrationApplied: receiptState.migrationApplied,
      qrCheckout: qrCheckoutState.settings,
      qrCheckoutMigrationApplied: qrCheckoutState.migrationApplied,
      qrDiscounts: qrDiscountState.rules,
      qrDiscountsMigrationApplied: qrDiscountState.migrationApplied,
      qrOrdering: qrOrderingState.settings,
      qrOrderingMigrationApplied: qrOrderingState.migrationApplied,
      qrCodes: qrCodesState.codes,
      qrCodesMigrationApplied: qrCodesState.migrationApplied,
      growthCampaigns: campaignsRes.rows.map((r) => ({
        id: r.id,
        label: `${r.channel.toUpperCase()} (${r.start_date} → ${r.end_date}${r.notes ? ` · ${r.notes}` : ''})`,
      })),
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

  router.post('/qr-checkout', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const updated = await updateQrCheckoutSettings(pool, req.body ?? {});
      res.json({ ok: true, qrCheckout: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid QR checkout questions.' });
    }
  });

  router.post('/qr-discounts', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const rule = await upsertQrDiscountRule(pool, req.body ?? {});
      res.json({ ok: true, rule });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid QR discount rule.' });
    }
  });

  router.delete('/qr-discounts/:id', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      await deleteQrDiscountRule(pool, req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not delete rule.' });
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

  router.post('/qr-ordering', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const qrOrdering = await updateQrOrderingSettings(pool, req.body ?? {});
      res.json({ ok: true, qrOrdering });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid QR ordering settings.' });
    }
  });

  router.post('/qr-codes', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const qrCode = await createQrCode(pool, req.body ?? {});
      res.status(201).json({ ok: true, qrCode });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create QR code.' });
    }
  });

  router.patch('/qr-codes/:id', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const qrCode = await updateQrCodeDetails(pool, req.params.id, req.body ?? {});
      res.json({ ok: true, qrCode });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update QR code.' });
    }
  });

  router.post('/qr-codes/:id/replace', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(503).json({ error: 'Database unavailable.' });
    try {
      const result = await replaceQrCode(pool, req.params.id, req.body?.newCode);
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not replace QR code.' });
    }
  });

  return router;
}
