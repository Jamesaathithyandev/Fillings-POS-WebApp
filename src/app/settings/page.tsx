import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import SettingsClient from '@/components/SettingsClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/backend/auth/session';
import { checkDatabaseHealth, getPostgresPool, getStorageUsage } from '@/backend/database';
import { getDeliveryWorkspace } from '@/backend/modules/delivery/service';
import { getLoyaltySettings } from '@/backend/modules/loyalty/service';
import { getReceiptSettings } from '@/backend/modules/receipt/service';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const cookieStore = await cookies();
  if (!(await verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value))) redirect('/login');
  const pool = getPostgresPool();
  const health = await checkDatabaseHealth(pool);
  const [loyalty, delivery, receiptState, storage] = await Promise.all([
    getLoyaltySettings(pool),
    getDeliveryWorkspace(pool),
    getReceiptSettings(pool),
    health.connected && pool ? getStorageUsage(pool) : Promise.resolve(null),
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
        storage,
      }}
    />
  );
}
