import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import GrowthClient from '@/components/GrowthClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/backend/auth/session';
import { getSyncedPostgresPool } from '@/backend/database';
import { getQrGrowthAnalytics } from '@/backend/modules/growth/qrAnalytics';
import { getGrowthWorkspace } from '@/backend/modules/growth/service';

export const dynamic = 'force-dynamic';

export default async function GrowthPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; preset?: string; from?: string; to?: string }>;
}) {
  const cookieStore = await cookies();
  if (!(await verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value))) redirect('/login');
  const sp = await searchParams;
  const pool = await getSyncedPostgresPool();
  const [initialData, initialQrAnalytics] = await Promise.all([
    getGrowthWorkspace(pool),
    getQrGrowthAnalytics(pool, {
      preset: sp?.preset,
      fromDate: sp?.from,
      toDate: sp?.to,
    }),
  ]);
  return (
    <GrowthClient
      initialData={initialData}
      initialQrAnalytics={initialQrAnalytics}
      initialTab={sp?.tab === 'qr' ? 'qr' : 'ads'}
    />
  );
}
