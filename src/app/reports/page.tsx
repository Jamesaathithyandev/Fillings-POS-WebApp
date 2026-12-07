import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import ReportsClient from '@/components/ReportsClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/backend/auth/session';
import { getSyncedPostgresPool } from '@/backend/database';
import { getReportsData } from '@/backend/modules/reports/service';

export const dynamic = 'force-dynamic';

export default async function ReportsPage() {
  const cookieStore = await cookies();
  if (!(await verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value))) redirect('/login');
  const initialData = await getReportsData(await getSyncedPostgresPool(), {});
  return <ReportsClient initialData={initialData} />;
}
