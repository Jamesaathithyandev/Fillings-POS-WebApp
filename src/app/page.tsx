import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import DashboardClient from '@/components/DashboardClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/backend/auth/session';
import { getSyncedPostgresPool } from '@/backend/database';
import { getDashboardData } from '@/backend/modules/dashboard/service';
import { isDemoModeEnabled } from '@/backend/modules/demo/service';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionToken(token);
  if (!session) {
    redirect('/login');
  }

  const pool = await getSyncedPostgresPool();
  const initialData = await getDashboardData(
    pool,
    isDemoModeEnabled()
      ? { mode: 'live', channel: 'all' }
      : { mode: 'preview', businessDate: '2026-12-03', channel: 'all' },
  );
  return <DashboardClient initialData={initialData} />;
}
