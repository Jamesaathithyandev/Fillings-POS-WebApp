'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import type {
  GrowthCampaignRow,
  GrowthWorkspacePayload,
  GrowthPlatform,
} from '@/backend/modules/growth/service';
import { blankStrategy, stages, type Strategy } from '@/backend/modules/growth/strategy';
import { formatInr } from './AppShell';

export const briefs = [
  {
    name: 'Weekday lunch offer',
    platform: 'walk_in',
    channel: 'Local social ads',
    objective: 'Increase weekday lunch orders',
    audience: 'People working within walking distance',
    offer: 'Test a sandwich and drink pairing against the regular menu',
    creative: 'Show the pairing, pickup hours and a unique offer code.',
    tasks: [
      'Record baseline lunch orders and margin',
      'Set offer terms and a tracking code',
      'Compare redemptions and margin with the baseline',
    ],
  },
  {
    name: 'Delivery listing test',
    platform: 'swiggy',
    channel: 'Sponsored listing',
    objective: 'Measure orders from a promoted menu item',
    audience: 'Delivery customers near the cafe',
    offer: 'Feature one high-margin item during a chosen service window',
    creative: 'Use a clear product photo and compare two listing headlines.',
    tasks: [
      'Choose an item and record its contribution per order',
      'Set a daily spend cap and launch window',
      'Match the platform statement to ad expenses and review cost per order',
    ],
  },
  {
    name: 'Repeat-visit plan',
    platform: 'walk_in',
    channel: 'In-store',
    objective: 'Bring first-time customers back',
    audience: 'First-time walk-in customers',
    offer: 'Test a return-visit incentive with a redemption window',
    creative: 'Prepare a short counter script and a receipt message.',
    tasks: [
      'Choose a redemption window and baseline',
      'Brief staff and record the offer code',
      'Compare return visits and record the next decision',
    ],
  },
] as const;
export type Brief = (typeof briefs)[number];
type Props = {
  brief?: Brief;
  data: GrowthWorkspacePayload;
  campaign: GrowthCampaignRow | null;
  onClose: () => void;
  onSaved: (month: string) => void;
};
const optional = (s: FormDataEntryValue | null, multiplier = 1) =>
  s === null || String(s).trim() === '' ? null : Math.round(Number(s) * multiplier);
