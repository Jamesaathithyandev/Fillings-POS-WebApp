import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import DeliveryClient from '@/components/DeliveryClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/backend/auth/session';
import { getSyncedPostgresPool } from '@/backend/database';
import { getDeliveryWorkspace } from '@/backend/modules/delivery/service';

export const dynamic = 'force-dynamic';

export default async function DeliveryPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionToken(token);
  if (!session) {
    redirect('/login');
  }

  const pool = await getSyncedPostgresPool();
  const initialData = await getDeliveryWorkspace(pool);
  return <DeliveryClient initialData={initialData} />;
}
