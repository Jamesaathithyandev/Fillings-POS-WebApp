import { Router } from 'express';
import { getPostgresPool } from '../../database';
import { isDemoModeEnabled } from '../demo/service';
import { buildPublicQrCatalog } from './qrCatalog';
import { getPublicQrCheckoutConfig } from '../qrCheckout/service';
import {
  recordQrTelemetryEvent,
  resolvePublicQrContext,
} from '../qrManagement/service';
import type { QrCodeKind } from '../qrManagement/types';
import { getMenuData } from './service';
import { downloadMenuPhoto } from './storage';

export function createPublicMenuRouter(): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const pool = getPostgresPool();
    const rawEntry = req.query.entryType;
    const entryType: QrCodeKind =
      rawEntry === 'table' || rawEntry === 'campaign' ? rawEntry : 'general';
    const rawCode = typeof req.query.code === 'string' ? req.query.code.trim() || null : null;

    const [menu, checkoutQuestions, qrCtx] = await Promise.all([
      getMenuData(pool),
      getPublicQrCheckoutConfig(pool),
      resolvePublicQrContext(pool, entryType, rawCode),
    ]);
    if (menu.databaseStatus === 'unavailable' || !menu.migrationApplied) {
      return res.json({
        source: 'demo_fallback',
        demoMode: isDemoModeEnabled(),
        generatedAt: new Date().toISOString(),
        activeFestival: null,
        offers: [],
        categories: [],
        items: [],
        checkoutQuestions,
        orderingAvailability: qrCtx.availability,
        qrValidation: qrCtx.validation,
      });
    }
    return res.json({
      ...buildPublicQrCatalog(menu),
      demoMode: isDemoModeEnabled(),
      checkoutQuestions,
      orderingAvailability: qrCtx.availability,
      qrValidation: qrCtx.validation,
    });
  });

  router.post('/telemetry', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const pool = getPostgresPool();
    try {
      const result = await recordQrTelemetryEvent(pool, req.body ?? {});
      return res.json({ ok: true, recorded: result.recorded });
    } catch {
      return res.status(400).json({ ok: false });
    }
  });

  router.get('/photos/:storageId', async (req, res) => {
    const pool = getPostgresPool();
    if (!pool) return res.status(404).json({ error: 'Photo not found.' });
    const file = await downloadMenuPhoto(pool, req.params.storageId, true);
    if (!file) return res.status(404).json({ error: 'Photo not found.' });
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=120');
    return res.send(file.buffer);
  });

  return router;
}
