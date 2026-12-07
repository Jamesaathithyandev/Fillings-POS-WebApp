import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import SalesClient from '@/components/SalesClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/backend/auth/session';
import { getSyncedPostgresPool } from '@/backend/database';
import { getSalesWorkspace } from '@/backend/modules/sales/service';

export const dynamic = 'force-dynamic';

export default async function SalesPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string; openOrder?: string }>;
}) {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionToken(token);
  if (!session) {
    redirect('/login');
  }

  const sp = searchParams ? await searchParams : {};
  const initialTab = sp.tab === 'orders' ? 'orders' : 'new';
  const initialOpenOrderId = typeof sp.openOrder === 'string' && sp.openOrder.trim() ? sp.openOrder.trim() : undefined;

  const pool = await getSyncedPostgresPool();
  const initialData = await getSalesWorkspace(pool);
  return <SalesClient initialData={initialData} initialTab={initialTab} initialOpenOrderId={initialOpenOrderId} />;
}
