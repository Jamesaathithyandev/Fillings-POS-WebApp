'use client';

import { useState } from 'react';
import type { DashboardPayload, PeakHourBucket } from '@/backend/modules/dashboard/types';
import { formatInr } from './AppShell';

const colors = { walk_in: 'var(--accent)', swiggy: 'var(--orange)', zomato: 'var(--yellow)' };

// Split preview totals into illustrative hours, rounding cumulative amounts
// so each channel's orders and paise reconcile exactly to its daily total.
export function chartHours(data: DashboardPayload): PeakHourBucket[] {
  if (data.mode === 'live') return data.peakHours.buckets;
  if (!data.kpis.todayOrders) return [];
  const weights = [3, 5, 4, 8, 12, 8, 5, 6, 8, 10, 13, 7];
  const buckets = weights.map((_, i) => ({
    hourLabel: String(i + 9).padStart(2, '0') + ':00',
    orders: 0,
    netSalesPaise: 0,
  }));
  const sum = weights.reduce((a, b) => a + b, 0);
  for (const row of data.coverage.channels) {
    if ((data.channel !== 'all' && row.channel !== data.channel) || !row.orders || row.netSalesPaise == null)
      continue;
    let cumulative = 0,
      prevOrders = 0,
      prevSales = 0;
    for (const [i, weight] of weights.entries()) {
      cumulative += weight;
      const orders = Math.round((row.orders * cumulative) / sum);
      const sales = Math.round((row.netSalesPaise * orders) / row.orders);
      buckets[i].orders += orders - prevOrders;
      buckets[i].netSalesPaise += sales - prevSales;
      prevOrders = orders;
      prevSales = sales;
    }
  }
  return buckets;
}

