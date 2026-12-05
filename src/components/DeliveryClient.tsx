'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type {
  DeliveryCellStatus,
  DeliveryDailyRecord,
  DeliveryEntryStatus,
  DeliveryPlatform,
  DeliveryWorkspacePayload,
} from '@/backend/modules/delivery/types';

function formatInr(paise: number | null): string {
  if (paise === null) return '—';
  const rupees = paise / 100;
  return Number.isInteger(rupees)
    ? `₹${rupees.toLocaleString('en-IN')}`
    : `₹${rupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function defaultSourceLabel(platform: DeliveryPlatform): string {
  return platform === 'zomato'
    ? 'Zomato Business Reports · Total sales'
    : 'Swiggy Partner · Total sales';
}

function cellPill(status: DeliveryCellStatus): { label: string; className: string } {
  switch (status) {
    case 'recorded':
      return { label: 'Recorded', className: 'status-pill pill-ok' };
    case 'confirmed_zero':
      return { label: 'Confirmed ₹0', className: 'status-pill pill-warn' };
    case 'closed':
      return { label: 'Closed', className: 'status-pill pill-muted' };
    case 'missing':
      return { label: 'Missing', className: 'status-pill pill-danger' };
    case 'inactive':
      return { label: 'Inactive', className: 'status-pill pill-muted' };
    case 'before_start':
      return { label: 'Before start', className: 'status-pill pill-muted' };
  }
}

const NAV_MODULES = [
  { name: 'Dashboard', href: '/', active: false, state: 'Approved' },
  { name: 'Sales & Counter', href: '/sales', active: false, state: 'Approved' },
  { name: 'Menu', href: '/menu', active: false, state: 'Approved' },
  { name: 'Delivery', href: '/delivery', active: true, state: 'Active' },
  { name: 'Customers', href: '/customers', active: false, state: 'Ready' },
  { name: 'Loyalty', href: null, active: false, state: 'Queued' },
  { name: 'Expenses', href: null, active: false, state: 'Queued' },
  { name: 'Growth', href: null, active: false, state: 'Queued' },
  { name: 'Inventory', href: null, active: false, state: 'Queued' },
  { name: 'Reports', href: null, active: false, state: 'Queued' },
  { name: 'Settings', href: null, active: false, state: 'Queued' },
];

export default function DeliveryClient({ initialData }: { initialData: DeliveryWorkspacePayload }) {
  const router = useRouter();
  const [data, setData] = useState<DeliveryWorkspacePayload>(initialData);
  const [month, setMonth] = useState(initialData.month);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Entry editor state
  const [editingOpen, setEditingOpen] = useState(false);
  const [entryDate, setEntryDate] = useState(initialData.todayIst);
  const [entryPlatform, setEntryPlatform] = useState<DeliveryPlatform>('zomato');
  const [entryStatus, setEntryStatus] = useState<DeliveryEntryStatus>('recorded');
  const [entrySalesRupees, setEntrySalesRupees] = useState('');
  const [entryOrderCount, setEntryOrderCount] = useState('');
  const [entrySourceLabel, setEntrySourceLabel] = useState(defaultSourceLabel('zomato'));
  const [entryNotes, setEntryNotes] = useState('');

  async function refreshWorkspace(targetMonth = month) {
    const res = await fetch(`/api/delivery?month=${encodeURIComponent(targetMonth)}`, {
      cache: 'no-store',
    });
    if (res.status === 401) {
      router.replace('/login');
      return;
    }
    if (res.ok) {
      const json = (await res.json()) as DeliveryWorkspacePayload;
      setData(json);
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace('/login');
    router.refresh();
  }

  function openEntryEditor(
    date: string,
    platform: DeliveryPlatform,
    existing: DeliveryDailyRecord | null,
  ) {
    setEntryDate(date);
    setEntryPlatform(platform);
    setEntryStatus(existing?.status ?? 'recorded');
    setEntrySalesRupees(
      existing && existing.reportedSalesPaise !== null
        ? String(existing.reportedSalesPaise / 100)
        : '',
    );
    setEntryOrderCount(
      existing && existing.orderCount !== null ? String(existing.orderCount) : '',
    );
    setEntrySourceLabel(existing?.sourceLabel || defaultSourceLabel(platform));
    setEntryNotes(existing?.notes || '');
    setErrorMsg(null);
    setEditingOpen(true);
  }

  async function handleSaveEntry(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      let reportedSalesPaise: number | null = null;
      let orderCount: number | null = null;

      if (entryStatus === 'recorded') {
        const rupees = Number(entrySalesRupees);
        if (entrySalesRupees.trim() === '' || Number.isNaN(rupees) || rupees < 0) {
          throw new Error('Enter a valid reported sales amount in ₹.');
        }
        reportedSalesPaise = Math.round(rupees * 100);
        if (entryOrderCount.trim() !== '') {
          const cnt = Number(entryOrderCount);
          if (!Number.isInteger(cnt) || cnt < 0) {
            throw new Error('Delivered order count must be a whole number (0 or greater).');
          }
          orderCount = cnt;
        }
      }

      const res = await fetch('/api/delivery/entries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessDate: entryDate,
          platform: entryPlatform,
          status: entryStatus,
          reportedSalesPaise,
          orderCount,
          sourceLabel: entrySourceLabel,
          notes: entryNotes,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not save daily entry.');
      setEditingOpen(false);
      setStatusMsg(`Saved ${entryPlatform} entry for ${entryDate}.`);
      await refreshWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePlatformSave(
    platform: DeliveryPlatform,
    isActive: boolean,
    startDate: string,
  ) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/delivery/platforms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform, isActive, startDate }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not update platform.');
      setStatusMsg(`Updated ${platform} settings.`);
      await refreshWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Platform update failed.');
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
            <h1>Delivery Reports · Manual Daily Entry</h1>
            <p>
              Phase 1: Reported delivery sales (file import &amp; payout reconciliation queued) ·{' '}
              <strong>{data.missingCount} missing active-platform day(s)</strong>
            </p>
          </div>

          <div className="topbar-controls">
            <div className="control-group">
              <label htmlFor="del-month">Month</label>
              <input
                id="del-month"
                type="month"
                value={month}
                onChange={(e) => {
                  setMonth(e.target.value);
                  refreshWorkspace(e.target.value);
                }}
              />
            </div>

            <button
              type="button"
              disabled={!data.migrationApplied}
              onClick={() => openEntryEditor(data.todayIst, 'zomato', null)}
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
              + Record Daily Entry
            </button>

            <button type="button" className="link-btn" onClick={handleLogout}>
              Sign out
            </button>
          </div>
        </header>

        <main style={{ padding: '20px 24px 36px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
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

          {/* Platform activation & start dates */}
          <section className="panel" aria-label="Platform activation and start dates">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Platform Activation &amp; Start Dates</h2>
                <p className="panel-sub">
                  Inactive platforms and dates before the start date do not trigger missing-report alerts.
                </p>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px' }}>
              {data.platforms.map((p) => (
                <div
                  key={p.platform}
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: '10px',
                    padding: '12px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <strong>{p.label}</strong>
                    <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                      Start: {p.startDate}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <input
                      type="date"
                      aria-label={`${p.label} start date`}
                      value={p.startDate}
                      disabled={busy || !data.migrationApplied}
                      onChange={(e) => handlePlatformSave(p.platform, p.isActive, e.target.value)}
                      style={{ fontSize: '0.78rem', padding: '4px 6px', borderRadius: '6px', border: '1px solid var(--border)' }}
                    />
                    <button
                      type="button"
                      className="link-btn"
                      disabled={busy || !data.migrationApplied}
                      onClick={() => handlePlatformSave(p.platform, !p.isActive, p.startDate)}
                    >
                      {p.isActive ? 'Active (Pause)' : 'Inactive (Activate)'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Daily Entry Form */}
          {editingOpen && (
            <form onSubmit={handleSaveEntry} className="panel" aria-label="Daily delivery entry form">
              <div className="panel-header">
                <h2 className="panel-title">Record / Replace Daily Delivery Entry</h2>
                <button type="button" className="link-btn" onClick={() => setEditingOpen(false)}>
                  Cancel
                </button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Business Date (IST)</label>
                  <input
                    type="date"
                    required
                    max={data.todayIst}
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Platform</label>
                  <select
                    value={entryPlatform}
                    onChange={(e) => {
                      const nextPlat = e.target.value as DeliveryPlatform;
                      setEntryPlatform(nextPlat);
                      setEntrySourceLabel(defaultSourceLabel(nextPlat));
                    }}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                  >
                    <option value="zomato">Zomato</option>
                    <option value="swiggy">Swiggy</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Status</label>
                  <select
                    value={entryStatus}
                    onChange={(e) => setEntryStatus(e.target.value as DeliveryEntryStatus)}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                  >
                    <option value="recorded">Recorded</option>
                    <option value="confirmed_zero">Confirmed ₹0</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>

                {entryStatus === 'recorded' && (
                  <>
                    <div>
                      <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Reported Sales (₹)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        required
                        value={entrySalesRupees}
                        onChange={(e) => setEntrySalesRupees(e.target.value)}
                        style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Delivered Orders (optional)</label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        placeholder="Optional"
                        value={entryOrderCount}
                        onChange={(e) => setEntryOrderCount(e.target.value)}
                        style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Source Label</label>
                      <input
                        type="text"
                        value={entrySourceLabel}
                        onChange={(e) => setEntrySourceLabel(e.target.value)}
                        style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                      />
                    </div>
                  </>
                )}
              </div>
              <div style={{ marginTop: '14px', display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="submit"
                  disabled={busy}
                  style={{
                    border: 0,
                    background: 'var(--accent)',
                    color: '#fff',
                    borderRadius: '8px',
                    padding: '9px 16px',
                    fontWeight: 600,
                  }}
                >
                  {busy ? 'Saving…' : 'Save Daily Entry'}
                </button>
              </div>
            </form>
          )}

          {/* Coverage Matrix */}
          <section className="panel" aria-label="Daily delivery coverage matrix">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Daily Coverage Matrix ({month})</h2>
                <p className="panel-sub">Future dates are excluded; editing a day replaces its values cleanly.</p>
              </div>
            </div>

            {data.matrix.length === 0 ? (
              <div className="empty-box">No past or current dates in the selected month.</div>
            ) : (
              <div className="table-wrapper" tabIndex={0} role="region" aria-label="Delivery coverage table">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Zomato</th>
                      <th>Swiggy</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.matrix.map((row) => {
                      const zPill = cellPill(row.zomato.cellStatus);
                      const sPill = cellPill(row.swiggy.cellStatus);
                      return (
                        <tr key={row.businessDate}>
                          <td><strong>{row.businessDate}</strong></td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                              <div>
                                <span className={zPill.className}>{zPill.label}</span>
                                {row.zomato.record && row.zomato.cellStatus === 'recorded' && (
                                  <div style={{ fontSize: '0.78rem', marginTop: 4 }}>
                                    <strong>{formatInr(row.zomato.record.reportedSalesPaise)}</strong> ·{' '}
                                    {row.zomato.record.orderCount ?? 'Orders —'} ·{' '}
                                    <span style={{ color: 'var(--ink-muted)' }}>{row.zomato.record.sourceLabel}</span>
                                  </div>
                                )}
                              </div>
                              <button
                                type="button"
                                className="link-btn"
                                disabled={!data.migrationApplied}
                                onClick={() => openEntryEditor(row.businessDate, 'zomato', row.zomato.record)}
                              >
                                {row.zomato.record ? 'Edit' : 'Record'}
                              </button>
                            </div>
                          </td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                              <div>
                                <span className={sPill.className}>{sPill.label}</span>
                                {row.swiggy.record && row.swiggy.cellStatus === 'recorded' && (
                                  <div style={{ fontSize: '0.78rem', marginTop: 4 }}>
                                    <strong>{formatInr(row.swiggy.record.reportedSalesPaise)}</strong> ·{' '}
                                    {row.swiggy.record.orderCount ?? 'Orders —'} ·{' '}
                                    <span style={{ color: 'var(--ink-muted)' }}>{row.swiggy.record.sourceLabel}</span>
                                  </div>
                                )}
                              </div>
                              <button
                                type="button"
                                className="link-btn"
                                disabled={!data.migrationApplied}
                                onClick={() => openEntryEditor(row.businessDate, 'swiggy', row.swiggy.record)}
                              >
                                {row.swiggy.record ? 'Edit' : 'Record'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </main>
      </div>
    </div>
  );
}