function Field({
  name,
  label,
  value = '',
  kind = 'text',
  required = false,
  maxLength = 2000,
}: {
  name: string;
  label: string;
  value?: string | number | null;
  kind?: string;
  required?: boolean;
  maxLength?: number;
}) {
  return (
    <label className="field-label">
      {label}
      <input
        name={name}
        type={kind}
        min={kind === 'number' ? 0 : undefined}
        step={kind === 'number' ? (name.toLowerCase().includes('rupees') ? '0.01' : '1') : undefined}
        maxLength={maxLength}
        required={required}
        defaultValue={value ?? ''}
        className="field-input"
      />
    </label>
  );
}
export default function GrowthCampaignEditor({ data, campaign: c, onClose, onSaved, brief }: Props) {
  const preview = !!brief && !data.plannerEnabled;
  const detailed = data.plannerEnabled || preview;
  const modal = useRef<HTMLDialogElement>(null);
  const [month, setMonth] = useState(c?.month ?? data.month),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const initial: Strategy = c?.strategy ?? {
    ...blankStrategy(),
    ...brief,
    tasks: brief?.tasks.map((label) => ({ label, done: false, due: '' })) ?? [],
  };
  const [tasks, setTasks] = useState(() => initial.tasks.map((t, i) => ({ ...t, key: String(i) })));
  const [createId] = useState(() => crypto.randomUUID());
  const expenses = (data.expenses ?? []).filter((e) => !e.campaignId || e.campaignId === c?.id);
  useEffect(() => {
    modal.current?.showModal();
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (preview) return;
    setBusy(true);
    setError('');
    const form = new FormData(event.currentTarget);
    const str = (key: string) => String(form.get(key) ?? '').trim();
    const strategy: Strategy = {
      stage: str('stage') as Strategy['stage'],
      channel: str('channel'),
      audience: str('audience'),
      objective: str('objective'),
      offer: str('offer'),
      creative: str('creative'),
      owner: str('owner'),
      start: str('start'),
      end: str('end'),
      targetOrders: optional(form.get('targetOrders')),
      targetSalesPaise: optional(form.get('targetSalesRupees'), 100),
      impressions: optional(form.get('impressions')),
      clicks: optional(form.get('clicks')),
      decision: str('decision'),
      learning: str('learning'),
      tasks: tasks.map(({ label, due, done }) => ({ label, due, done })),
    };
    try {
      const res = await fetch('/api/growth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: c?.id,
          createId,
          version: c?.version,
          month,
          platform: str('platform') as GrowthPlatform,
          campaignName: str('name'),
          plannedBudgetPaise: optional(form.get('budgetRupees'), 100),
          notes: str('notes'),
          manualAttributedOrders: optional(form.get('orders')),
          manualAttributedSalesPaise: optional(form.get('salesRupees'), 100),
          attributionSource: str('source'),
          isVerified: form.has('verified'),
          ...(data.plannerEnabled ? { strategy, expenseIds: form.getAll('expenseId') } : {}),
        }),
      });
      const result = await res.json();
      if (!res.ok) throw Error(result.error ?? 'Could not save campaign.');
      onSaved(month);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Check the campaign list before retrying.');
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={modal}
      className="detail-dialog campaign-editor"
      aria-labelledby="campaign-title"
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      onClose={onClose}
    >
      <div className="dialog-head">
        <h2 id="campaign-title">{c ? 'Edit campaign' : 'Plan a campaign'}</h2>
        <button type="button" disabled={busy} className="link-btn" onClick={onClose}>
          Close
        </button>
      </div>
      <form onSubmit={submit} className="dialog-body">
        {preview && (
          <p className="alert-banner info">
            Plan preview · connect the database and apply migration 013 to save this plan.
          </p>
        )}
        <fieldset disabled={busy || preview} className="campaign-form">
          <section>
            <h3>Campaign brief</h3>
            <div className="form-grid">
              <Field
                name="name"
                label="Campaign name"
                required
                maxLength={160}
                value={c?.campaignName ?? brief?.name}
              />
              <label className="field-label">
                Budget month
                <input
                  required
                  type="month"
                  className="field-input"
                  disabled={!!c}
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                />
              </label>
              <label className="field-label">
                Sales channel
                <select
                  name="platform"
                  className="field-select"
                  defaultValue={c?.platform ?? brief?.platform ?? 'walk_in'}
                >
                  <option value="walk_in">Walk-in</option>
                  <option value="swiggy">Swiggy</option>
                  <option value="zomato">Zomato</option>
                  <option value="other">Other</option>
                </select>
              </label>
              <Field
                name="budgetRupees"
                label="Planned budget (₹)"
                kind="number"
                required
                value={c ? c.plannedBudgetPaise / 100 : ''}
              />
              {detailed && (
                <>
                  <label className="field-label">
                    Stage
                    <select className="field-select" name="stage" defaultValue={initial.stage}>
                      {stages.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                  <Field name="owner" label="Campaign owner" value={initial.owner} />
                  <Field name="channel" label="Advertising channel" value={initial.channel} />
                  <Field name="objective" label="Business objective" value={initial.objective} />
                  <Field name="audience" label="Target audience" value={initial.audience} />
                  <Field name="offer" label="Offer or experiment" value={initial.offer} />
                  <Field name="start" label="Launch date" kind="date" value={initial.start} />
                  <Field name="end" label="End date" kind="date" value={initial.end} />
                  <Field
                    name="targetOrders"
                    label="Target orders"
                    kind="number"
                    value={initial.targetOrders}
                  />
                  <Field
                    name="targetSalesRupees"
                    label="Target sales (₹)"
                    kind="number"
                    value={initial.targetSalesPaise === null ? '' : initial.targetSalesPaise / 100}
                  />
                </>
              )}
            </div>
            {detailed && (
              <label className="field-label">
                Creative brief
                <textarea
                  className="field-input"
                  name="creative"
                  maxLength={2000}
                  defaultValue={initial.creative}
                  placeholder="Message, placement, format and call to action"
                />
              </label>
            )}
          </section>
          {detailed && (
            <section>
              <div className="panel-header">
                <h3>Action plan</h3>
                <button
                  type="button"
                  className="link-btn"
                  disabled={tasks.length >= 30}
                  onClick={() =>
                    setTasks([...tasks, { key: crypto.randomUUID(), label: '', due: '', done: false }])
                  }
                >
                  + Action
                </button>
              </div>
              {tasks.map((t, i) => (
                <div className="ops-task" key={t.key}>
                  <label>
                    <input
                      aria-label={'Complete action ' + (i + 1)}
                      type="checkbox"
                      checked={t.done}
                      onChange={(e) =>
                        setTasks(tasks.map((x) => (x === t ? { ...x, done: e.target.checked } : x)))
                      }
                    />
                  </label>
                  <input
                    className="field-input"
                    aria-label={'Action ' + (i + 1)}
                    required
                    maxLength={250}
                    value={t.label}
                    placeholder="Action to take"
                    onChange={(e) =>
                      setTasks(tasks.map((x) => (x === t ? { ...x, label: e.target.value } : x)))
                    }
                  />
                  <input
                    className="field-input"
                    type="date"
                    aria-label={'Due date for action ' + (i + 1)}
                    value={t.due}
                    onChange={(e) =>
                      setTasks(tasks.map((x) => (x === t ? { ...x, due: e.target.value } : x)))
                    }
                  />
                  <button
                    type="button"
                    className="link-btn"
                    aria-label={'Remove action ' + (i + 1)}
                    onClick={() => setTasks(tasks.filter((x) => x !== t))}
                  >
                    Remove
                  </button>
                </div>
              ))}
              {!tasks.length && (
                <p className="panel-sub">Add a dated action for creative, launch or follow-up.</p>
              )}
            </section>
          )}
          {detailed && (
            <section>
              <h3>Link ad expenses</h3>
              <p className="panel-sub">Link ledger entries to calculate campaign spend and return.</p>
              {month === data.month && expenses.length ? (
                expenses.map((e) => (
                  <label key={e.id} className="ops-check">
                    <input
                      type="checkbox"
                      name="expenseId"
                      value={e.id}
                      defaultChecked={!!c && e.campaignId === c.id}
                    />
                    {e.date} · {e.vendor}
                    <b>{formatInr(e.amount)}</b>
                  </label>
                ))
              ) : (
                <p className="panel-sub">
                  {month !== data.month
                    ? 'Save this plan and open its budget month to link expenses.'
                    : 'No available ad expenses for this month.'}
                </p>
              )}
            </section>
          )}
          <section>
            <h3>Results and review</h3>
            <div className="form-grid">
              {detailed && (
                <>
                  <Field name="impressions" label="Impressions" kind="number" value={initial.impressions} />
                  <Field name="clicks" label="Clicks" kind="number" value={initial.clicks} />
                </>
              )}
              <Field
                name="orders"
                label="Attributed orders"
                kind="number"
                value={c?.manualAttributedOrders}
              />
              <Field
                name="salesRupees"
                label="Attributed sales (₹)"
                kind="number"
                value={c?.manualAttributedSalesPaise == null ? '' : c.manualAttributedSalesPaise / 100}
              />
              <Field name="source" label="Attribution source" value={c?.attributionSource} />
              {detailed && (
                <label className="field-label">
                  Next decision
                  <select name="decision" className="field-select" defaultValue={initial.decision}>
                    <option value="">Awaiting review</option>
                    {['Repeat', 'Scale up', 'Revise and retest', 'Stop'].map((d) => (
                      <option key={d}>{d}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <label className="ops-check">
              <input type="checkbox" name="verified" defaultChecked={c?.isVerified} />
              Verified against the source
            </label>
            {detailed && (
              <label className="field-label">
                What did you learn?
                <textarea
                  className="field-input"
                  name="learning"
                  maxLength={2000}
                  defaultValue={initial.learning}
                />
              </label>
            )}
            <label className="field-label">
              Notes
              <textarea name="notes" className="field-input" maxLength={3000} defaultValue={c?.notes} />
            </label>
          </section>
          {error && (
            <p role="alert" className="alert-banner danger">
              {error}
            </p>
          )}
          <div className="ops-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              {busy ? 'Saving…' : 'Save campaign'}
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}
