'use client';

import { useState, type FormEvent } from 'react';
import type {
  DailyPairingRule,
  DailyPickComponent,
  DailyPickStatus,
  DailyPickView,
  DailyRuleDiscountType,
  DailyRuleSlot,
  FestiveEventView,
  MenuPayload,
  OfferDiscountType,
  PairRole,
} from '@/backend/modules/menu/types';

function formatInr(paise: number): string {
  const rounded = Math.round(paise) / 100;
  return Number.isInteger(rounded) ? `₹${rounded}` : `₹${rounded.toFixed(2)}`;
}

function pairRoleLabel(role: PairRole): string {
  switch (role) {
    case 'main':
      return 'Sandwich / Main';
    case 'side':
      return 'Side / Snack';
    case 'drink':
      return 'Drink';
    case 'dessert':
      return 'Dessert / Sweet';
    case 'shareable':
      return 'Shareable / Pizza';
    case 'other':
      return 'Other';
  }
}

const PILL_BASE = {
  display: 'inline-block',
  fontSize: '0.72rem',
  fontWeight: 700,
  padding: '2px 8px',
  borderRadius: 999,
  background: '#FFE2DC',
  color: '#961F39',
} as const;
const PHOTO_PRESETS = [
  { label: 'Coffee & Sandwich Combo', value: '/design/coffee-sandwich-combo.png' },
  { label: 'Margherita Pizza', value: '/design/margherita-pizza.webp' },
  { label: 'Iced Vietnamese Coffee', value: '/design/iced-vietnamese-coffee.webp' },
  { label: 'Paneer Tikka Sandwich', value: '/design/paneer-tikka-sandwich.webp' },
  { label: 'Peri-Peri Fries', value: '/design/peri-peri-fries.webp' },
  { label: 'Strawberry Shake', value: '/design/strawberry-shake.webp' },
  { label: 'Chocolate Brownie', value: '/design/chocolate-brownie.webp' },
];

export interface Stage3PanelProps {
  data: MenuPayload;
  busy: boolean;
  setBusy: (b: boolean) => void;
  setErrorMessage: (msg: string | null) => void;
  setStatusMessage: (msg: string | null) => void;
  refreshMenu: () => Promise<void>;
}

