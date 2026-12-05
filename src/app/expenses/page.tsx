import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import ExpensesClient from '@/components/ExpensesClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/backend/auth/session';
import { getPostgresPool } from '@/backend/database';
import { getExpensesWorkspace } from '@/backend/modules/expenses/service';

export const dynamic = 'force-dynamic';

export default async function ExpensesPage() {
  const cookieStore = await cookies();
  if (!(await verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value))) redirect('/login');
  const initialData = await getExpensesWorkspace(getPostgresPool());
  return <ExpensesClient initialData={initialData} />;
}
