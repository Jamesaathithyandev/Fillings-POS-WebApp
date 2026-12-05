'use client';

import './operations.css';
import ExpenseImport from './ExpenseImport';
import { PagedItems } from './WorkspaceUI';

import { useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import AppShell, { formatInr } from '@/components/AppShell';
import type {
  ExpenseCategory,
  ExpensePaymentMethod,
  ExpenseRow,
  ExpensesWorkspacePayload,
} from '@/backend/modules/expenses/service';

const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  rent: 'Rent',
  utilities: 'Utilities',
  wages: 'Wages & Staff',
  ingredients: 'Ingredients',
  packaging: 'Packaging',
  ad_spend: 'Ad Spend',
  other: 'Other',
};

const METHOD_LABELS: Record<ExpensePaymentMethod, string> = {
  upi: 'UPI',
  cash: 'Cash',
  bank_transfer: 'Bank Transfer',
  card: 'Card',
};

const CATEGORIES: ExpenseCategory[] = [
  'ingredients',
  'packaging',
  'utilities',
  'wages',
  'rent',
  'ad_spend',
  'other',
];
const METHODS: ExpensePaymentMethod[] = ['upi', 'cash', 'bank_transfer', 'card'];

export default function ExpensesClient({ initialData }: { initialData: ExpensesWorkspacePayload }) {
  const router = useRouter();
  const [data, setData] = useState(initialData);
  const [month, setMonth] = useState(initialData.month);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [formOpen, showForm] = useState(false);
  const requestNumber = useRef(0);
  const selectedMonth = useRef(month);
  const [correcting, setCorrecting] = useState<ExpenseRow | null>(null);
  const [businessDate, setBusinessDate] = useState(`${initialData.month}-01`);
  const [category, setCategory] = useState<ExpenseCategory>('ingredients');
  const [amountRupees, setAmountRupees] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<ExpensePaymentMethod>('upi');
  const [vendor, setVendor] = useState('');
  const [notes, setNotes] = useState('');
  const [voidReason, setVoidReason] = useState('');

  async function refresh(targetMonth = month) {
    if (targetMonth !== selectedMonth.current) return;
    const request = ++requestNumber.current;
    const res = await fetch(`/api/expenses?month=${encodeURIComponent(targetMonth)}`, { cache: 'no-store' });
    if (res.status === 401) {
      router.replace('/login');
      return;
    }
    if (!res.ok) throw Error('Could not load the monthly ledger.');
    const next = (await res.json()) as ExpensesWorkspacePayload;
    if (request === requestNumber.current) setData(next);
  }

  function changeMonth(next: string) {
    if (!next) return;
    selectedMonth.current = next;
    setMonth(next);
    setBusinessDate(next + '-01');
    setCorrecting(null);
    showForm(false);
    setStatusMsg(null);
    setErrorMsg(null);
    refresh(next).catch(() => setErrorMsg('Could not load that month. Choose it again to retry.'));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const amountPaise = Math.round(Number(amountRupees) * 100);
      if (amountRupees.trim() === '' || Number.isNaN(amountPaise) || amountPaise < 0) {
        throw new Error('Enter a valid amount in ₹.');
      }
      const url = correcting ? `/api/expenses/${correcting.id}/correct` : '/api/expenses';
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessDate,
          category,
          amountPaise,
          paymentMethod,
          vendor,
          notes,
          voidReason: correcting ? voidReason : undefined,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not save expense.');
      setAmountRupees('');
      setVendor('');
      setNotes('');
      setVoidReason('');
      setCorrecting(null);
      showForm(false);
      setStatusMsg(correcting ? 'Expense corrected (audit trail preserved).' : 'Expense recorded.');
      const savedMonth = businessDate.slice(0, 7);
      if (savedMonth !== month) {
        selectedMonth.current = savedMonth;
        setMonth(savedMonth);
      }
      await refresh(savedMonth);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell
      activePath="/expenses"
      title="Expenses"
      subtitle="Monthly workbooks, payments and operating costs"
      controls={
        <div className="control-group">
          <label htmlFor="exp-month">Month</label>
          <input
            id="exp-month"
            disabled={busy}
            type="month"
            value={month}
            onChange={(e) => changeMonth(e.target.value)}
          />
        </div>
      }
    >
      {data.note && <div className="alert-banner info">{data.note}</div>}
      {errorMsg && (
        <div role="alert" className="alert-banner danger">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div role="status" className="alert-banner ok">
          {statusMsg}
        </div>
      )}

      {month === data.month && (
        <>
          <div className="ops-overview">
            <section className="ops-lead">
              <span>Operating spend</span>
              <strong>{data.migrationApplied ? formatInr(data.totalActivePaise) : '—'}</strong>
              <small>
                {data.month} · {data.expenses.filter((e) => !e.isVoided).length} active entries
              </small>
            </section>
            <section className="panel category-summary">
              <h2 className="panel-title">Spend by category</h2>
              {data.categoryTotals.length === 0 ? (
                <p className="panel-sub">No recorded spend this month.</p>
              ) : (
                data.categoryTotals
                  .slice()
                  .sort((a, b) => b.totalPaise - a.totalPaise)
                  .map((t) => (
                    <div className="ops-bar-row" key={t.category}>
                      <span>{CATEGORY_LABELS[t.category]}</span>
                      <i>
                        <b
                          style={{ width: (100 * t.totalPaise) / Math.max(1, data.totalActivePaise) + '%' }}
                        />
                      </i>
                      <strong>{formatInr(t.totalPaise)}</strong>
                    </div>
                  ))
              )}
            </section>
          </div>
          <ExpenseImport key={data.month} data={data} refresh={() => refresh(data.month)} />
          {formOpen && (
            <form onSubmit={handleSubmit} className="panel">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">
                    {correcting ? 'Correct Expense (Voids Prior Row)' : 'Record Expense'}
                  </h2>
                  <p className="panel-sub">
                    Log vendor bills, ingredients, packaging, utilities, wages, or ad spend
                  </p>
                </div>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    setCorrecting(null);
                    showForm(false);
                  }}
                >
                  Cancel
                </button>
              </div>

              <div className="form-grid">
                <div className="field-group">
                  <label htmlFor="exp-date" className="field-label">
                    Business Date
                  </label>
                  <input
                    id="exp-date"
                    type="date"
                    required
                    value={businessDate}
                    onChange={(e) => setBusinessDate(e.target.value)}
                    className="field-input"
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="exp-cat" className="field-label">
                    Category
                  </label>
                  <select
                    id="exp-cat"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                    className="field-select"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {CATEGORY_LABELS[c]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field-group">
                  <label htmlFor="exp-amt" className="field-label">
                    Amount (₹)
                  </label>
                  <input
                    id="exp-amt"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    placeholder="0.00"
                    value={amountRupees}
                    onChange={(e) => setAmountRupees(e.target.value)}
                    className="field-input"
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="exp-method" className="field-label">
                    Payment Method
                  </label>
                  <select
                    id="exp-method"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as ExpensePaymentMethod)}
                    className="field-select"
                  >
                    {METHODS.map((m) => (
                      <option key={m} value={m}>
                        {METHOD_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field-group">
                  <label htmlFor="exp-vendor" className="field-label">
                    Vendor
                  </label>
                  <input
                    id="exp-vendor"
                    value={vendor}
                    onChange={(e) => setVendor(e.target.value)}
                    className="field-input"
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="exp-notes" className="field-label">
                    Notes
                  </label>
                  <input
                    id="exp-notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Milk & beans supplier"
                    className="field-input"
                  />
                </div>
                {correcting && (
                  <div className="field-group">
                    <label htmlFor="exp-void" className="field-label">
                      Correction Reason (required)
                    </label>
                    <input
                      id="exp-void"
                      type="text"
                      required
                      value={voidReason}
                      onChange={(e) => setVoidReason(e.target.value)}
                      className="field-input"
                    />
                  </div>
                )}
              </div>

              <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end' }}>
                <button type="submit" className="btn-primary" disabled={busy || !data.migrationApplied}>
                  {busy ? 'Saving…' : correcting ? 'Save Correction' : 'Add Expense'}
                </button>
              </div>
            </form>
          )}

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Monthly expense list</h2>
                <p className="panel-sub">{month} · amounts in INR</p>
              </div>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setCorrecting(null);
                  setBusinessDate(data.month + '-01');
                  setVendor('');
                  setAmountRupees('');
                  setNotes('');
                  setVoidReason('');
                  showForm(true);
                  requestAnimationFrame(() => document.getElementById('exp-date')?.focus());
                }}
              >
                + Manual expense
              </button>
            </div>
            {data.expenses.length === 0 ? (
              <div className="empty-box">No expenses recorded for {month}.</div>
            ) : (
              <section className="table-wrapper" tabIndex={0} aria-label="Expenses table">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Category</th>
                      <th>Method</th>
                      <th>Details</th>
                      <th>Status</th>
                      <th className="num">Amount</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <PagedItems table columns={7} filter="Search expenses">
                    {data.expenses.map((exp) => (
                      <tr key={exp.id} style={exp.isVoided ? { opacity: 0.55 } : undefined}>
                        <td>
                          <strong>{exp.businessDate}</strong>
                        </td>
                        <td>{CATEGORY_LABELS[exp.category] ?? exp.category}</td>
                        <td>{METHOD_LABELS[exp.paymentMethod] ?? exp.paymentMethod}</td>
                        <td>
                          {[exp.vendor, exp.notes].filter(Boolean).join(' · ') || '—'}
                          {exp.importMonth && <small className="ops-muted">Workbook</small>}
                          {exp.isVoided ? ` (Voided: ${exp.voidReason})` : ''}
                        </td>
                        <td>
                          <span
                            className={`status-pill ${exp.isVoided ? 'pill-danger' : exp.replacesExpenseId ? 'pill-warn' : 'pill-ok'}`}
                          >
                            {exp.isVoided ? 'Voided' : exp.replacesExpenseId ? 'Corrected' : 'Active'}
                          </span>
                        </td>
                        <td className="num">
                          <strong>{formatInr(exp.amountPaise)}</strong>
                        </td>
                        <td>
                          {!exp.isVoided && (
                            <button
                              type="button"
                              className="link-btn"
                              style={{ minHeight: 30, padding: '3px 10px' }}
                              onClick={() => {
                                showForm(true);
                                setVendor(exp.vendor);
                                setCorrecting(exp);
                                requestAnimationFrame(() => document.getElementById('exp-date')?.focus());
                                setBusinessDate(exp.businessDate);
                                setCategory(exp.category);
                                setAmountRupees(String(exp.amountPaise / 100));
                                setPaymentMethod(exp.paymentMethod);
                                setNotes(exp.notes);
                                setVoidReason('');
                              }}
                            >
                              Correct
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </PagedItems>
                </table>
              </section>
            )}
          </section>
          {data.months && data.months.length > 0 && (
            <details className="panel">
              <summary className="panel-title">Monthly archive · {data.months.length} months</summary>
              <section className="table-wrapper" tabIndex={0} aria-label="Monthly expense totals">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Month</th>
                      <th>Active entries</th>
                      <th className="num">Total spend</th>
                    </tr>
                  </thead>
                  <PagedItems table columns={3}>
                    {data.months.map((m) => (
                      <tr key={m.month}>
                        <td>
                          <button
                            type="button"
                            className="row-link"
                            disabled={busy}
                            onClick={() => changeMonth(m.month)}
                          >
                            {m.month}
                          </button>
                        </td>
                        <td>{m.entries}</td>
                        <td className="num">{formatInr(m.total)}</td>
                      </tr>
                    ))}
                  </PagedItems>
                </table>
              </section>
            </details>
          )}
        </>
      )}
    </AppShell>
  );
}
