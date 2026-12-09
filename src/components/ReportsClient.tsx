'use client';

import { PagedItems } from './WorkspaceUI';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import AppShell, { formatInr } from '@/components/AppShell';
import type { ChannelFilter } from '@/backend/modules/dashboard/types';
import type { ReportsPayload } from '@/backend/modules/reports/service';

export default function ReportsClient({ initialData }: { initialData: ReportsPayload }) {
  const router = useRouter();
  const [data, setData] = useState(initialData);
  const [fromDate, setFromDate] = useState(initialData.fromDate);
  const [toDate, setToDate] = useState(initialData.toDate);
  const [channel, setChannel] = useState<ChannelFilter>(initialData.channel);

  async function refresh(f = fromDate, t = toDate, c = channel) {
    const params = new URLSearchParams({ from: f, to: t, channel: c });
    const res = await fetch(`/api/reports?${params.toString()}`, { cache: 'no-store' });
    if (res.status === 401) {
      router.replace('/login');
      return;
    }
    if (res.ok) setData((await res.json()) as ReportsPayload);
  }

  const exportUrl = `/api/reports/export.csv?from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}&channel=${encodeURIComponent(channel)}`;
  const p = data.profitEstimate;
  const rs = data.rangeSummary;
  const lt = data.lifetimeSummary;
  const todayIst = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const monthStartIst = `${todayIst.slice(0, 7)}-01`;

  return (
    <AppShell
      activePath="/reports"
      title="Reports & Operating Profit"
      subtitle="Daily sales register, Cash/UPI totals, CSV spreadsheet export, and estimated monthly operating profit"
      controls={
        <>
          {data.earliestBusinessDate && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                const start = data.earliestBusinessDate!;
                setFromDate(start);
                setToDate(todayIst);
                refresh(start, todayIst, channel);
              }}
            >
              All-time ({data.earliestBusinessDate} → Today)
            </button>
          )}
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setFromDate(monthStartIst);
              setToDate(todayIst);
              refresh(monthStartIst, todayIst, channel);
            }}
          >
            This month
          </button>
          <div className="control-group">
            <label htmlFor="rep-from">From</label>
            <input id="rep-from" type="date" value={fromDate} onChange={(e) => { setFromDate(e.target.value); refresh(e.target.value, toDate, channel); }} />
          </div>
          <div className="control-group">
            <label htmlFor="rep-to">To</label>
            <input id="rep-to" type="date" value={toDate} onChange={(e) => { setToDate(e.target.value); refresh(fromDate, e.target.value, channel); }} />
          </div>
          <div className="control-group">
            <label htmlFor="rep-ch">Channel</label>
            <select id="rep-ch" value={channel} onChange={(e) => { const c = e.target.value as ChannelFilter; setChannel(c); refresh(fromDate, toDate, c); }}>
              <option value="all">All channels</option>
              <option value="walk_in">Walk-in</option>
              <option value="zomato">Zomato</option>
              <option value="swiggy">Swiggy</option>
            </select>
          </div>
          <a href={exportUrl} className="btn-primary">Export CSV</a>
        </>
      }
    >
      {data.note && <div className="alert-banner info">{data.note}</div>}

      {lt && lt.totalRecordedPaise > 0 && (
        <section className="panel" style={{ marginBottom: 14 }}>
          <div className="panel-header" style={{ marginBottom: 10 }}>
            <div>
              <h2 className="panel-title">All-Time Lifetime Sales</h2>
              <p className="panel-sub">
                {lt.firstDate ?? '—'} → {lt.lastDate ?? '—'} · Walk-in Cash + UPI + Recorded Delivery
              </p>
            </div>
            {fromDate !== lt.firstDate && lt.firstDate && (
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  const start = lt.firstDate!;
                  setFromDate(start);
                  setToDate(todayIst);
                  refresh(start, todayIst, channel);
                }}
              >
                Load all {lt.walkInOrders} orders in register →
              </button>
            )}
          </div>
          <section className="kpi-grid" style={{ marginBottom: 0 }}>
            <div className="kpi-card hero-amber">
              <div className="kpi-label"><span>Lifetime Total Sales</span></div>
              <div className="kpi-value">{formatInr(lt.totalRecordedPaise)}</div>
              <div className="kpi-sub">{lt.walkInOrders} walk-in bills</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label"><span>Lifetime Cash</span></div>
              <div className="kpi-value">{formatInr(lt.walkInCashPaise)}</div>
              <div className="kpi-sub">{lt.walkInCashOrders} cash bills</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label"><span>Lifetime UPI</span></div>
              <div className="kpi-value">{formatInr(lt.walkInUpiPaise)}</div>
              <div className="kpi-sub">{lt.walkInUpiOrders} UPI bills</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label"><span>Swiggy &amp; Zomato</span></div>
              <div className="kpi-value">{formatInr(lt.reportedDeliverySalesPaise)}</div>
              <div className="kpi-sub">Zomato {formatInr(lt.zomatoReportedPaise)} · Swiggy {formatInr(lt.swiggyReportedPaise)}</div>
            </div>
          </section>
        </section>
      )}

      <section className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label"><span>Range Walk-in Net</span></div>
          <div className="kpi-value">{formatInr(rs ? rs.walkInNetSalesPaise : p.walkInNetSalesPaise)}</div>
          <div className="kpi-sub">{rs ? `${rs.walkInOrders} bills (${fromDate} → ${toDate})` : 'After full refunds'}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label"><span>Range Cash vs UPI</span></div>
          <div className="kpi-value" style={{ fontSize: '1.15rem' }}>
            {rs ? `${formatInr(rs.walkInCashPaise)} / ${formatInr(rs.walkInUpiPaise)}` : '—'}
          </div>
          <div className="kpi-sub">
            {rs ? `Cash (${rs.walkInCashOrders}) · UPI (${rs.walkInUpiOrders})` : 'Cash & UPI tender split'}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label"><span>Range Delivery</span></div>
          <div className="kpi-value">{formatInr(rs ? rs.reportedDeliverySalesPaise : p.reportedDeliverySalesPaise)}</div>
          <div className="kpi-sub">Zomato &amp; Swiggy reported</div>
        </div>
        <div className="kpi-card hero-amber">
          <div className="kpi-label"><span>Month Operating Profit ({p.month})</span></div>
          <div className="kpi-value">{formatInr(p.estimatedOperatingProfitPaise)}</div>
          <div className="kpi-sub">{p.operatingMarginPct !== null ? `${p.operatingMarginPct}% operating margin` : 'Margin unavailable'}</div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Estimated Monthly Operating Profit ({p.month})</h2>
            <p className="panel-sub">{p.cogsBasis}</p>
          </div>
        </div>
        <div className="metric-row"><span>Walk-in Net Sales (after refunds)</span><strong>{formatInr(p.walkInNetSalesPaise)}</strong></div>
        <div className="metric-row"><span>Reported Delivery Sales (unreconciled)</span><strong>{formatInr(p.reportedDeliverySalesPaise)}</strong></div>
        <div className="metric-row"><span>COGS ({p.cogsBasis})</span><strong>−{formatInr(p.cogsPaise)}</strong></div>
        <div className="metric-row"><span>Ad Spend (from Expenses)</span><strong>−{formatInr(p.adSpendPaise)}</strong></div>
        <div className="metric-row"><span>Other Operating Expenses</span><strong>−{formatInr(p.otherOperatingExpensesPaise)}</strong></div>
        <div className="metric-row" style={{ fontSize: '1.05rem', paddingTop: 12 }}>
          <strong>Estimated Operating Profit</strong>
          <strong style={{ color: 'var(--amber)' }}>
            {formatInr(p.estimatedOperatingProfitPaise)} {p.operatingMarginPct !== null ? `(${p.operatingMarginPct}%)` : ''}
          </strong>
        </div>
        <div style={{ marginTop: 12, padding: '10px 12px', background: 'var(--surface-muted)', borderRadius: 'var(--radius-sm)', fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
          <div><strong>Included:</strong> {p.included.join(' · ')}</div>
          <div style={{ marginTop: 2 }}><strong>Not included:</strong> {p.missing.join(' · ')}</div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Daily Sales Register ({data.dailyRows.length} days)</h2>
        </div>
        {data.dailyRows.length === 0 ? (
          <div className="empty-box">No sales records in this date range.</div>
        ) : (
          <section className="table-wrapper" tabIndex={0} aria-label="Daily sales register">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th className="num">Cash</th>
                  <th className="num">UPI</th>
                  <th className="num">Walk-in Net</th>
                  <th className="num">Orders</th>
                  <th className="num">Refunds</th>
                  <th className="num">Zomato</th>
                  <th className="num">Swiggy</th>
                  <th className="num">Total Recorded</th>
                </tr>
              </thead>
              <PagedItems table columns={9} filter="Search daily sales">
                {data.dailyRows.map((r) => (
                  <tr key={r.businessDate}>
                    <td><strong>{r.businessDate}</strong></td>
                    <td className="num">{formatInr(r.walkInCashPaise)}</td>
                    <td className="num">{formatInr(r.walkInUpiPaise)}</td>
                    <td className="num">{formatInr(r.walkInNetSalesPaise)}</td>
                    <td className="num">{r.walkInOrders}</td>
                    <td className="num">{formatInr(r.walkInRefundsPaise)}</td>
                    <td className="num">{formatInr(r.zomatoReportedPaise)}</td>
                    <td className="num">{r.swiggyReportedPaise === null ? '—' : formatInr(r.swiggyReportedPaise)}</td>
                    <td className="num"><strong>{formatInr(r.totalRecordedPaise)}</strong></td>
                  </tr>
                ))}
              </PagedItems>
            </table>
          </section>
        )}
      </section>
    </AppShell>
  );
}
