'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type {
  QrDatePreset,
  QrDimensionRow,
  QrGrowthAnalyticsPayload,
  QrOrderInspectorRow,
} from '@/backend/modules/growth/qrAnalytics';
import { formatInr } from './AppShell';

type DimensionTab = 'discovery' | 'promos' | 'campaigns' | 'entry_points' | 'visit_history';
type SortKey = 'net_sales' | 'paid_orders' | 'avg_bill';

function statusPillClass(st: QrOrderInspectorRow['status']): string {
  if (st === 'paid') return 'status-pill pill-ok';
  if (st === 'unpaid') return 'status-pill pill-amber';
  if (st === 'cancelled' || st === 'refunded') return 'status-pill pill-red';
  return 'status-pill pill-muted';
}

export default function QrGrowthDashboard({
  initialAnalytics,
}: {
  initialAnalytics: QrGrowthAnalyticsPayload;
}) {
  const router = useRouter();
  const [analytics, setAnalytics] = useState<QrGrowthAnalyticsPayload>(initialAnalytics);
  const [preset, setPreset] = useState<QrDatePreset>(initialAnalytics.range.preset);
  const [customFrom, setCustomFrom] = useState(initialAnalytics.range.fromDate);
  const [customTo, setCustomTo] = useState(initialAnalytics.range.toDate);
  const [loading, setLoading] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  const [dimTab, setDimTab] = useState<DimensionTab>('discovery');
  const [sortBy, setSortBy] = useState<SortKey>('net_sales');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');

  const [inspectorTitle, setInspectorTitle] = useState<string | null>(null);
  const [inspectorOrderIds, setInspectorOrderIds] = useState<string[]>([]);

  async function loadRange(nextPreset: QrDatePreset, f?: string, t?: string) {
    setLoading(true);
    setErrMsg('');
    try {
      const p = new URLSearchParams();
      p.set('preset', nextPreset);
      if (nextPreset === 'custom') {
        p.set('from', f ?? customFrom);
        p.set('to', t ?? customTo);
      }
      const res = await fetch(`/api/growth/qr?${p.toString()}`, { cache: 'no-store' });
      if (res.status === 401) {
        router.replace('/login');
        return;
      }
      if (!res.ok) throw new Error('Could not load QR ordering analytics.');
      const next = (await res.json()) as QrGrowthAnalyticsPayload;
      setAnalytics(next);
      setPreset(next.range.preset);
      setCustomFrom(next.range.fromDate);
      setCustomTo(next.range.toDate);
      setInspectorTitle(null);
      setInspectorOrderIds([]);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Failed to refresh QR analytics.');
    } finally {
      setLoading(false);
    }
  }

  const activeDimRows: QrDimensionRow[] = useMemo(() => {
    const raw =
      dimTab === 'discovery'
        ? analytics.dimensions.discoverySources
        : dimTab === 'promos'
          ? analytics.promoCodes.map((p) => ({
              key: p.key,
              label: `${p.promoCode} — ${p.ruleName}`,
              badge: p.attributionLabel,
              paidOrders: p.paidOrders,
              firstVisitPaidOrders: p.firstVisitWalkins,
              unpaidOrders: p.unpaidOrders,
              cancelledOrders: 0,
              refundedOrders: 0,
              netSalesPaise: p.netSalesPaise,
              averageBillPaise: p.averageBillPaise,
              shareOfPaidPct:
                analytics.kpis.paidOrders > 0
                  ? Math.round((p.paidOrders / analytics.kpis.paidOrders) * 100)
                  : 0,
              orderIds: p.orderIds,
            }))
          : dimTab === 'campaigns'
            ? analytics.dimensions.campaigns
            : dimTab === 'entry_points'
              ? analytics.dimensions.entryPoints
              : analytics.dimensions.visitHistory;

    return [...raw].sort((a, b) => {
      const mul = sortDir === 'desc' ? -1 : 1;
      const valA =
        sortBy === 'paid_orders'
          ? a.paidOrders
          : sortBy === 'avg_bill'
            ? a.averageBillPaise
            : a.netSalesPaise;
      const valB =
        sortBy === 'paid_orders'
          ? b.paidOrders
          : sortBy === 'avg_bill'
            ? b.averageBillPaise
            : b.netSalesPaise;
      if (valA !== valB) return (valA - valB) * mul;
      return (a.paidOrders - b.paidOrders) * mul;
    });
  }, [analytics.dimensions, dimTab, sortBy, sortDir]);

  const maxTrendPaise = Math.max(1, ...analytics.dailyTrend.map((d) => d.netSalesPaise));
  const maxDiscSalesPaise = Math.max(
    1,
    ...analytics.dimensions.discoverySources
      .filter((r) => !r.key.startsWith('__'))
      .map((r) => r.netSalesPaise),
  );

  const inspectedOrders = useMemo(() => {
    if (!inspectorTitle || inspectorOrderIds.length === 0) return [];
    const set = new Set(inspectorOrderIds);
    return analytics.orders.filter((o) => set.has(o.id));
  }, [inspectorTitle, inspectorOrderIds, analytics.orders]);

  function openInspector(title: string, orderIds: string[]) {
    setInspectorTitle(title);
    setInspectorOrderIds(orderIds);
  }

  function toggleSort(nextKey: SortKey) {
    if (sortBy === nextKey) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(nextKey);
      setSortDir('desc');
    }
  }

  const { kpis, funnel, surveyRates, trackingStatus } = analytics;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* IST Date Filters */}
      <section className="panel">
        <div className="panel-header" style={{ marginBottom: 10 }}>
          <div>
            <h2 className="panel-title">QR Orders &amp; Discovery Insights</h2>
            <p className="panel-sub">
              Showing {analytics.range.fromDate} → {analytics.range.toDate} (Asia/Kolkata IST). Preview sessions never count.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            {(
              [
                ['today', 'Today'],
                ['7d', 'Last 7 Days'],
                ['month', 'This Month'],
                ['custom', 'Custom'],
              ] as const
            ).map(([pKey, pLabel]) => (
              <button
                key={pKey}
                type="button"
                disabled={loading}
                className={preset === pKey ? 'btn-primary' : 'btn-secondary'}
                style={{ minHeight: 34, padding: '5px 12px', fontSize: '0.82rem' }}
                onClick={() => {
                  if (pKey === 'custom') setPreset('custom');
                  else void loadRange(pKey);
                }}
              >
                {pLabel}
              </button>
            ))}
          </div>
        </div>

        {preset === 'custom' && (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 6 }}>
            <div className="field-group">
              <label htmlFor="qr-from-date" className="field-label">From (IST)</label>
              <input
                id="qr-from-date"
                type="date"
                className="field-input"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
              />
            </div>
            <div className="field-group">
              <label htmlFor="qr-to-date" className="field-label">To (IST)</label>
              <input
                id="qr-to-date"
                type="date"
                className="field-input"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn-primary"
              disabled={loading}
              onClick={() => void loadRange('custom', customFrom, customTo)}
            >
              {loading ? 'Loading…' : 'Apply Dates'}
            </button>
          </div>
        )}

        {errMsg && (
          <div className="banner-error" role="alert" style={{ marginTop: 10 }}>
            {errMsg}
          </div>
        )}
        {trackingStatus.note && (
          <div className="banner-warn" style={{ marginTop: 10 }}>
            {trackingStatus.note}
          </div>
        )}
      </section>

      {/* Top KPI Cards */}
      <section className="ops-metrics" aria-label="QR order KPIs">
        <article className="panel ops-metric">
          <span>Paid QR Orders</span>
          <strong>{kpis.paidOrders}</strong>
          <small>
            {kpis.unpaidOrders} unpaid active · {kpis.cancelledOrders} cancelled
            {kpis.refundedOrders > 0 ? ` · ${kpis.refundedOrders} refunded` : ''}
          </small>
        </article>
        <article className="panel ops-metric">
          <span>Net QR Sales (Paid)</span>
          <strong>{formatInr(kpis.netSalesPaise)}</strong>
          <small>Excludes unpaid, cancelled &amp; refunded bills</small>
        </article>
        <article className="panel ops-metric">
          <span>Average Paid Bill</span>
          <strong>{formatInr(kpis.averagePaidBillPaise)}</strong>
          <small>
            {kpis.firstVisitPaidOrders} paid orders reported First Visit ({formatInr(kpis.firstVisitNetSalesPaise)})
          </small>
        </article>
        <article className="panel ops-metric">
          <span>Discounts &amp; Deal Savings</span>
          <strong>{formatInr(kpis.staffDiscountsGivenPaise)}</strong>
          <small>
            Staff-approved discounts · Menu deals saved {formatInr(kpis.menuDealSavingsPaise)}
          </small>
        </article>
      </section>

      {/* Conversion Funnel */}
      <section className="panel" aria-label="QR ordering funnel">
        <div className="panel-header" style={{ marginBottom: 10 }}>
          <div>
            <h2 className="panel-title">Menu Visit → Placed → Paid Funnel</h2>
            <p className="panel-sub">
              Sessions track browser visits separately from placed orders — anonymous sessions are never labelled unique customers.
            </p>
          </div>
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: 12,
          }}
        >
          <div style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 12, background: 'var(--surface-muted)' }}>
            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--ink-muted)' }}>
              1. {funnel.visits.label}
            </div>
            <div style={{ fontSize: '1.45rem', fontWeight: 900, margin: '4px 0' }}>
              {funnel.visits.count === null ? 'Not tracked' : funnel.visits.count}
            </div>
            <div className="field-hint">{funnel.visits.definition}</div>
          </div>

          <div style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 12, background: 'var(--surface-muted)' }}>
            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--ink-muted)' }}>
              2. {funnel.placed.label}
            </div>
            <div style={{ fontSize: '1.45rem', fontWeight: 900, margin: '4px 0' }}>
              {funnel.placed.count}{' '}
              {funnel.placed.conversionFromVisitsPct !== null && (
                <span style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--accent)' }}>
                  ({funnel.placed.conversionFromVisitsPct}% of visits)
                </span>
              )}
            </div>
            <div className="field-hint">{funnel.placed.definition}</div>
          </div>

          <div style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 12, background: 'var(--surface-muted)' }}>
            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--ink-muted)' }}>
              3. {funnel.paid.label}
            </div>
            <div style={{ fontSize: '1.45rem', fontWeight: 900, margin: '4px 0' }}>
              {funnel.paid.count}{' '}
              {funnel.paid.conversionFromPlacedPct !== null && (
                <span style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--ok)' }}>
                  ({funnel.paid.conversionFromPlacedPct}% of placed)
                </span>
              )}
            </div>
            <div className="field-hint">{funnel.paid.definition}</div>
          </div>
        </div>
      </section>

      {/* Ranked Discovery Source Bars + Daily Sales Trend */}
      <div className="rankings-grid">
        <section className="panel" aria-label="First-time and all guest discovery bars">
          <div className="panel-header" style={{ marginBottom: 10 }}>
            <div>
              <h2 className="panel-title">How Guests Discovered Fillings</h2>
              <p className="panel-sub">
                Discovery answer rate: {surveyRates.discovery.responseRatePct === null ? '—' : `${surveyRates.discovery.responseRatePct}%`}{' '}
                ({surveyRates.discovery.answered}/{surveyRates.discovery.enabledOrders} orders where enabled · {surveyRates.discovery.skipped} skipped · {surveyRates.discovery.unanswered} unanswered)
              </p>
            </div>
          </div>

          {analytics.dimensions.discoverySources.length === 0 ? (
            <div className="empty-box">No QR orders in this date range yet.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {analytics.dimensions.discoverySources.map((src) => {
                const pct = Math.round((src.netSalesPaise / maxDiscSalesPaise) * 100);
                return (
                  <button
                    key={src.key}
                    type="button"
                    onClick={() => openInspector(`Discovery · ${src.label}`, src.orderIds)}
                    style={{
                      textAlign: 'left',
                      background: 'var(--surface-muted)',
                      border: '1px solid var(--border)',
                      borderRadius: 10,
                      padding: '8px 10px',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: '0.84rem' }}>
                      <strong>
                        {src.label}
                        {src.isArchived && ' (Archived)'}
                      </strong>
                      <span>
                        <strong>{formatInr(src.netSalesPaise)}</strong> · {src.paidOrders} paid
                        {src.firstVisitPaidOrders > 0 ? ` (${src.firstVisitPaidOrders} 1st visit)` : ''}
                      </span>
                    </div>
                    {src.historicalLabels && src.historicalLabels.length > 0 && (
                      <div className="field-hint">
                        Previously named: {src.historicalLabels.join(', ')}
                      </div>
                    )}
                    <div style={{ height: 7, background: '#fff', borderRadius: 99, overflow: 'hidden', marginTop: 6 }}>
                      <div style={{ width: `${Math.max(src.netSalesPaise > 0 ? 4 : 0, pct)}%`, height: '100%', background: 'var(--accent)' }} />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="panel" aria-label="Daily QR sales trend">
          <div className="panel-header" style={{ marginBottom: 10 }}>
            <div>
              <h2 className="panel-title">Daily QR Sales Trend (IST)</h2>
              <p className="panel-sub">
                First-Visit response rate: {surveyRates.firstVisit.responseRatePct === null ? '—' : `${surveyRates.firstVisit.responseRatePct}%`}{' '}
                ({surveyRates.firstVisit.answeredFirstVisit} first visit · {surveyRates.firstVisit.answeredReturning} returning · {surveyRates.firstVisit.skipped} skipped)
              </p>
            </div>
          </div>
          {analytics.dailyTrend.length === 0 ? (
            <div className="empty-box">No days selected.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 320, overflowY: 'auto' }}>
              {analytics.dailyTrend.map((d) => {
                const wPct = Math.round((d.netSalesPaise / maxTrendPaise) * 100);
                return (
                  <div
                    key={d.date}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '94px 1fr 145px',
                      gap: 10,
                      alignItems: 'center',
                      fontSize: '0.8rem',
                    }}
                  >
                    <strong>{d.date}</strong>
                    <div style={{ height: 8, background: 'var(--surface-muted)', borderRadius: 99, overflow: 'hidden' }}>
                      <div style={{ width: `${d.netSalesPaise > 0 ? Math.max(3, wPct) : 0}%`, height: '100%', background: 'var(--accent)' }} />
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <strong>{formatInr(d.netSalesPaise)}</strong>
                      <span className="field-hint"> · {d.paidOrders} paid</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Promo Codes Ranking (Most Walk-ins Brought In) */}
      <section className="panel" aria-label="Promo code walk-in leaderboard">
        <div className="panel-header" style={{ marginBottom: 10 }}>
          <div>
            <h2 className="panel-title">Promo Codes Bringing Walk-ins</h2>
            <p className="panel-sub">
              Ranked by walk-in orders brought in. Meta campaign promo codes are counted under Ads online automatically. Tap any code to inspect orders.
            </p>
          </div>
          {analytics.promoCodes.length > 0 && (
            <span className="status-pill pill-ok">
              Top Code: {analytics.promoCodes[0].promoCode} ({analytics.promoCodes[0].walkinOrders} walk-ins)
            </span>
          )}
        </div>

        {analytics.promoCodes.length === 0 ? (
          <div className="empty-box">
            No promo code redemptions in this date range yet. Create promo codes in Settings → Campaign Promo Codes &amp; QR Customer Discounts.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div
              style={{
                border: '1.5px solid var(--accent)',
                background: 'var(--accent-soft)',
                borderRadius: 12,
                padding: '10px 14px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--accent-deep)' }}>
                  #1 Top Walk-in Promo Code
                </div>
                <strong style={{ fontSize: '1rem', color: 'var(--ink)' }}>
                  {analytics.promoCodes[0].promoCode} · {analytics.promoCodes[0].ruleName}
                </strong>
                <div className="field-hint">
                  {analytics.promoCodes[0].attributionLabel} ·{' '}
                  {analytics.promoCodes[0].firstVisitWalkins} first-time walk-in(s)
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '1.1rem', fontWeight: 900, color: 'var(--accent-deep)' }}>
                  {analytics.promoCodes[0].walkinOrders} walk-ins
                </div>
                <div className="field-hint">
                  {formatInr(analytics.promoCodes[0].netSalesPaise)} paid sales · −
                  {formatInr(analytics.promoCodes[0].discountGivenPaise)} discounts
                </div>
              </div>
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Promo Code</th>
                    <th>Walk-ins Brought In</th>
                    <th>1st-Time Guests</th>
                    <th>Discounts Given</th>
                    <th>Paid Sales</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.promoCodes.map((p, idx) => (
                    <tr
                      key={p.key}
                      onClick={() => openInspector(`Promo · ${p.promoCode}`, p.orderIds)}
                      style={{ cursor: 'pointer' }}
                    >
                      <td><strong>#{idx + 1}</strong></td>
                      <td>
                        <strong>{p.promoCode}</strong>
                        <div className="field-hint">
                          {p.ruleName} · {p.attributionLabel}
                        </div>
                      </td>
                      <td>
                        <strong>{p.walkinOrders}</strong>
                        <div className="field-hint">
                          {p.paidOrders} paid{p.unpaidOrders > 0 ? ` · ${p.unpaidOrders} open` : ''}
                        </div>
                      </td>
                      <td>{p.firstVisitWalkins}</td>
                      <td>−{formatInr(p.discountGivenPaise)}</td>
                      <td><strong>{formatInr(p.netSalesPaise)}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Separate Attribution Breakdown & Sortable Table (Click any row to inspect orders) */}
      <section className="panel" aria-label="Attribution breakdown table">
        <div className="panel-header" style={{ marginBottom: 10 }}>
          <div>
            <h2 className="panel-title">Source, Campaign &amp; QR Breakdown</h2>
            <p className="panel-sub">
              Discovery answer, tracked QR campaign link, QR standee, and visit history stay separate while dashboard totals count every sale once. Tap any row to inspect orders.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(
              [
                ['discovery', 'Guest Discovery'],
                ['promos', 'Promo Codes'],
                ['campaigns', 'Tracked Campaigns'],
                ['entry_points', 'QR Codes / Tables'],
                ['visit_history', 'First vs Returning'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                className={dimTab === k ? 'btn-primary' : 'btn-secondary'}
                style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.78rem' }}
                onClick={() => setDimTab(k)}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Segment</th>
                <th>
                  <button type="button" className="link-btn" onClick={() => toggleSort('paid_orders')}>
                    Paid Orders {sortBy === 'paid_orders' ? (sortDir === 'desc' ? '↓' : '↑') : ''}
                  </button>
                </th>
                <th>First Visits (Self-reported)</th>
                <th>Unpaid / Cancelled</th>
                <th>
                  <button type="button" className="link-btn" onClick={() => toggleSort('net_sales')}>
                    Net Sales {sortBy === 'net_sales' ? (sortDir === 'desc' ? '↓' : '↑') : ''}
                  </button>
                </th>
                <th>
                  <button type="button" className="link-btn" onClick={() => toggleSort('avg_bill')}>
                    Avg Paid Bill {sortBy === 'avg_bill' ? (sortDir === 'desc' ? '↓' : '↑') : ''}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {activeDimRows.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', color: 'var(--ink-muted)' }}>
                    No matching QR orders in this date range.
                  </td>
                </tr>
              ) : (
                activeDimRows.map((row) => (
                  <tr
                    key={row.key}
                    onClick={() => openInspector(`${dimTab.toUpperCase()} · ${row.label}`, row.orderIds)}
                    style={{ cursor: 'pointer' }}
                  >
                    <td>
                      <strong>{row.label}</strong>
                      {row.badge && <div className="field-hint">{row.badge}</div>}
                      {row.historicalLabels && row.historicalLabels.length > 0 && (
                        <div className="field-hint">Renamed from: {row.historicalLabels.join(', ')}</div>
                      )}
                    </td>
                    <td>
                      <strong>{row.paidOrders}</strong>
                      <div className="field-hint">{row.shareOfPaidPct}% of paid</div>
                    </td>
                    <td>{row.firstVisitPaidOrders}</td>
                    <td>
                      {row.unpaidOrders} unpaid · {row.cancelledOrders} cancel
                      {row.refundedOrders > 0 ? ` · ${row.refundedOrders} ref` : ''}
                    </td>
                    <td><strong>{formatInr(row.netSalesPaise)}</strong></td>
                    <td>{formatInr(row.averageBillPaise)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Deals, Combos & Mascot Suggestions */}
      <div className="rankings-grid">
        <section className="panel" aria-label="Offers and combos performance">
          <div className="panel-header" style={{ marginBottom: 10 }}>
            <div>
              <h2 className="panel-title">Offers &amp; Combos Sold (Paid)</h2>
              <p className="panel-sub">Menu-deal savings shown cleanly apart from staff-approved discounts.</p>
            </div>
          </div>

          {analytics.dealsAndCombos.offers.length === 0 &&
          analytics.dealsAndCombos.combos.length === 0 ? (
            <div className="empty-box">No paid offers or combos in this range yet.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Deal / Combo</th>
                    <th>Purchases</th>
                    <th>Sales</th>
                    <th>Menu Savings</th>
                  </tr>
                </thead>
                <tbody>
                  {[...analytics.dealsAndCombos.offers, ...analytics.dealsAndCombos.combos].map((d) => (
                    <tr
                      key={`${d.kind}-${d.key}`}
                      onClick={() => openInspector(`${d.kind === 'offer' ? 'Offer' : 'Combo'} · ${d.name}`, d.orderIds)}
                      style={{ cursor: 'pointer' }}
                    >
                      <td>
                        <strong>{d.name}</strong>
                        <div className="field-hint">{d.kind === 'offer' ? "Today's Offer" : 'Combo'}</div>
                      </td>
                      <td>{d.purchasesQty} qty ({d.paidBillsCount} bills)</td>
                      <td><strong>{formatInr(d.netSalesPaise)}</strong></td>
                      <td>{formatInr(d.menuDealSavingsPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="panel" aria-label="Mascot suggestions funnel">
          <div className="panel-header" style={{ marginBottom: 10 }}>
            <div>
              <h2 className="panel-title">Mascot Suggestions &amp; Upgrades</h2>
              <p className="panel-sub">
                Tracks shown → accepted → dismissed / undone → retained on paid bills. Upgrade revenue counts strictly the extra amount paid above the original cart item.
              </p>
            </div>
          </div>

          {analytics.mascotSuggestions.length === 0 ? (
            <div className="empty-box">
              {trackingStatus.mascotTelemetryTracked
                ? 'No mascot suggestions triggered on live orders in this range yet.'
                : 'Not tracked for this period.'}
            </div>
          ) : (
            <div className="table-wrap" style={{ overflowX: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Suggestion</th>
                    <th>Shown / Acc / Dis / Undo</th>
                    <th>Kept Paid</th>
                    <th>Extra</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.mascotSuggestions.map((m) => (
                    <tr
                      key={`${m.suggestionKind}-${m.targetName}`}
                      onClick={() =>
                        m.orderIds.length > 0 &&
                        openInspector(`Mascot · ${m.targetName}`, m.orderIds)
                      }
                      style={{ cursor: m.orderIds.length > 0 ? 'pointer' : 'default' }}
                    >
                      <td>
                        <strong>{m.targetName}</strong>
                        <div className="field-hint">{m.kindLabel}</div>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {m.shown === null
                          ? 'Not tracked'
                          : `${m.shown} · ${m.accepted} · ${m.dismissed} · ${m.undone}`}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {m.retainedPaidQty} qty ({m.retainedPaidOrders} paid)
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <strong>{formatInr(m.extraPaidPaise)}</strong>
                        {m.suggestionKind === 'combo_upgrade' && m.extraPaidPaise > 0 && (
                          <div className="field-hint" style={{ whiteSpace: 'normal' }}>
                            Extra above base (item: {formatInr(m.itemSalesPaise)})
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Tap-to-Inspect Underlying Orders Drawer/Section */}
      {inspectorTitle && (
        <section className="panel" aria-label="Underlying orders inspector">
          <div className="panel-header" style={{ marginBottom: 10 }}>
            <div>
              <h2 className="panel-title">Orders in: {inspectorTitle}</h2>
              <p className="panel-sub">{inspectedOrders.length} underlying order(s)</p>
            </div>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setInspectorTitle(null);
                setInspectorOrderIds([]);
              }}
            >
              Close Inspector
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {inspectedOrders.map((ord) => (
              <div
                key={ord.id}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 12,
                  padding: 12,
                  background: 'var(--surface-muted)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <strong>{ord.referenceNumber}</strong>
                    <span className={statusPillClass(ord.status)}>{ord.status.toUpperCase()}</span>
                    <span className="field-hint">{ord.businessDate} · {ord.entryLabel}</span>
                  </div>
                  <strong>{formatInr(ord.totalPaise)}</strong>
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)' }}>
                  <span>Tracked Campaign: <strong>{ord.trackedCampaignCode || 'None'}</strong></span>
                  {ord.promoCode && (
                    <>
                      {' · '}
                      <span>Promo Code: <strong>{ord.promoCode}</strong></span>
                    </>
                  )}
                  {' · '}
                  <span>Discovery: <strong>{ord.discoveryLabel}</strong></span>
                  {' · '}
                  <span>
                    Visit:{' '}
                    <strong>
                      {ord.firstVisitStatus === 'first_visit'
                        ? 'First visit (self-reported)'
                        : ord.firstVisitStatus === 'returning'
                          ? 'Returning (self-reported)'
                          : 'Unknown / Skipped'}
                    </strong>
                  </span>
                </div>
                {ord.statusNote && <div className="field-hint">{ord.statusNote}</div>}
                <div style={{ fontSize: '0.78rem' }}>
                  {ord.items.map((it, idx) => (
                    <span key={`${ord.id}-${idx}`}>
                      {idx > 0 ? ', ' : ''}
                      {it.quantity}× {it.itemName} ({formatInr(it.lineTotalPaise)})
                      {it.offerHeadline ? ` [${it.offerHeadline}]` : ''}
                      {it.mascotLabel ? ` [${it.mascotLabel}]` : ''}
                    </span>
                  ))}
                </div>
                <div className="field-hint">
                  Subtotal {formatInr(ord.subtotalPaise)}
                  {ord.menuDealSavingsPaise > 0 ? ` (Menu savings ${formatInr(ord.menuDealSavingsPaise)})` : ''}
                  {ord.staffDiscountPaise > 0 ? ` · Staff discount −${formatInr(ord.staffDiscountPaise)}` : ''}
                  {ord.packagingChargePaise > 0 ? ` · Packaging +${formatInr(ord.packagingChargePaise)}` : ''}
                  {ord.refundAmountPaise > 0 ? ` · Refunded ${formatInr(ord.refundAmountPaise)}` : ''}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Accounting Reconciliation & Metric Definitions */}
      <section className="panel" aria-label="Reconciliation rules">
        <h2 className="panel-title" style={{ marginBottom: 6 }}>
          Reconciliation with POS Reports
        </h2>
        <div className="field-hint" style={{ display: 'flex', flexDirection: 'column', gap: 5, lineHeight: 1.5 }}>
          <span>{trackingStatus.taxAndPackagingNote}</span>
          <span>{trackingStatus.refundSupportNote}</span>
          <span>
            <strong>Summary check for this range:</strong>{' '}
            Item net {formatInr(kpis.itemNetRevenuePaise)} + Packaging {formatInr(kpis.packagingCollectedPaise)} ={' '}
            <strong>{formatInr(kpis.netSalesPaise)} Net QR Sales</strong> across {kpis.paidOrders} paid bill(s)
            {kpis.refundedOrders > 0 ? ` (${kpis.refundedOrders} refunded totalling ${formatInr(kpis.refundedAmountPaise)} excluded)` : ''}.
            Self-reported discovery/visit figures are survey answers only and never imply verified CRM identity or ad proof.
          </span>
        </div>
      </section>
    </div>
  );
}
