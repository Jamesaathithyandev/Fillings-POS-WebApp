'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { QrGrowthAnalyticsPayload } from '@/backend/modules/growth/qrAnalytics';
import type { GrowthWorkspacePayload } from '@/backend/modules/growth/service';
import QrGrowthDashboard from './QrGrowthDashboard';
import {
  AD_CHANNELS,
  AD_CHANNEL_LABELS,
  type AdChannel,
} from '@/backend/modules/growth/roiConfig';
import type { CampaignRoiResult, ConfidenceLevel } from '@/backend/modules/growth/roi';
import AppShell, { formatInr } from './AppShell';
import './operations.css';

function confidencePillClass(c: ConfidenceLevel): string {
  if (c === 'high') return 'status-pill pill-ok';
  if (c === 'medium') return 'status-pill pill-amber';
  return 'status-pill pill-muted';
}

function signalPillClass(signal: CampaignRoiResult['signal']): string {
  if (signal === 'Likely worked') return 'status-pill pill-ok';
  if (signal === "Likely didn't") return 'status-pill pill-red';
  return 'status-pill pill-muted';
}

function monthBounds(ym: string): { start: string; end: string } {
  const [y, m] = ym.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    start: `${ym}-01`,
    end: `${ym}-${String(lastDay).padStart(2, '0')}`,
  };
}

function currentMonthIst(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());
}

