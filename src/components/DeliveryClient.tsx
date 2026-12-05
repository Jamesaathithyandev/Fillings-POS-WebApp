'use client';

import { PagedItems } from './WorkspaceUI';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import AppShell, { formatInr } from '@/components/AppShell';
import type {
  DeliveryCellStatus,
  DeliveryDailyRecord,
  DeliveryEntryStatus,
  DeliveryPlatform,
  DeliveryWorkspacePayload,
} from '@/backend/modules/delivery/types';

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

export default function DeliveryClient({ initialData }: { initialData: DeliveryWorkspacePayload }) {
  const router = useRouter();
  const [data, setData] = useState<DeliveryWorkspacePayload>(initialData);
  const [month, setMonth] = useState(initialData.month);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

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
    <AppShell
      activePath="/delivery"
      title="Delivery Reports"
      subtitle={`Daily reported Swiggy & Zomato sales · ${data.missingCount} missing active-platform day(s)`}
      controls={
        <>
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
            className="btn-primary"
            disabled={!data.migrationApplied}
            onClick={() => openEntryEditor(data.todayIst, 'zomato', null)}
          >
            + Record Daily Entry
          </button>
        </>
      }
    >
      {data.note && <div className="alert-banner info">{data.note}</div>}
      {errorMsg && <div role="alert" className="alert-banner danger">{errorMsg}</div>}
      {statusMsg && <div role="status" className="alert-banner ok">{statusMsg}</div>}

      <section className="panel" aria-label="Platform activation and start dates">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Platform Activation &amp; Start Dates</h2>
            <p className="panel-sub">
              Inactive platforms and dates before the start date stay excluded from missing-report alerts.
            </p>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 12 }}>
          {data.platforms.map((p) => (
            <div
              key={p.platform}
              style={{
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-md)',
                padding: '14px 16px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 'var(--round)',
                    background: p.platform === 'zomato' ? 'var(--yellow)' : 'var(--orange)',
                    flexShrink: 0,
                  }}
                />
                <div>
                  <strong>{p.label}</strong>
                  <div className="field-hint">Start date: {p.startDate}</div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  type="date"
                  aria-label={`${p.label} start date`}
                  value={p.startDate}
                  disabled={busy || !data.migrationApplied}
                  onChange={(e) => handlePlatformSave(p.platform, p.isActive, e.target.value)}
                  className="field-input"
                  style={{ minHeight: 34, padding: '4px 8px', width: 'auto', fontSize: '0.8rem' }}
                />
                <button
                  type="button"
                  className={p.isActive ? 'btn-amber' : 'btn-secondary'}
                  style={{ minHeight: 34, padding: '4px 12px', fontSize: '0.78rem' }}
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

      {editingOpen && (
        <form onSubmit={handleSaveEntry} className="panel" aria-label="Daily delivery entry form">
          <div className="panel-header">
            <h2 className="panel-title">Record / Replace Daily Delivery Entry</h2>
            <button type="button" className="link-btn" onClick={() => setEditingOpen(false)}>Cancel</button>
          </div>
          <div className="form-grid">
            <div className="field-group">
              <label htmlFor="delivery-entryDate" className="field-label">Business Date (IST)</label>
              <input id="delivery-entryDate"
                type="date"
                required
                max={data.todayIst}
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                className="field-input"
              />
            </div>
            <div className="field-group">
              <label htmlFor="delivery-entryPlatform" className="field-label">Platform</label>
              <select id="delivery-entryPlatform"
                value={entryPlatform}
                onChange={(e) => {
                  const nextPlat = e.target.value as DeliveryPlatform;
                  setEntryPlatform(nextPlat);
                  setEntrySourceLabel(defaultSourceLabel(nextPlat));
                }}
                className="field-select"
              >
                <option value="zomato">Zomato</option>
                <option value="swiggy">Swiggy</option>
              </select>
            </div>
            <div className="field-group">
              <label htmlFor="delivery-entryStatus" className="field-label">Day Status</label>
              <select id="delivery-entryStatus"
                value={entryStatus}
                onChange={(e) => setEntryStatus(e.target.value as DeliveryEntryStatus)}
                className="field-select"
              >
                <option value="recorded">Recorded Sales</option>
                <option value="confirmed_zero">Confirmed ₹0</option>
                <option value="closed">Closed</option>
              </select>
            </div>

            {entryStatus === 'recorded' && (
              <>
                <div className="field-group">
                  <label htmlFor="delivery-entrySalesRupees" className="field-label">Reported Sales (₹)</label>
                  <input id="delivery-entrySalesRupees"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={entrySalesRupees}
                    onChange={(e) => setEntrySalesRupees(e.target.value)}
                    className="field-input"
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="delivery-entryOrderCount" className="field-label">Delivered Orders (optional)</label>
                  <input id="delivery-entryOrderCount"
                    type="number"
                    min="0"
                    step="1"
                    placeholder="Optional"
                    value={entryOrderCount}
                    onChange={(e) => setEntryOrderCount(e.target.value)}
                    className="field-input"
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="delivery-entrySourceLabel" className="field-label">Source Label</label>
                  <input id="delivery-entrySourceLabel"
                    type="text"
                    value={entrySourceLabel}
                    onChange={(e) => setEntrySourceLabel(e.target.value)}
                    className="field-input"
                  />
                </div>
              </>
            )}
          </div>
          <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save Daily Entry'}
            </button>
          </div>
        </form>
      )}

      <section className="panel" aria-label="Daily delivery coverage matrix">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Daily Coverage Matrix ({month})</h2>
            <p className="panel-sub">Future dates are excluded; editing a day replaces its prior entry cleanly.</p>
          </div>
        </div>

        {data.matrix.length === 0 ? (
          <div className="empty-box">No past or current dates in the selected month.</div>
        ) : (
          <section className="table-wrapper" tabIndex={0}  aria-label="Delivery coverage table">
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: '16%' }}>Date</th>
                  <th style={{ width: '42%' }}>Zomato</th>
                  <th style={{ width: '42%' }}>Swiggy</th>
                </tr>
              </thead>
              <PagedItems table columns={3} filter="Search delivery coverage">
                {data.matrix.map((row) => {
                  const zPill = cellPill(row.zomato.cellStatus);
                  const sPill = cellPill(row.swiggy.cellStatus);
                  return (
                    <tr key={row.businessDate}>
                      <td><strong>{row.businessDate}</strong></td>
                      <td>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                          <span className={zPill.className}>{zPill.label}</span>
                          {row.zomato.record && row.zomato.cellStatus === 'recorded' && (
                            <span style={{ fontSize: '0.82rem' }}>
                              <strong>{formatInr(row.zomato.record.reportedSalesPaise)}</strong> ·{' '}
                              {row.zomato.record.orderCount ?? '—'} ord
                            </span>
                          )}
                          <button
                            type="button"
                            className="link-btn"
                            style={{ minHeight: 30, padding: '3px 10px', fontSize: '0.76rem' }}
                            disabled={!data.migrationApplied}
                            onClick={() => openEntryEditor(row.businessDate, 'zomato', row.zomato.record)}
                          >
                            {row.zomato.record ? 'Edit' : 'Record'}
                          </button>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                          <span className={sPill.className}>{sPill.label}</span>
                          {row.swiggy.record && row.swiggy.cellStatus === 'recorded' && (
                            <span style={{ fontSize: '0.82rem' }}>
                              <strong>{formatInr(row.swiggy.record.reportedSalesPaise)}</strong> ·{' '}
                              {row.swiggy.record.orderCount ?? '—'} ord
                            </span>
                          )}
                          <button
                            type="button"
                            className="link-btn"
                            style={{ minHeight: 30, padding: '3px 10px', fontSize: '0.76rem' }}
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
              </PagedItems>
            </table>
          </section>
        )}
      </section>
    </AppShell>
  );
}
