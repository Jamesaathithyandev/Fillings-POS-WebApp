'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import type { GrowthCampaignRow, GrowthWorkspacePayload } from '@/backend/modules/growth/service';
import { stages, type Stage } from '@/backend/modules/growth/strategy';
import AppShell, { formatInr } from './AppShell';
import GrowthCampaignEditor, { briefs, type Brief } from './GrowthCampaignEditor';
import { SearchBar, PagedItems } from './WorkspaceUI';
import './operations.css';

const tabs = ['Overview', 'Campaigns', 'Roadmap', 'Results'] as const;
type Tab = (typeof tabs)[number];
const channel = (s: string) =>
  ({ walk_in: 'Walk-in', swiggy: 'Swiggy', zomato: 'Zomato', other: 'Other' })[s] ?? s;
const ratio = (n: number | null, d: number | null, scale = 1) =>
  n === null || d === null || d <= 0 ? null : (n * scale) / d;
const pct = (v: number | null) => (v === null ? '—' : v.toFixed(1) + '%');
const number = (v: number | null) => (v === null ? '—' : v.toLocaleString('en-IN'));
function Metric({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <article className="panel ops-metric">
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </article>
  );
}
export default function GrowthClient({ initialData }: { initialData: GrowthWorkspacePayload }) {
  const router = useRouter();
  const [brief, setBrief] = useState<Brief>();
  const [data, setData] = useState(initialData),
    [month, setMonth] = useState(initialData.month),
    [tab, select] = useState<Tab>('Overview');
  const [query, search] = useState(''),
    [stage, setStage] = useState('All stages'),
    [loading, setLoading] = useState(false);
  const [editor, edit] = useState<GrowthCampaignRow | null | undefined>(undefined);
  const [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const sequence = useRef(0);
  async function load(next: string, openId?: string) {
    const request = ++sequence.current;
    setMonth(next);
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/growth?month=' + encodeURIComponent(next), { cache: 'no-store' });
      if (res.status === 401) {
        router.replace('/login');
        return;
      }
      if (!res.ok) throw Error('Could not load the strategy workspace.');
      const nextData = (await res.json()) as GrowthWorkspacePayload;
      if (sequence.current !== request) return;
      setData(nextData);
      if (openId) {
        const found = nextData.campaigns.find((c) => c.id === openId);
        if (!found) throw Error('Campaign unavailable. Refresh the roadmap.');
        edit(found);
      }
    } catch (e) {
      if (request === sequence.current)
        setError(e instanceof Error ? e.message : 'Could not load this month.');
    } finally {
      if (request === sequence.current) setLoading(false);
    }
  }
  const isCurrent = data.month === month;
  const plans = data.campaigns;
  const spend = data.actualAdSpendPaise;
  const expenses = data.expenses ?? [];
  const spendByCampaign = new Map<string, number>();
  for (const e of expenses)
    if (e.campaignId) spendByCampaign.set(e.campaignId, (spendByCampaign.get(e.campaignId) ?? 0) + e.amount);
  const booked = (id: string) => spendByCampaign.get(id) ?? null;
  const active = plans.filter((p) => p.strategy.stage === 'Running').length;
  const unassigned = expenses.filter((e) => !e.campaignId);
  const verified = plans.filter((c) => c.isVerified && c.manualAttributedSalesPaise !== null);
  const verifiedSales = verified.length
    ? verified.reduce((a, c) => a + (c.manualAttributedSalesPaise ?? 0), 0)
    : null;
  const sortedChannels = ['walk_in', 'swiggy', 'zomato', 'other']
    .map((p) => ({
      label: channel(p),
      budget: plans.filter((c) => c.platform === p).reduce((a, c) => a + c.plannedBudgetPaise, 0),
    }))
    .sort((a, b) => b.budget - a.budget);
  const share = ratio(spend, data.totalPlannedBudgetPaise, 100);
  const filtered = plans.filter(
    (c) =>
      (stage === 'All stages' || stage === c.strategy.stage) &&
      [c.campaignName, c.strategy.audience, c.strategy.owner, c.strategy.channel, channel(c.platform)]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  );
  const road = data.roadmap ?? [];
  const openPlan = (id: string, m: string) => {
    setMessage('');
    if (m === data.month) edit(plans.find((p) => p.id === id));
    else void load(m, id);
  };
  return (
    <AppShell
      activePath="/growth"
      title="Growth strategy"
      subtitle="Plan campaigns, track ad spend and review what brought customers in."
      controls={
        <>
          <label className="control-group">
            Budget month
            <input
              type="month"
              value={month}
              onChange={(e) => {
                if (e.target.value) {
                  setMessage('');
                  void load(e.target.value);
                }
              }}
            />
          </label>
          <button
            className="btn-primary"
            type="button"
            disabled={!data.migrationApplied || loading || !isCurrent}
            onClick={() => {
              setBrief(undefined);
              edit(null);
            }}
          >
            + Plan campaign
          </button>
        </>
      }
    >
      {error && (
        <div className="alert-banner danger" role="alert">
          {error}{' '}
          <button type="button" className="link-btn" onClick={() => load(month)}>
            Retry
          </button>
        </div>
      )}
      {message && (
        <p role="status" className="alert-banner ok">
          {message}
        </p>
      )}
      {data.databaseStatus === 'unavailable' && <div className="alert-banner warn">{data.note}</div>}
      {data.databaseStatus === 'connected' && !data.plannerEnabled && (
        <p className="alert-banner warn">
          Apply database migration 013 to enable the roadmap, action plans and expense linking.
        </p>
      )}
      <nav className="ops-tabs" aria-label="Growth views">
        {tabs.map((t) => (
          <button type="button" key={t} aria-pressed={tab === t} onClick={() => select(t)}>
            {t}
          </button>
        ))}
      </nav>
      {loading && <span role="status">Loading {month}…</span>}
      {isCurrent && (
        <>
          {tab === 'Overview' && (
            <>
              <div className="ops-overview">
                <section className="ops-lead">
                  <span>Monthly ad budget</span>
                  <strong>{data.migrationApplied ? formatInr(data.totalPlannedBudgetPaise) : '—'}</strong>
                  <small>
                    {plans.length} campaigns · {active} running
                  </small>
                  <div className="ops-track">
                    <i style={{ width: Math.min(100, share ?? 0) + '%' }} />
                  </div>
                  <small>{share === null ? 'Budget utilisation unavailable' : pct(share) + ' spent'}</small>
                </section>
                <section className="panel category-summary">
                  <h2 className="panel-title">Planned budget by channel</h2>
                  {sortedChannels.map((c) => (
                    <div className="ops-bar-row" key={c.label}>
                      <span>{c.label}</span>
                      <i>
                        <b
                          style={{ width: (ratio(c.budget, data.totalPlannedBudgetPaise, 100) ?? 0) + '%' }}
                        />
                      </i>
                      <strong>{data.migrationApplied ? formatInr(c.budget) : '—'}</strong>
                    </div>
                  ))}
                </section>
              </div>
              <section className="ops-metrics" aria-label="Monthly performance">
                <Metric
                  label="Booked ad spend"
                  value={formatInr(spend)}
                  detail="Active ad expenses in the ledger"
                />
                <Metric
                  label={
                    data.remainingBudgetPaise !== null && data.remainingBudgetPaise < 0
                      ? 'Over budget'
                      : 'Available budget'
                  }
                  value={formatInr(
                    data.remainingBudgetPaise === null ? null : Math.abs(data.remainingBudgetPaise),
                  )}
                  detail="Against this month’s plan"
                />
                <Metric
                  label="Verified attributed sales"
                  value={formatInr(verifiedSales)}
                  detail={verified.length + ' campaigns with verified sales'}
                />
              </section>
              <section className="panel">
                <div className="panel-header">
                  <div>
                    <h2 className="panel-title">Ad expenses to assign</h2>
                    <p className="panel-sub">Link each expense to its campaign in the campaign editor.</p>
                  </div>
                  <Link className="link-btn" href="/expenses">
                    Expenses →
                  </Link>
                </div>
                {data.actualAdSpendPaise === null || !data.plannerEnabled ? (
                  <div className="empty-box">Ad expense breakdown unavailable.</div>
                ) : unassigned.length ? (
                  <section className="table-wrapper" tabIndex={0} aria-label="Unassigned ad expenses">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Vendor or description</th>
                          <th className="num">Amount</th>
                        </tr>
                      </thead>
                      <PagedItems table columns={3}>
                        {unassigned.map((e) => (
                          <tr key={e.id}>
                            <td>{e.date}</td>
                            <td>{e.vendor}</td>
                            <td className="num">{formatInr(e.amount)}</td>
                          </tr>
                        ))}
                      </PagedItems>
                    </table>
                  </section>
                ) : (
                  <div className="empty-box">
                    {expenses.length
                      ? 'All ad expenses have a campaign.'
                      : 'No ad expenses booked for this month.'}
                  </div>
                )}
              </section>
            </>
          )}
          {(tab === 'Campaigns' || (tab === 'Overview' && !plans.length)) && (
            <section className="panel">
              <h2 className="panel-title">Start with a cafe plan</h2>
              <p className="panel-sub">Set a budget month and targets. Use ₹0 for a plan without paid ads.</p>
              <div className="campaign-list">
                {briefs.map((b) => (
                  <article className="campaign-card" key={b.name}>
                    <small>{b.channel}</small>
                    <h3>{b.name}</h3>
                    <p>{b.objective}</p>
                    <button
                      type="button"
                      className="link-btn"
                      disabled={loading}
                      onClick={() => {
                        setBrief(b);
                        edit(null);
                      }}
                    >
                      {data.plannerEnabled ? 'Use plan →' : 'Preview plan →'}
                    </button>
                  </article>
                ))}
              </div>
            </section>
          )}
          {tab === 'Campaigns' && (
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Campaign planner</h2>
                  <p className="panel-sub">
                    {month} · {plans.length} campaigns
                  </p>
                </div>
                <label className="field-label">
                  Stage
                  <select className="field-select" value={stage} onChange={(e) => setStage(e.target.value)}>
                    {['All stages', ...stages].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
              </div>
              <SearchBar label="Search campaigns, audiences or owners" value={query} onChange={search} />
              <div className="campaign-list">
                {filtered.map((c) => (
                  <article className="campaign-card" key={c.id}>
                    <div className="ops-actions">
                      <span className="status-pill pill-accent">{c.strategy.stage}</span>
                      <span>{channel(c.platform)}</span>
                    </div>
                    <h3>{c.campaignName}</h3>
                    <p>
                      {c.strategy.objective || c.strategy.offer || 'Set an objective in the campaign brief.'}
                    </p>
                    <div className="metric-row">
                      <span>Budget</span>
                      <strong>{formatInr(c.plannedBudgetPaise)}</strong>
                    </div>
                    <div className="metric-row">
                      <span>Linked spend</span>
                      <strong>{formatInr(booked(c.id))}</strong>
                    </div>
                    <small>
                      {[c.strategy.owner, c.strategy.start].filter(Boolean).join(' · ') ||
                        'Owner and launch date pending'}
                    </small>
                    <button type="button" className="link-btn" onClick={() => edit(c)}>
                      Open campaign →
                    </button>
                  </article>
                ))}
              </div>
              {!filtered.length && (
                <div className="empty-box">
                  {plans.length ? 'No matching campaigns.' : 'No campaigns planned for this month.'}
                </div>
              )}
            </section>
          )}
          {tab === 'Roadmap' && (
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Campaign roadmap</h2>
                  <p className="panel-sub">
                    From {month} onward, including earlier campaigns still scheduled, running or in review.
                  </p>
                </div>
              </div>
              <div className="roadmap-board">
                {stages.map((s: Stage) => (
                  <section key={s} className="roadmap-lane">
                    <h3>
                      {s}
                      <small>{road.filter((r) => r.strategy.stage === s).length}</small>
                    </h3>
                    {road
                      .filter((r) => r.strategy.stage === s)
                      .map((r) => {
                        const todo = r.strategy.tasks
                          .filter((t) => !t.done)
                          .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'))[0];
                        return (
                          <button type="button" key={r.id} onClick={() => openPlan(r.id, r.month)}>
                            <small>{r.strategy.start || r.month}</small>
                            <strong>{r.name}</strong>
                            {r.strategy.owner && <small>{r.strategy.owner}</small>}
                            {todo && (
                              <span>
                                {todo.label}
                                {todo.due ? ' · ' + todo.due : ''}
                              </span>
                            )}
                            {r.strategy.tasks.length > 0 && (
                              <small>
                                {r.strategy.tasks.filter((t) => t.done).length}/{r.strategy.tasks.length}{' '}
                                actions done
                              </small>
                            )}
                          </button>
                        );
                      })}
                  </section>
                ))}
              </div>
            </section>
          )}
          {tab === 'Results' && (
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Campaign results</h2>
                  <p className="panel-sub">
                    Return on ad spend uses attributed sales divided by linked ad expenses. Empty results
                    appear as a dash.
                  </p>
                </div>
              </div>
              {!plans.length ? (
                <div className="empty-box">Create a campaign to track results.</div>
              ) : (
                plans.map((c) => {
                  const s = c.strategy,
                    cost = booked(c.id),
                    roas = ratio(c.manualAttributedSalesPaise, cost),
                    cpa = ratio(cost, c.manualAttributedOrders);
                  return (
                    <article key={c.id} className="result-card">
                      <div className="panel-header">
                        <div>
                          <h3>{c.campaignName}</h3>
                          <small>
                            {channel(c.platform)} · {c.isVerified ? 'Verified' : 'Owner reported'} ·{' '}
                            {c.attributionSource}
                          </small>
                        </div>
                        <button type="button" className="link-btn" onClick={() => edit(c)}>
                          Update results
                        </button>
                      </div>
                      <div className="result-values">
                        {[
                          ['Impressions', number(s.impressions)],
                          ['Clicks', number(s.clicks)],
                          ['Click-through rate', pct(ratio(s.clicks, s.impressions, 100))],
                          ['Orders', number(c.manualAttributedOrders)],
                          ['Attributed sales', formatInr(c.manualAttributedSalesPaise)],
                          ['Linked spend', formatInr(cost)],
                          ['Click-to-order rate', pct(ratio(c.manualAttributedOrders, s.clicks, 100))],
                          ['Order goal reached', pct(ratio(c.manualAttributedOrders, s.targetOrders, 100))],
                          ['ROAS', roas === null ? '—' : roas.toFixed(2) + '×'],
                          ['Cost per order', formatInr(cpa === null ? null : Math.round(cpa))],
                          ['Order target', s.targetOrders === null ? '—' : number(s.targetOrders)],
                          ['Sales target', formatInr(s.targetSalesPaise)],
                        ].map(([label, value]) => (
                          <div key={label}>
                            <small>{label}</small>
                            <strong>{value}</strong>
                          </div>
                        ))}
                      </div>
                      {s.learning && (
                        <p>
                          <b>Learning</b> · {s.learning}
                        </p>
                      )}
                      {s.decision && (
                        <p>
                          <b>Next decision</b> · {s.decision}
                        </p>
                      )}
                    </article>
                  );
                })
              )}
            </section>
          )}
        </>
      )}
      {editor !== undefined && (
        <GrowthCampaignEditor
          brief={editor ? undefined : brief}
          key={editor?.id ?? 'new'}
          data={data}
          campaign={editor}
          onClose={() => edit(undefined)}
          onSaved={(m) => {
            edit(undefined);
            select('Campaigns');
            search('');
            setStage('All stages');
            setMessage('Campaign saved.');
            void load(m);
          }}
        />
      )}
    </AppShell>
  );
}
