import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import SalesClient from '@/components/SalesClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/backend/auth/session';
import { getSyncedPostgresPool } from '@/backend/database';
import { getSalesWorkspace, searchBillHistory } from '@/backend/modules/sales/service';

export const dynamic = 'force-dynamic';

export default async function OrdersPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionToken(token);
  if (!session) {
    redirect('/login');
  }

  const pool = await getSyncedPostgresPool();
  const [initialData, initialHistoryBills] = await Promise.all([
    getSalesWorkspace(pool),
    pool ? searchBillHistory(pool, { allDates: true }) : Promise.resolve([]),
  ]);
  return <SalesClient initialData={initialData} initialHistoryBills={initialHistoryBills} initialTab="orders" />;
}
