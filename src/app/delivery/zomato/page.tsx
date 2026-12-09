import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import ZomatoDeliveryClient from '@/components/ZomatoDeliveryClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/backend/auth/session';
import { getSyncedPostgresPool } from '@/backend/database';
import { getZomatoWorkspace } from '@/backend/modules/delivery/zomatoImport';

export const dynamic = 'force-dynamic';

export default async function ZomatoDeliveryPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionToken(token);
  if (!session) {
    redirect('/login');
  }

  const pool = await getSyncedPostgresPool();
  const initialData = await getZomatoWorkspace(pool);
  return <ZomatoDeliveryClient initialData={initialData} />;
}
