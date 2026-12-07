import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import CustomersClient from '@/components/CustomersClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/backend/auth/session';
import { getSyncedPostgresPool } from '@/backend/database';
import { getCustomerDirectory } from '@/backend/modules/customers/service';

export const dynamic = 'force-dynamic';

export default async function CustomersPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionToken(token);
  if (!session) {
    redirect('/login');
  }

  const pool = await getSyncedPostgresPool();
  const initialData = await getCustomerDirectory(pool);
  return <CustomersClient initialData={initialData} />;
}
