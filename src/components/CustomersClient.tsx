'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import AppShell, { formatInr } from '@/components/AppShell';
import type {
  CustomerDirectoryPayload,
  CustomerHistoryPayload,
  CustomerProfile,
} from '@/backend/modules/customers/types';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'FC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function CustomersClient({ initialData }: { initialData: CustomerDirectoryPayload }) {
  const router = useRouter();
  const [data, setData] = useState<CustomerDirectoryPayload>(initialData);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [duplicateProfile, setDuplicateProfile] = useState<CustomerProfile | null>(null);

  const [history, setHistory] = useState<CustomerHistoryPayload | null>(null);

  async function refreshDirectory(q = search) {
    const res = await fetch(`/api/customers?q=${encodeURIComponent(q)}`, { cache: 'no-store' });
    if (res.status === 401) {
      router.replace('/login');
      return;
    }
    if (res.ok) {
      setData((await res.json()) as CustomerDirectoryPayload);
    }
  }

  async function handleCreateCustomer(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setDuplicateProfile(null);
    try {
      const res = await fetch('/api/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, phone, notes }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
        existingCustomer?: CustomerProfile;
      };
      if (res.status === 409 && body.code === 'DUPLICATE_PHONE' && body.existingCustomer) {
        setDuplicateProfile(body.existingCustomer);
        setErrorMsg(body.error || 'Duplicate phone number.');
        return;
      }
      if (!res.ok) throw new Error(body.error || 'Could not add customer.');
      setName('');
      setPhone('');
      setNotes('');
      setShowAdd(false);
      setStatusMsg('Customer profile added.');
      await refreshDirectory();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function openHistory(customerId: string) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/customers/${customerId}/history`, { cache: 'no-store' });
      if (res.status === 401) {
        router.replace('/login');
        return;
      }
      if (!res.ok) throw new Error('Could not load customer purchase history.');
      setHistory((await res.json()) as CustomerHistoryPayload);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Load failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell
      activePath="/customers"
      title="Walk-in Customers"
      subtitle="Customer directory, visit days, loyalty balance, and full bill history"
      controls={
        <>
          <div className="control-group">
            <label htmlFor="cust-search">Search</label>
            <input
              id="cust-search"
              type="search"
              placeholder="Name or phone…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                refreshDirectory(e.target.value);
              }}
            />
          </div>

          <button
            type="button"
            className="btn-primary"
            disabled={!data.migrationApplied}
            onClick={() => {
              setShowAdd((p) => !p);
              setDuplicateProfile(null);
            }}
          >
            + New Customer
          </button>
        </>
      }
    >
      {data.note && <div className="alert-banner info">{data.note}</div>}
      {errorMsg && (
        <div role="alert" className="alert-banner danger">
          {errorMsg}
          {duplicateProfile && (
            <div style={{ marginTop: 8 }}>
              Existing profile: <strong>{duplicateProfile.name}</strong> ({duplicateProfile.phoneDisplay}){' '}
              <button
                type="button"
                className="link-btn"
                style={{ minHeight: 30, padding: '2px 10px' }}
                onClick={() => openHistory(duplicateProfile.id)}
              >
                View History
              </button>
            </div>
          )}
        </div>
      )}
      {statusMsg && <div role="status" className="alert-banner ok">{statusMsg}</div>}

      <div className="workspace-grid">
        <div className="primary-stack">
          {showAdd && (
            <form onSubmit={handleCreateCustomer} className="panel" aria-label="New customer form">
              <div className="panel-header">
                <h2 className="panel-title">Add Walk-in Customer</h2>
                <button type="button" className="link-btn" onClick={() => setShowAdd(false)}>Cancel</button>
              </div>
              <div className="form-grid">
                <div className="field-group">
                  <label htmlFor="cust-name" className="field-label">Customer Name</label>
                  <input id="cust-name" type="text" required value={name} onChange={(e) => setName(e.target.value)} className="field-input" />
                </div>
                <div className="field-group">
                  <label htmlFor="cust-phone" className="field-label">Mobile Number (10 digits)</label>
                  <input id="cust-phone" type="tel" inputMode="numeric" required placeholder="+91 98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} className="field-input" />
                </div>
                <div className="field-group">
                  <label htmlFor="cust-notes" className="field-label">Private Notes (optional)</label>
                  <input id="cust-notes" type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className="field-input" />
                </div>
              </div>
              <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end' }}>
                <button type="submit" className="btn-primary" disabled={busy}>
                  {busy ? 'Saving…' : 'Save Customer'}
                </button>
              </div>
            </form>
          )}

          <section className="panel" aria-label="Customer directory">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Walk-in Directory ({data.customers.length})</h2>
                <p className="panel-sub">Select any customer to inspect visit history and loyalty points</p>
              </div>
            </div>

            {data.customers.length === 0 ? (
              <div className="empty-box">
                No customer profiles yet. Add a customer here or directly while finishing a bill on Counter Billing.
              </div>
            ) : (
              <div className="table-wrapper" tabIndex={0} role="region" aria-label="Customer directory table">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Customer</th>
                      <th>Phone</th>
                      <th className="num">Visit Days</th>
                      <th className="num">Paid Bills</th>
                      <th className="num">Total Spend</th>
                      <th>Last Visit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.customers.map((c) => (
                      <tr key={c.id} className="clickable" onClick={() => openHistory(c.id)}>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <span
                              style={{
                                width: 32,
                                height: 32,
                                borderRadius: 999,
                                background: 'var(--accent-soft)',
                                color: 'var(--accent-deep)',
                                fontWeight: 800,
                                fontSize: '0.76rem',
                                display: 'inline-grid',
                                placeItems: 'center',
                                flexShrink: 0,
                              }}
                            >
                              {getInitials(c.name)}
                            </span>
                            <div>
                              <strong>{c.name}</strong>
                              <div className="field-hint">{c.loyaltyBalance ?? 0} pts</div>
                            </div>
                          </div>
                        </td>
                        <td>{c.phoneDisplay}</td>
                        <td className="num">{c.visitDays}</td>
                        <td className="num">{c.linkedBills}</td>
                        <td className="num"><strong>{formatInr(c.totalSpendPaise)}</strong></td>
                        <td>{c.lastVisitDate ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        <aside className="context-rail" aria-label="Customer purchase history">
          <section className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">
                  {history ? history.customer.name : 'Purchase History'}
                </h2>
                <p className="panel-sub">
                  {history
                    ? `${history.customer.phoneDisplay} · ${history.customer.visitDays} visit(s), ${history.customer.linkedBills} bill(s) · ${history.loyalty.pointsBalance} pts`
                    : 'Select any customer row'}
                </p>
              </div>
            </div>

            {!history ? (
              <div className="empty-box">Click a customer in the directory to view linked bills and loyalty activity.</div>
            ) : history.bills.length === 0 ? (
              <div className="empty-box">No linked bills recorded for this customer yet.</div>
            ) : (
              <div className="attention-list">
                {history.bills.map((b) => (
                  <div key={b.id} className="attention-item">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <strong>{b.billNumber}</strong>
                      <span className={`status-pill ${b.status === 'paid' ? 'pill-ok' : 'pill-warn'}`}>
                        {b.status === 'paid' ? 'Paid' : 'Refunded'}
                      </span>
                    </div>
                    <div className="attention-item-detail" style={{ marginTop: 4 }}>
                      {b.businessDate} · {b.paymentTender.toUpperCase()} · <strong>{formatInr(b.totalPaise)}</strong>
                    </div>
                    <div className="attention-item-detail" style={{ marginTop: 4 }}>
                      {b.items.map((i) => `${i.quantity}× ${i.itemName}`).join(', ')}
                    </div>
                  </div>
                ))}
                {history.loyalty.ledger.length > 0 && (
                  <div style={{ marginTop: 8 }}>
                    <strong style={{ fontSize: '0.84rem' }}>Loyalty Activity ({history.loyalty.pointsBalance} pts)</strong>
                    {history.loyalty.ledger.map((l) => (
                      <div key={l.id} className="metric-row" style={{ fontSize: '0.78rem' }}>
                        <span>{l.note || l.entryType}</span>
                        <strong>{l.pointsDelta >= 0 ? `+${l.pointsDelta}` : l.pointsDelta} pts</strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </aside>
      </div>
    </AppShell>
  );
}
