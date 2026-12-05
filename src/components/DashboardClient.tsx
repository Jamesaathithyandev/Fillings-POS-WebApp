'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import AppShell, { formatInr } from '@/components/AppShell';
import type {
  ChannelFilter,
  DashboardPayload,
  DataMode,
  DayStatus,
} from '@/backend/modules/dashboard/types';

type DetailView = 'today' | 'items' | 'walkins' | 'monthly' | 'growth' | 'attention' | null;
type ChartTab = 'channels' | 'tender' | 'hours';

function dayStatusBadge(status: DayStatus): { label: string; className: string } {
  switch (status) {
    case 'open':
      return { label: 'Open day', className: 'status-pill pill-ok' };
    case 'closed':
      return { label: 'Closed day', className: 'status-pill pill-muted' };
    case 'confirmed_zero':
      return { label: 'Confirmed ₹0', className: 'status-pill pill-warn' };
    case 'missing_report':
      return { label: 'Missing report', className: 'status-pill pill-danger' };
    case 'database_unavailable':
      return { label: 'Database unavailable', className: 'status-pill pill-danger' };
  }
}

function channelStatusPill(status: string): { label: string; className: string } {
  switch (status) {
    case 'recorded':
      return { label: 'Recorded', className: 'status-pill pill-ok' };
    case 'confirmed_zero':
      return { label: 'Confirmed ₹0', className: 'status-pill pill-warn' };
    case 'closed':
      return { label: 'Closed', className: 'status-pill pill-muted' };
    case 'inactive':
      return { label: 'Inactive', className: 'status-pill pill-muted' };
    case 'before_start':
      return { label: 'Before start', className: 'status-pill pill-muted' };
    default:
      return { label: 'Missing report', className: 'status-pill pill-danger' };
  }
}