export function SalesSpark({ hours }: { hours: PeakHourBucket[] }) {
  if (hours.length < 2) return null;
  let running = 0;
  const series = hours.map((h) => (running += h.netSalesPaise));
  const max = Math.max(1, ...series),
    min = Math.min(0, ...series);
  const points = series
    .map((v, i) => `${4 + (i * 232) / (series.length - 1)},${43 - (39 * (v - min)) / (max - min)}`)
    .join(' ');
  return (
    <svg viewBox="0 0 240 48" preserveAspectRatio="none" aria-hidden="true" className="sales-spark">
      <polygon points={'4,48 ' + points + ' 236,48'} fill="currentColor" opacity=".12" />
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function Switch({
  options,
  value,
  change,
  label,
}: {
  options: string[];
  value: string;
  change: (v: string) => void;
  label: string;
}) {
  return (
    <fieldset className="chart-tabs" aria-label={label}>
      {options.map((i) => (
        <button
          type="button"
          key={i}
          aria-pressed={value === i}
          className={'chart-tab' + (value === i ? ' active' : '')}
          onClick={() => change(i)}
        >
          {i}
        </button>
      ))}
    </fieldset>
  );
}

export function HourChart({ data, hours }: { data: DashboardPayload; hours: PeakHourBucket[] }) {
  const [view, setView] = useState('Sales');
  const [selected, select] = useState<string>();
  const sales = view === 'Sales';
  const values = hours.map((h) => (sales ? h.netSalesPaise / 100 : h.orders));
  const peak = values.indexOf(Math.max(...values));
  const picked = hours.findIndex((h) => h.hourLabel === selected);
  const active = picked < 0 ? peak : picked;
  const current = hours[active];
  const magnitude = Math.max(1, ...values.map(Math.abs)) / 4;
  const base = 10 ** Math.floor(Math.log10(magnitude));
  const step = Math.max(1, Math.ceil(magnitude / base) * base);
  const min = Math.floor(Math.min(0, ...values) / step) * step;
  const max = Math.max(step, Math.ceil(Math.max(0, ...values) / step) * step);
  const y = (v: number) => (100 * (max - v)) / (max - min);
  const times = hours.map((h) => Number.parseInt(h.hourLabel, 10));
  const span = hours.length ? times[times.length - 1] - times[0] + 1 : 1;
  const x = (i: number) => (100 * (times[i] - times[0] + 0.5)) / span;
  const points = values.map((v, i) => x(i) + ',' + y(v)).join(' ');
  const ticks = Array.from({ length: 1 + Math.round((max - min) / step) }, (_, i) => max - i * step);
  return (
    <section className="panel hour-chart">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">Hourly performance</h2>
          <p className="panel-sub">
            {data.mode === 'preview' ? 'Illustrative hourly split' : 'Paid walk-in bills'} · IST
          </p>
        </div>
        <Switch options={['Sales', 'Orders']} value={view} change={setView} label="Hourly metric" />
      </div>
      {!current ? (
        <div className="empty-box">
          {data.mode === 'live' ? data.peakHours.note : 'No recorded orders for this selection.'}
        </div>
      ) : (
        <>
          <div className="hour-reading" aria-live="polite">
            <strong>{sales ? formatInr(current.netSalesPaise) : current.orders + ' orders'}</strong>
            <span>
              {current.hourLabel} · {sales ? current.orders + ' orders' : formatInr(current.netSalesPaise)}
            </span>
            {values[active] === values[peak] && <b>Peak</b>}
          </div>
          <div className="hour-plot">
            {ticks.map((t) => (
              <div key={t} className="hour-tick" style={{ top: y(t) + '%' }}>
                <span>
                  {sales ? '₹' : ''}
                  {t.toLocaleString('en-IN', { notation: 'compact', maximumFractionDigits: 1 })}
                </span>
              </div>
            ))}
            {sales && (
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <defs>
                  <linearGradient
                    id="sales-wash"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                    gradientUnits="objectBoundingBox"
                  >
                    <stop stopColor="var(--accent)" stopOpacity=".24" />
                    <stop offset="1" stopColor="var(--accent)" stopOpacity=".015" />
                  </linearGradient>
                </defs>
                <polygon
                  points={x(0) + ',' + y(0) + ' ' + points + ' ' + x(values.length - 1) + ',' + y(0)}
                  fill="url(#sales-wash)"
                />
                <polyline
                  points={points}
                  stroke="var(--accent)"
                  strokeWidth="2.6"
                  strokeLinejoin="round"
                  fill="none"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            )}
            {hours.map((h, i) => (
              <button
                type="button"
                className="hour-hit"
                key={h.hourLabel}
                style={{ left: x(i) + '%', width: 100 / span + '%' }}
                aria-pressed={active === i}
                aria-label={h.hourLabel + ', ' + formatInr(h.netSalesPaise) + ', ' + h.orders + ' orders'}
                onFocus={() => select(h.hourLabel)}
                onPointerEnter={() => select(h.hourLabel)}
                onClick={() => select(h.hourLabel)}
              >
                {sales ? (
                  <i className="hour-point" style={{ top: y(values[i]) + '%' }} />
                ) : (
                  <i className="hour-bar" style={{ height: 100 - y(values[i]) + '%' }} />
                )}
                {(times[i] - times[0]) % Math.ceil(span / 6) === 0 && <span>{h.hourLabel.slice(0, 2)}h</span>}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

export function MixChart({ data }: { data: DashboardPayload }) {
  const [view, setView] = useState(data.cashUpiSplit.status === 'available' ? 'Payments' : 'Channels');
  const payments = view === 'Payments';
  const tender = data.cashUpiSplit;
  const rows = payments
    ? [
        { label: 'Cash', amount: tender.cashPaise, color: colors.walk_in, note: '' },
        { label: 'UPI', amount: tender.upiPaise, color: colors.swiggy, note: '' },
      ]
    : data.coverage.channels
        .filter((r) => data.channel === 'all' || data.channel === r.channel)
        .map((r) => ({
          label: r.label,
          amount: r.netSalesPaise,
          color: colors[r.channel],
          note: r.status.replaceAll('_', ' '),
        }));
  const total = rows.reduce((a, r) => a + (r.amount ?? 0), 0);
  const canPlot = total > 0 && rows.every((r) => (r.amount ?? 0) >= 0);
  let offset = 0;
  const stops = rows.map((r) => {
    const start = offset;
    offset += canPlot ? ((r.amount ?? 0) * 100) / total : 0;
    return r.color + ' ' + start + '% ' + offset + '%';
  });
  const top = rows.reduce<(typeof rows)[number] | undefined>(
    (a, r) => (!a || (r.amount ?? 0) > (a.amount ?? 0) ? r : a),
    undefined,
  );
  const percent = (amount: number) => Math.round((amount * 100) / total) + '%';
  return (
    <section className="panel mix-chart">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">Sales mix</h2>
          <p className="panel-sub">{payments ? 'Walk-in payments' : 'Recorded net sales'}</p>
        </div>
        <Switch options={['Channels', 'Payments']} value={view} change={setView} label="Sales breakdown" />
      </div>
      {payments && tender.status === 'unavailable' ? (
        <div className="empty-box">{tender.note}</div>
      ) : (
        <>
          {canPlot && top ? (
            <div
              className="mix-ring"
              aria-hidden="true"
              style={{ background: 'conic-gradient(' + stops.join(',') + ')' }}
            >
              <div>
                <strong>{percent(top.amount ?? 0)}</strong>
                {top.label}
              </div>
            </div>
          ) : (
            <p className="panel-sub">No positive sales mix to display.</p>
          )}
          {rows.map((r) => (
            <div className="mix-row" key={r.label}>
              <i style={{ background: r.color }} />
              <span>{r.label}</span>
              <strong>{r.amount == null ? r.note || 'Unavailable' : formatInr(r.amount)}</strong>
              <span>{canPlot && r.amount != null ? percent(r.amount) : '—'}</span>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
