'use client';

import { useState, type FormEvent } from 'react';
import type { DiscoverySourceOption } from '@/backend/modules/qrCheckout/types';
import type {
  QrDiscountRule,
  QrDiscountTriggerType,
} from '@/backend/modules/sales/qrIntegration';

function formatInr(paise: number): string {
  const r = paise / 100;
  return Number.isInteger(r) ? `₹${r}` : `₹${r.toFixed(2)}`;
}

interface Props {
  initialRules: QrDiscountRule[];
  discoveryOptions: DiscoverySourceOption[];
  growthCampaigns: Array<{ id: string; label: string }>;
  migrationApplied: boolean;
  onStatus: (msg: string | null, err: string | null) => void;
}

export default function QrDiscountSettingsPanel({
  initialRules,
  discoveryOptions,
  growthCampaigns,
  migrationApplied,
  onStatus,
}: Props) {
  const [rules, setRules] = useState<QrDiscountRule[]>(initialRules);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [triggerType, setTriggerType] = useState<QrDiscountTriggerType>('promo_code');
  const [triggerValue, setTriggerValue] = useState('');
  const [attributionChannel, setAttributionChannel] = useState<'meta' | 'google' | 'local' | ''>('meta');
  const [linkedCampaignId, setLinkedCampaignId] = useState('');
  const [discountType, setDiscountType] = useState<'percent' | 'flat'>('percent');
  const [discountVal, setDiscountVal] = useState('10');
  const [minSpendRupees, setMinSpendRupees] = useState('0');
  const [maxSavingRupees, setMaxSavingRupees] = useState('');
  const [expiresDate, setExpiresDate] = useState('');
  const [allowWithMenuDeals, setAllowWithMenuDeals] = useState(true);
  const [maxRedemptions, setMaxRedemptions] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [busy, setBusy] = useState(false);

  function openNew(defaultTrigger: QrDiscountTriggerType = 'promo_code') {
    setEditingId(undefined);
    setName('');
    setTriggerType(defaultTrigger);
    setTriggerValue(defaultTrigger === 'discovery_source' ? (discoveryOptions[0]?.id ?? '') : '');
    setAttributionChannel(defaultTrigger === 'promo_code' || defaultTrigger === 'campaign' ? 'meta' : '');
    setLinkedCampaignId('');
    setDiscountType(defaultTrigger === 'promo_code' ? 'flat' : 'percent');
    setDiscountVal(defaultTrigger === 'promo_code' ? '50' : '10');
    setMinSpendRupees('150');
    setMaxSavingRupees('100');
    setExpiresDate('');
    setAllowWithMenuDeals(true);
    setMaxRedemptions('');
    setIsActive(true);
    setFormOpen(true);
    onStatus(null, null);
  }

  function openEdit(r: QrDiscountRule) {
    setEditingId(r.id);
    setName(r.name);
    setTriggerType(r.triggerType);
    setTriggerValue(r.triggerValue);
    setAttributionChannel(r.attributionChannel ?? (r.triggerType === 'promo_code' ? 'meta' : ''));
    setLinkedCampaignId(r.linkedCampaignId ?? '');
    setDiscountType(r.discountType);
    setDiscountVal(
      r.discountType === 'flat' ? String(r.discountValue / 100) : String(r.discountValue),
    );
    setMinSpendRupees(String(r.minSpendPaise / 100));
    setMaxSavingRupees(r.maxSavingPaise !== null ? String(r.maxSavingPaise / 100) : '');
    setExpiresDate(r.expiresDate ?? '');
    setAllowWithMenuDeals(r.allowWithMenuDeals);
    setMaxRedemptions(
      r.maxRedemptionsPerCustomer !== null ? String(r.maxRedemptionsPerCustomer) : '',
    );
    setIsActive(r.isActive);
    setFormOpen(true);
    onStatus(null, null);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    onStatus(null, null);
    try {
      const valNum = Number(discountVal);
      if (!Number.isFinite(valNum) || valNum <= 0) {
        throw new Error('Discount amount must be greater than 0.');
      }
      const discountValue =
        discountType === 'flat' ? Math.round(valNum * 100) : Math.round(valNum);
      const minSpendPaise = Math.max(0, Math.round((Number(minSpendRupees) || 0) * 100));
      const maxSavingPaise =
        maxSavingRupees.trim() !== ''
          ? Math.max(0, Math.round(Number(maxSavingRupees) * 100))
          : null;
      const maxRedemptionsPerCustomer =
        maxRedemptions.trim() !== '' ? Math.max(1, Math.round(Number(maxRedemptions))) : null;

      const res = await fetch('/api/settings/qr-discounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingId,
          name: name.trim(),
          triggerType,
          triggerValue:
            triggerType === 'first_visit'
              ? ''
              : triggerType === 'promo_code'
                ? triggerValue.replace(/\s+/g, '').toUpperCase()
                : triggerValue.trim(),
          attributionChannel:
            triggerType === 'promo_code' || triggerType === 'campaign'
              ? attributionChannel
              : '',
          linkedCampaignId:
            triggerType === 'promo_code' || triggerType === 'campaign'
              ? linkedCampaignId || null
              : null,
          discountType,
          discountValue,
          minSpendPaise,
          maxSavingPaise,
          expiresDate: expiresDate || null,
          allowWithMenuDeals,
          maxRedemptionsPerCustomer,
          isActive,
          sortOrder: rules.length + 1,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        rule?: QrDiscountRule;
      };
      if (!res.ok || !body.rule) throw new Error(body.error || 'Could not save rule.');
      const savedRule = body.rule;
      setRules((prev) => {
        const exists = prev.some((x) => x.id === savedRule.id);
        return exists
          ? prev.map((x) => (x.id === savedRule.id ? savedRule : x))
          : [...prev, savedRule];
      });
      setFormOpen(false);
      onStatus('QR customer discount rule saved.', null);
    } catch (err) {
      onStatus(null, err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggle(r: QrDiscountRule) {
    setBusy(true);
    onStatus(null, null);
    try {
      const res = await fetch('/api/settings/qr-discounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...r, isActive: !r.isActive }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; rule?: QrDiscountRule };
      if (!res.ok || !body.rule) throw new Error(body.error || 'Update failed.');
      setRules((prev) => prev.map((x) => (x.id === body.rule!.id ? body.rule! : x)));
      onStatus(`Rule "${r.name}" ${body.rule.isActive ? 'enabled' : 'paused'}.`, null);
    } catch (err) {
      onStatus(null, err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(r: QrDiscountRule) {
    setBusy(true);
    onStatus(null, null);
    try {
      const res = await fetch(`/api/settings/qr-discounts/${encodeURIComponent(r.id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Delete failed.');
      setRules((prev) => prev.filter((x) => x.id !== r.id));
      onStatus('Discount rule removed.', null);
    } catch (err) {
      onStatus(null, err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setBusy(false);
    }
  }

  function triggerSummary(r: QrDiscountRule): string {
    if (r.triggerType === 'promo_code') {
      const ch =
        r.attributionChannel === 'meta'
          ? 'Meta Campaign → Ads online'
          : r.attributionChannel === 'google'
            ? 'Google Campaign'
            : r.attributionChannel === 'local'
              ? 'Local / Flyer Promo'
              : 'Guest Promo Code';
      return `Promo Code: ${r.triggerValue} · ${ch}${r.linkedCampaignLabel ? ` (${r.linkedCampaignLabel})` : ''}`;
    }
    if (r.triggerType === 'first_visit') return 'Self-reported First Visit';
    if (r.triggerType === 'discovery_source') {
      const opt = discoveryOptions.find((o) => o.id === r.triggerValue);
      return `Self-reported Source: ${opt?.label ?? r.triggerValue}`;
    }
    return `Tracked Campaign Link: ${r.triggerValue}`;
  }

  return (
    <section className="panel" aria-labelledby="qr-discounts-heading">
      <div className="panel-header">
        <div>
          <h2 id="qr-discounts-heading" className="panel-title">
            Campaign Promo Codes &amp; QR Customer Discounts
          </h2>
          <p className="panel-sub">
            Create ad promo codes guests can enter in /order (Meta promo codes automatically list as Ads online in Growth), plus staff-approved survey discounts.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn-primary"
            disabled={!migrationApplied}
            onClick={() => openNew('promo_code')}
          >
            + New Promo Code
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={!migrationApplied}
            onClick={() => openNew('first_visit')}
          >
            + Survey Discount Rule
          </button>
        </div>
      </div>

      {!migrationApplied && (
        <div className="alert-banner warn" style={{ marginBottom: 14 }}>
          Stage 5 migration (018) is pending on this database.
        </div>
      )}

      {formOpen && (
        <form
          onSubmit={handleSave}
          style={{
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-md)',
            padding: 14,
            marginBottom: 16,
            background: 'var(--surface-muted)',
          }}
        >
          <div className="panel-header" style={{ marginBottom: 10 }}>
            <strong>{editingId ? 'Edit QR Discount Rule' : 'New QR Discount Rule'}</strong>
            <button type="button" className="link-btn" onClick={() => setFormOpen(false)}>
              Cancel
            </button>
          </div>
          <div className="form-grid">
            <div className="field-group">
              <label htmlFor="qd-name" className="field-label">Rule Name</label>
              <input
                id="qd-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="field-input"
                placeholder="e.g. First Visit Welcome 10%"
              />
            </div>
            <div className="field-group">
              <label htmlFor="qd-trigger" className="field-label">Eligibility Trigger</label>
              <select
                id="qd-trigger"
                value={triggerType}
                onChange={(e) => {
                  const next = e.target.value as QrDiscountTriggerType;
                  setTriggerType(next);
                  if (next === 'discovery_source' && !triggerValue) {
                    setTriggerValue(discoveryOptions[0]?.id ?? '');
                  } else if (next === 'promo_code' && !attributionChannel) {
                    setAttributionChannel('meta');
                  }
                }}
                className="field-select"
              >
                <option value="promo_code">Promo Code (guest enters code in /order)</option>
                <option value="campaign">Tracked campaign link (/order/c/...)</option>
                <option value="first_visit">First visit (staff-approved)</option>
                <option value="discovery_source">Discovery source (staff-approved)</option>
              </select>
            </div>
            {triggerType === 'discovery_source' && (
              <div className="field-group">
                <label htmlFor="qd-src" className="field-label">Qualifying Source</label>
                <select
                  id="qd-src"
                  value={triggerValue}
                  onChange={(e) => setTriggerValue(e.target.value)}
                  className="field-select"
                >
                  {discoveryOptions.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label} {o.isArchived ? '(Archived)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {(triggerType === 'campaign' || triggerType === 'promo_code') && (
              <>
                <div className="field-group">
                  <label htmlFor="qd-camp" className="field-label">
                    {triggerType === 'promo_code' ? 'Promo Code (guest types this)' : 'Campaign Code'}
                  </label>
                  <input
                    id="qd-camp"
                    type="text"
                    required
                    value={triggerValue}
                    onChange={(e) =>
                      setTriggerValue(
                        triggerType === 'promo_code'
                          ? e.target.value.replace(/\s+/g, '').toUpperCase()
                          : e.target.value,
                      )
                    }
                    className="field-input"
                    placeholder={triggerType === 'promo_code' ? 'e.g. META50' : 'e.g. WINTER25'}
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="qd-channel" className="field-label">Campaign / Attribution Channel</label>
                  <select
                    id="qd-channel"
                    value={attributionChannel}
                    onChange={(e) =>
                      setAttributionChannel(e.target.value as 'meta' | 'google' | 'local' | '')
                    }
                    className="field-select"
                  >
                    <option value="meta">Meta Campaign → lists under Ads online</option>
                    <option value="google">Google Campaign (guest picks source)</option>
                    <option value="local">Local / Print / Other Promo</option>
                  </select>
                </div>
                <div className="field-group">
                  <label htmlFor="qd-growth-camp" className="field-label">
                    Link to Growth Ad Campaign (optional)
                  </label>
                  <select
                    id="qd-growth-camp"
                    value={linkedCampaignId}
                    onChange={(e) => setLinkedCampaignId(e.target.value)}
                    className="field-select"
                  >
                    <option value="">Not linked to specific campaign row</option>
                    {growthCampaigns.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
            <div className="field-group">
              <label htmlFor="qd-dtype" className="field-label">Discount Format</label>
              <select
                id="qd-dtype"
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as 'percent' | 'flat')}
                className="field-select"
              >
                <option value="percent">% Percentage Off</option>
                <option value="flat">Flat ₹ Off</option>
              </select>
            </div>
            <div className="field-group">
              <label htmlFor="qd-dval" className="field-label">
                {discountType === 'percent' ? 'Percent (%)' : 'Flat Amount (₹)'}
              </label>
              <input
                id="qd-dval"
                type="number"
                min="1"
                step={discountType === 'percent' ? '1' : '0.01'}
                required
                value={discountVal}
                onChange={(e) => setDiscountVal(e.target.value)}
                className="field-input"
              />
            </div>
            <div className="field-group">
              <label htmlFor="qd-min" className="field-label">Min Item Spend (₹)</label>
              <input
                id="qd-min"
                type="number"
                min="0"
                step="1"
                value={minSpendRupees}
                onChange={(e) => setMinSpendRupees(e.target.value)}
                className="field-input"
              />
            </div>
            <div className="field-group">
              <label htmlFor="qd-max" className="field-label">Max Saving Cap (₹ optional)</label>
              <input
                id="qd-max"
                type="number"
                min="0"
                step="1"
                placeholder="No cap"
                value={maxSavingRupees}
                onChange={(e) => setMaxSavingRupees(e.target.value)}
                className="field-input"
              />
            </div>
            <div className="field-group">
              <label htmlFor="qd-exp" className="field-label">Expiry Date IST (optional)</label>
              <input
                id="qd-exp"
                type="date"
                value={expiresDate}
                onChange={(e) => setExpiresDate(e.target.value)}
                className="field-input"
              />
            </div>
            <div className="field-group">
              <label htmlFor="qd-cap" className="field-label">Max Uses per Verified Customer (optional)</label>
              <input
                id="qd-cap"
                type="number"
                min="1"
                placeholder="Unlimited"
                value={maxRedemptions}
                onChange={(e) => setMaxRedemptions(e.target.value)}
                className="field-input"
              />
            </div>
          </div>

          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 12 }}>
            <label className="toggle-tile" style={{ padding: '6px 12px' }}>
              <input
                type="checkbox"
                checked={allowWithMenuDeals}
                onChange={(e) => setAllowWithMenuDeals(e.target.checked)}
              />
              <span style={{ fontSize: '0.82rem' }}>Allow stacking with combo/offer menu savings</span>
            </label>
            <label className="toggle-tile" style={{ padding: '6px 12px' }}>
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              <span style={{ fontSize: '0.82rem' }}>Active rule</span>
            </label>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save Discount Rule'}
            </button>
          </div>
        </form>
      )}

      {rules.length === 0 ? (
        <div className="empty-box">
          No customer discount rules yet. Click “+ New Discount Rule” to set up staff-approved offers.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {rules.map((r) => (
            <div
              key={r.id}
              style={{
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-md)',
                padding: '10px 14px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
                flexWrap: 'wrap',
                opacity: r.isActive ? 1 : 0.65,
              }}
            >
              <div>
                <strong>{r.name}</strong>{' '}
                <span className={`status-pill ${r.isActive ? 'pill-ok' : 'pill-muted'}`}>
                  {r.isActive ? 'Active' : 'Paused'}
                </span>
                <div className="field-hint">
                  {triggerSummary(r)} ·{' '}
                  {r.discountType === 'percent' ? `${r.discountValue}% off` : `${formatInr(r.discountValue)} off`}
                  {r.minSpendPaise > 0 && ` · Min ${formatInr(r.minSpendPaise)}`}
                  {r.maxSavingPaise !== null && ` · Cap ${formatInr(r.maxSavingPaise)}`}
                  {r.expiresDate && ` · Ends ${r.expiresDate}`}
                  {` · ${r.allowWithMenuDeals ? 'Combines with menu deals' : 'No stacking with deals'}`}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button type="button" className="btn-secondary" onClick={() => openEdit(r)}>
                  Edit
                </button>
                <button type="button" className="btn-secondary" disabled={busy} onClick={() => handleToggle(r)}>
                  {r.isActive ? 'Pause' : 'Enable'}
                </button>
                <button type="button" className="btn-danger" disabled={busy} onClick={() => handleDelete(r)}>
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
