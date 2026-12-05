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

  return (
    <AppShell
      activePath="/reports"
      title="Reports & Operating Profit"
      subtitle="Daily sales register, CSV spreadsheet export, and estimated monthly operating profit"
      controls={
        <>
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

      <section className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label"><span>Walk-in Net Sales</span></div>
          <div className="kpi-value">{formatInr(p.walkInNetSalesPaise)}</div>
          <div className="kpi-sub">After full refunds</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label"><span>Reported Delivery</span></div>
          <div className="kpi-value">{formatInr(p.reportedDeliverySalesPaise)}</div>
          <div className="kpi-sub">Zomato &amp; Swiggy reported</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label"><span>Total Operating Costs</span></div>
          <div className="kpi-value">{formatInr(p.cogsPaise + p.adSpendPaise + p.otherOperatingExpensesPaise)}</div>
          <div className="kpi-sub">COGS, ad spend &amp; expenses</div>
        </div>
        <div className="kpi-card hero-amber">
          <div className="kpi-label"><span>Estimated Operating Profit</span></div>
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
        <div className="panel-header"><h2 className="panel-title">Daily Sales Register</h2></div>
        {data.dailyRows.length === 0 ? (
          <div className="empty-box">No sales records in this date range.</div>
        ) : (
          <section className="table-wrapper" tabIndex={0}  aria-label="Daily sales register">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th className="num">Walk-in Net</th>
                  <th className="num">Orders</th>
                  <th className="num">Refunds</th>
                  <th className="num">Zomato (Reported)</th>
                  <th className="num">Swiggy (Reported)</th>
                  <th className="num">Total Recorded</th>
                </tr>
              </thead>
              <PagedItems table columns={7} filter="Search daily sales">
                {data.dailyRows.map((r) => (
                  <tr key={r.businessDate}>
                    <td><strong>{r.businessDate}</strong></td>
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
