'use client';

import { DashboardIntro, ProductImage, PagedItems, Icon } from './WorkspaceUI';

import { HourChart, MixChart, chartHours } from './DashboardCharts';
import './dashboard.css';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import AppShell, { formatInr } from '@/components/AppShell';
import type { ChannelFilter, DashboardPayload, DayStatus } from '@/backend/modules/dashboard/types';

type DetailView = 'today' | 'items' | 'walkins' | 'monthly' | 'growth' | 'attention' | null;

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

export default function DashboardClient({ initialData }: { initialData: DashboardPayload }) {
  const router = useRouter();
  const [data, setData] = useState<DashboardPayload>(initialData);
  const [businessDate, setBusinessDate] = useState<string>(initialData.businessDate);
  const [channel, setChannel] = useState<ChannelFilter>(initialData.channel);
  const [detail, setDetail] = useState<DetailView>(null);
  const [viewScope, setViewScope] = useState<'day' | 'all_time'>(
    !initialData.kpis.todayOrders && Boolean(initialData.lifetime?.totalOrders)
      ? 'all_time'
      : 'day',
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  async function loadDashboard(nextDate: string, nextChannel: ChannelFilter) {
    setLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams({
        mode: 'live',
        ...(nextDate ? { date: nextDate } : {}),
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
      setChannel(json.channel);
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

  function handleDateChange(nextDate: string) {
    loadDashboard(nextDate, channel);
  }

  function handleChannelChange(nextChannel: ChannelFilter) {
    loadDashboard(businessDate, nextChannel);
  }

  const isAllTime = viewScope === 'all_time' && Boolean(data.lifetime);
  const lt = data.lifetime;
  const effectiveData: DashboardPayload =
    isAllTime && lt
      ? {
          ...data,
          coverage: {
            status: lt.totalOrders > 0 ? 'available' : 'unavailable',
            headline: `All-time recorded sales (${lt.firstDate ?? '—'} → ${lt.lastDate ?? '—'})`,
            missingChannels: [],
            channels: [
              {
                channel: 'walk_in',
                label: 'Walk-in',
                status: lt.walkInOrders > 0 ? 'recorded' : 'confirmed_zero',
                missingDays: 0,
                netSalesPaise: lt.walkInNetSalesPaise,
                orders: lt.walkInOrders,
              },
              {
                channel: 'swiggy',
                label: 'Swiggy',
                status: (lt.swiggyOrders ?? 0) > 0 ? 'recorded' : 'inactive',
                missingDays: 0,
                netSalesPaise: lt.swiggyPaise,
                orders: lt.swiggyOrders,
              },
              {
                channel: 'zomato',
                label: 'Zomato',
                status: (lt.zomatoOrders ?? 0) > 0 ? 'recorded' : 'inactive',
                missingDays: 0,
                netSalesPaise: lt.zomatoPaise,
                orders: lt.zomatoOrders,
              },
            ],
          },
          cashUpiSplit:
            data.channel === 'swiggy' || data.channel === 'zomato' || lt.walkInOrders === 0
              ? {
                  status: 'unavailable',
                  cashPaise: null,
                  upiPaise: null,
                  note: 'Cash/UPI tender split applies to recorded walk-in bills.',
                }
              : {
                  status: 'available',
                  cashPaise: lt.cashPaise,
                  upiPaise: lt.upiPaise,
                  note: `All-time walk-in Cash (${lt.cashOrders} bills) vs UPI (${lt.upiOrders} bills).`,
                },
          peakHours: {
            status: lt.peakHours.length > 0 ? 'available' : 'unavailable',
            buckets: lt.peakHours,
            note: 'All-time paid walk-in orders grouped by hour in IST.',
          },
          items: {
            ...data.items,
            status: lt.items.length > 0 ? 'available' : 'unavailable',
            note:
              lt.items.length > 0
                ? 'All-time item ranking from paid walk-in bills.'
                : 'No itemised walk-in bills recorded yet.',
            top: lt.items.slice(0, 5),
            all: lt.items,
            pairs: lt.itemPairs,
          },
        }
      : data;

  const statusInfo = dayStatusBadge(data.dayStatus);
  const hours = chartHours(effectiveData);
  const k = data.kpis;
  const heroSalesPaise = isAllTime && lt ? lt.totalNetSalesPaise : k.todayNetSalesPaise;
  const metrics = isAllTime && lt
    ? ([
        {
          label: 'All-time orders',
          value: lt.totalOrders,
          note: `Today (${data.businessDate}): ${k.todayOrders ?? 0} orders`,
          path: 'M5 4h14v17l-4-2-3 2-3-2-4 2z M9 9h6M9 13h4',
          detail: 'today',
        },
        {
          label: 'Average bill',
          value: formatInr(lt.avgBillPaise),
          note: `${formatInr(k.mtdAvgBillPaise)} this month`,
          path: 'M5 5h14M5 10h14M8 5c9 0 9 10 0 10l6 6',
          detail: 'today',
        },
        {
          label: 'Lifetime Cash',
          value: formatInr(lt.cashPaise),
          note: `${lt.cashOrders} cash bills`,
          path: 'M4 7h16v10H4z M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
          detail: 'today',
        },
        {
          label: 'Lifetime UPI',
          value: formatInr(lt.upiPaise),
          note: `${lt.upiOrders} UPI bills · Swiggy/Zomato ${formatInr(lt.reportedDeliveryPaise)}`,
          path: 'M4 4v16h16M8 15l4-5 3 2 5-6',
          detail: 'today',
        },
      ] as const)
    : ([
        {
          label: 'Orders',
          value: k.todayOrders ?? '—',
          note: k.ordersNote ?? `${k.mtdOrders ?? '—'} orders this month`,
          path: 'M5 4h14v17l-4-2-3 2-3-2-4 2z M9 9h6M9 13h4',
          detail: 'today',
        },
        {
          label: 'Average bill',
          value: formatInr(k.todayAvgBillPaise),
          note: k.avgBillNote ?? `${formatInr(k.mtdAvgBillPaise)} monthly average`,
          path: 'M5 5h14M5 10h14M8 5c9 0 9 10 0 10l6 6',
          detail: 'today',
        },
        {
          label: 'Month-to-date sales',
          value: formatInr(k.mtdNetSalesPaise),
          note: k.mtdMomNote,
          path: 'M4 4v16h16M8 15l4-5 3 2 5-6',
          detail: 'monthly',
        },
        {
          label: 'Operating margin',
          value:
            data.monthlyPerformance.operatingMarginPct == null
              ? '—'
              : data.monthlyPerformance.operatingMarginPct + '%',
          note:
            data.monthlyPerformance.status === 'unavailable'
              ? 'Monthly estimate unavailable'
              : `${formatInr(data.monthlyPerformance.operatingProfitPaise)} estimated monthly profit`,
          path: 'M20 13a8 8 0 1 1-9-9v9z M14 3v7h7a7 7 0 0 0-7-7z',
          detail: 'monthly',
        },
      ] as const);

  return (
    <AppShell
      activePath="/"
      title="Owner Dashboard"
      subtitle={`Business date: ${data.businessDate} · Live cafe metrics`}
      controls={
        <>
          <div className="control-group">
            <label htmlFor="dash-date">Date</label>
            <input
              id="dash-date"
              disabled={loading}
              type="date"
              value={businessDate}
              onChange={(e) => handleDateChange(e.target.value)}
            />
          </div>

          <div className="control-group">
            <label htmlFor="dash-channel">Channel</label>
            <select
              id="dash-channel"
              disabled={loading}
              value={channel}
              onChange={(e) => handleChannelChange(e.target.value as ChannelFilter)}
            >
              <option value="all">All channels</option>
              <option value="walk_in">Walk-in</option>
              <option value="swiggy">Swiggy</option>
              <option value="zomato">Zomato</option>
            </select>
          </div>

          {lt && lt.totalOrders > 0 && (
            <fieldset disabled={loading} className="mode-toggle" aria-label="Sales summary scope">
              <button
                type="button"
                className={`mode-btn${viewScope === 'all_time' ? ' active' : ''}`}
                aria-pressed={viewScope === 'all_time'}
                onClick={() => setViewScope('all_time')}
              >
                All-time
              </button>
              <button
                type="button"
                className={`mode-btn${viewScope === 'day' ? ' active' : ''}`}
                aria-pressed={viewScope === 'day'}
                onClick={() => setViewScope('day')}
              >
                Selected day
              </button>
            </fieldset>
          )}
        </>
      }
    >
      {errorMsg && (
        <div className="alert-banner danger" role="alert">
          {errorMsg}
        </div>
      )}

      <div className="analytics" aria-busy={loading}>
        <div className="analytics-intro">
          <DashboardIntro />
          <button type="button" className="net-card" onClick={() => setDetail('today')}>
            <span>
              {isAllTime ? 'Lifetime net sales' : 'Net sales'}{' '}
              <b>
                {isAllTime ? 'All-time · Live' : 'Live'}
                {!isAllTime && data.coverage.status === 'partial' ? ' · Partial' : ''} ↗
              </b>
            </span>
            <strong>{formatInr(heroSalesPaise)}</strong>
            <small>
              {isAllTime && lt
                ? `${lt.firstDate ?? '—'} → ${lt.lastDate ?? '—'} · Cash ${formatInr(lt.cashPaise)} · UPI ${formatInr(lt.upiPaise)}`
                : k.todaySameWeekdayNote}
            </small>
          </button>
        </div>
        <div className="analytics-heading">
          <h2>Sales overview</h2>
          <span className={statusInfo.className}>{isAllTime ? `All-time (${lt?.totalOrders ?? 0} bills)` : statusInfo.label}</span>
          <span role="status">{loading ? 'Refreshing…' : effectiveData.coverage.headline}</span>
          <button type="button" className="row-link" onClick={() => setDetail('today')}>
            Channel details ↗
          </button>
        </div>
        <section className="metric-cards" aria-label="Sales and profit metrics">
          {metrics.map((m) => (
            <button
              type="button"
              className="panel metric-card"
              key={m.label}
              onClick={() => setDetail(m.detail)}
            >
              <span>
                <Icon path={m.path} />
                {m.label}
              </span>
              <strong>{m.value}</strong>
              <small>{m.note}</small>
            </button>
          ))}
        </section>
        <div className="analytics-pair">
          <HourChart key={(isAllTime ? 'all_time' : effectiveData.businessDate) + effectiveData.channel} data={effectiveData} hours={hours} />
          <MixChart key={(isAllTime ? 'all_time' : effectiveData.businessDate) + effectiveData.channel + effectiveData.cashUpiSplit.status} data={effectiveData} />
        </div>
        <div className="rank-pair">
          <section className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Best sellers</h2>
                <p className="panel-sub">
                  {isAllTime ? 'All-time walk-in items' : 'Walk-in items'} · ranked by units sold
                </p>
              </div>
              <button type="button" className="link-btn" onClick={() => setDetail('items')}>
                View all
              </button>
            </div>
            {!effectiveData.items.top.length ? (
              <div className="empty-box">{effectiveData.items.note}</div>
            ) : (
              effectiveData.items.top.map((item) => (
                <button
                  key={item.itemId}
                  type="button"
                  className="best-row"
                  onClick={() => setDetail('items')}
                >
                  <ProductImage name={item.name} />
                  <span>
                    <strong>{item.name}</strong>
                    <span className="rank-bar">
                      <i
                        style={{
                          width:
                            (100 * item.units) / Math.max(1, ...effectiveData.items.top.map((i) => i.units)) + '%',
                        }}
                      />
                    </span>
                  </span>
                  <span>
                    <b>{item.units} units</b>
                    <small>
                      {item.orders} orders · {formatInr(item.netSalesPaise)}
                    </small>
                  </span>
                </button>
              ))
            )}
          </section>
          <section aria-label="Customer rankings">
            <div className="panel">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Walk-in regulars</h2>
                  <p className="panel-sub">{data.walkIns.rankingRuleNote}</p>
                </div>
                <button type="button" className="link-btn" onClick={() => setDetail('walkins')}>
                  View all
                </button>
              </div>

              {data.walkIns.top.length === 0 ? (
                <div className="empty-box">{data.walkIns.note}</div>
              ) : (
                <section
                  className="table-wrapper"
                  tabIndex={0}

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
                        <tr key={cust.customerId} className="clickable" onClick={() => setDetail('walkins')}>
                          <td>
                            <button type="button" className="row-link">
                              {cust.name}
                            </button>
                          </td>
                          <td className="num">{cust.visitDays}</td>
                          <td className="num">{cust.linkedBills}</td>
                          <td className="num">
                            <strong>{formatInr(cust.totalSpendPaise)}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              )}
            </div>
          </section>
        </div>
        <div className="analytics-bottom">
          <section className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Needs attention</h2>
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
                  <strong style={{ color: 'var(--amber)' }}>
                    {formatInr(data.monthlyPerformance.operatingProfitPaise)}
                  </strong>
                </div>
                <div className="metric-row">
                  <span>Operating Margin</span>
                  <strong>{data.monthlyPerformance.operatingMarginPct}%</strong>
                </div>
                <div
                  style={{
                    height: 6,
                    borderRadius: 'var(--round)',
                    background: 'var(--border)',
                    margin: '4px 0 8px',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      height: '100%',
                      width: `${Math.max(0, Math.min(100, data.monthlyPerformance.operatingMarginPct ?? 0))}%`,
                      background: 'var(--amber)',
                      borderRadius: 'var(--round)',
                    }}
                  />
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
                {data.growth.totalBudgetPaise != null &&
                  data.growth.totalBudgetPaise > 0 &&
                  data.growth.totalSpendPaise != null && (
                    <>
                      <span className="rank-bar">
                        <i
                          style={{
                            width:
                              Math.min(
                                100,
                                (100 * data.growth.totalSpendPaise) / data.growth.totalBudgetPaise,
                              ) + '%',
                          }}
                        />
                      </span>
                      <small>
                        {Math.round((100 * data.growth.totalSpendPaise) / data.growth.totalBudgetPaise)}% of
                        budget spent
                      </small>
                    </>
                  )}
              </div>
            )}
          </section>
        </div>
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
            {detail === 'attention' && 'Needs attention'}
          </h1>
          <button type="button" className="link-btn" onClick={() => setDetail(null)}>
            Close
          </button>
        </div>

        <div className="dialog-body">
          {detail === 'today' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <p style={{ margin: 0, fontSize: '0.88rem' }}>{effectiveData.coverage.headline}</p>
              <section className="table-wrapper" tabIndex={0} aria-label="Channel breakdown">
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
                    {effectiveData.coverage.channels.map((c) => (
                      <tr key={c.channel}>
                        <td>{c.label}</td>
                        <td>{c.status.replace('_', ' ')}</td>
                        <td className="num">{c.orders ?? '—'}</td>
                        <td className="num">{formatInr(c.netSalesPaise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
              <div className="empty-box">{effectiveData.cashUpiSplit.note}</div>
            </div>
          )}

          {detail === 'items' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
                {effectiveData.items.rankingRuleNote} {effectiveData.items.note}
              </p>
              {effectiveData.items.all.length === 0 ? (
                <div className="empty-box">{effectiveData.items.note}</div>
              ) : (
                <>
                  <section className="table-wrapper" tabIndex={0} aria-label="Full item rankings">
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
                      <PagedItems table columns={6} filter="Search items">
                        {effectiveData.items.all.map((item) => (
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
                      </PagedItems>
                    </table>
                  </section>
                  <div>
                    <h2 style={{ fontSize: '0.92rem', margin: '8px 0 6px' }}>Common Item Pairs</h2>
                    {effectiveData.items.pairs.map((p) => (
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
                  <section className="table-wrapper" tabIndex={0} aria-label="Full walk-in rankings">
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
                      <PagedItems table columns={6} filter="Search walk-ins">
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
                      </PagedItems>
                    </table>
                  </section>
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
                  <div className="metric-row">
                    <span>Revenue</span>
                    <strong>{formatInr(data.monthlyPerformance.revenuePaise)}</strong>
                  </div>
                  <div className="metric-row">
                    <span>Estimated Ingredient &amp; Packaging COGS</span>
                    <strong>{formatInr(data.monthlyPerformance.cogsPaise)}</strong>
                  </div>
                  <div className="metric-row">
                    <span>Platform Fees</span>
                    <strong>{formatInr(data.monthlyPerformance.platformFeesPaise)}</strong>
                  </div>
                  <div className="metric-row">
                    <span>Ad Spend</span>
                    <strong>{formatInr(data.monthlyPerformance.adSpendPaise)}</strong>
                  </div>
                  <div className="metric-row">
                    <span>Shared Overhead</span>
                    <strong>{formatInr(data.monthlyPerformance.overheadPaise)}</strong>
                  </div>
                  <div className="metric-row">
                    <span>Operating Profit (Est.)</span>
                    <strong>
                      {formatInr(data.monthlyPerformance.operatingProfitPaise)} (
                      {data.monthlyPerformance.operatingMarginPct}%)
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
                <section className="table-wrapper" tabIndex={0} aria-label="Growth platforms">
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
                          <td>
                            {p.attributionSource} · {p.breakEvenStatus}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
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
