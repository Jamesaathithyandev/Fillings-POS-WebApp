import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import InventoryClient from '@/components/InventoryClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/backend/auth/session';
import { getSyncedPostgresPool } from '@/backend/database';
import { getInventoryWorkspace } from '@/backend/modules/inventory/service';

export const dynamic = 'force-dynamic';

export default async function InventoryPage() {
  const cookieStore = await cookies();
  if (!(await verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value))) redirect('/login');
  const initialData = await getInventoryWorkspace(await getSyncedPostgresPool());
  return <InventoryClient initialData={initialData} />;
}
