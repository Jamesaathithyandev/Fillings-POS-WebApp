import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { tableExists } from '../../database';
import type { ExpenseCategory, ExpensePaymentMethod } from './service';

export type ImportLine = {
  businessDate: string;
  category: ExpenseCategory;
  amountPaise: number;
  paymentMethod: ExpensePaymentMethod;
  vendor: string;
  notes: string;
};
export type ImportSummary = {
  month: string;
  filename: string;
  sheet: string;
  rowCount: number;
  totalPaise: number;
  createdAt: string;
};
export const categories: ExpenseCategory[] = [
  'rent',
  'utilities',
  'wages',
  'ingredients',
  'packaging',
  'ad_spend',
  'other',
];
export const methods: ExpensePaymentMethod[] = ['cash', 'upi', 'bank_transfer', 'card'];

export async function monthlyImport(pool: Pool, month: string) {
  if (!(await tableExists(pool, 'expense_monthly_imports'))) return { enabled: false, summary: null };
  const { rows } = await pool.query<ImportSummary>(
    `SELECT month, filename, sheet, row_count AS "rowCount", total_paise::float8 AS "totalPaise", created_at AS "createdAt"
    FROM expense_monthly_imports WHERE month=$1`,
    [month],
  );
  return { enabled: true, summary: rows[0] ?? null };
}

export async function importExpenses(
  pool: Pool,
  input: { month: string; filename: string; sheet: string; rows: ImportLine[] },
) {
  if (
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month) ||
    !Array.isArray(input.rows) ||
    !input.rows.length ||
    input.rows.length > 2000
  )
    throw new Error('Select a valid month and a sheet with 1–2,000 expense rows.');
  if (
    typeof input.filename !== 'string' ||
    !input.filename.trim() ||
    input.filename.length > 255 ||
    typeof input.sheet !== 'string' ||
    !input.sheet.trim() ||
    input.sheet.length > 100
  )
    throw new Error('A workbook and worksheet name are required.');
  let total = 0;
  for (const [i, r] of input.rows.entries()) {
    if (
      !r ||
      typeof r.businessDate !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(r.businessDate) ||
      !r.businessDate.startsWith(input.month + '-') ||
      !Number.isFinite(Date.parse(r.businessDate)) ||
      new Date(r.businessDate).toISOString().slice(0, 10) !== r.businessDate ||
      !categories.includes(r.category) ||
      !methods.includes(r.paymentMethod) ||
      !Number.isSafeInteger(r.amountPaise) ||
      r.amountPaise < 0 ||
      typeof r.vendor !== 'string' ||
      r.vendor.length > 250 ||
      typeof r.notes !== 'string' ||
      r.notes.length > 1000
    )
      throw new Error('Invalid expense at import position ' + (i + 1) + '.');
    total += r.amountPaise;
  }
  if (!Number.isSafeInteger(total)) throw new Error('The total exceeds the supported amount.');
  if (!(await tableExists(pool, 'expense_monthly_imports')))
    throw new Error('Apply migration 013 to enable monthly imports.');
  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    const receipt = await tx.query(
      `INSERT INTO expense_monthly_imports (month,filename,sheet,row_count,total_paise)
      VALUES ($1,$2,$3,$4,$5) ON CONFLICT(month) DO NOTHING`,
      [input.month, input.filename, input.sheet, input.rows.length, total],
    );
    if (!receipt.rowCount)
      throw new Error(
        'This month already has a workbook. Use Correct in the monthly list to change an entry.',
      );
    await tx.query(
      `INSERT INTO expenses (id,business_date,category,amount_paise,payment_method,vendor,notes,import_month)
      SELECT id, date, category, amount, method, vendor, notes, $2 FROM jsonb_to_recordset($1::jsonb)
      AS r(id text,date date,category text,amount bigint,method text,vendor text,notes text)`,
      [
        JSON.stringify(
          input.rows.map((r) => ({
            id: 'exp-' + randomUUID(),
            date: r.businessDate,
            category: r.category,
            amount: r.amountPaise,
            method: r.paymentMethod,
            vendor: r.vendor,
            notes: r.notes,
          })),
        ),
        input.month,
      ],
    );
    await tx.query('COMMIT');
    return { count: input.rows.length, totalPaise: total };
  } catch (e) {
    await tx.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    tx.release();
  }
}
