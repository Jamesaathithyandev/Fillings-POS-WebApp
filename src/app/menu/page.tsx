import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import MenuClient from '@/components/MenuClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/backend/auth/session';
import { getSyncedPostgresPool } from '@/backend/database';
import { getMenuData } from '@/backend/modules/menu/service';

export const dynamic = 'force-dynamic';

export default async function MenuPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionToken(token);
  if (!session) {
    redirect('/login');
  }

  const pool = await getSyncedPostgresPool();
  const initialData = await getMenuData(pool);
  return <MenuClient initialData={initialData} />;
}
