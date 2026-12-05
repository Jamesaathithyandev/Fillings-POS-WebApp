import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import GrowthClient from '@/components/GrowthClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/backend/auth/session';
import { getPostgresPool } from '@/backend/database';
import { getGrowthWorkspace } from '@/backend/modules/growth/service';

export const dynamic = 'force-dynamic';

export default async function GrowthPage() {
  const cookieStore = await cookies();
  if (!(await verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value))) redirect('/login');
  const initialData = await getGrowthWorkspace(getPostgresPool());
  return <GrowthClient initialData={initialData} />;
}
