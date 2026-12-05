import { monthlyImport, type ImportSummary } from './import';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { checkDatabaseHealth, tableExists } from '../../database';

export type ExpenseCategory =
  'rent' | 'utilities' | 'wages' | 'ingredients' | 'packaging' | 'ad_spend' | 'other';

export type ExpensePaymentMethod = 'cash' | 'upi' | 'bank_transfer' | 'card';

export interface ExpenseRow {
  id: string;
  businessDate: string;
  category: ExpenseCategory;
  amountPaise: number;
  paymentMethod: ExpensePaymentMethod;
  vendor: string;
  notes: string;
  importMonth?: string | null;
  isVoided: boolean;
  voidReason: string;
  replacesExpenseId: string | null;
  createdAt: string;
}

export interface ExpensesWorkspacePayload {
  databaseStatus: 'connected' | 'unavailable';
  migrationApplied: boolean;
  month: string;
  totalActivePaise: number;
  categoryTotals: Array<{ category: ExpenseCategory; totalPaise: number }>;
  expenses: ExpenseRow[];
  months?: { month: string; total: number; entries: number }[];
  importEnabled?: boolean;
  importSummary?: ImportSummary | null;
  note?: string;
}

const VALID_CATEGORIES = new Set<ExpenseCategory>([
  'rent',
  'utilities',
  'wages',
  'ingredients',
  'packaging',
  'ad_spend',
  'other',
]);
const VALID_METHODS = new Set<ExpensePaymentMethod>(['cash', 'upi', 'bank_transfer', 'card']);

export async function getExpensesWorkspace(
  pool: Pool | null,
  requestedMonth?: string,
): Promise<ExpensesWorkspacePayload> {
  const todayIst = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const month =
    requestedMonth && /^\d{4}-\d{2}$/.test(requestedMonth) ? requestedMonth : todayIst.slice(0, 7);

  const health = await checkDatabaseHealth(pool);
  if (!health.connected || !pool) {
    return {
      databaseStatus: 'unavailable',
      migrationApplied: false,
      month,
      totalActivePaise: 0,
      categoryTotals: [],
      expenses: [],
      note: health.reason || 'Postgres database is unavailable.',
    };
  }
  if (!(await tableExists(pool, 'expenses'))) {
    return {
      databaseStatus: 'connected',
      migrationApplied: false,
      month,
      totalActivePaise: 0,
      categoryTotals: [],
      expenses: [],
      note: 'Expenses table is not migrated yet. Run npm run migrate with DIRECT_URL.',
    };
  }

  const archive = await pool.query<{
    month: string;
    total: number;
    entries: number;
  }>(`SELECT to_char(business_date,'YYYY-MM') AS month,
    COALESCE(SUM(amount_paise) FILTER(WHERE NOT is_voided),0)::float8 AS total,
    (COUNT(*) FILTER(WHERE NOT is_voided))::int AS entries FROM expenses GROUP BY 1 ORDER BY 1 DESC`);
  const batch = await monthlyImport(pool, month);
  const res = await pool.query<{
    id: string;
    business_date: string;
    import_month?: string;
    category: ExpenseCategory;
    amount_paise: string;
    payment_method: ExpensePaymentMethod;
    vendor: string;
    notes: string;
    is_voided: boolean;
    void_reason: string;
    replaces_expense_id: string | null;
    created_at: string;
  }>(
    `SELECT id, ${batch.enabled ? 'import_month,' : ''} to_char(business_date, 'YYYY-MM-DD') AS business_date, category, amount_paise,
            payment_method, vendor, notes, is_voided, void_reason, replaces_expense_id, created_at
     FROM expenses
     WHERE to_char(business_date, 'YYYY-MM') = $1
     ORDER BY business_date DESC, created_at DESC`,
    [month],
  );

  const expenses: ExpenseRow[] = res.rows.map((r) => ({
    id: r.id,
    businessDate: r.business_date,
    category: r.category,
    amountPaise: Number(r.amount_paise),
    paymentMethod: r.payment_method,
    vendor: r.vendor,
    notes: r.notes,
    importMonth: r.import_month,
    isVoided: r.is_voided,
    voidReason: r.void_reason,
    replacesExpenseId: r.replaces_expense_id,
    createdAt: r.created_at,
  }));

  const totalsMap = new Map<ExpenseCategory, number>();
  let totalActivePaise = 0;
  for (const exp of expenses) {
    if (exp.isVoided) continue;
    totalActivePaise += exp.amountPaise;
    totalsMap.set(exp.category, (totalsMap.get(exp.category) ?? 0) + exp.amountPaise);
  }

  const categoryTotals = Array.from(totalsMap.entries()).map(([category, totalPaise]) => ({
    category,
    totalPaise,
  }));

  return {
    databaseStatus: 'connected',
    migrationApplied: true,
    month,
    totalActivePaise,
    categoryTotals,
    months: archive.rows,
    importEnabled: batch.enabled,
    importSummary: batch.summary,
    expenses,
  };
}

