'use client';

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

  return (
    <AppShell
      activePath="/reports"
      title="Reports & Operating Profit"
      subtitle="Daily & monthly sales register, CSV export, and estimated operating profit"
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
          <a href={exportUrl} className="link-btn" style={{ textDecoration: 'none' }}>Export CSV</a>
        </>
      }
    >
      {data.note && <div className="empty-box">{data.note}</div>}

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Estimated Monthly Operating Profit ({data.profitEstimate.month})</h2>
            <p className="panel-sub">{data.profitEstimate.cogsBasis}</p>
          </div>
        </div>
        <div className="metric-row"><span>Walk-in Net Sales (after refunds)</span><strong>{formatInr(data.profitEstimate.walkInNetSalesPaise)}</strong></div>
        <div className="metric-row"><span>Reported Delivery Sales (unreconciled)</span><strong>{formatInr(data.profitEstimate.reportedDeliverySalesPaise)}</strong></div>
        <div className="metric-row"><span>COGS ({data.profitEstimate.cogsBasis})</span><strong>{formatInr(data.profitEstimate.cogsPaise)}</strong></div>
        <div className="metric-row"><span>Ad Spend (from Expenses)</span><strong>{formatInr(data.profitEstimate.adSpendPaise)}</strong></div>
        <div className="metric-row"><span>Other Operating Expenses</span><strong>{formatInr(data.profitEstimate.otherOperatingExpensesPaise)}</strong></div>
        <div className="metric-row" style={{ fontSize: '1rem' }}>
          <strong>Estimated Operating Profit</strong>
          <strong>{formatInr(data.profitEstimate.estimatedOperatingProfitPaise)} {data.profitEstimate.operatingMarginPct !== null ? `(${data.profitEstimate.operatingMarginPct}%)` : ''}</strong>
        </div>
        <div style={{ marginTop: 10, fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
          <div><strong>Included:</strong> {data.profitEstimate.included.join(' · ')}</div>
          <div><strong>Missing / Not included:</strong> {data.profitEstimate.missing.join(' · ')}</div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header"><h2 className="panel-title">Daily Sales Register</h2></div>
        {data.dailyRows.length === 0 ? (
          <div className="empty-box">No sales records in this date range.</div>
        ) : (
          <div className="table-wrapper" tabIndex={0} role="region" aria-label="Daily sales register">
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
              <tbody>
                {data.dailyRows.map((r) => (
                  <tr key={r.businessDate}>
                    <td><strong>{r.businessDate}</strong></td>
                    <td className="num">{formatInr(r.walkInNetSalesPaise)}</td>
                    <td className="num">{r.walkInOrders}</td>
                    <td className="num">{formatInr(r.walkInRefundsPaise)}</td>
                    <td className="num">{formatInr(r.zomatoReportedPaise)}</td>
                    <td className="num">{formatInr(r.swiggyReportedPaise)}</td>
                    <td className="num"><strong>{formatInr(r.totalRecordedPaise)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AppShell>
  );
}
