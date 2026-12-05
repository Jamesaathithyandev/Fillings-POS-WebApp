'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import AppShell, { formatInr } from '@/components/AppShell';
import type { GrowthPlatform, GrowthWorkspacePayload } from '@/backend/modules/growth/service';

export default function GrowthClient({ initialData }: { initialData: GrowthWorkspacePayload }) {
  const router = useRouter();
  const [data, setData] = useState(initialData);
  const [month, setMonth] = useState(initialData.month);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [platform, setPlatform] = useState<GrowthPlatform>('zomato');
  const [campaignName, setCampaignName] = useState('');
  const [budgetRupees, setBudgetRupees] = useState('');
  const [ordersInput, setOrdersInput] = useState('');
  const [salesRupees, setSalesRupees] = useState('');
  const [source, setSource] = useState('Manual owner entry');
  const [isVerified, setIsVerified] = useState(false);

  async function refresh(targetMonth = month) {
    const res = await fetch(`/api/growth?month=${encodeURIComponent(targetMonth)}`, { cache: 'no-store' });
    if (res.status === 401) {
      router.replace('/login');
      return;
    }
    if (res.ok) setData((await res.json()) as GrowthWorkspacePayload);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const plannedBudgetPaise = Math.round(Number(budgetRupees) * 100);
      const manualAttributedOrders = ordersInput.trim() === '' ? null : Number(ordersInput);
      const manualAttributedSalesPaise =
        salesRupees.trim() === '' ? null : Math.round(Number(salesRupees) * 100);
      const res = await fetch('/api/growth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month,
          platform,
          campaignName,
          plannedBudgetPaise,
          manualAttributedOrders,
          manualAttributedSalesPaise,
          attributionSource: source,
          isVerified,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not save campaign.');
      setCampaignName('');
      setBudgetRupees('');
      setOrdersInput('');
      setSalesRupees('');
      setStatusMsg('Campaign saved.');
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell
      activePath="/growth"
      title="Growth & Ad Budgets"
      subtitle="Planned monthly budgets vs. actual ad spend sourced from Expenses (never double-counted)"
      controls={
        <div className="control-group">
          <label htmlFor="grow-month">Month</label>
          <input
            id="grow-month"
            type="month"
            value={month}
            onChange={(e) => {
              setMonth(e.target.value);
              refresh(e.target.value);
            }}
          />
        </div>
      }
    >
      {data.note && <div className="empty-box">{data.note}</div>}
      {errorMsg && <div className="empty-box" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>{errorMsg}</div>}
      {statusMsg && <div className="empty-box" style={{ background: 'var(--ok-bg)', color: 'var(--ok)' }}>{statusMsg}</div>}

      <section className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
        <div className="kpi-card highlight">
          <div className="kpi-label"><span>Planned Budget</span></div>
          <div className="kpi-value">{formatInr(data.totalPlannedBudgetPaise)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label"><span>Actual Ad Spend (Expenses)</span></div>
          <div className="kpi-value">{formatInr(data.actualAdSpendPaise)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label"><span>Remaining Budget</span></div>
          <div className="kpi-value">{formatInr(data.remainingBudgetPaise)}</div>
        </div>
      </section>

      <form onSubmit={handleSave} className="panel">
        <div className="panel-header"><h2 className="panel-title">Add Campaign Budget &amp; Manual Results</h2></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
          <div>
            <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Platform</label>
            <select value={platform} onChange={(e) => setPlatform(e.target.value as GrowthPlatform)} style={{ width: '100%', padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }}>
              <option value="zomato">Zomato</option>
              <option value="swiggy">Swiggy</option>
              <option value="walk_in">Walk-in</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div>
            <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Campaign Name</label>
            <input type="text" required value={campaignName} onChange={(e) => setCampaignName(e.target.value)} style={{ width: '100%', padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
          </div>
          <div>
            <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Planned Budget (₹)</label>
            <input type="number" min="0" step="0.01" required value={budgetRupees} onChange={(e) => setBudgetRupees(e.target.value)} style={{ width: '100%', padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
          </div>
          <div>
            <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Attributed Orders (optional)</label>
            <input type="number" min="0" step="1" placeholder="Unavailable" value={ordersInput} onChange={(e) => setOrdersInput(e.target.value)} style={{ width: '100%', padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
          </div>
          <div>
            <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Attributed Sales ₹ (optional)</label>
            <input type="number" min="0" step="0.01" placeholder="Unavailable" value={salesRupees} onChange={(e) => setSalesRupees(e.target.value)} style={{ width: '100%', padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
          </div>
          <div>
            <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Source</label>
            <input type="text" value={source} onChange={(e) => setSource(e.target.value)} style={{ width: '100%', padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
          </div>
        </div>
        <div style={{ marginTop: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <label style={{ fontSize: '0.82rem', display: 'flex', gap: 6, alignItems: 'center' }}>
            <input type="checkbox" checked={isVerified} onChange={(e) => setIsVerified(e.target.checked)} />
            Verified against platform statement
          </label>
          <button type="submit" disabled={busy || !data.migrationApplied} style={{ border: 0, background: 'var(--accent)', color: '#fff', borderRadius: 8, padding: '8px 14px', fontWeight: 600 }}>
            {busy ? 'Saving…' : 'Save Campaign'}
          </button>
        </div>
      </form>

      <section className="panel">
        <div className="panel-header"><h2 className="panel-title">Campaigns ({month})</h2></div>
        {data.campaigns.length === 0 ? (
          <div className="empty-box">No campaigns planned for {month}.</div>
        ) : (
          <div className="table-wrapper" tabIndex={0} role="region" aria-label="Growth campaigns table">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Platform</th>
                  <th>Campaign</th>
                  <th className="num">Budget</th>
                  <th className="num">Orders</th>
                  <th className="num">Sales</th>
                  <th>Source &amp; Status</th>
                </tr>
              </thead>
              <tbody>
                {data.campaigns.map((c) => (
                  <tr key={c.id}>
                    <td style={{ textTransform: 'capitalize' }}>{c.platform}</td>
                    <td><strong>{c.campaignName}</strong></td>
                    <td className="num">{formatInr(c.plannedBudgetPaise)}</td>
                    <td className="num">{c.manualAttributedOrders ?? 'Unavailable'}</td>
                    <td className="num">{formatInr(c.manualAttributedSalesPaise)}</td>
                    <td>{c.attributionSource} · {c.isVerified ? 'Verified' : 'Manual / Unverified'}</td>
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
