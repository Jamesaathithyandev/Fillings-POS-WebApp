'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { APP_NAV } from '@/lib/nav';
import type {
  CustomerDirectoryPayload,
  CustomerHistoryPayload,
  CustomerProfile,
} from '@/backend/modules/customers/types';

function formatInr(paise: number | null): string {
  if (paise === null) return '—';
  const rupees = paise / 100;
  return Number.isInteger(rupees)
    ? `₹${rupees.toLocaleString('en-IN')}`
    : `₹${rupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const NAV_MODULES = APP_NAV.map((item) => ({
  ...item,
  active: item.href === '/customers',
}));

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

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace('/login');
    router.refresh();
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
    <div className="app-shell">
      <aside className="left-rail" aria-label="Workspace navigation">
        <div className="brand-mark">
          <div className="brand-dot" aria-hidden="true">F</div>
          <div>
            <div className="brand-title">Fillings Cafe</div>
            <div className="brand-sub">Owner POS · INR</div>
          </div>
        </div>
        <ul className="nav-list">
          {NAV_MODULES.map((item) => (
            <li key={item.name} className={`nav-item${item.active ? ' active' : ''}`}>
              {item.href ? (
                <Link href={item.href} style={{ color: 'inherit', textDecoration: 'none', flex: 1 }}>
                  {item.name}
                </Link>
              ) : (
                <span>{item.name}</span>
              )}
              {!item.active && <span className="nav-tag">{item.state}</span>}
            </li>
          ))}
        </ul>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="topbar-title">
            <h1>Walk-in Customers</h1>
            <p>Directory, visit days, and purchase history (loyalty &amp; messaging queued)</p>
          </div>

          <div className="topbar-controls">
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
              disabled={!data.migrationApplied}
              onClick={() => {
                setShowAdd((p) => !p);
                setDuplicateProfile(null);
              }}
              style={{
                border: 0,
                background: 'var(--accent)',
                color: '#fff',
                borderRadius: '8px',
                padding: '6px 12px',
                fontSize: '0.82rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              + New Customer
            </button>

            <button type="button" className="link-btn" onClick={handleLogout}>
              Sign out
            </button>
          </div>
        </header>

        <main className="workspace-grid">
          <div className="primary-stack">
            {data.note && <div className="empty-box">{data.note}</div>}
            {errorMsg && (
              <div
                role="alert"
                style={{
                  background: 'var(--danger-bg)',
                  color: 'var(--danger)',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  fontSize: '0.84rem',
                }}
              >
                {errorMsg}
                {duplicateProfile && (
                  <div style={{ marginTop: 6 }}>
                    Existing profile: <strong>{duplicateProfile.name}</strong> ({duplicateProfile.phoneDisplay}){' '}
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => openHistory(duplicateProfile.id)}
                    >
                      View History
                    </button>
                  </div>
                )}
              </div>
            )}
            {statusMsg && (
              <div
                role="status"
                style={{
                  background: 'var(--ok-bg)',
                  color: 'var(--ok)',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  fontSize: '0.84rem',
                }}
              >
                {statusMsg}
              </div>
            )}

            {showAdd && (
              <form onSubmit={handleCreateCustomer} className="panel" aria-label="New customer form">
                <div className="panel-header">
                  <h2 className="panel-title">Add Walk-in Customer</h2>
                  <button type="button" className="link-btn" onClick={() => setShowAdd(false)}>
                    Cancel
                  </button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
                  <div>
                    <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Name</label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Mobile Number (10 digits)</label>
                    <input
                      type="tel"
                      required
                      placeholder="+91 98765 43210"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Notes (optional)</label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                    />
                  </div>
                </div>
                <div style={{ marginTop: '12px', display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="submit"
                    disabled={busy}
                    style={{ border: 0, background: 'var(--accent)', color: '#fff', borderRadius: '8px', padding: '8px 14px', fontWeight: 600 }}
                  >
                    {busy ? 'Saving…' : 'Save Customer'}
                  </button>
                </div>
              </form>
            )}

            <section className="panel" aria-label="Customer directory">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Walk-in Directory ({data.customers.length})</h2>
                  <p className="panel-sub">Click a customer to inspect visit days and full purchase history</p>
                </div>
              </div>

              {data.customers.length === 0 ? (
                <div className="empty-box">No customer profiles yet. Add one here or during checkout on /sales.</div>
              ) : (
                <div className="table-wrapper" tabIndex={0} role="region" aria-label="Customer directory table">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Name</th>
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
                          <td><strong>{c.name}</strong></td>
                          <td>{c.phoneDisplay}</td>
                          <td className="num">{c.visitDays}</td>
                          <td className="num">{c.linkedBills}</td>
                          <td className="num">{formatInr(c.totalSpendPaise)}</td>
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
                      ? `${history.customer.phoneDisplay} · ${history.customer.visitDays} visit day(s), ${history.customer.linkedBills} paid bill(s) · ${history.loyalty.pointsBalance} pts`
                      : 'Select any customer row'}
                  </p>
                </div>
              </div>

              {!history ? (
                <div className="empty-box">Click a customer in the directory to view linked bills (including refunded bills).</div>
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
        </main>
      </div>
    </div>
  );
}
