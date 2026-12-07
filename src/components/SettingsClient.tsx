'use client';
import PackagingSettings from './PackagingSettings';
import QrCheckoutSettingsPanel from './QrCheckoutSettingsPanel';
import QrDiscountSettingsPanel from './QrDiscountSettingsPanel';
import QrManagementPanel from './QrManagementPanel';

import { useState, type FormEvent } from 'react';
import AppShell from '@/components/AppShell';
import ReceiptPreview from '@/components/ReceiptPreview';
import type { DeliveryPlatformSetting } from '@/backend/modules/delivery/types';
import type { LoyaltySettings } from '@/backend/modules/loyalty/types';
import type { QrCheckoutSettings } from '@/backend/modules/qrCheckout/types';
import type { QrCodeRecord, QrOrderingSettings } from '@/backend/modules/qrManagement/types';
import { DEFAULT_RECEIPT_SETTINGS, type ReceiptSettings } from '@/backend/modules/receipt/types';
import type { QrDiscountRule } from '@/backend/modules/sales/qrIntegration';
import type { SalesBillView } from '@/backend/modules/sales/types';

export interface SettingsInitialPayload {
  databaseStatus: 'connected' | 'unavailable';
  timezone: string;
  loyalty: LoyaltySettings;
  deliveryPlatforms: DeliveryPlatformSetting[];
  receipt: ReceiptSettings;
  receiptMigrationApplied: boolean;
  qrCheckout: QrCheckoutSettings;
  qrCheckoutMigrationApplied: boolean;
  qrDiscounts: QrDiscountRule[];
  qrDiscountsMigrationApplied: boolean;
  qrOrdering: QrOrderingSettings;
  qrOrderingMigrationApplied: boolean;
  qrCodes: QrCodeRecord[];
  qrCodesMigrationApplied: boolean;
  previewOrigin: string;
  growthCampaigns: Array<{ id: string; label: string }>;
  storage: {
    dbBytes: number;
    dbQuotaBytes: number;
    dbPct: number;
    trackedFileBytes: number;
    fileQuotaBytes: number;
    filePct: number;
  } | null;
}

const SAMPLE_PREVIEW_BILL: SalesBillView = {
  id: 'preview-bill',
  billNumber: 'FC-20261205-0014',
  businessDate: '2026-12-05',
  channel: 'walk_in',
  customerId: 'preview-cust',
  customerName: 'Asha Menon',
  customerPhone: '+91 98765 43210',
  orderType: 'takeaway',
  subtotalPaise: 32000,
  discountType: 'flat',
  discountInput: 20,
  discountPaise: 2000,
  packagingChargePaise: 1500,
  paymentTender: 'cash',
  cashReceivedPaise: 35000,
  changePaise: 5500,
  loyaltyPointsRedeemed: 20,
  loyaltyDiscountPaise: 2000,
  totalPaise: 29500,
  status: 'paid',
  paidAt: '2026-12-05T07:15:00.000Z',
  items: [
    {
      id: 'item-1',
      menuItemId: 'm1',
      sizeId: 's1',
      itemName: 'Hazelnut Cold Coffee',
      sizeLabel: 'Large',
      addons: [{ id: 'a1', name: 'Oat Milk', pricePaise: 3000 }],
      comboComponents: [],
      prepNote: 'Less ice, mild sugar',
      quantity: 1,
      unitPricePaise: 19000,
      lineTotalPaise: 19000,
    },
    {
      id: 'item-2',
      menuItemId: 'm2',
      sizeId: null,
      itemName: 'Paneer Tikka Sandwich',
      sizeLabel: null,
      addons: [],
      comboComponents: [],
      prepNote: '',
      quantity: 1,
      unitPricePaise: 13000,
      lineTotalPaise: 13000,
    },
  ],
  refund: null,
};

