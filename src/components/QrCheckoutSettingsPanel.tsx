'use client';

import { useMemo, useState, type FormEvent } from 'react';
import {
  buildCashierCustomerSummary,
  buildGuestInsightSnapshot,
  DEFAULT_QR_CHECKOUT_SETTINGS,
} from '@/backend/modules/qrCheckout/insights';
import type {
  DiscoverySourceOption,
  QrCheckoutSettings,
  QrQuestionKey,
} from '@/backend/modules/qrCheckout/types';

interface Props {
  initialSettings: QrCheckoutSettings;
  migrationApplied: boolean;
  onStatus: (msg: string | null, err: string | null) => void;
}

export default function QrCheckoutSettingsPanel({
  initialSettings,
  migrationApplied,
  onStatus,
}: Props) {
  const [settings, setSettings] = useState<QrCheckoutSettings>(initialSettings);
  const [newOptionLabel, setNewOptionLabel] = useState('');
  const [newOptionNeedsText, setNewOptionNeedsText] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [saving, setSaving] = useState(false);

  // Sample selector for Admin-only Cashier Bill Summary Preview
  const [sampleScenario, setSampleScenario] = useState<'table4_meta' | 'campaign_gmaps' | 'skipped'>(
    'table4_meta',
  );

  function moveQuestion(key: QrQuestionKey, direction: -1 | 1) {
    setSettings((prev) => {
      const next = [...prev.questionsOrder];
      const idx = next.indexOf(key);
      const targetIdx = idx + direction;
      if (idx < 0 || targetIdx < 0 || targetIdx >= next.length) return prev;
      [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
      return { ...prev, questionsOrder: next };
    });
  }

  function updateOption(id: string, patch: Partial<DiscoverySourceOption>) {
    setSettings((prev) => ({
      ...prev,
      discoveryOptions: prev.discoveryOptions.map((o) => (o.id === id ? { ...o, ...patch } : o)),
    }));
  }

  function moveOption(id: string, direction: -1 | 1) {
    setSettings((prev) => {
      const sorted = [...prev.discoveryOptions].sort((a, b) => a.sortOrder - b.sortOrder);
      const idx = sorted.findIndex((o) => o.id === id);
      const targetIdx = idx + direction;
      if (idx < 0 || targetIdx < 0 || targetIdx >= sorted.length) return prev;
      [sorted[idx], sorted[targetIdx]] = [sorted[targetIdx], sorted[idx]];
      return {
        ...prev,
        discoveryOptions: sorted.map((o, i) => ({ ...o, sortOrder: i + 1 })),
      };
    });
  }

  function addNewOption() {
    const label = newOptionLabel.trim();
    if (!label) return;
    const slug = label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 24);
    const id = `src-${slug || 'opt'}-${Date.now().toString(36).slice(-4)}`;
    setSettings((prev) => ({
      ...prev,
      discoveryOptions: [
        ...prev.discoveryOptions,
        {
          id,
          label,
          sortOrder: prev.discoveryOptions.length + 1,
          isArchived: false,
          ...(newOptionNeedsText ? { requiresOtherText: true } : {}),
        },
      ],
    }));
    setNewOptionLabel('');
    setNewOptionNeedsText(false);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    onStatus(null, null);
    try {
      const res = await fetch('/api/settings/qr-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        qrCheckout?: QrCheckoutSettings;
      };
      if (!res.ok) throw new Error(body.error || 'Could not save QR checkout questions.');
      if (body.qrCheckout) setSettings(body.qrCheckout);
      onStatus('QR Checkout Questions saved and live on /order.', null);
    } catch (err) {
      onStatus(null, err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  }

  const activeDiscoveryOptions = useMemo(
    () =>
      [...settings.discoveryOptions]
        .filter((o) => !o.isArchived)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [settings.discoveryOptions],
  );

  const visibleEditorOptions = useMemo(
    () =>
      [...settings.discoveryOptions]
        .filter((o) => showArchived || !o.isArchived)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [settings.discoveryOptions, showArchived],
  );

  const bothDisabled = !settings.discoveryEnabled && !settings.firstVisitEnabled;

  const sampleCashierSummary = useMemo(() => {
    const metaOpt =
      settings.discoveryOptions.find((o) => o.id === 'src-meta-ad') ?? activeDiscoveryOptions[0];
    const gmapsOpt =
      settings.discoveryOptions.find((o) => o.id === 'src-google-maps') ??
      activeDiscoveryOptions[0];

    if (sampleScenario === 'campaign_gmaps') {
      const snap = buildGuestInsightSnapshot({
        qrEntryPoint: 'campaign',
        tableCode: null,
        trackedCampaignCode: 'MONSOON20',
        discoveryEnabled: settings.discoveryEnabled,
        firstVisitEnabled: settings.firstVisitEnabled,
        discoveryState: 'answered',
        discoveryOptionId: gmapsOpt?.id ?? 'src-google-maps',
        discoveryLabelSnapshot: gmapsOpt?.label ?? 'Google Maps',
        discoveryOtherText: null,
        firstVisitChoice: 'returning',
        knownOptions: settings.discoveryOptions,
      });
      return buildCashierCustomerSummary(snap);
    }

    if (sampleScenario === 'skipped') {
      const snap = buildGuestInsightSnapshot({
        qrEntryPoint: 'table',
        tableCode: '4',
        trackedCampaignCode: null,
        discoveryEnabled: settings.discoveryEnabled,
        firstVisitEnabled: settings.firstVisitEnabled,
        discoveryState: 'skipped',
        discoveryOptionId: null,
        discoveryLabelSnapshot: null,
        discoveryOtherText: null,
        firstVisitChoice: 'skipped',
        knownOptions: settings.discoveryOptions,
      });
      return buildCashierCustomerSummary(snap);
    }

    const snap = buildGuestInsightSnapshot({
      qrEntryPoint: 'table',
      tableCode: '4',
      trackedCampaignCode: null,
      discoveryEnabled: settings.discoveryEnabled,
      firstVisitEnabled: settings.firstVisitEnabled,
      discoveryState: 'answered',
      discoveryOptionId: metaOpt?.id ?? 'src-meta-ad',
      discoveryLabelSnapshot: metaOpt?.label ?? 'Instagram or Facebook ad',
      discoveryOtherText: null,
      firstVisitChoice: 'first_visit',
      knownOptions: settings.discoveryOptions,
    });
    return buildCashierCustomerSummary(snap);
  }, [sampleScenario, settings, activeDiscoveryOptions]);

  return (
    <section className="panel" aria-labelledby="qr-questions-heading">
      <div className="panel-header">
        <div>
          <h2 id="qr-questions-heading" className="panel-title">
            QR Checkout Questions &amp; Customer Insights
          </h2>
          <p className="panel-sub">
            Customize optional inline questions on QR Order Review. Stable source IDs keep historical reports grouped even after you rename or archive labels.
          </p>
        </div>
        <span className="status-pill pill-ok">
          {bothDisabled ? 'Hidden on /order' : 'Active on /order'}
        </span>
      </div>

      {!migrationApplied && (
        <div className="alert-banner warn" style={{ marginBottom: 14 }}>
          QR checkout settings migration (017) is not applied yet. Changes preview here until migrated.
        </div>
      )}

      {bothDisabled && (
        <div className="alert-banner warn" style={{ marginBottom: 14 }}>
          Both questions are disabled — the entire “Tell us about your visit” block and mascot speech bubble are hidden from guests on /order.
        </div>
      )}

      <div className="receipt-studio">
        {/* Left: Configuration Form */}
        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="field-group">
            <label htmlFor="qr-intro-copy" className="field-label">
              Fillings Cat Speech Bubble Intro
            </label>
            <input
              id="qr-intro-copy"
              type="text"
              value={settings.introCopy}
              onChange={(e) => setSettings({ ...settings, introCopy: e.target.value })}
              className="field-input"
            />
          </div>

          {/* Question Order, Enable/Disable & Wording */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <strong style={{ fontSize: '0.88rem', color: 'var(--ink)' }}>
              1. Question Wording, Order &amp; Visibility
            </strong>
            {settings.questionsOrder.map((key, idx) => {
              const isDiscovery = key === 'discovery';
              const enabled = isDiscovery ? settings.discoveryEnabled : settings.firstVisitEnabled;
              const prompt = isDiscovery ? settings.discoveryPrompt : settings.firstVisitPrompt;
              return (
                <div
                  key={key}
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-md)',
                    padding: 12,
                    background: enabled ? 'var(--surface)' : 'var(--surface-muted)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={(e) =>
                          setSettings((prev) =>
                            isDiscovery
                              ? { ...prev, discoveryEnabled: e.target.checked }
                              : { ...prev, firstVisitEnabled: e.target.checked },
                          )
                        }
                      />
                      <span>
                        #{idx + 1}: {isDiscovery ? 'Discovery Source Dropdown' : 'First Visit Choice Pills'}
                      </span>
                    </label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ minHeight: 30, padding: '2px 8px', fontSize: '0.74rem' }}
                        disabled={idx === 0}
                        onClick={() => moveQuestion(key, -1)}
                      >
                        ↑ Up
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ minHeight: 30, padding: '2px 8px', fontSize: '0.74rem' }}
                        disabled={idx === settings.questionsOrder.length - 1}
                        onClick={() => moveQuestion(key, 1)}
                      >
                        ↓ Down
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    aria-label={isDiscovery ? 'Discovery question prompt' : 'First visit question prompt'}
                    value={prompt}
                    onChange={(e) =>
                      setSettings((prev) =>
                        isDiscovery
                          ? { ...prev, discoveryPrompt: e.target.value }
                          : { ...prev, firstVisitPrompt: e.target.value },
                      )
                    }
                    className="field-input"
                  />
                </div>
              );
            })}
          </div>

          {/* Discovery Source Options */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div>
                <strong style={{ fontSize: '0.88rem', color: 'var(--ink)' }}>
                  2. Discovery Sources (Stable IDs)
                </strong>
                <div className="field-hint">
                  Renaming preserves the stable ID underneath so past stats stay grouped together.
                </div>
              </div>
              <button
                type="button"
                className="link-btn"
                onClick={() => setShowArchived((v) => !v)}
              >
                {showArchived ? 'Hide Archived' : 'Show Archived'}
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {visibleEditorOptions.map((opt, idx) => (
                <div
                  key={opt.id}
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-md)',
                    padding: '8px 10px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    flexWrap: 'wrap',
                    opacity: opt.isArchived ? 0.6 : 1,
                  }}
                >
                  <code style={{ fontSize: '0.72rem', color: 'var(--muted)', minWidth: 112 }}>
                    {opt.id}
                  </code>
                  <input
                    type="text"
                    aria-label={`Source label for ${opt.id}`}
                    value={opt.label}
                    onChange={(e) => updateOption(opt.id, { label: e.target.value })}
                    className="field-input"
                    style={{ flex: 1, minWidth: 160, padding: '6px 10px' }}
                  />
                  <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: '0.75rem' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(opt.requiresOtherText)}
                      onChange={(e) =>
                        updateOption(opt.id, { requiresOtherText: e.target.checked })
                      }
                    />
                    <span>Text box</span>
                  </label>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ minHeight: 30, padding: '2px 8px', fontSize: '0.74rem' }}
                    disabled={idx === 0}
                    onClick={() => moveOption(opt.id, -1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ minHeight: 30, padding: '2px 8px', fontSize: '0.74rem' }}
                    disabled={idx === visibleEditorOptions.length - 1}
                    onClick={() => moveOption(opt.id, 1)}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className={opt.isArchived ? 'btn-secondary' : 'btn-danger'}
                    style={{ minHeight: 30, padding: '2px 8px', fontSize: '0.74rem' }}
                    onClick={() => updateOption(opt.id, { isArchived: !opt.isArchived })}
                  >
                    {opt.isArchived ? 'Restore' : 'Archive'}
                  </button>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }}>
              <input
                type="text"
                aria-label="New discovery source label"
                placeholder="Add new source (e.g. Zomato Dine-in)"
                value={newOptionLabel}
                onChange={(e) => setNewOptionLabel(e.target.value)}
                className="field-input"
                style={{ flex: 1, minWidth: 180 }}
              />
              <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.78rem' }}>
                <input
                  type="checkbox"
                  checked={newOptionNeedsText}
                  onChange={(e) => setNewOptionNeedsText(e.target.checked)}
                />
                <span>Asks for note</span>
              </label>
              <button type="button" className="btn-secondary" onClick={addNewOption}>
                + Add Source
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-secondary"
              disabled={saving}
              onClick={() => setSettings(DEFAULT_QR_CHECKOUT_SETTINGS)}
            >
              Reset Defaults
            </button>
            <button
              type="submit"
              className="btn-primary"
              disabled={saving || !migrationApplied}
            >
              {saving ? 'Saving…' : 'Save QR Questions'}
            </button>
          </div>
        </form>

        {/* Right: Dual Live Preview (Guest Mobile Block + Admin-only Cashier Bill Summary) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* 1. Guest Mobile Review Preview */}
          <div
            aria-label="Mobile checkout questions preview"
            style={{
              background: '#FFFAF0',
              border: '2px solid #961F39',
              borderRadius: 20,
              padding: 14,
              color: '#2B0912',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: '0.82rem', color: '#961F39' }}>
                Guest Mobile Preview (/order cart)
              </strong>
              <span style={{ fontSize: '0.72rem', fontWeight: 700, background: '#FFE2DC', color: '#961F39', padding: '2px 8px', borderRadius: 999 }}>
                Inline · Optional
              </span>
            </div>

            {bothDisabled ? (
              <div
                style={{
                  border: '1px dashed #d6b8bd',
                  borderRadius: 12,
                  padding: 14,
                  fontSize: '0.82rem',
                  textAlign: 'center',
                  color: '#6b424c',
                }}
              >
                Section &amp; mascot speech bubble hidden because both questions are disabled.
              </div>
            ) : (
              <div
                style={{
                  border: '1px solid #eccfd4',
                  borderRadius: 14,
                  padding: 12,
                  background: '#fff',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#961F39' }}>
                  Tell us about your visit
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#FFE2DC', padding: '8px 10px', borderRadius: 12 }}>
                  <img
                    src="/design/qr/04-Mascot.svg"
                    alt="Fillings cat"
                    style={{ width: 28, height: 28, borderRadius: 8, background: '#961F39', padding: 3, flexShrink: 0 }}
                  />
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#5c0f20', lineHeight: 1.3 }}>
                    {settings.introCopy}
                  </span>
                </div>

                {settings.questionsOrder.map((key) => {
                  if (key === 'discovery' && settings.discoveryEnabled) {
                    return (
                      <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <span style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                          {settings.discoveryPrompt}
                        </span>
                        <select
                          aria-label="Preview discovery dropdown"
                          defaultValue=""
                          style={{
                            border: '1.5px solid #eccfd4',
                            borderRadius: 10,
                            padding: '8px 10px',
                            fontSize: '0.8rem',
                            background: '#FFFAF0',
                            color: '#2B0912',
                          }}
                        >
                          <option value="">Select an option (optional)</option>
                          {activeDiscoveryOptions.map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.label}
                            </option>
                          ))}
                          <option value="__skip__">Prefer to skip</option>
                        </select>
                      </div>
                    );
                  }
                  if (key === 'first_visit' && settings.firstVisitEnabled) {
                    return (
                      <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <span style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                          {settings.firstVisitPrompt}
                        </span>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          {['Yes, first visit', 'No, I’ve been here before', 'Prefer to skip'].map(
                            (lbl) => (
                              <span
                                key={lbl}
                                style={{
                                  border: '1.5px solid #eccfd4',
                                  borderRadius: 10,
                                  padding: '6px 10px',
                                  fontSize: '0.74rem',
                                  fontWeight: 700,
                                  background: '#FFFAF0',
                                }}
                              >
                                {lbl}
                              </span>
                            ),
                          )}
                        </div>
                      </div>
                    );
                  }
                  return null;
                })}
              </div>
            )}

            <div style={{ borderTop: '1px dashed #eccfd4', paddingTop: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem', fontWeight: 800 }}>
              <span>Final Payable Preview Total</span>
              <span style={{ color: '#961F39' }}>₹299</span>
            </div>
            <div style={{ background: '#961F39', color: '#FFFAF0', textAlign: 'center', borderRadius: 12, padding: '9px 12px', fontSize: '0.84rem', fontWeight: 800 }}>
              Preview order · ₹299
            </div>
          </div>

          {/* 2. Admin-only Cashier Customer Summary Preview (Stage 5 active bill card preview) */}
          <div
            aria-label="Admin-only cashier bill customer summary preview"
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-lg)',
              padding: 14,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: '0.86rem' }}>
                Admin-Only Cashier Summary Preview (Stage 5)
              </strong>
              <span className="status-pill pill-amber">Staff Eyes Only</span>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(
                [
                  ['table4_meta', 'Sample: Table 4 + First Visit + Ad'],
                  ['campaign_gmaps', 'Sample: Campaign + Google Maps'],
                  ['skipped', 'Sample: Guest Skipped All'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={sampleScenario === id ? 'btn-primary' : 'btn-secondary'}
                  style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.74rem' }}
                  onClick={() => setSampleScenario(id)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div
              style={{
                border: '1px dashed var(--border)',
                borderRadius: 'var(--radius-md)',
                padding: 12,
                background: 'var(--surface-muted)',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                fontSize: '0.84rem',
              }}
            >
              <strong>{sampleCashierSummary.orderContextLine}</strong>
              {sampleCashierSummary.customerLines.map((line) => (
                <span key={line} style={{ color: 'var(--ink)' }}>
                  {line}
                </span>
              ))}
              <span style={{ fontSize: '0.74rem', color: 'var(--muted)', marginTop: 4 }}>
                {sampleCashierSummary.staffNote}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