export default function GrowthClient({
  initialData,
  initialQrAnalytics,
  initialTab = 'ads',
}: {
  initialData: GrowthWorkspacePayload;
  initialQrAnalytics?: QrGrowthAnalyticsPayload;
  initialTab?: 'ads' | 'qr';
}) {
  const router = useRouter();
  const [viewTab, setViewTab] = useState<'ads' | 'qr'>(initialTab);
  const [data, setData] = useState(initialData);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialData.campaigns[0]?.id ?? null,
  );

  // Add campaign form state
  const initMonth = currentMonthIst();
  const initBounds = monthBounds(initMonth);
  const [channel, setChannel] = useState<AdChannel>('meta');
  const [monthPreset, setMonthPreset] = useState(initMonth);
  const [startDate, setStartDate] = useState(initBounds.start);
  const [endDate, setEndDate] = useState(initBounds.end);
  const [spendRupees, setSpendRupees] = useState('');
  const [notes, setNotes] = useState('');

  // Gross margin setting
  const [marginInput, setMarginInput] = useState(String(initialData.settings.grossMarginPct));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function refreshWorkspace(selectFirst = false) {
    const res = await fetch('/api/growth', { cache: 'no-store' });
    if (res.status === 401) {
      router.replace('/login');
      return;
    }
    if (!res.ok) throw new Error('Could not refresh Ad Performance.');
    const next = (await res.json()) as GrowthWorkspacePayload;
    setData(next);
    if (selectFirst || !next.campaigns.some((c) => c.id === selectedId)) {
      setSelectedId(next.campaigns[0]?.id ?? null);
    }
  }

  function applyMonthPreset(ym: string) {
    setMonthPreset(ym);
    if (/^\d{4}-\d{2}$/.test(ym)) {
      const b = monthBounds(ym);
      setStartDate(b.start);
      setEndDate(b.end);
    }
  }

  async function handleAddCampaign(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');

    const spendNum = Number(spendRupees);
    if (!startDate || !endDate) {
      setError('Select both start and end dates.');
      return;
    }
    if (endDate < startDate) {
      setError('End date must be on or after the start date.');
      return;
    }
    if (!Number.isFinite(spendNum) || spendNum <= 0) {
      setError('Spend must be greater than ₹0.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/growth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel,
          startDate,
          endDate,
          spendPaise: Math.round(spendNum * 100),
          notes,
        }),
      });
      if (res.status === 401) {
        router.replace('/login');
        return;
      }
      const body = (await res.json()) as { error?: string; id?: string };
      if (!res.ok) throw new Error(body.error || 'Could not save campaign.');
      setSpendRupees('');
      setNotes('');
      setMessage('Campaign added and ROI calculated.');
      await refreshWorkspace(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save campaign.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteCampaign(id: string) {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const res = await fetch(`/api/growth/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.status === 401) {
        router.replace('/login');
        return;
      }
      if (!res.ok) throw new Error('Could not delete campaign.');
      setMessage('Campaign removed.');
      await refreshWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete campaign.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveMargin(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    const val = Number(marginInput);
    if (!Number.isFinite(val) || val <= 0 || val > 100) {
      setError('Gross margin % must be between 1 and 100.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/growth/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grossMarginPct: val,
          carryoverDays: data.settings.carryoverDays,
        }),
      });
      if (res.status === 401) {
        router.replace('/login');
        return;
      }
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not save margin.');
      setMessage('Gross margin updated and ROI recalculated.');
      await refreshWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save margin.');
    } finally {
      setBusy(false);
    }
  }

  const selected = data.campaigns.find((c) => c.id === selectedId) ?? data.campaigns[0] ?? null;
  const maxChartPaise = selected
    ? Math.max(
        1,
        ...selected.dailySeries.flatMap((d) => [d.actualRevenuePaise, d.baselineRevenuePaise]),
      )
    : 1;

  return (
    <AppShell
      activePath="/growth"
      title={viewTab === 'qr' ? 'Growth · QR Orders & Attribution' : 'Ad Performance'}
      subtitle={
        viewTab === 'qr'
          ? 'Analyze discovery sources, tracked campaigns, combos & offers, mascot suggestions, and funnel conversion in Asia/Kolkata time.'
          : 'Add ad spend by platform and compare sales against same-weekday baselines.'
      }
      controls={
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className={viewTab === 'qr' ? 'btn-primary' : 'btn-secondary'}
              onClick={() => {
                setViewTab('qr');
                if (typeof window !== 'undefined') {
                  window.history.replaceState(null, '', '/growth?tab=qr');
                }
              }}
            >
              QR Orders
            </button>
            <button
              type="button"
              className={viewTab === 'ads' ? 'btn-primary' : 'btn-secondary'}
              onClick={() => {
                setViewTab('ads');
                if (typeof window !== 'undefined') {
                  window.history.replaceState(null, '', '/growth');
                }
              }}
            >
              Ad Campaigns &amp; ROI
            </button>
          </div>

          {viewTab === 'ads' && (
            <form onSubmit={handleSaveMargin} className="ops-row" style={{ alignItems: 'flex-end' }}>
              <label className="control-group" style={{ fontSize: '0.78rem' }}>
                Gross Margin %
                <input
                  type="number"
                  min={1}
                  max={100}
                  step="0.5"
                  value={marginInput}
                  onChange={(e) => setMarginInput(e.target.value)}
                  style={{ width: 84 }}
                />
              </label>
              <button type="submit" className="btn-secondary" disabled={busy}>
                Update
              </button>
            </form>
          )}
        </div>
      }
    >
      {viewTab === 'qr' && initialQrAnalytics ? (
        <QrGrowthDashboard initialAnalytics={initialQrAnalytics} />
      ) : (
        <>
      {data.note && (
        <div className="banner-warn" role="status">
          {data.note}
        </div>
      )}
      {error && (
        <div className="banner-error" role="alert">
          {error}
        </div>
      )}
      {message && (
        <div className="banner-ok" role="status">
          {message}
        </div>
      )}

      {/* Channel summary cards */}
      <section className="ops-metrics" aria-label="Channel summaries">
        {data.channelSummaries.map((ch) => (
          <article key={ch.channel} className="panel ops-metric">
            <span>{AD_CHANNEL_LABELS[ch.channel]}</span>
            <strong>{ch.totalSpendPaise > 0 ? formatInr(ch.totalSpendPaise) : '₹0'}</strong>
            <small>
              {ch.campaignCount === 0
                ? 'No campaigns yet'
                : `Avg ROI: ${ch.averageRoi !== null ? `${ch.averageRoi.toFixed(2)}×` : '—'} · ${ch.latestRecommendation ?? '—'}`}
            </small>
          </article>
        ))}
      </section>

      {initialQrAnalytics && initialQrAnalytics.promoCodes.length > 0 && (
        <section
          className="panel"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            borderColor: 'var(--accent)',
            background: 'var(--accent-soft)',
          }}
          aria-label="Top walk-in promo code summary"
        >
          <div>
            <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--accent-deep)' }}>
              Top Walk-in Promo Code (Today · QR Orders)
            </div>
            <strong style={{ fontSize: '0.96rem' }}>
              {initialQrAnalytics.promoCodes[0].promoCode} ({initialQrAnalytics.promoCodes[0].ruleName}) —{' '}
              {initialQrAnalytics.promoCodes[0].walkinOrders} walk-ins ·{' '}
              {initialQrAnalytics.promoCodes[0].firstVisitWalkins} 1st-time guests ·{' '}
              {formatInr(initialQrAnalytics.promoCodes[0].netSalesPaise)} sales
            </strong>
          </div>
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              setViewTab('qr');
              if (typeof window !== 'undefined') {
                window.history.replaceState(null, '', '/growth?tab=qr');
              }
            }}
          >
            View All Promo Codes &amp; Sources →
          </button>
        </section>
      )}

      {/* Add campaign form */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Add Ad Spend / Campaign</h2>
            <p className="panel-sub">
              Pick a full month or custom dates (e.g. Fri–Sun). Carryover window: +
              {data.settings.carryoverDays} days.
            </p>
          </div>
        </div>
        <form onSubmit={handleAddCampaign} className="form-grid">
          <div className="field-group">
            <label htmlFor="ad-channel" className="field-label">
              Channel
            </label>
            <select
              id="ad-channel"
              className="field-select"
              value={channel}
              onChange={(e) => setChannel(e.target.value as AdChannel)}
            >
              {AD_CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {AD_CHANNEL_LABELS[c]}
                </option>
              ))}
            </select>
          </div>

          <div className="field-group">
            <label htmlFor="ad-month" className="field-label">
              Month Preset
            </label>
            <input
              id="ad-month"
              type="month"
              className="field-input"
              value={monthPreset}
              onChange={(e) => applyMonthPreset(e.target.value)}
            />
          </div>

          <div className="field-group">
            <label htmlFor="ad-start" className="field-label">
              Start Date
            </label>
            <input
              id="ad-start"
              type="date"
              className="field-input"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              required
            />
          </div>

          <div className="field-group">
            <label htmlFor="ad-end" className="field-label">
              End Date
            </label>
            <input
              id="ad-end"
              type="date"
              className="field-input"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              required
            />
          </div>

          <div className="field-group">
            <label htmlFor="ad-spend" className="field-label">
              Spend (₹)
            </label>
            <input
              id="ad-spend"
              type="number"
              min="1"
              step="1"
              placeholder="e.g. 3000"
              className="field-input"
              value={spendRupees}
              onChange={(e) => setSpendRupees(e.target.value)}
              required
            />
          </div>

          <div className="field-group">
            <label htmlFor="ad-notes" className="field-label">
              Notes (optional)
            </label>
            <input
              id="ad-notes"
              type="text"
              placeholder="e.g. Weekend reel boost"
              className="field-input"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <div className="field-group" style={{ justifyContent: 'flex-end' }}>
            <button type="submit" className="btn-primary" disabled={busy || !data.migrationApplied}>
              {busy ? 'Saving…' : 'Add Campaign'}
            </button>
          </div>
        </form>
      </section>

      {/* Campaigns table */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Campaigns</h2>
            <p className="panel-sub">Click a campaign to inspect daily actual vs. baseline sales</p>
          </div>
        </div>

        {data.campaigns.length === 0 ? (
          <div className="empty-box">
            No ad campaigns recorded yet. Add your first campaign above to see incremental lift and
            ROI.
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Channel</th>
                  <th>Dates (+{data.settings.carryoverDays}d)</th>
                  <th>Spend</th>
                  <th>Incremental Rev</th>
                  <th>ROI / ₹ per ₹1</th>
                  <th>New Cust.</th>
                  <th>Confidence</th>
                  <th>Recommendation</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.campaigns.map((c) => {
                  const isSel = selected?.id === c.id;
                  return (
                    <tr
                      key={c.id}
                      onClick={() => setSelectedId(c.id)}
                      style={{
                        cursor: 'pointer',
                        background: isSel ? 'var(--accent-soft)' : undefined,
                      }}
                    >
                      <td>
                        <strong>{AD_CHANNEL_LABELS[c.channel]}</strong>
                        {c.notes && <div className="field-hint">{c.notes}</div>}
                      </td>
                      <td>
                        {c.startDate} → {c.endDate}
                        <div className="field-hint">Window thru {c.windowEndDate}</div>
                      </td>
                      <td>{formatInr(c.spendPaise)}</td>
                      <td>
                        <strong>
                          {c.incrementalRevenuePaise >= 0 ? '+' : '−'}
                          {formatInr(Math.abs(c.incrementalRevenuePaise))}
                        </strong>
                        <div className="field-hint">
                          {c.orderLift >= 0 ? '+' : ''}
                          {c.orderLift} orders
                        </div>
                      </td>
                      <td>
                        <strong>{c.roi !== null ? `${c.roi.toFixed(2)}×` : '—'}</strong>
                        <div className="field-hint">
                          {c.revenuePerRupee !== null ? `₹${c.revenuePerRupee.toFixed(2)} / ₹1` : '—'}
                        </div>
                      </td>
                      <td>{c.newCustomersCount !== null ? c.newCustomersCount : '—'}</td>
                      <td>
                        <span className={confidencePillClass(c.confidence)}>{c.confidence}</span>
                        {c.overlapNote && (
                          <div className="field-hint" style={{ color: 'var(--red)' }}>
                            {c.overlapNote}
                          </div>
                        )}
                      </td>
                      <td>
                        <span className={signalPillClass(c.signal)}>{c.signal}</span>
                        <div className="field-hint">{c.recommendation}</div>
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => handleDeleteCampaign(c.id)}
                          disabled={busy}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Campaign detail chart */}
      {selected && (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">
                Daily Actual vs. Baseline · {AD_CHANNEL_LABELS[selected.channel]} ({selected.startDate}{' '}
                → {selected.windowEndDate})
              </h2>
              <p className="panel-sub">
                Actual: {formatInr(selected.actualRevenuePaise)} ({selected.actualOrders} orders) vs.
                Baseline: {formatInr(selected.baselineRevenuePaise)} ({selected.baselineOrders} orders)
              </p>
            </div>
            <span className={signalPillClass(selected.signal)}>{selected.signal}</span>
          </div>

          {selected.confidenceReasons.length > 0 && (
            <div className="field-hint" style={{ marginBottom: 12 }}>
              Notes: {selected.confidenceReasons.join(' · ')}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {selected.dailySeries.map((day) => {
              const actualPct = Math.round((day.actualRevenuePaise / maxChartPaise) * 100);
              const basePct = Math.round((day.baselineRevenuePaise / maxChartPaise) * 100);
              return (
                <div key={day.date} style={{ display: 'grid', gridTemplateColumns: '96px 1fr 130px', gap: 10, alignItems: 'center', fontSize: '0.8rem' }}>
                  <strong>{day.date}</strong>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div style={{ height: 8, background: 'var(--surface-muted)', borderRadius: 99, overflow: 'hidden' }}>
                      <div style={{ width: `${actualPct}%`, height: '100%', background: 'var(--accent)' }} title={`Actual: ${formatInr(day.actualRevenuePaise)}`} />
                    </div>
                    <div style={{ height: 6, background: 'var(--surface-muted)', borderRadius: 99, overflow: 'hidden' }}>
                      <div style={{ width: `${basePct}%`, height: '100%', background: 'var(--ink-muted)' }} title={`Baseline: ${formatInr(day.baselineRevenuePaise)}`} />
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <strong>{formatInr(day.actualRevenuePaise)}</strong>
                    <div className="field-hint">base {formatInr(day.baselineRevenuePaise)}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* How this is calculated */}
      <section className="panel">
        <h2 className="panel-title" style={{ marginBottom: 6 }}>
          How this is calculated
        </h2>
        <p className="field-hint" style={{ margin: 0, lineHeight: 1.55 }}>
          Each campaign compares sales during its run plus a {data.settings.carryoverDays}-day
          carryover window against the average of the <strong>same weekdays</strong> over the
          previous 4 weeks (excluding days inside other campaigns). Incremental gross profit uses your{' '}
          {data.settings.grossMarginPct}% gross margin setting, and ROI = incremental gross profit ÷
          ad spend. Meta and Google campaigns track counter/walk-in bills and first-time customers;
          Swiggy and Zomato campaigns use your Delivery Reports data.{' '}
          <strong>Estimate only, not proof:</strong> weather, holidays, and organic word-of-mouth
          also move daily sales, so budget changes are capped at ±20% per step.
        </p>
      </section>
        </>
      )}
    </AppShell>
  );
}