export async function createExpense(
  pool: Pool,
  input: {
    businessDate: string;
    category: ExpenseCategory;
    amountPaise: number;
    paymentMethod: ExpensePaymentMethod;
    vendor?: string;
    notes?: string;
  },
): Promise<string> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.businessDate || '')) {
    throw new Error('Valid business date (YYYY-MM-DD) is required.');
  }
  if (!VALID_CATEGORIES.has(input.category)) {
    throw new Error('Invalid expense category.');
  }
  if (!VALID_METHODS.has(input.paymentMethod)) {
    throw new Error('Invalid payment method.');
  }
  if (!Number.isInteger(input.amountPaise) || input.amountPaise < 0) {
    throw new Error('Amount must be a non-negative integer in paise.');
  }

  const id = `exp-${randomUUID()}`;
  await pool.query(
    `INSERT INTO expenses (id, business_date, category, amount_paise, payment_method, vendor, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      id,
      input.businessDate,
      input.category,
      input.amountPaise,
      input.paymentMethod,
      input.vendor?.trim() ?? '',
      input.notes?.trim() ?? '',
    ],
  );
  return id;
}

export async function correctExpense(
  pool: Pool,
  oldExpenseId: string,
  input: {
    voidReason: string;
    businessDate: string;
    category: ExpenseCategory;
    amountPaise: number;
    paymentMethod: ExpensePaymentMethod;
    vendor?: string;
    notes?: string;
  },
): Promise<string> {
  const reason = input.voidReason?.trim();
  if (!reason) throw new Error('Correction reason is required.');

  const hasLinks = await tableExists(pool, 'growth_expense_links');
  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    const oldRes = await tx.query<{ is_voided: boolean }>(
      'SELECT is_voided FROM expenses WHERE id = $1 FOR UPDATE',
      [oldExpenseId],
    );
    if (!oldRes.rows[0]) throw new Error('Original expense not found.');
    if (oldRes.rows[0].is_voided) throw new Error('This expense was already voided/corrected.');

    await tx.query('UPDATE expenses SET is_voided = TRUE, void_reason = $1 WHERE id = $2', [
      reason,
      oldExpenseId,
    ]);

    const newId = `exp-${randomUUID()}`;
    await tx.query(
      `INSERT INTO expenses (
         id, business_date, category, amount_paise, payment_method, vendor, notes, replaces_expense_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        newId,
        input.businessDate,
        input.category,
        input.amountPaise,
        input.paymentMethod,
        input.vendor?.trim() ?? '',
        input.notes?.trim() ?? '',
        oldExpenseId,
      ],
    );
    if (hasLinks) {
      // Any open campaign editor must refresh rather than detach a corrected charge.
      await tx.query(
        `UPDATE growth_campaigns SET updated_at=clock_timestamp()
        WHERE id=(SELECT campaign_id FROM growth_expense_links WHERE expense_id=$1)`,
        [oldExpenseId],
      );
      await tx.query(
        `INSERT INTO growth_expense_links(expense_id,campaign_id)
        SELECT $1,l.campaign_id FROM growth_expense_links l JOIN growth_campaigns c ON c.id=l.campaign_id
        WHERE l.expense_id=$2 AND c.month=$3 AND $4='ad_spend'`,
        [newId, oldExpenseId, input.businessDate.slice(0, 7), input.category],
      );
    }
    await tx.query('COMMIT');
    return newId;
  } catch (err) {
    await tx.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    tx.release();
  }
}
