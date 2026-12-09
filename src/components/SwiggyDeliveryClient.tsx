'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import AppShell, { formatInr } from '@/components/AppShell';
import DeliveryTabs, { deliveryCellPill } from '@/components/DeliveryTabs';
import { PagedItems } from '@/components/WorkspaceUI';
import type {
  DeliveryDailyRecord,
  DeliveryEntryStatus,
  DeliveryWorkspacePayload,
} from '@/backend/modules/delivery/types';

export default function SwiggyDeliveryClient({
  initialData,
}: {
  initialData: DeliveryWorkspacePayload;
}) {
  const router = useRouter();
  const [data, setData] = useState<DeliveryWorkspacePayload>(initialData);
  const [month, setMonth] = useState(initialData.month);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [editingOpen, setEditingOpen] = useState(false);
  const [entryDate, setEntryDate] = useState(initialData.todayIst);
  const [entryStatus, setEntryStatus] = useState<DeliveryEntryStatus>('recorded');
  const [entrySalesRupees, setEntrySalesRupees] = useState('');
  const [entryOrderCount, setEntryOrderCount] = useState('');
  const [entrySourceLabel, setEntrySourceLabel] = useState('Swiggy Partner · Total sales');
  const [entryNotes, setEntryNotes] = useState('');

  const swiggySetting = data.platforms.find((p) => p.platform === 'swiggy') ?? {
    platform: 'swiggy' as const,
    label: 'Swiggy',
    isActive: false,
    startDate: data.todayIst,
  };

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

  function openEntryEditor(date: string, existing: DeliveryDailyRecord | null) {
    setEntryDate(date);
    setEntryStatus(existing?.status ?? 'recorded');
    setEntrySalesRupees(
      existing && existing.reportedSalesPaise !== null
        ? String(existing.reportedSalesPaise / 100)
        : '',
    );
    setEntryOrderCount(
      existing && existing.orderCount !== null ? String(existing.orderCount) : '',
    );
    setEntrySourceLabel(existing?.sourceLabel || 'Swiggy Partner · Total sales');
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
          throw new Error('Enter a valid Swiggy sales amount in ₹.');
        }
        reportedSalesPaise = Math.round(rupees * 100);
        if (entryOrderCount.trim() !== '') {
          const cnt = Number(entryOrderCount);
          if (!Number.isInteger(cnt) || cnt < 0) {
            throw new Error('Delivered order count must be a whole number.');
          }
          orderCount = cnt;
        }
      }

      const res = await fetch('/api/delivery/entries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessDate: entryDate,
          platform: 'swiggy',
          status: entryStatus,
          reportedSalesPaise,
          orderCount,
          sourceLabel: entrySourceLabel,
          notes: entryNotes,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not save Swiggy daily entry.');
      setEditingOpen(false);
      setStatusMsg(`Saved Swiggy entry for ${entryDate}.`);
      await refreshWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePlatformSave(isActive: boolean, startDate: string) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/delivery/platforms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform: 'swiggy', isActive, startDate }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not update Swiggy setting.');
      setStatusMsg('Updated Swiggy platform setting.');
      await refreshWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell
      activePath="/delivery/swiggy"
      title="Swiggy Orders & Daily Coverage"
      subtitle="Dedicated Swiggy workspace inside Delivery"
      controls={
        <>
          <div className="control-group">
            <label htmlFor="swg-month">Month</label>
            <input
              id="swg-month"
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
            onClick={() => openEntryEditor(data.todayIst, null)}
          >
            + Record Swiggy Day
          </button>
        </>
      }
    >
      {data.note && <div className="alert-banner info">{data.note}</div>}
      {errorMsg && <div role="alert" className="alert-banner danger">{errorMsg}</div>}
      {statusMsg && <div role="status" className="alert-banner ok">{statusMsg}</div>}

      <DeliveryTabs active="swiggy" />

      <section className="panel" aria-label="Swiggy file import availability">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Swiggy Order History Excel Upload</h2>
            <p className="panel-sub">Awaiting verified Swiggy Partner export sample</p>
          </div>
          <span className="status-pill pill-muted">Sample Needed</span>
        </div>
        <div className="alert-banner info" style={{ marginBottom: 0 }}>
          <strong>Swiggy file import is not configured yet:</strong> Share a verified Swiggy order
          history Excel (<code>.xlsx</code>) or CSV export sample so Swiggy columns and calculations
          can be mapped cleanly without guessing. Meanwhile, Swiggy activation and daily sales
          entries below remain active.
        </div>
      </section>

      <section className="panel" aria-label="Swiggy activation and start date">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Swiggy Platform Status</h2>
            <p className="panel-sub">
              Swiggy stays excluded from missing-report alerts while inactive or before start date.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              type="date"
              aria-label="Swiggy start date"
              value={swiggySetting.startDate}
              disabled={busy || !data.migrationApplied}
              onChange={(e) => handlePlatformSave(swiggySetting.isActive, e.target.value)}
              className="field-input"
              style={{ width: 'auto' }}
            />
            <button
              type="button"
              className={swiggySetting.isActive ? 'btn-amber' : 'btn-secondary'}
              disabled={busy || !data.migrationApplied}
              onClick={() => handlePlatformSave(!swiggySetting.isActive, swiggySetting.startDate)}
            >
              {swiggySetting.isActive ? 'Swiggy Active (Pause)' : 'Swiggy Inactive (Activate)'}
            </button>
          </div>
        </div>
      </section>

      {editingOpen && (
        <form onSubmit={handleSaveEntry} className="panel" aria-label="Swiggy daily entry form">
          <div className="panel-header">
            <h2 className="panel-title">Record / Replace Swiggy Daily Entry</h2>
            <button type="button" className="link-btn" onClick={() => setEditingOpen(false)}>
              Cancel
            </button>
          </div>
          <div className="form-grid">
            <div className="field-group">
              <label htmlFor="swg-entryDate" className="field-label">Business Date (IST)</label>
              <input
                id="swg-entryDate"
                type="date"
                required
                max={data.todayIst}
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                className="field-input"
              />
            </div>
            <div className="field-group">
              <label htmlFor="swg-entryStatus" className="field-label">Day Status</label>
              <select
                id="swg-entryStatus"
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
                  <label htmlFor="swg-entrySales" className="field-label">Reported Sales (₹)</label>
                  <input
                    id="swg-entrySales"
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
                  <label htmlFor="swg-entryOrders" className="field-label">
                    Delivered Orders (optional)
                  </label>
                  <input
                    id="swg-entryOrders"
                    type="number"
                    min="0"
                    step="1"
                    value={entryOrderCount}
                    onChange={(e) => setEntryOrderCount(e.target.value)}
                    className="field-input"
                  />
                </div>
              </>
            )}
          </div>
          <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save Swiggy Entry'}
            </button>
          </div>
        </form>
      )}

      <section className="panel" aria-label="Swiggy daily coverage">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Swiggy Daily Log ({month})</h2>
            <p className="panel-sub">Manual daily Swiggy entries stored cleanly per date.</p>
          </div>
        </div>
        {data.matrix.length === 0 ? (
          <div className="empty-box">No past or current dates in the selected month.</div>
        ) : (
          <div className="table-wrapper" tabIndex={0}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Status</th>
                  <th>Reported Sales</th>
                  <th>Orders</th>
                  <th>Source</th>
                  <th>Action</th>
                </tr>
              </thead>
              <PagedItems table columns={6} filter="Search Swiggy dates">
                {data.matrix.map((row) => {
                  const pill = deliveryCellPill(row.swiggy.cellStatus);
                  const rec = row.swiggy.record;
                  return (
                    <tr key={row.businessDate}>
                      <td><strong>{row.businessDate}</strong></td>
                      <td><span className={pill.className}>{pill.label}</span></td>
                      <td>{rec && rec.status === 'recorded' ? formatInr(rec.reportedSalesPaise) : '—'}</td>
                      <td>{rec?.orderCount ?? '—'}</td>
                      <td>{rec?.sourceLabel || '—'}</td>
                      <td>
                        <button
                          type="button"
                          className="link-btn"
                          style={{ minHeight: 30, padding: '3px 10px', fontSize: '0.76rem' }}
                          disabled={!data.migrationApplied}
                          onClick={() => openEntryEditor(row.businessDate, rec)}
                        >
                          {rec ? 'Edit' : 'Record'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </PagedItems>
            </table>
          </div>
        )}
      </section>
    </AppShell>
  );
}
