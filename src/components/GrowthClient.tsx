'use client';

import { PagedItems } from './WorkspaceUI';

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
      setStatusMsg('Campaign budget saved.');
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
      subtitle="Compare monthly campaign budgets against actual ad spend sourced from Expenses"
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
      {data.note && <div className="alert-banner info">{data.note}</div>}
      {errorMsg && <div role="alert" className="alert-banner danger">{errorMsg}</div>}
      {statusMsg && <div role="status" className="alert-banner ok">{statusMsg}</div>}

      <section className="kpi-grid">
        <div className="kpi-card hero-amber">
          <div className="kpi-label"><span>Planned Budget ({month})</span></div>
          <div className="kpi-value">{formatInr(data.totalPlannedBudgetPaise)}</div>
          <div className="kpi-sub">Total campaign allocation</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label"><span>Actual Ad Spend</span></div>
          <div className="kpi-value">{formatInr(data.actualAdSpendPaise)}</div>
          <div className="kpi-sub">Linked directly from Expenses</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label"><span>Remaining Budget</span></div>
          <div className="kpi-value">{formatInr(data.remainingBudgetPaise)}</div>
          <div className="kpi-sub">Never double-counted in profit</div>
        </div>
      </section>

      <form onSubmit={handleSave} className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Add Campaign Budget &amp; Results</h2>
            <p className="panel-sub">Track planned marketing budgets and optional attributed results</p>
          </div>
        </div>

        <div className="form-grid">
          <div className="field-group">
            <label htmlFor="gr-plat" className="field-label">Platform</label>
            <select id="gr-plat" value={platform} onChange={(e) => setPlatform(e.target.value as GrowthPlatform)} className="field-select">
              <option value="zomato">Zomato</option>
              <option value="swiggy">Swiggy</option>
              <option value="walk_in">Walk-in</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div className="field-group">
            <label htmlFor="gr-name" className="field-label">Campaign Name</label>
            <input id="gr-name" type="text" required placeholder="e.g. Weekend Coffee Boost" value={campaignName} onChange={(e) => setCampaignName(e.target.value)} className="field-input" />
          </div>
          <div className="field-group">
            <label htmlFor="gr-bud" className="field-label">Planned Budget (₹)</label>
            <input id="gr-bud" type="number" min="0" step="0.01" required placeholder="0.00" value={budgetRupees} onChange={(e) => setBudgetRupees(e.target.value)} className="field-input" />
          </div>
          <div className="field-group">
            <label htmlFor="gr-ord" className="field-label">Attributed Orders (optional)</label>
            <input id="gr-ord" type="number" min="0" step="1" placeholder="Optional if tracked" value={ordersInput} onChange={(e) => setOrdersInput(e.target.value)} className="field-input" />
          </div>
          <div className="field-group">
            <label htmlFor="gr-sales" className="field-label">Attributed Sales ₹ (optional)</label>
            <input id="gr-sales" type="number" min="0" step="0.01" placeholder="Optional if tracked" value={salesRupees} onChange={(e) => setSalesRupees(e.target.value)} className="field-input" />
          </div>
          <div className="field-group">
            <label htmlFor="gr-src" className="field-label">Source</label>
            <input id="gr-src" type="text" value={source} onChange={(e) => setSource(e.target.value)} className="field-input" />
          </div>
        </div>

        <div style={{ marginTop: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <label className="toggle-tile" style={{ padding: '8px 12px' }}>
            <input type="checkbox" checked={isVerified} onChange={(e) => setIsVerified(e.target.checked)} />
            <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>Verified against platform statement</span>
          </label>
          <button type="submit" className="btn-primary" disabled={busy || !data.migrationApplied}>
            {busy ? 'Saving…' : 'Save Campaign'}
          </button>
        </div>
      </form>

      <section className="panel">
        <div className="panel-header"><h2 className="panel-title">Campaigns ({month})</h2></div>
        {data.campaigns.length === 0 ? (
          <div className="empty-box">No campaigns planned for {month}.</div>
        ) : (
          <section className="table-wrapper" tabIndex={0}  aria-label="Growth campaigns table">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Platform</th>
                  <th>Campaign</th>
                  <th className="num">Budget</th>
                  <th className="num">Orders</th>
                  <th className="num">Sales</th>
                  <th>Verification</th>
                </tr>
              </thead>
              <PagedItems table columns={6} filter="Search campaigns">
                {data.campaigns.map((c) => (
                  <tr key={c.id}>
                    <td style={{ textTransform: 'capitalize' }}>{c.platform.replace('_', '-')}</td>
                    <td><strong>{c.campaignName}</strong></td>
                    <td className="num">{formatInr(c.plannedBudgetPaise)}</td>
                    <td className="num">{c.manualAttributedOrders ?? 'Unavailable'}</td>
                    <td className="num">{formatInr(c.manualAttributedSalesPaise)}</td>
                    <td>
                      <span className={`status-pill ${c.isVerified ? 'pill-ok' : 'pill-muted'}`}>
                        {c.isVerified ? 'Verified' : 'Manual entry'}
                      </span>{' '}
                      <span className="field-hint">{c.attributionSource}</span>
                    </td>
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
