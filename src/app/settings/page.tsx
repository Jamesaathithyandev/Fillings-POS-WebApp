import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import SettingsClient from '@/components/SettingsClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/backend/auth/session';
import { checkDatabaseHealth, getSyncedPostgresPool, getStorageUsage } from '@/backend/database';
import { getDeliveryWorkspace } from '@/backend/modules/delivery/service';
import { getLoyaltySettings } from '@/backend/modules/loyalty/service';
import { getQrCheckoutSettings } from '@/backend/modules/qrCheckout/service';
import { getQrOrderingSettings, listQrCodes } from '@/backend/modules/qrManagement/service';
import { getReceiptSettings } from '@/backend/modules/receipt/service';
import { listQrDiscountRules } from '@/backend/modules/sales/qrDiscountService';
import { resolvePublicQrOriginStatus } from '@/lib/qrPreviewOrigin';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const cookieStore = await cookies();
  if (!(await verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value))) redirect('/login');
  const pool = await getSyncedPostgresPool();
  const health = await checkDatabaseHealth(pool);
  const [
    loyalty,
    delivery,
    receiptState,
    qrCheckoutState,
    qrDiscountState,
    qrOrderingState,
    qrCodesState,
    originStatus,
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
    resolvePublicQrOriginStatus(),
    health.connected && pool ? getStorageUsage(pool) : Promise.resolve(null),
    health.connected && pool
      ? pool
          .query<{ id: string; channel: string; start_date: string; end_date: string; notes: string }>(
            'SELECT id, channel, start_date::text AS start_date, end_date::text AS end_date, notes FROM ad_campaigns ORDER BY start_date DESC',
          )
          .catch(() => ({ rows: [] }))
      : Promise.resolve({ rows: [] }),
  ]);

  return (
    <SettingsClient
      initialData={{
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
        previewOrigin: originStatus.origin,
        growthCampaigns: campaignsRes.rows.map((r) => ({
          id: r.id,
          label: `${r.channel.toUpperCase()} (${r.start_date} → ${r.end_date}${r.notes ? ` · ${r.notes}` : ''})`,
        })),
        storage,
      }}
    />
  );
}
