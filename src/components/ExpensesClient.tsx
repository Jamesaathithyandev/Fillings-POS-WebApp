'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import AppShell, { formatInr } from '@/components/AppShell';
import type {
  ExpenseCategory,
  ExpensePaymentMethod,
  ExpenseRow,
  ExpensesWorkspacePayload,
} from '@/backend/modules/expenses/service';

const CATEGORIES: ExpenseCategory[] = [
  'rent',
  'utilities',
  'wages',
  'ingredients',
  'packaging',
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
      subtitle={`Monthly totals by category · Ad spend here feeds Growth & Reports · Total: ${formatInr(data.totalActivePaise)}`}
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
      {data.note && <div className="empty-box">{data.note}</div>}
      {errorMsg && <div className="empty-box" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>{errorMsg}</div>}
      {statusMsg && <div className="empty-box" style={{ background: 'var(--ok-bg)', color: 'var(--ok)' }}>{statusMsg}</div>}

      <section className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        <div className="kpi-card highlight">
          <div className="kpi-label"><span>Month Total</span></div>
          <div className="kpi-value">{formatInr(data.totalActivePaise)}</div>
        </div>
        {data.categoryTotals.map((c) => (
          <div key={c.category} className="kpi-card">
            <div className="kpi-label"><span style={{ textTransform: 'capitalize' }}>{c.category.replace('_', ' ')}</span></div>
            <div className="kpi-value" style={{ fontSize: '1.25rem' }}>{formatInr(c.totalPaise)}</div>
          </div>
        ))}
      </section>

      <form onSubmit={handleSubmit} className="panel">
        <div className="panel-header">
          <h2 className="panel-title">{correcting ? 'Correct Expense (Voids Prior Row)' : 'Record Expense'}</h2>
          {correcting && (
            <button type="button" className="link-btn" onClick={() => setCorrecting(null)}>Cancel</button>
          )}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
          <div>
            <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Date</label>
            <input type="date" required value={businessDate} onChange={(e) => setBusinessDate(e.target.value)} style={{ width: '100%', padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
          </div>
          <div>
            <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Category</label>
            <select value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)} style={{ width: '100%', padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }}>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}
            </select>
          </div>
          <div>
            <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Amount (₹)</label>
            <input type="number" min="0" step="0.01" required value={amountRupees} onChange={(e) => setAmountRupees(e.target.value)} style={{ width: '100%', padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
          </div>
          <div>
            <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Payment Method</label>
            <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as ExpensePaymentMethod)} style={{ width: '100%', padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }}>
              {METHODS.map((m) => <option key={m} value={m}>{m.replace('_', ' ')}</option>)}
            </select>
          </div>
          <div>
            <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Vendor / Notes</label>
            <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Details" style={{ width: '100%', padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
          </div>
          {correcting && (
            <div>
              <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Correction Reason (required)</label>
              <input type="text" required value={voidReason} onChange={(e) => setVoidReason(e.target.value)} style={{ width: '100%', padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
            </div>
          )}
        </div>
        <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
          <button type="submit" disabled={busy || !data.migrationApplied} style={{ border: 0, background: 'var(--accent)', color: '#fff', borderRadius: 8, padding: '8px 14px', fontWeight: 600 }}>
            {busy ? 'Saving…' : correcting ? 'Save Correction' : 'Add Expense'}
          </button>
        </div>
      </form>

      <section className="panel">
        <div className="panel-header"><h2 className="panel-title">Expenses in {month}</h2></div>
        {data.expenses.length === 0 ? (
          <div className="empty-box">No expenses recorded for {month}.</div>
        ) : (
          <div className="table-wrapper" tabIndex={0} role="region" aria-label="Expenses table">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Category</th>
                  <th>Method</th>
                  <th>Notes</th>
                  <th>Status</th>
                  <th className="num">Amount</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.expenses.map((exp) => (
                  <tr key={exp.id} style={exp.isVoided ? { opacity: 0.55 } : undefined}>
                    <td>{exp.businessDate}</td>
                    <td style={{ textTransform: 'capitalize' }}>{exp.category.replace('_', ' ')}</td>
                    <td style={{ textTransform: 'uppercase' }}>{exp.paymentMethod}</td>
                    <td>{exp.notes || '—'}{exp.isVoided ? ` (Voided: ${exp.voidReason})` : ''}</td>
                    <td>{exp.isVoided ? 'Voided' : exp.replacesExpenseId ? 'Corrected' : 'Active'}</td>
                    <td className="num">{formatInr(exp.amountPaise)}</td>
                    <td>
                      {!exp.isVoided && (
                        <button
                          type="button"
                          className="link-btn"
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
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AppShell>
  );
}