export default function DashboardClient({ initialData }: { initialData: DashboardPayload }) {
  const router = useRouter();
  const [data, setData] = useState<DashboardPayload>(initialData);
  const [mode, setMode] = useState<DataMode>(initialData.mode);
  const [businessDate, setBusinessDate] = useState<string>(initialData.businessDate);
  const [channel, setChannel] = useState<ChannelFilter>(initialData.channel);
  const [chartTab, setChartTab] = useState<ChartTab>('channels');
  const [detail, setDetail] = useState<DetailView>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  async function loadDashboard(nextMode: DataMode, nextDate: string, nextChannel: ChannelFilter) {
    setLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams({
        mode: nextMode,
        date: nextDate,
        channel: nextChannel,
      });
      const res = await fetch(`/api/dashboard?${params.toString()}`, { cache: 'no-store' });
      if (res.status === 401) {
        router.replace('/login');
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as DashboardPayload;
      setData(json);
      setBusinessDate(json.businessDate);
    } catch {
      setErrorMsg('Could not refresh Dashboard metrics from the server.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (detail && !dialog.open) {
      dialog.showModal();
    } else if (!detail && dialog.open) {
      dialog.close();
    }
  }, [detail]);

  function handleModeChange(nextMode: DataMode) {
    const nextDate = nextMode === 'preview' ? '2026-12-04' : initialData.businessDate;
    setMode(nextMode);
    loadDashboard(nextMode, nextDate, channel);
  }

  function handleDateChange(nextDate: string) {
    setBusinessDate(nextDate);
    loadDashboard(mode, nextDate, channel);
  }

  function handleChannelChange(nextChannel: ChannelFilter) {
    setChannel(nextChannel);
    loadDashboard(mode, businessDate, nextChannel);
  }

  const statusInfo = dayStatusBadge(data.dayStatus);
  const totalRecordedChannels = data.coverage.channels.reduce(
    (sum, c) => sum + (c.netSalesPaise ?? 0),
    0,
  );
  const maxChannelSales = Math.max(
    1,
    ...data.coverage.channels.map((c) => c.netSalesPaise ?? 0),
  );
  const maxHourSales = Math.max(
    1,
    ...data.peakHours.buckets.map((b) => b.netSalesPaise),
  );

  return (
    <AppShell
      activePath="/"
      title="Owner Dashboard"
      subtitle={`Business date: ${data.businessDate} · ${data.mode === 'preview' ? 'Sample data preview' : 'Live cafe metrics'}`}
      controls={
        <>
          <div className="control-group">
            <label htmlFor="dash-date">Date</label>
            {data.mode === 'preview' ? (
              <select
                id="dash-date"
                value={businessDate}
                onChange={(e) => handleDateChange(e.target.value)}
              >
                {data.availableDates.map((d) => (
                  <option key={d} value={d}>
                    {d}
                    {d === '2026-12-04'
                      ? ' (Partial)'
                      : d === '2026-12-02'
                        ? ' (Zomato ₹0)'
                        : d === '2026-12-01'
                          ? ' (Closed)'
                          : ''}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id="dash-date"
                type="date"
                value={businessDate}
                onChange={(e) => handleDateChange(e.target.value)}
              />
            )}
          </div>

          <div className="control-group">
            <label htmlFor="dash-channel">Channel</label>
            <select
              id="dash-channel"
              value={channel}
              onChange={(e) => handleChannelChange(e.target.value as ChannelFilter)}
            >
              <option value="all">All channels</option>
              <option value="walk_in">Walk-in</option>
              <option value="swiggy">Swiggy</option>
              <option value="zomato">Zomato</option>
            </select>
          </div>

          <div className="mode-toggle" role="group" aria-label="Data view mode">
            <button
              type="button"
              className={`mode-btn${mode === 'live' ? ' active' : ''}`}
              onClick={() => handleModeChange('live')}
            >
              Live
            </button>
            <button
              type="button"
              className={`mode-btn${mode === 'preview' ? ' preview-active' : ''}`}
              onClick={() => handleModeChange('preview')}
            >
              Sample
            </button>
          </div>

          <Link href="/sales" className="btn-primary">
            Open Counter
          </Link>
        </>
      }
    >
      {data.mode === 'preview' && (
        <div className="alert-banner info" role="status" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <span>Showing read-only sample cafe data for layout inspection (live database untouched).</span>
          <button type="button" className="link-btn" onClick={() => handleModeChange('live')}>
            Return to Live Data
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="alert-banner danger" role="alert">
          {errorMsg}
        </div>
      )}

      <div className="workspace-grid">
        <div className="primary-stack">
          <section className="coverage-strip" aria-label="Day status and channel coverage">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span className={statusInfo.className}>
                <span className="status-dot" aria-hidden="true" />
                {statusInfo.label}
              </span>
              <span style={{ fontSize: '0.86rem', fontWeight: 600 }}>
                {loading ? 'Refreshing…' : data.coverage.headline}
              </span>
            </div>
            <button type="button" className="link-btn" onClick={() => setDetail('today')}>
              Channel detail
            </button>
          </section>

          <section className="kpi-grid" aria-label="Primary sales metrics">
            <button
              type="button"
              className="kpi-card hero-coral"
              onClick={() => setDetail('today')}
            >
              <div className="kpi-label">
                <span>Today’s Net Sales</span>
                {data.coverage.status === 'partial' && (
                  <span style={{ background: 'rgba(255,255,255,0.2)', padding: '2px 8px', borderRadius: 999, fontSize: '0.7rem' }}>
                    Partial
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 }}>
                <div className="kpi-value">{formatInr(data.kpis.todayNetSalesPaise)}</div>
                <svg aria-hidden="true" width="76" height="28" viewBox="0 0 76 28" fill="none">
                  <path d="M2 24 C14 22, 18 14, 30 16 C42 18, 48 8, 60 10 L74 4" stroke="rgba(255,255,255,0.85)" strokeWidth="2.2" strokeLinecap="round" />
                  <circle cx="74" cy="4" r="2.8" fill="#ffffff" />
                </svg>
              </div>
              <div className="kpi-sub">{data.kpis.todaySameWeekdayNote}</div>
            </button>

            <button type="button" className="kpi-card" onClick={() => setDetail('monthly')}>
              <div className="kpi-label">
                <span>Month-to-Date Sales</span>
                <span className="status-pill pill-teal">MTD</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 }}>
                <div className="kpi-value">{formatInr(data.kpis.mtdNetSalesPaise)}</div>
                <svg aria-hidden="true" width="60" height="24" viewBox="0 0 60 24" fill="none">
                  <rect x="4" y="14" width="7" height="9" rx="2" fill="#d1fae5" />
                  <rect x="16" y="10" width="7" height="13" rx="2" fill="#99f6e4" />
                  <rect x="28" y="12" width="7" height="11" rx="2" fill="#5eead4" />
                  <rect x="40" y="6" width="7" height="17" rx="2" fill="#0f5b66" />
                </svg>
              </div>
              <div className="kpi-sub">{data.kpis.mtdMomNote}</div>
            </button>

            <button type="button" className="kpi-card" onClick={() => setDetail('today')}>
              <div className="kpi-label">
                <span>Order Count</span>
                <span className="status-pill pill-accent">Today</span>
              </div>
              <div className="kpi-value">
                {data.kpis.todayOrders === null ? '—' : data.kpis.todayOrders}
              </div>
              <div className="kpi-sub">
                {data.kpis.ordersNote ??
                  `MTD orders: ${data.kpis.mtdOrders === null ? '—' : data.kpis.mtdOrders}`}
              </div>
            </button>

            <button type="button" className="kpi-card" onClick={() => setDetail('today')}>
              <div className="kpi-label">
                <span>Average Bill</span>
                <span className="status-pill pill-muted">Ticket</span>
              </div>
              <div className="kpi-value">{formatInr(data.kpis.todayAvgBillPaise)}</div>
              <div className="kpi-sub">
                {data.kpis.avgBillNote ?? `MTD avg bill: ${formatInr(data.kpis.mtdAvgBillPaise)}`}
              </div>
            </button>
          </section>

          <section className="panel" aria-label="Channel performance and peak hours">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Channel Performance &amp; Peak Hours</h2>
                <p className="panel-sub">
                  Net sales by channel, Cash/UPI split, and busiest IST counter hours
                </p>
              </div>
              <div className="chart-tabs" role="tablist" aria-label="Chart view">
                <button
                  type="button"
                  role="tab"
                  aria-selected={chartTab === 'channels'}
                  className={`chart-tab${chartTab === 'channels' ? ' active' : ''}`}
                  onClick={() => setChartTab('channels')}
                >
                  Channel Mix
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={chartTab === 'tender'}
                  className={`chart-tab${chartTab === 'tender' ? ' active' : ''}`}
                  onClick={() => setChartTab('tender')}
                >
                  Cash / UPI
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={chartTab === 'hours'}
                  className={`chart-tab${chartTab === 'hours' ? ' active' : ''}`}
                  onClick={() => setChartTab('hours')}
                >
                  Peak Hours
                </button>
              </div>
            </div>

            {chartTab === 'channels' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {totalRecordedChannels > 0 && (
                  <div>
                    <div style={{ display: 'flex', height: 10, borderRadius: 999, overflow: 'hidden', background: '#eef1f5', gap: 2 }}>
                      {data.coverage.channels.map((row) => {
                        const share = ((row.netSalesPaise ?? 0) / totalRecordedChannels) * 100;
                        if (share <= 0) return null;
                        const bg = row.channel === 'walk_in' ? 'var(--accent)' : row.channel === 'zomato' ? '#ef4444' : 'var(--teal)';
                        return <div key={row.channel} style={{ width: `${share}%`, background: bg }} title={`${row.label}: ${Math.round(share)}%`} />;
                      })}
                    </div>
                  </div>
                )}

                <div className="bar-chart">
                  {data.coverage.channels.map((row) => {
                    const pct =
                      row.netSalesPaise !== null && totalRecordedChannels > 0
                        ? Math.round((row.netSalesPaise / maxChannelSales) * 100)
                        : 0;
                    const pill = channelStatusPill(row.status);
                    return (
                      <div key={row.channel} className="bar-row">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <strong>{row.label}</strong>
                        </div>
                        {row.status === 'recorded' ? (
                          <div className="bar-track" aria-hidden="true">
                            <div
                              className={row.channel === 'walk_in' ? 'bar-fill-orange' : 'bar-fill-teal'}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        ) : (
                          <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                            {row.status === 'inactive'
                              ? 'Not activated in Settings / Delivery'
                              : row.status === 'before_start'
                                ? 'Date is before configured start date'
                                : row.status === 'missing_report'
                                  ? 'No entry logged yet for this date'
                                  : row.status === 'closed'
                                    ? 'Marked closed for this date'
                                    : 'Verified ₹0 for this date'}
                          </div>
                        )}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'flex-end' }}>
                          {row.status === 'recorded' && (
                            <span className="bar-val">
                              {formatInr(row.netSalesPaise)}
                              {row.orders !== null ? ` (${row.orders})` : ''}
                            </span>
                          )}
                          <span className={pill.className}>{pill.label}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {chartTab === 'tender' && (
              <div>
                {data.cashUpiSplit.status === 'unavailable' ? (
                  <div className="empty-box">{data.cashUpiSplit.note}</div>
                ) : (
                  <div className="bar-chart">
                    {(() => {
                      const cash = data.cashUpiSplit.cashPaise ?? 0;
                      const upi = data.cashUpiSplit.upiPaise ?? 0;
                      const total = Math.max(1, cash + upi);
                      const cashPct = Math.round((cash / total) * 100);
                      const upiPct = Math.round((upi / total) * 100);
                      return (
                        <>
                          <div className="bar-row">
                            <span>Cash ({cashPct}%)</span>
                            <div className="bar-track" aria-hidden="true">
                              <div className="bar-fill-teal" style={{ width: `${cashPct}%` }} />
                            </div>
                            <span className="bar-val">{formatInr(cash)}</span>
                          </div>
                          <div className="bar-row">
                            <span>UPI ({upiPct}%)</span>
                            <div className="bar-track" aria-hidden="true">
                              <div className="bar-fill-orange" style={{ width: `${upiPct}%` }} />
                            </div>
                            <span className="bar-val">{formatInr(upi)}</span>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                )}
              </div>
            )}

            {chartTab === 'hours' && (
              <div>
                {data.peakHours.buckets.length === 0 ? (
                  <div className="empty-box">{data.peakHours.note}</div>
                ) : (
                  <div className="hour-tiles-grid">
                    {data.peakHours.buckets.map((bucket) => {
                      const pct = Math.round((bucket.netSalesPaise / maxHourSales) * 100);
                      const isPeak = pct >= 80;
                      return (
                        <div key={bucket.hourLabel} className="hour-tile">
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                            <strong>{bucket.hourLabel}</strong>
                            <span style={{ color: isPeak ? 'var(--accent-deep)' : 'var(--teal)', fontWeight: 700 }}>
                              {bucket.orders} ord
                            </span>
                          </div>
                          <div style={{ fontSize: '1.05rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
                            {formatInr(bucket.netSalesPaise)}
                          </div>
                          <div style={{ height: 5, borderRadius: 999, background: '#e2e8f0', overflow: 'hidden' }}>
                            <div
                              style={{
                                height: '100%',
                                width: `${Math.max(8, pct)}%`,
                                background: isPeak ? 'var(--accent)' : 'var(--teal)',
                                borderRadius: 999,
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </section>

          <section className="rankings-grid" aria-label="Overview rankings">
            <div className="panel">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Most Ordered Items</h2>
                  <p className="panel-sub">{data.items.rankingRuleNote}</p>
                </div>
                <button type="button" className="link-btn" onClick={() => setDetail('items')}>
                  View all
                </button>
              </div>

              {data.items.top.length === 0 ? (
                <div className="empty-box">{data.items.note}</div>
              ) : (
                <div className="table-wrapper" tabIndex={0} role="region" aria-label="Most ordered items">
                  <table className="data-table">
                    <caption>Top 5 items by units sold and distinct orders</caption>
                    <thead>
                      <tr>
                        <th>Item</th>
                        <th className="num">Units</th>
                        <th className="num">Orders</th>
                        <th className="num">Sales</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.items.top.map((item, idx) => (
                        <tr
                          key={item.itemId}
                          className="clickable"
                          onClick={() => setDetail('items')}
                        >
                          <td>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                              <span style={{ width: 20, height: 20, borderRadius: 6, background: idx === 0 ? 'var(--accent-soft)' : 'var(--surface-muted)', color: idx === 0 ? 'var(--accent-deep)' : 'var(--ink-muted)', fontSize: '0.72rem', fontWeight: 700, display: 'inline-grid', placeItems: 'center' }}>
                                {idx + 1}
                              </span>
                              <strong>{item.name}</strong>
                            </span>
                          </td>
                          <td className="num">{item.units}</td>
                          <td className="num">{item.orders}</td>
                          <td className="num"><strong>{formatInr(item.netSalesPaise)}</strong></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="panel">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Most Frequent Walk-in Customers</h2>
                  <p className="panel-sub">{data.walkIns.rankingRuleNote}</p>
                </div>
                <button type="button" className="link-btn" onClick={() => setDetail('walkins')}>
                  View all
                </button>
              </div>

              {data.walkIns.top.length === 0 ? (
                <div className="empty-box">{data.walkIns.note}</div>
              ) : (
                <div
                  className="table-wrapper"
                  tabIndex={0}
                  role="region"
                  aria-label="Most frequent walk-in customers"
                >
                  <table className="data-table">
                    <caption>Top 5 named walk-in regulars by distinct visit days</caption>
                    <thead>
                      <tr>
                        <th>Customer</th>
                        <th className="num">Visits</th>
                        <th className="num">Bills</th>
                        <th className="num">Spend</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.walkIns.top.map((cust) => (
                        <tr
                          key={cust.customerId}
                          className="clickable"
                          onClick={() => setDetail('walkins')}
                        >
                          <td><strong>{cust.name}</strong></td>
                          <td className="num">{cust.visitDays}</td>
                          <td className="num">{cust.linkedBills}</td>
                          <td className="num"><strong>{formatInr(cust.totalSpendPaise)}</strong></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </div>

        <aside className="context-rail" aria-label="Attention and financial snapshots">
          <section className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Items Needing Attention</h2>
                <p className="panel-sub">{data.attention.count} active notice(s)</p>
              </div>
              <button type="button" className="link-btn" onClick={() => setDetail('attention')}>
                Open
              </button>
            </div>
            <div className="attention-list">
              {data.attention.items.slice(0, 3).map((item) => (
                <div key={item.id} className="attention-item">
                  <div className="attention-item-title">{item.title}</div>
                  <div className="attention-item-detail">{item.detail}</div>
                </div>
              ))}
            </div>
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Monthly Operating Profit</h2>
                <p className="panel-sub">
                  {data.monthlyPerformance.isEstimated ? 'Estimated · ' : ''}
                  {data.monthlyPerformance.lastCompleteExpensePeriod ?? 'Current month'}
                </p>
              </div>
              <button type="button" className="link-btn" onClick={() => setDetail('monthly')}>
                Detail
              </button>
            </div>
            {data.monthlyPerformance.status === 'unavailable' ? (
              <div className="empty-box">{data.monthlyPerformance.note}</div>
            ) : (
              <div>
                <div className="metric-row">
                  <span>Operating Profit (Est.)</span>
                  <strong style={{ color: 'var(--teal)' }}>{formatInr(data.monthlyPerformance.operatingProfitPaise)}</strong>
                </div>
                <div className="metric-row">
                  <span>Operating Margin</span>
                  <strong>{data.monthlyPerformance.operatingMarginPct}%</strong>
                </div>
                <div style={{ height: 6, borderRadius: 999, background: '#eef1f5', margin: '4px 0 8px', overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${Math.max(0, Math.min(100, data.monthlyPerformance.operatingMarginPct ?? 0))}%`, background: 'var(--teal)', borderRadius: 999 }} />
                </div>
                <div className="metric-row">
                  <span>Expenses &amp; Overhead</span>
                  <strong>{formatInr(data.monthlyPerformance.overheadPaise)}</strong>
                </div>
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Ad Spend &amp; Growth</h2>
                <p className="panel-sub">Budget vs actual platform spend</p>
              </div>
              <button type="button" className="link-btn" onClick={() => setDetail('growth')}>
                Detail
              </button>
            </div>
            {data.growth.status === 'unavailable' ? (
              <div className="empty-box">{data.growth.note}</div>
            ) : (
              <div>
                <div className="metric-row">
                  <span>Monthly Ad Budget</span>
                  <strong>{formatInr(data.growth.totalBudgetPaise)}</strong>
                </div>
                <div className="metric-row">
                  <span>Actual Ad Spend</span>
                  <strong>{formatInr(data.growth.totalSpendPaise)}</strong>
                </div>
              </div>
            )}
          </section>
        </aside>
      </div>

      <dialog
        ref={dialogRef}
        className="detail-dialog"
        aria-labelledby="detail-dialog-title"
        onClose={() => setDetail(null)}
      >
        <div className="dialog-head">
          <h1 id="detail-dialog-title">
            {detail === 'today' && 'Today & Channel Breakdown'}
            {detail === 'items' && 'Item Rankings, Margins & Pairs'}
            {detail === 'walkins' && 'Walk-in Customers & Loyalty'}
            {detail === 'monthly' && 'Monthly Performance (Estimated)'}
            {detail === 'growth' && 'Ad Spend & Attributed Orders'}
            {detail === 'attention' && 'Items Needing Attention'}
          </h1>
          <button type="button" className="link-btn" onClick={() => setDetail(null)}>
            Close
          </button>
        </div>

        <div className="dialog-body">
          {detail === 'today' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <p style={{ margin: 0, fontSize: '0.88rem' }}>{data.coverage.headline}</p>
              <div className="table-wrapper" tabIndex={0} role="region" aria-label="Channel breakdown">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Channel</th>
                      <th>Status</th>
                      <th className="num">Orders</th>
                      <th className="num">Net Sales</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.coverage.channels.map((c) => (
                      <tr key={c.channel}>
                        <td>{c.label}</td>
                        <td>{c.status.replace('_', ' ')}</td>
                        <td className="num">{c.orders ?? '—'}</td>
                        <td className="num">{formatInr(c.netSalesPaise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="empty-box">{data.cashUpiSplit.note}</div>
            </div>
          )}

          {detail === 'items' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
                {data.items.rankingRuleNote} {data.items.note}
              </p>
              {data.items.all.length === 0 ? (
                <div className="empty-box">{data.items.note}</div>
              ) : (
                <>
                  <div className="table-wrapper" tabIndex={0} role="region" aria-label="Full item rankings">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Item</th>
                          <th className="num">Units</th>
                          <th className="num">Orders</th>
                          <th className="num">Net Sales</th>
                          <th className="num">Margin (Est.)</th>
                          <th>Sold Out</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.items.all.map((item) => (
                          <tr key={item.itemId}>
                            <td>{item.name}</td>
                            <td className="num">{item.units}</td>
                            <td className="num">{item.orders}</td>
                            <td className="num">{formatInr(item.netSalesPaise)}</td>
                            <td className="num">
                              {item.marginStatus === 'estimated'
                                ? `${formatInr(item.estimatedMarginPaise)} (${item.estimatedMarginPct}%)`
                                : 'Cost missing'}
                            </td>
                            <td>{item.soldOutTime ?? 'In stock'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div>
                    <h2 style={{ fontSize: '0.92rem', margin: '8px 0 6px' }}>Common Item Pairs</h2>
                    {data.items.pairs.map((p) => (
                      <div key={p.pairLabel} className="metric-row">
                        <span>{p.pairLabel}</span>
                        <strong>{p.coOrders} co-orders</strong>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {detail === 'walkins' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
                {data.walkIns.rankingRuleNote}
              </p>
              {data.walkIns.all.length === 0 ? (
                <div className="empty-box">{data.walkIns.note}</div>
              ) : (
                <>
                  <div className="metric-row">
                    <span>Linked-bill coverage</span>
                    <strong>{data.walkIns.linkedBillCoveragePct}%</strong>
                  </div>
                  <div className="metric-row">
                    <span>First vs Returning visits</span>
                    <strong>
                      {data.walkIns.firstVisitCount} first · {data.walkIns.returningVisitCount} returning
                    </strong>
                  </div>
                  <div className="metric-row">
                    <span>Mature 30-day repeat cohort</span>
                    <strong>{data.walkIns.repeat30DayCohortPct}%</strong>
                  </div>
                  <div className="table-wrapper" tabIndex={0} role="region" aria-label="Full walk-in rankings">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Customer</th>
                          <th className="num">Visit days</th>
                          <th className="num">Bills</th>
                          <th className="num">Avg bill</th>
                          <th>Last visit</th>
                          <th>Loyalty</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.walkIns.all.map((c) => (
                          <tr key={c.customerId}>
                            <td>{c.name}</td>
                            <td className="num">{c.visitDays}</td>
                            <td className="num">{c.linkedBills}</td>
                            <td className="num">{formatInr(c.avgBillPaise)}</td>
                            <td>{c.lastVisitDate}</td>
                            <td>{c.rewardProgressLabel}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {detail === 'monthly' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {data.monthlyPerformance.status === 'unavailable' ? (
                <div className="empty-box">{data.monthlyPerformance.note}</div>
              ) : (
                <>
                  <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
                    {data.monthlyPerformance.note}
                  </p>
                  <div className="metric-row"><span>Revenue</span><strong>{formatInr(data.monthlyPerformance.revenuePaise)}</strong></div>
                  <div className="metric-row"><span>Estimated Ingredient &amp; Packaging COGS</span><strong>{formatInr(data.monthlyPerformance.cogsPaise)}</strong></div>
                  <div className="metric-row"><span>Platform Fees</span><strong>{formatInr(data.monthlyPerformance.platformFeesPaise)}</strong></div>
                  <div className="metric-row"><span>Ad Spend</span><strong>{formatInr(data.monthlyPerformance.adSpendPaise)}</strong></div>
                  <div className="metric-row"><span>Shared Overhead</span><strong>{formatInr(data.monthlyPerformance.overheadPaise)}</strong></div>
                  <div className="metric-row">
                    <span>Operating Profit (Est.)</span>
                    <strong>
                      {formatInr(data.monthlyPerformance.operatingProfitPaise)} ({data.monthlyPerformance.operatingMarginPct}%)
                    </strong>
                  </div>
                </>
              )}
            </div>
          )}

          {detail === 'growth' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {data.growth.status === 'unavailable' ? (
                <div className="empty-box">{data.growth.note}</div>
              ) : (
                <div className="table-wrapper" tabIndex={0} role="region" aria-label="Growth platforms">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Platform</th>
                        <th className="num">Budget</th>
                        <th className="num">Spend</th>
                        <th className="num">Attributed Orders</th>
                        <th>Source &amp; Break-even</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.growth.platforms.map((p) => (
                        <tr key={p.platform}>
                          <td>{p.platform}</td>
                          <td className="num">{formatInr(p.budgetPaise)}</td>
                          <td className="num">{formatInr(p.spendPaise)}</td>
                          <td className="num">{p.attributedOrders}</td>
                          <td>{p.attributionSource} · {p.breakEvenStatus}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {detail === 'attention' && (
            <div className="attention-list">
              {data.attention.items.map((item) => (
                <div key={item.id} className="attention-item">
                  <div className="attention-item-title">{item.title}</div>
                  <div className="attention-item-detail">{item.detail}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </dialog>
    </AppShell>
  );
}
