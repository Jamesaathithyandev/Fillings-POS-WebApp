'use client';

import { PagedItems } from './WorkspaceUI';

import { useState, type FormEvent } from 'react';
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

const CATEGORIES: ExpenseCategory[] = ['ingredients', 'packaging', 'utilities', 'wages', 'rent', 'ad_spend', 'other'];
const METHODS: ExpensePaymentMethod[] = ['upi', 'cash', 'bank_transfer', 'card'];

export default function ExpensesClient({ initialData }: { initialData: ExpensesWorkspacePayload }) {
  const router = useRouter();
  const [data, setData] = useState(initialData);
  const [month, setMonth] = useState(initialData.month);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [correcting, setCorrecting] = useState<ExpenseRow | null>(null);
  const [businessDate, setBusinessDate] = useState(`${initialData.month}-01`);
  const [category, setCategory] = useState<ExpenseCategory>('ingredients');
  const [amountRupees, setAmountRupees] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<ExpensePaymentMethod>('upi');
  const [vendor, setVendor] = useState('');
  const [notes, setNotes] = useState('');
  const [voidReason, setVoidReason] = useState('');

  async function refresh(targetMonth = month) {
    const res = await fetch(`/api/expenses?month=${encodeURIComponent(targetMonth)}`, { cache: 'no-store' });
    if (res.status === 401) {
      router.replace('/login');
      return;
    }
    if (res.ok) setData((await res.json()) as ExpensesWorkspacePayload);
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
      setStatusMsg(correcting ? 'Expense corrected (audit trail preserved).' : 'Expense recorded.');
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell
      activePath="/expenses"
      title="Expenses Register"
      subtitle={`Monthly operating spend · Ad Spend automatically feeds Growth & Reports · Month Total: ${formatInr(data.totalActivePaise)}`}
      controls={
        <div className="control-group">
          <label htmlFor="exp-month">Month</label>
          <input
            id="exp-month"
            type="month"
            value={month}
            onChange={(e) => {
              setMonth(e.target.value);
              refresh(e.target.value);
            }}
          />
        </div>
      }
    >
      {data.note && <div className="alert-banner info">{data.note}</div>}
      {errorMsg && <div role="alert" className="alert-banner danger">{errorMsg}</div>}
      {statusMsg && <div role="status" className="alert-banner ok">{statusMsg}</div>}

      <section className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))' }}>
        <div className="kpi-card hero-sales">
          <div className="kpi-label"><span>Month Total ({month})</span></div>
          <div className="kpi-value">{formatInr(data.totalActivePaise)}</div>
          <div className="kpi-sub">Active recorded expenses</div>
        </div>
        {data.categoryTotals.map((c) => (
          <div key={c.category} className="kpi-card">
            <div className="kpi-label"><span>{CATEGORY_LABELS[c.category] ?? c.category}</span></div>
            <div className="kpi-value" style={{ fontSize: '1.35rem' }}>{formatInr(c.totalPaise)}</div>
          </div>
        ))}
      </section>

      <form onSubmit={handleSubmit} className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">{correcting ? 'Correct Expense (Voids Prior Row)' : 'Record Expense'}</h2>
            <p className="panel-sub">Log vendor bills, ingredients, packaging, utilities, wages, or ad spend</p>
          </div>
          {correcting && (
            <button type="button" className="link-btn" onClick={() => setCorrecting(null)}>Cancel</button>
          )}
        </div>

        <div className="form-grid">
          <div className="field-group">
            <label htmlFor="exp-date" className="field-label">Business Date</label>
            <input id="exp-date" type="date" required value={businessDate} onChange={(e) => setBusinessDate(e.target.value)} className="field-input" />
          </div>
          <div className="field-group">
            <label htmlFor="exp-cat" className="field-label">Category</label>
            <select id="exp-cat" value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)} className="field-select">
              {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
            </select>
          </div>
          <div className="field-group">
            <label htmlFor="exp-amt" className="field-label">Amount (₹)</label>
            <input id="exp-amt" type="number" min="0" step="0.01" required placeholder="0.00" value={amountRupees} onChange={(e) => setAmountRupees(e.target.value)} className="field-input" />
          </div>
          <div className="field-group">
            <label htmlFor="exp-method" className="field-label">Payment Method</label>
            <select id="exp-method" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as ExpensePaymentMethod)} className="field-select">
              {METHODS.map((m) => <option key={m} value={m}>{METHOD_LABELS[m]}</option>)}
            </select>
          </div>
          <div className="field-group">
            <label htmlFor="exp-notes" className="field-label">Vendor / Details</label>
            <input id="exp-notes" type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Milk & beans supplier" className="field-input" />
          </div>
          {correcting && (
            <div className="field-group">
              <label htmlFor="exp-void" className="field-label">Correction Reason (required)</label>
              <input id="exp-void" type="text" required value={voidReason} onChange={(e) => setVoidReason(e.target.value)} className="field-input" />
            </div>
          )}
        </div>

        <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end' }}>
          <button type="submit" className="btn-primary" disabled={busy || !data.migrationApplied}>
            {busy ? 'Saving…' : correcting ? 'Save Correction' : 'Add Expense'}
          </button>
        </div>
      </form>

      <section className="panel">
        <div className="panel-header"><h2 className="panel-title">Expenses Ledger ({month})</h2></div>
        {data.expenses.length === 0 ? (
          <div className="empty-box">No expenses recorded for {month}.</div>
        ) : (
          <section className="table-wrapper" tabIndex={0}  aria-label="Expenses table">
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
                    <td><strong>{exp.businessDate}</strong></td>
                    <td>{CATEGORY_LABELS[exp.category] ?? exp.category}</td>
                    <td>{METHOD_LABELS[exp.paymentMethod] ?? exp.paymentMethod}</td>
                    <td>{exp.notes || '—'}{exp.isVoided ? ` (Voided: ${exp.voidReason})` : ''}</td>
                    <td>
                      <span className={`status-pill ${exp.isVoided ? 'pill-danger' : exp.replacesExpenseId ? 'pill-warn' : 'pill-ok'}`}>
                        {exp.isVoided ? 'Voided' : exp.replacesExpenseId ? 'Corrected' : 'Active'}
                      </span>
                    </td>
                    <td className="num"><strong>{formatInr(exp.amountPaise)}</strong></td>
                    <td>
                      {!exp.isVoided && (
                        <button
                          type="button"
                          className="link-btn"
                          style={{ minHeight: 30, padding: '3px 10px' }}
                          onClick={() => {
                            setCorrecting(exp);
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
    </AppShell>
  );
}