export function DailyPicksPanel({
  data,
  busy,
  setBusy,
  setErrorMessage,
  setStatusMessage,
  refreshMenu,
}: Stage3PanelProps) {
  const [dayTab, setDayTab] = useState<'today' | 'tomorrow'>('today');

  // Rule Editor State
  const [rulePanelOpen, setRulePanelOpen] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | undefined>(undefined);
  const [ruleName, setRuleName] = useState('');
  const [ruleSlots, setRuleSlots] = useState<DailyRuleSlot[]>([
    { role: 'main', label: 'Sandwich / Main', quantity: 1 },
    { role: 'drink', label: 'Drink', quantity: 1 },
  ]);
  const [ruleDiscountType, setRuleDiscountType] = useState<DailyRuleDiscountType>('percent');
  const [ruleDiscountVal, setRuleDiscountVal] = useState('10');
  const [ruleAutoPublish, setRuleAutoPublish] = useState(false);
  const [ruleIsActive, setRuleIsActive] = useState(true);
  const [ruleExcludedIds, setRuleExcludedIds] = useState<string[]>([]);

  // Pick Editor State
  const [editingPick, setEditingPick] = useState<DailyPickView | null>(null);
  const [pickName, setPickName] = useState('');
  const [pickDesc, setPickDesc] = useState('');
  const [pickSellingRupees, setPickSellingRupees] = useState('0');
  const [pickTerms, setPickTerms] = useState('');
  const [pickComponents, setPickComponents] = useState<DailyPickComponent[]>([]);

  const qrEligibleItems = data.items.filter(
    (item) => !item.isArchived && item.showOnQr && item.itemType === 'standard',
  );

  const picksList = dayTab === 'today' ? data.todayDailyPicks : data.tomorrowDailyPicks;
  const activeBusinessDate =
    picksList[0]?.businessDate ??
    (dayTab === 'today' ? 'Today (IST)' : 'Tomorrow (IST)');

  function openNewRule(preset?: 'sandwich_drink' | 'main_side_drink' | 'meal_for_two') {
    setEditingRuleId(undefined);
    if (preset === 'main_side_drink') {
      setRuleName('Main + Side + Drink');
      setRuleSlots([
        { role: 'main', label: 'Main', quantity: 1 },
        { role: 'side', label: 'Side', quantity: 1 },
        { role: 'drink', label: 'Drink', quantity: 1 },
      ]);
      setRuleDiscountType('percent');
      setRuleDiscountVal('12');
    } else if (preset === 'meal_for_two') {
      setRuleName('Meal for Two');
      setRuleSlots([
        { role: 'main', label: 'Two Mains', quantity: 2 },
        { role: 'drink', label: 'Two Drinks', quantity: 2 },
      ]);
      setRuleDiscountType('flat');
      setRuleDiscountVal('50');
    } else {
      setRuleName('Sandwich + Drink Pairing');
      setRuleSlots([
        { role: 'main', label: 'Sandwich / Main', quantity: 1 },
        { role: 'drink', label: 'Drink', quantity: 1 },
      ]);
      setRuleDiscountType('percent');
      setRuleDiscountVal('10');
    }
    setRuleAutoPublish(false);
    setRuleIsActive(true);
    setRuleExcludedIds([]);
    setRulePanelOpen(true);
    setErrorMessage(null);
  }

  function openEditRule(rule: DailyPairingRule) {
    setEditingRuleId(rule.id);
    setRuleName(rule.name);
    setRuleSlots(rule.slotRoles.map((s) => ({ ...s })));
    setRuleDiscountType(rule.discountType);
    setRuleDiscountVal(
      rule.discountType === 'flat'
        ? String(rule.discountValue / 100)
        : String(rule.discountValue),
    );
    setRuleAutoPublish(rule.autoPublish);
    setRuleIsActive(rule.isActive);
    setRuleExcludedIds([...rule.excludedItemIds]);
    setRulePanelOpen(true);
    setErrorMessage(null);
  }

  function openEditPick(pick: DailyPickView) {
    setEditingPick(pick);
    setPickName(pick.name);
    setPickDesc(pick.description);
    setPickSellingRupees(String(pick.sellingPricePaise / 100));
    setPickTerms(pick.offerTerms);
    setPickComponents(pick.components.map((c) => ({ ...c })));
    setErrorMessage(null);
  }

  async function handleSaveRule(e: FormEvent) {
    e.preventDefault();
    if (ruleSlots.length === 0) {
      setErrorMessage('Add at least one slot role to the pairing rule.');
      return;
    }
    setBusy(true);
    setErrorMessage(null);
    try {
      const parsedVal = Number(ruleDiscountVal) || 0;
      const discountValue =
        ruleDiscountType === 'flat'
          ? Math.round(parsedVal * 100)
          : ruleDiscountType === 'percent'
            ? Math.round(parsedVal)
            : 0;
      const res = await fetch('/api/menu/daily-rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingRuleId,
          name: ruleName.trim(),
          slotRoles: ruleSlots,
          discountType: ruleDiscountType,
          discountValue,
          autoPublish: ruleAutoPublish,
          excludedItemIds: ruleExcludedIds,
          isActive: ruleIsActive,
          sortOrder: data.dailyRules.length + 1,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not save pairing rule.');
      setRulePanelOpen(false);
      setStatusMessage('Daily pairing rule saved.');
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSavePick(e: FormEvent) {
    e.preventDefault();
    if (!editingPick) return;
    if (pickComponents.length === 0) {
      setErrorMessage('Keep at least one item in a Daily Pick.');
      return;
    }
    const rupeesNum = Number(pickSellingRupees);
    if (!Number.isFinite(rupeesNum) || rupeesNum < 0) {
      setErrorMessage('Enter a valid selling price in ₹.');
      return;
    }
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/menu/daily-picks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingPick.id,
          name: pickName.trim(),
          description: pickDesc.trim(),
          components: pickComponents,
          sellingPricePaise: Math.round(rupeesNum * 100),
          offerTerms: pickTerms.trim(),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not update daily pick.');
      setEditingPick(null);
      setStatusMessage('Daily pick updated (manual edit preserved).');
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePickState(
    pick: DailyPickView,
    patch: { status?: DailyPickStatus; isPinned?: boolean; featuredInOffers?: boolean },
  ) {
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/menu/daily-picks/${encodeURIComponent(pick.id)}/state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not update daily pick state.');
      setStatusMessage('Daily pick status updated.');
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Status update failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRegenerate(businessDate: string) {
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/menu/daily-picks/regenerate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ businessDate }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not regenerate daily picks.');
      setStatusMessage(`Fresh ideas generated for ${businessDate} (manual edits kept).`);
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Regeneration failed.');
    } finally {
      setBusy(false);
    }
  }

  const pickCalculatedRegularPaise = pickComponents.reduce((sum, comp) => {
    const found = data.items.find((i) => i.id === comp.itemId);
    return sum + (found?.walkInPricePaise ?? 0) * Math.max(1, comp.quantity);
  }, 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Pairing Rules Section */}
      <section className="panel" aria-label="Daily Pairing Rules">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Daily Combo Rules</h2>
            <p className="panel-sub">
              Define pairing templates (Asia/Kolkata day). New rules default to manual approval before guests see them.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn-secondary" onClick={() => openNewRule('sandwich_drink')}>
              + Sandwich + Drink
            </button>
            <button type="button" className="btn-secondary" onClick={() => openNewRule('main_side_drink')}>
              + Main + Side + Drink
            </button>
            <button type="button" className="btn-secondary" onClick={() => openNewRule('meal_for_two')}>
              + Meal for Two
            </button>
          </div>
        </div>

        {rulePanelOpen && (
          <form
            onSubmit={handleSaveRule}
            style={{
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-md)',
              padding: 14,
              marginBottom: 14,
              background: 'var(--surface-muted)',
            }}
          >
            <div className="panel-header" style={{ marginBottom: 10 }}>
              <strong>{editingRuleId ? 'Edit Pairing Rule' : 'New Pairing Rule'}</strong>
              <button type="button" className="link-btn" onClick={() => setRulePanelOpen(false)}>
                Cancel
              </button>
            </div>
            <div className="form-grid">
              <div className="field-group">
                <label htmlFor="rule-name" className="field-label">Rule Name</label>
                <input
                  id="rule-name"
                  type="text"
                  required
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  className="field-input"
                />
              </div>
              <div className="field-group">
                <label htmlFor="rule-discount-type" className="field-label">Discount Rule</label>
                <select
                  id="rule-discount-type"
                  value={ruleDiscountType}
                  onChange={(e) => setRuleDiscountType(e.target.value as DailyRuleDiscountType)}
                  className="field-select"
                >
                  <option value="none">No discount (bundle regular prices)</option>
                  <option value="percent">% off sum</option>
                  <option value="flat">Flat ₹ off sum</option>
                </select>
              </div>
              {ruleDiscountType !== 'none' && (
                <div className="field-group">
                  <label htmlFor="rule-discount-val" className="field-label">
                    {ruleDiscountType === 'percent' ? 'Percent Off (%)' : 'Flat Discount (₹)'}
                  </label>
                  <input
                    id="rule-discount-val"
                    type="number"
                    min="0"
                    step="1"
                    value={ruleDiscountVal}
                    onChange={(e) => setRuleDiscountVal(e.target.value)}
                    className="field-input"
                  />
                </div>
              )}
            </div>

            <div style={{ marginTop: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: '0.84rem' }}>Pairing Slots</strong>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() =>
                    setRuleSlots((prev) => [
                      ...prev,
                      { role: 'side', label: 'Side / Snack', quantity: 1 },
                    ])
                  }
                >
                  + Add Slot
                </button>
              </div>
              {ruleSlots.map((slot, idx) => (
                <div key={idx} style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <select
                    aria-label="Slot role"
                    value={slot.role}
                    onChange={(e) =>
                      setRuleSlots((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? {
                                ...row,
                                role: e.target.value as PairRole,
                                label: pairRoleLabel(e.target.value as PairRole),
                              }
                            : row,
                        ),
                      )
                    }
                    className="field-select"
                    style={{ width: 170 }}
                  >
                    <option value="main">Sandwich / Main</option>
                    <option value="side">Side / Snack</option>
                    <option value="drink">Drink</option>
                    <option value="dessert">Dessert / Sweet</option>
                    <option value="shareable">Shareable / Pizza</option>
                    <option value="other">Other</option>
                  </select>
                  <input
                    aria-label="Slot label"
                    type="text"
                    value={slot.label}
                    onChange={(e) =>
                      setRuleSlots((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, label: e.target.value } : row)),
                      )
                    }
                    className="field-input"
                    style={{ flex: 1, minWidth: 140 }}
                  />
                  <input
                    aria-label="Slot quantity"
                    type="number"
                    min="1"
                    max="4"
                    value={slot.quantity}
                    onChange={(e) =>
                      setRuleSlots((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, quantity: Math.max(1, Number(e.target.value) || 1) } : row,
                        ),
                      )
                    }
                    className="field-input"
                    style={{ width: 70 }}
                  />
                  <button
                    type="button"
                    className="btn-danger"
                    onClick={() => setRuleSlots((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 12 }}>
              <label className="toggle-tile" style={{ padding: '6px 12px' }}>
                <input
                  type="checkbox"
                  checked={ruleAutoPublish}
                  onChange={(e) => setRuleAutoPublish(e.target.checked)}
                />
                <span style={{ fontSize: '0.82rem' }}>Auto-publish daily ideas (otherwise require approval)</span>
              </label>
              <label className="toggle-tile" style={{ padding: '6px 12px' }}>
                <input
                  type="checkbox"
                  checked={ruleIsActive}
                  onChange={(e) => setRuleIsActive(e.target.checked)}
                />
                <span style={{ fontSize: '0.82rem' }}>Active</span>
              </label>
            </div>

            {qrEligibleItems.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <strong style={{ fontSize: '0.82rem' }}>Exclude specific items from this rule</strong>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                  {qrEligibleItems.map((item) => (
                    <label key={item.id} className="toggle-tile" style={{ padding: '5px 9px' }}>
                      <input
                        type="checkbox"
                        checked={ruleExcludedIds.includes(item.id)}
                        onChange={(e) =>
                          setRuleExcludedIds((prev) =>
                            e.target.checked
                              ? [...prev, item.id]
                              : prev.filter((id) => id !== item.id),
                          )
                        }
                      />
                      <span style={{ fontSize: '0.78rem' }}>{item.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save Pairing Rule'}
              </button>
            </div>
          </form>
        )}

        {data.dailyRules.length === 0 ? (
          <div className="empty-box">
            No pairing rules yet. Click one of the presets above to start generating daily combo ideas.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {data.dailyRules.map((rule) => (
              <div
                key={rule.id}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-md)',
                  padding: '10px 14px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <strong>{rule.name}</strong>{' '}
                  <span style={PILL_BASE}>
                    {rule.autoPublish ? 'Auto-publish' : 'Manual approval'}
                  </span>{' '}
                  {!rule.isActive && <span style={{ ...PILL_BASE, background: '#f3f4f6', color: '#4b5563' }}>Paused</span>}
                  <div style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
                    {rule.slotRoles.map((s) => `${s.quantity}× ${s.label}`).join(' + ')} ·{' '}
                    {rule.discountType === 'none'
                      ? 'Regular sum price'
                      : rule.discountType === 'percent'
                        ? `${rule.discountValue}% off`
                        : `${formatInr(rule.discountValue)} off`}
                    {rule.excludedItemIds.length > 0 && ` · ${rule.excludedItemIds.length} excluded`}
                  </div>
                </div>
                <button type="button" className="btn-secondary" onClick={() => openEditRule(rule)}>
                  Edit Rule
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Pick Editor Modal */}
      {editingPick && (
        <form onSubmit={handleSavePick} className="panel">
          <div className="panel-header">
            <h2 className="panel-title">Edit Daily Pick ({editingPick.businessDate})</h2>
            <button type="button" className="link-btn" onClick={() => setEditingPick(null)}>
              Cancel
            </button>
          </div>
          <div className="form-grid">
            <div className="field-group">
              <label htmlFor="pick-name" className="field-label">Display Name</label>
              <input
                id="pick-name"
                type="text"
                required
                value={pickName}
                onChange={(e) => setPickName(e.target.value)}
                className="field-input"
              />
            </div>
            <div className="field-group">
              <label htmlFor="pick-price" className="field-label">
                Selling Price (₹ · items sum: {formatInr(pickCalculatedRegularPaise)})
              </label>
              <input
                id="pick-price"
                type="number"
                min="0"
                step="0.01"
                required
                value={pickSellingRupees}
                onChange={(e) => setPickSellingRupees(e.target.value)}
                className="field-input"
              />
            </div>
            <div className="field-group" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="pick-desc" className="field-label">Description</label>
              <input
                id="pick-desc"
                type="text"
                value={pickDesc}
                onChange={(e) => setPickDesc(e.target.value)}
                className="field-input"
              />
            </div>
            <div className="field-group" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="pick-terms" className="field-label">Offer Terms (if featured in Today’s Offers)</label>
              <input
                id="pick-terms"
                type="text"
                placeholder="e.g. Today only · Save with this pairing"
                value={pickTerms}
                onChange={(e) => setPickTerms(e.target.value)}
                className="field-input"
              />
            </div>
          </div>

          <div style={{ marginTop: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: '0.84rem' }}>Components</strong>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  const first = qrEligibleItems[0];
                  if (!first) return;
                  setPickComponents((prev) => [
                    ...prev,
                    {
                      itemId: first.id,
                      itemName: first.name,
                      role: first.pairRole,
                      quantity: 1,
                      isAvailable: first.isEffectivelyAvailable,
                    },
                  ]);
                }}
              >
                + Add Item
              </button>
            </div>
            {pickComponents.map((comp, idx) => (
              <div key={idx} style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <select
                  aria-label="Component item"
                  value={comp.itemId}
                  onChange={(e) => {
                    const chosen = data.items.find((i) => i.id === e.target.value);
                    if (!chosen) return;
                    setPickComponents((prev) =>
                      prev.map((row, i) =>
                        i === idx
                          ? {
                              ...row,
                              itemId: chosen.id,
                              itemName: chosen.name,
                              role: chosen.pairRole,
                              isAvailable: chosen.isEffectivelyAvailable,
                            }
                          : row,
                      ),
                    );
                  }}
                  className="field-select"
                  style={{ flex: 1, minWidth: 200 }}
                >
                  {qrEligibleItems.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} ({formatInr(item.walkInPricePaise)}) {!item.isEffectivelyAvailable ? '— SOLD OUT' : ''}
                    </option>
                  ))}
                </select>
                <input
                  aria-label="Component quantity"
                  type="number"
                  min="1"
                  max="5"
                  value={comp.quantity}
                  onChange={(e) =>
                    setPickComponents((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, quantity: Math.max(1, Number(e.target.value) || 1) } : row,
                      ),
                    )
                  }
                  className="field-input"
                  style={{ width: 70 }}
                />
                <button
                  type="button"
                  className="btn-danger"
                  onClick={() => setPickComponents((prev) => prev.filter((_, i) => i !== idx))}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save Daily Pick'}
            </button>
          </div>
        </form>
      )}

      {/* Daily Picks Today & Tomorrow */}
      <section className="panel" aria-label="Generated Daily Picks">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Generated Daily Combos ({activeBusinessDate} · Asia/Kolkata)</h2>
            <p className="panel-sub">
              Consistent for the whole IST day. Auto-replaces unedited picks if a component sells out; manual edits stay locked until you edit them.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={dayTab === 'today' ? 'btn-primary' : 'btn-secondary'}
              onClick={() => setDayTab('today')}
            >
              Today ({data.todayDailyPicks.length})
            </button>
            <button
              type="button"
              className={dayTab === 'tomorrow' ? 'btn-primary' : 'btn-secondary'}
              onClick={() => setDayTab('tomorrow')}
            >
              Tomorrow Preview ({data.tomorrowDailyPicks.length})
            </button>
            {picksList[0]?.businessDate && (
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => handleRegenerate(picksList[0].businessDate)}
              >
                Regenerate Unedited
              </button>
            )}
          </div>
        </div>

        {picksList.length === 0 ? (
          <div className="empty-box">
            No generated picks for this date yet. Save an active pairing rule with eligible items to generate combinations.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {picksList.map((pick) => (
              <div
                key={pick.id}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-md)',
                  padding: 12,
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                  opacity: pick.status === 'dismissed' ? 0.65 : 1,
                }}
              >
                <div style={{ flex: 1, minWidth: 240 }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <strong>{pick.name}</strong>
                    <span
                      style={
                        pick.status === 'published'
                          ? { ...PILL_BASE, background: '#dcfce7', color: '#166534' }
                          : PILL_BASE
                      }
                    >
                      {pick.status.toUpperCase()}
                    </span>
                    {pick.isPinned && <span style={PILL_BASE}>PINNED</span>}
                    {pick.featuredInOffers && <span style={PILL_BASE}>IN TODAY’S OFFERS</span>}
                    {pick.isManualEdited && <span style={PILL_BASE}>MANUAL EDIT</span>}
                    {!pick.isAvailable && (
                      <span style={{ ...PILL_BASE, background: '#fee2e2', color: '#991b1b' }}>
                        {pick.unavailableReason || 'Sold out'}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.84rem', color: 'var(--muted)', marginTop: 4 }}>
                    {pick.components.map((c) => `${c.quantity}× ${c.itemName}`).join(' + ')}
                  </div>
                  <div style={{ fontSize: '0.88rem', marginTop: 4 }}>
                    <strong>{formatInr(pick.sellingPricePaise)}</strong>
                    {pick.savingsPaise > 0 && (
                      <>
                        {' '}
                        <span style={{ textDecoration: 'line-through', color: 'var(--muted)' }}>
                          {formatInr(pick.regularPricePaise)}
                        </span>{' '}
                        <span style={{ color: 'var(--accent)', fontWeight: 700 }}>
                          Save {formatInr(pick.savingsPaise)}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={pick.status === 'published' ? 'btn-secondary' : 'btn-primary'}
                    disabled={busy}
                    onClick={() =>
                      handlePickState(pick, {
                        status: pick.status === 'published' ? 'pending' : 'published',
                      })
                    }
                  >
                    {pick.status === 'published' ? 'Unpublish' : 'Approve & Publish'}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={busy}
                    onClick={() => handlePickState(pick, { isPinned: !pick.isPinned })}
                  >
                    {pick.isPinned ? 'Unpin' : 'Pin'}
                  </button>
                  {pick.savingsPaise > 0 && (
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={busy}
                      onClick={() => handlePickState(pick, { featuredInOffers: !pick.featuredInOffers })}
                    >
                      {pick.featuredInOffers ? 'Remove from Offers' : 'Feature in Offers'}
                    </button>
                  )}
                  <button type="button" className="link-btn" onClick={() => openEditPick(pick)}>
                    Edit
                  </button>
                  {pick.status !== 'dismissed' && (
                    <button
                      type="button"
                      className="btn-danger"
                      disabled={busy}
                      onClick={() => handlePickState(pick, { status: 'dismissed' })}
                    >
                      Dismiss
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function FestiveCalendarPanel({
  data,
  busy,
  setBusy,
  setErrorMessage,
  setStatusMessage,
  refreshMenu,
}: Stage3PanelProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [title, setTitle] = useState('');
  const [bannerHeadline, setBannerHeadline] = useState('');
  const [bannerSubtitle, setBannerSubtitle] = useState('');
  const [mascotGreeting, setMascotGreeting] = useState('');
  const [offerTerms, setOfferTerms] = useState('');
  const [photoUrl, setPhotoUrl] = useState('/design/festive-monsoon-chai.png');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [startTimeIst, setStartTimeIst] = useState('');
  const [endTimeIst, setEndTimeIst] = useState('');
  const [priority, setPriority] = useState('10');
  const [discountType, setDiscountType] = useState<'none' | OfferDiscountType>('percent');
  const [discountVal, setDiscountVal] = useState('15');
  const [featuredItemIds, setFeaturedItemIds] = useState<string[]>([]);
  const [isPaused, setIsPaused] = useState(false);

  const qrItems = data.items.filter((i) => !i.isArchived && i.showOnQr);

  function openNewEvent() {
    setEditingId(undefined);
    setTitle('');
    setBannerHeadline('');
    setBannerSubtitle('');
    setMascotGreeting('');
    setOfferTerms('Limited festive special · Asia/Kolkata hours');
    setPhotoUrl('/design/coffee-sandwich-combo.png');
    setStartDate('');
    setEndDate('');
    setStartTimeIst('');
    setEndTimeIst('');
    setPriority('10');
    setDiscountType('percent');
    setDiscountVal('15');
    setFeaturedItemIds([]);
    setIsPaused(false);
    setFormOpen(true);
    setErrorMessage(null);
  }

  function openEditEvent(ev: FestiveEventView) {
    setEditingId(ev.id);
    setTitle(ev.title);
    setBannerHeadline(ev.bannerHeadline);
    setBannerSubtitle(ev.bannerSubtitle);
    setMascotGreeting(ev.mascotGreeting);
    setOfferTerms(ev.offerTerms);
    setPhotoUrl(ev.photoUrl || '/design/coffee-sandwich-combo.png');
    setStartDate(ev.startDate);
    setEndDate(ev.endDate);
    setStartTimeIst(ev.startTimeIst ?? '');
    setEndTimeIst(ev.endTimeIst ?? '');
    setPriority(String(ev.priority));
    setDiscountType(ev.discountType);
    setDiscountVal(
      ev.discountType === 'percent' || ev.discountType === 'none'
        ? String(ev.discountValue)
        : String(ev.discountValue / 100),
    );
    setFeaturedItemIds([...ev.featuredItemIds]);
    setIsPaused(ev.isPaused);
    setFormOpen(true);
    setErrorMessage(null);
  }

  async function handleSaveEvent(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMessage(null);
    try {
      const raw = Number(discountVal) || 0;
      const discountValue =
        discountType === 'none'
          ? 0
          : discountType === 'percent'
            ? Math.round(raw)
            : Math.round(raw * 100);
      const res = await fetch('/api/menu/festivals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingId,
          title: title.trim(),
          bannerHeadline: bannerHeadline.trim(),
          bannerSubtitle: bannerSubtitle.trim(),
          mascotGreeting: mascotGreeting.trim(),
          offerTerms: offerTerms.trim(),
          photoUrl: photoUrl.trim(),
          startDate,
          endDate,
          startTimeIst: startTimeIst || null,
          endTimeIst: endTimeIst || null,
          priority: Math.round(Number(priority) || 0),
          featuredItemIds,
          discountType,
          discountValue,
          isPaused,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not save festive event.');
      setFormOpen(false);
      setStatusMessage('Festive event saved.');
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePause(ev: FestiveEventView) {
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/menu/festivals/${encodeURIComponent(ev.id)}/state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPaused: !ev.isPaused }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not update festival.');
      setStatusMessage(ev.isPaused ? 'Festival resumed.' : 'Festival paused.');
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(ev: FestiveEventView) {
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/menu/festivals/${encodeURIComponent(ev.id)}`, {
        method: 'DELETE',
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not delete festival.');
      setStatusMessage('Festive event deleted.');
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel" aria-label="Festive Calendar">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">Festive Calendar (Asia/Kolkata)</h2>
          <p className="panel-sub">
            Schedule special banners, cat mascot greetings, and festive item discounts. Highest priority wins when windows overlap; regular greeting returns automatically when the event ends.
          </p>
        </div>
        <button type="button" className="btn-primary" onClick={openNewEvent}>
          + New Festive Event
        </button>
      </div>

      {formOpen && (
        <form
          onSubmit={handleSaveEvent}
          style={{
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-md)',
            padding: 14,
            marginBottom: 16,
            background: 'var(--surface-muted)',
          }}
        >
          <div className="panel-header" style={{ marginBottom: 10 }}>
            <strong>{editingId ? 'Edit Festive Event' : 'Create Festive Event'}</strong>
            <button type="button" className="link-btn" onClick={() => setFormOpen(false)}>
              Cancel
            </button>
          </div>
          <div className="form-grid">
            <div className="field-group">
              <label htmlFor="fest-title" className="field-label">Event Name</label>
              <input id="fest-title" type="text" required value={title} onChange={(e) => setTitle(e.target.value)} className="field-input" placeholder="e.g. Diwali Dessert Week" />
            </div>
            <div className="field-group">
              <label htmlFor="fest-headline" className="field-label">Banner Headline</label>
              <input id="fest-headline" type="text" required value={bannerHeadline} onChange={(e) => setBannerHeadline(e.target.value)} className="field-input" placeholder="Shown on QR hero banner & offer" />
            </div>
            <div className="field-group" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="fest-subtitle" className="field-label">Banner Subtitle</label>
              <input id="fest-subtitle" type="text" value={bannerSubtitle} onChange={(e) => setBannerSubtitle(e.target.value)} className="field-input" />
            </div>
            <div className="field-group" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="fest-greeting" className="field-label">Custom Mascot Greeting (replaces default greeting during festival)</label>
              <input id="fest-greeting" type="text" value={mascotGreeting} onChange={(e) => setMascotGreeting(e.target.value)} className="field-input" placeholder="Meow! Happy Diwali — try our saffron specials!" />
            </div>
            <div className="field-group">
              <label htmlFor="fest-start-date" className="field-label">Start Date (IST)</label>
              <input id="fest-start-date" type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="fest-end-date" className="field-label">End Date (IST)</label>
              <input id="fest-end-date" type="date" required value={endDate} onChange={(e) => setEndDate(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="fest-start-time" className="field-label">Start Time IST (optional)</label>
              <input id="fest-start-time" type="time" value={startTimeIst} onChange={(e) => setStartTimeIst(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="fest-end-time" className="field-label">End Time IST (optional)</label>
              <input id="fest-end-time" type="time" value={endTimeIst} onChange={(e) => setEndTimeIst(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="fest-priority" className="field-label">Overlap Priority (higher wins)</label>
              <input id="fest-priority" type="number" value={priority} onChange={(e) => setPriority(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="fest-photo" className="field-label">Banner Photo</label>
              <select id="fest-photo" value={photoUrl} onChange={(e) => setPhotoUrl(e.target.value)} className="field-select">
                {PHOTO_PRESETS.map((p) => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
              </select>
            </div>
            <div className="field-group">
              <label htmlFor="fest-disc-type" className="field-label">Festive Discount</label>
              <select id="fest-disc-type" value={discountType} onChange={(e) => setDiscountType(e.target.value as 'none' | OfferDiscountType)} className="field-select">
                <option value="none">Banner & Greeting only</option>
                <option value="percent">% Discount</option>
                <option value="flat">Flat ₹ Discount</option>
                <option value="fixed_price">Fixed Deal Price (₹)</option>
              </select>
            </div>
            {discountType !== 'none' && (
              <div className="field-group">
                <label htmlFor="fest-disc-val" className="field-label">
                  {discountType === 'percent' ? 'Percent (%)' : 'Amount (₹)'}
                </label>
                <input id="fest-disc-val" type="number" min="0" step="0.01" value={discountVal} onChange={(e) => setDiscountVal(e.target.value)} className="field-input" />
              </div>
            )}
            <div className="field-group" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="fest-terms" className="field-label">Offer Terms</label>
              <input id="fest-terms" type="text" value={offerTerms} onChange={(e) => setOfferTerms(e.target.value)} className="field-input" />
            </div>
          </div>

          <div style={{ marginTop: 12 }}>
            <strong style={{ fontSize: '0.84rem' }}>Featured Items / Combos</strong>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
              {qrItems.map((item) => (
                <label key={item.id} className="toggle-tile" style={{ padding: '6px 10px' }}>
                  <input
                    type="checkbox"
                    checked={featuredItemIds.includes(item.id)}
                    onChange={(e) =>
                      setFeaturedItemIds((prev) =>
                        e.target.checked
                          ? [...prev, item.id]
                          : prev.filter((id) => id !== item.id),
                      )
                    }
                  />
                  <span style={{ fontSize: '0.8rem' }}>{item.name}</span>
                </label>
              ))}
            </div>
          </div>

          <div style={{ marginTop: 10 }}>
            <label className="toggle-tile" style={{ padding: '6px 12px' }}>
              <input type="checkbox" checked={isPaused} onChange={(e) => setIsPaused(e.target.checked)} />
              <span style={{ fontSize: '0.82rem' }}>Pause this event</span>
            </label>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save Festive Event'}
            </button>
          </div>
        </form>
      )}

      {data.festiveEvents.length === 0 ? (
        <div className="empty-box">
          No festive events scheduled yet. Click “+ New Festive Event” or test an upcoming festival date using “Preview as of (IST)” in Mobile Preview.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {data.festiveEvents.map((ev) => (
            <div
              key={ev.id}
              style={{
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-md)',
                padding: 12,
                display: 'flex',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ flex: 1, minWidth: 250 }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <strong>{ev.title}</strong>
                  <span
                    style={
                      ev.isActiveNow
                        ? { ...PILL_BASE, background: '#dcfce7', color: '#166534' }
                        : PILL_BASE
                    }
                  >
                    {ev.isActiveNow ? 'LIVE NOW (IST)' : ev.isPaused ? 'PAUSED' : 'SCHEDULED / ENDED'}
                  </span>
                  <span style={PILL_BASE}>Priority {ev.priority}</span>
                </div>
                <div style={{ fontSize: '0.84rem', marginTop: 4 }}>
                  <strong>{ev.bannerHeadline}</strong>
                  {ev.bannerSubtitle && ` — ${ev.bannerSubtitle}`}
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--muted)', marginTop: 2 }}>
                  IST Window: {ev.startDate} to {ev.endDate}
                  {ev.startTimeIst && ev.endTimeIst ? ` (${ev.startTimeIst}–${ev.endTimeIst})` : ' (All day)'}
                  {ev.mascotGreeting && ` · Cat greeting: “${ev.mascotGreeting}”`}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <button type="button" className="btn-secondary" onClick={() => openEditEvent(ev)}>
                  Edit
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={busy}
                  onClick={() => handleTogglePause(ev)}
                >
                  {ev.isPaused ? 'Resume' : 'Pause'}
                </button>
                <button
                  type="button"
                  className="btn-danger"
                  disabled={busy}
                  onClick={() => handleDelete(ev)}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