export default function SettingsClient({ initialData }: { initialData: SettingsInitialPayload }) {
  const [receipt, setReceipt] = useState<ReceiptSettings>(initialData.receipt);
  const [loyalty, setLoyalty] = useState(initialData.loyalty);
  const [platforms, setPlatforms] = useState(initialData.deliveryPlatforms);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function saveReceipt(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch('/api/settings/receipt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(receipt),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; receipt?: ReceiptSettings };
      if (!res.ok) throw new Error(body.error || 'Could not save receipt design.');
      if (body.receipt) setReceipt(body.receipt);
      setMsg('Receipt design saved. All printed receipts and reprints on Counter Billing now use this template.');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function saveLoyalty(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch('/api/settings/loyalty', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(loyalty),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; loyalty?: LoyaltySettings };
      if (!res.ok) throw new Error(body.error || 'Could not save loyalty settings.');
      if (body.loyalty) setLoyalty(body.loyalty);
      setMsg('Loyalty & rewards rules saved.');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function savePlatform(p: DeliveryPlatformSetting, isActive: boolean, startDate: string) {
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch('/api/settings/delivery-platform', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform: p.platform, isActive, startDate }),
      });
      if (!res.ok) throw new Error('Could not update platform.');
      setPlatforms((prev) =>
        prev.map((row) => (row.platform === p.platform ? { ...row, isActive, startDate } : row)),
      );
      setMsg(`Updated ${p.label} settings.`);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell
      activePath="/settings"
      title="Owner Settings"
      subtitle={`Business timezone: ${initialData.timezone} · Customize printed receipts, loyalty rules, and delivery channels`}
    >
      {err && <div role="alert" className="alert-banner danger">{err}</div>}
      {msg && <div role="status" className="alert-banner ok">{msg}</div>}

      <QrManagementPanel
        initialSettings={initialData.qrOrdering}
        orderingMigrationApplied={initialData.qrOrderingMigrationApplied}
        initialCodes={initialData.qrCodes}
        codesMigrationApplied={initialData.qrCodesMigrationApplied}
        previewOrigin={initialData.previewOrigin}
        growthCampaigns={initialData.growthCampaigns}
        onStatus={(nextMsg, nextErr) => {
          setMsg(nextMsg);
          setErr(nextErr);
        }}
      />

      <QrCheckoutSettingsPanel
        initialSettings={initialData.qrCheckout}
        migrationApplied={initialData.qrCheckoutMigrationApplied}
        onStatus={(nextMsg, nextErr) => {
          setMsg(nextMsg);
          setErr(nextErr);
        }}
      />

      <QrDiscountSettingsPanel
        initialRules={initialData.qrDiscounts}
        discoveryOptions={initialData.qrCheckout.discoveryOptions}
        growthCampaigns={initialData.growthCampaigns}
        migrationApplied={initialData.qrDiscountsMigrationApplied}
        onStatus={(nextMsg, nextErr) => {
          setMsg(nextMsg);
          setErr(nextErr);
        }}
      />

      <PackagingSettings/>
      {/* Receipt Design System */}
      <section className="panel" aria-labelledby="receipt-designer-heading">
        <div className="panel-header">
          <div>
            <h2 id="receipt-designer-heading" className="panel-title">Receipt Design System</h2>
            <p className="panel-sub">
              Customize header details, visible bill sections, thermal paper width, and footer message for Counter Billing receipts
            </p>
          </div>
          <span className="status-pill pill-amber">{receipt.paperWidth} Thermal</span>
        </div>

        {!initialData.receiptMigrationApplied && (
          <div className="alert-banner warn" style={{ marginBottom: 14 }}>
            Receipt design customization is not active on this database yet (migration 011 pending). You can preview changes below before migrating.
          </div>
        )}

        <div className="receipt-studio">
          <form onSubmit={saveReceipt} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {/* Header & Paper Layout */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <strong style={{ fontSize: '0.88rem', color: 'var(--ink)' }}>1. Cafe Header &amp; Paper Format</strong>
              <div className="form-grid">
                <div className="field-group">
                  <label htmlFor="rcpt-store" className="field-label">Cafe / Store Name</label>
                  <input
                    id="rcpt-store"
                    type="text"
                    required
                    value={receipt.storeName}
                    onChange={(e) => setReceipt({ ...receipt, storeName: e.target.value })}
                    className="field-input"
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="rcpt-tagline" className="field-label">Header Subtitle / Branch (optional)</label>
                  <input
                    id="rcpt-tagline"
                    type="text"
                    placeholder="e.g. Specialty Coffee & Bistro"
                    value={receipt.headerTagline}
                    onChange={(e) => setReceipt({ ...receipt, headerTagline: e.target.value })}
                    className="field-input"
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="rcpt-addr1" className="field-label">Address Line 1</label>
                  <input
                    id="rcpt-addr1"
                    type="text"
                    placeholder="e.g. 14th Main Road, Indiranagar"
                    value={receipt.addressLine1}
                    onChange={(e) => setReceipt({ ...receipt, addressLine1: e.target.value })}
                    className="field-input"
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="rcpt-addr2" className="field-label">Address Line 2</label>
                  <input
                    id="rcpt-addr2"
                    type="text"
                    placeholder="e.g. Bengaluru 560038"
                    value={receipt.addressLine2}
                    onChange={(e) => setReceipt({ ...receipt, addressLine2: e.target.value })}
                    className="field-input"
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="rcpt-phone" className="field-label">Contact Phone (optional)</label>
                  <input
                    id="rcpt-phone"
                    type="tel"
                    placeholder="+91 98765 00000"
                    value={receipt.phone}
                    onChange={(e) => setReceipt({ ...receipt, phone: e.target.value })}
                    className="field-input"
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="rcpt-tax" className="field-label">Tax / GSTIN / FSSAI Label (optional)</label>
                  <input
                    id="rcpt-tax"
                    type="text"
                    placeholder="e.g. FSSAI: 11223344556677"
                    value={receipt.taxLabel}
                    onChange={(e) => setReceipt({ ...receipt, taxLabel: e.target.value })}
                    className="field-input"
                  />
                </div>
              </div>

              <div className="form-grid">
                <div className="field-group">
                  <label htmlFor="rcpt-width" className="field-label">Thermal Roll Width</label>
                  <select
                    id="rcpt-width"
                    value={receipt.paperWidth}
                    onChange={(e) => setReceipt({ ...receipt, paperWidth: e.target.value as ReceiptSettings['paperWidth'] })}
                    className="field-select"
                  >
                    <option value="80mm">80 mm (Standard Counter Printer)</option>
                    <option value="58mm">58 mm (Compact Portable Printer)</option>
                  </select>
                </div>
                <div className="field-group">
                  <label htmlFor="rcpt-align" className="field-label">Header Alignment</label>
                  <select
                    id="rcpt-align"
                    value={receipt.headerAlignment}
                    onChange={(e) => setReceipt({ ...receipt, headerAlignment: e.target.value as ReceiptSettings['headerAlignment'] })}
                    className="field-select"
                  >
                    <option value="center">Centered</option>
                    <option value="left">Left Aligned</option>
                  </select>
                </div>
                <div className="field-group">
                  <label htmlFor="rcpt-div" className="field-label">Section Divider Style</label>
                  <select
                    id="rcpt-div"
                    value={receipt.dividerStyle}
                    onChange={(e) => setReceipt({ ...receipt, dividerStyle: e.target.value as ReceiptSettings['dividerStyle'] })}
                    className="field-select"
                  >
                    <option value="dashed">Dashed Thermal Line (----)</option>
                    <option value="solid">Solid Line (____)</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Content Visibility Toggles */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <strong style={{ fontSize: '0.88rem', color: 'var(--ink)' }}>2. Receipt Content &amp; Visible Sections</strong>
              <div className="toggle-grid">
                <label className="toggle-tile">
                  <input type="checkbox" checked={receipt.showOrderType} onChange={(e) => setReceipt({ ...receipt, showOrderType: e.target.checked })} />
                  <div>
                    <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>Order Type Banner</div>
                    <div className="field-hint">Prints DINE-IN or TAKEAWAY label</div>
                  </div>
                </label>

                <label className="toggle-tile">
                  <input type="checkbox" checked={receipt.showBillMeta} onChange={(e) => setReceipt({ ...receipt, showBillMeta: e.target.checked })} />
                  <div>
                    <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>Bill # &amp; Date / Time</div>
                    <div className="field-hint">Bill reference and IST timestamp</div>
                  </div>
                </label>

                <label className="toggle-tile">
                  <input type="checkbox" checked={receipt.showCustomer} onChange={(e) => setReceipt({ ...receipt, showCustomer: e.target.checked })} />
                  <div>
                    <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>Customer Name &amp; Phone</div>
                    <div className="field-hint">Private customer notes stay excluded</div>
                  </div>
                </label>

                <label className="toggle-tile">
                  <input type="checkbox" checked={receipt.showItemModifiers} onChange={(e) => setReceipt({ ...receipt, showItemModifiers: e.target.checked })} />
                  <div>
                    <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>Item Sizes &amp; Add-ons</div>
                    <div className="field-hint">Shows size and extra modifier lines</div>
                  </div>
                </label>

                <label className="toggle-tile">
                  <input type="checkbox" checked={receipt.showPrepNotes} onChange={(e) => setReceipt({ ...receipt, showPrepNotes: e.target.checked })} />
                  <div>
                    <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>Preparation Notes</div>
                    <div className="field-hint">Prints kitchen prep notes under items</div>
                  </div>
                </label>

                <label className="toggle-tile">
                  <input type="checkbox" checked={receipt.showPriceBreakdown} onChange={(e) => setReceipt({ ...receipt, showPriceBreakdown: e.target.checked })} />
                  <div>
                    <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>Subtotal, Discount &amp; Packaging</div>
                    <div className="field-hint">Detailed lines above TOTAL</div>
                  </div>
                </label>

                <label className="toggle-tile">
                  <input type="checkbox" checked={receipt.showLoyaltySummary} onChange={(e) => setReceipt({ ...receipt, showLoyaltySummary: e.target.checked })} />
                  <div>
                    <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>Loyalty Redemption Line</div>
                    <div className="field-hint">Shows points redeemed and discount</div>
                  </div>
                </label>

                <label className="toggle-tile">
                  <input type="checkbox" checked={receipt.showPaymentDetails} onChange={(e) => setReceipt({ ...receipt, showPaymentDetails: e.target.checked })} />
                  <div>
                    <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>Payment Method &amp; Change</div>
                    <div className="field-hint">Shows Cash/UPI, tendered, and change</div>
                  </div>
                </label>
              </div>
            </div>

            {/* Footer Copy */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <strong style={{ fontSize: '0.88rem', color: 'var(--ink)' }}>3. Footer Message</strong>
              <div className="form-grid">
                <div className="field-group">
                  <label htmlFor="rcpt-foot-head" className="field-label">Greeting Heading</label>
                  <input
                    id="rcpt-foot-head"
                    type="text"
                    value={receipt.footerHeading}
                    onChange={(e) => setReceipt({ ...receipt, footerHeading: e.target.value })}
                    className="field-input"
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="rcpt-foot-note" className="field-label">Extra Footer Line (optional)</label>
                  <input
                    id="rcpt-foot-note"
                    type="text"
                    placeholder="e.g. Wi-Fi: FillingsGuest · @fillingscafe"
                    value={receipt.footerNote}
                    onChange={(e) => setReceipt({ ...receipt, footerNote: e.target.value })}
                    className="field-input"
                  />
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => setReceipt({ ...DEFAULT_RECEIPT_SETTINGS })}
              >
                Reset to Default Template
              </button>
              <button
                type="submit"
                className="btn-primary"
                disabled={busy || !initialData.receiptMigrationApplied}
              >
                {busy ? 'Saving…' : 'Save Receipt Design'}
              </button>
            </div>
          </form>

          {/* Live Interactive Paper Preview */}
          <section className="receipt-paper-stage" aria-label="Live receipt preview">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', paddingInline: 6 }}>
              <strong style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)' }}>Live Sample Receipt</strong>
              <span className="status-pill pill-muted">{receipt.paperWidth} Preview</span>
            </div>
            <ReceiptPreview bill={SAMPLE_PREVIEW_BILL} settings={receipt} isPreview />
          </section>
        </div>
      </section>

      {/* Loyalty & Rewards */}
      <form onSubmit={saveLoyalty} className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Loyalty &amp; Rewards Rules</h2>
            <p className="panel-sub">Points accrue only after you enable Loyalty and reach the configured launch date</p>
          </div>
        </div>

        <label className="toggle-tile" style={{ marginBottom: 14, maxWidth: 460 }}>
          <input type="checkbox" checked={loyalty.isEnabled} onChange={(e) => setLoyalty({ ...loyalty, isEnabled: e.target.checked })} />
          <div>
            <div style={{ fontSize: '0.84rem', fontWeight: 700 }}>Enable Loyalty Earning &amp; Redemption</div>
            <div className="field-hint">Keep unchecked while testing or before official launch</div>
          </div>
        </label>

        <div className="form-grid">
          <div className="field-group">
            <label htmlFor="loy-per100" className="field-label">Points per ₹100 Spent</label>
            <input id="loy-per100" type="number" min="0" value={loyalty.pointsPer100Rupees} onChange={(e) => setLoyalty({ ...loyalty, pointsPer100Rupees: Number(e.target.value) })} className="field-input" />
          </div>
          <div className="field-group">
            <label htmlFor="loy-minspend" className="field-label">Min Eligible Bill (₹)</label>
            <input id="loy-minspend" type="number" min="0" value={loyalty.minEligibleSpendPaise / 100} onChange={(e) => setLoyalty({ ...loyalty, minEligibleSpendPaise: Math.round(Number(e.target.value) * 100) })} className="field-input" />
          </div>
          <div className="field-group">
            <label htmlFor="loy-val" className="field-label">Redeem Value per Point (₹)</label>
            <input id="loy-val" type="number" min="0" step="0.01" value={loyalty.redeemPaisePerPoint / 100} onChange={(e) => setLoyalty({ ...loyalty, redeemPaisePerPoint: Math.round(Number(e.target.value) * 100) })} className="field-input" />
          </div>
          <div className="field-group">
            <label htmlFor="loy-minpts" className="field-label">Min Points to Redeem</label>
            <input id="loy-minpts" type="number" min="1" value={loyalty.minRedeemPoints} onChange={(e) => setLoyalty({ ...loyalty, minRedeemPoints: Number(e.target.value) })} className="field-input" />
          </div>
          <div className="field-group">
            <label htmlFor="loy-date" className="field-label">Launch Date (IST)</label>
            <input id="loy-date" type="date" value={loyalty.launchDate} onChange={(e) => setLoyalty({ ...loyalty, launchDate: e.target.value })} className="field-input" />
          </div>
        </div>
        <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end' }}>
          <button type="submit" className="btn-primary" disabled={busy}>Save Loyalty Rules</button>
        </div>
      </form>

      {/* Delivery Platforms & Storage */}
      <div className="rankings-grid">
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Delivery Platforms</h2>
              <p className="panel-sub">Set start date and toggle missing-report tracking</p>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {platforms.map((p) => (
              <div key={p.platform} style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: '12px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <div>
                  <strong>{p.label}</strong>
                  <div className="field-hint">Tracking starts: {p.startDate}</div>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    type="date"
                    aria-label={`${p.label} start date`}
                    value={p.startDate}
                    onChange={(e) => savePlatform(p, p.isActive, e.target.value)}
                    className="field-input"
                    style={{ minHeight: 34, padding: '4px 8px', width: 'auto' }}
                  />
                  <button
                    type="button"
                    className={p.isActive ? 'btn-amber' : 'btn-secondary'}
                    style={{ minHeight: 34, padding: '4px 12px', fontSize: '0.78rem' }}
                    onClick={() => savePlatform(p, !p.isActive, p.startDate)}
                  >
                    {p.isActive ? 'Active (Pause)' : 'Inactive (Activate)'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {initialData.storage && (
          <section className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Storage Usage</h2>
                <p className="panel-sub">Free-tier Postgres &amp; private file capacity</p>
              </div>
              <span className="status-pill pill-ok">Healthy</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <div className="metric-row" style={{ borderBottom: 0, paddingBottom: 4 }}>
                  <span>Database Records</span>
                  <strong>{(initialData.storage.dbBytes / (1024 * 1024)).toFixed(2)} MB / 500 MB ({initialData.storage.dbPct}%)</strong>
                </div>
                <div style={{ height: 7, borderRadius: 'var(--round)', background: 'var(--border)', overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${Math.max(2, Math.min(100, initialData.storage.dbPct))}%`, background: 'var(--amber)', borderRadius: 'var(--round)' }} />
                </div>
              </div>
              <div>
                <div className="metric-row" style={{ borderBottom: 0, paddingBottom: 4 }}>
                  <span>Menu Photos &amp; Files</span>
                  <strong>{(initialData.storage.trackedFileBytes / (1024 * 1024)).toFixed(2)} MB / 1024 MB ({initialData.storage.filePct}%)</strong>
                </div>
                <div style={{ height: 7, borderRadius: 'var(--round)', background: 'var(--border)', overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${Math.max(2, Math.min(100, initialData.storage.filePct))}%`, background: 'var(--accent)', borderRadius: 'var(--round)' }} />
                </div>
              </div>
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
