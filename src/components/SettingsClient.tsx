'use client';

import { useState, type FormEvent } from 'react';
import AppShell from '@/components/AppShell';
import type { DeliveryPlatformSetting } from '@/backend/modules/delivery/types';
import type { LoyaltySettings } from '@/backend/modules/loyalty/types';

export interface SettingsInitialPayload {
  databaseStatus: 'connected' | 'unavailable';
  timezone: string;
  loyalty: LoyaltySettings;
  deliveryPlatforms: DeliveryPlatformSetting[];
  storage: {
    dbBytes: number;
    dbQuotaBytes: number;
    dbPct: number;
    trackedFileBytes: number;
    fileQuotaBytes: number;
    filePct: number;
  } | null;
}

export default function SettingsClient({ initialData }: { initialData: SettingsInitialPayload }) {
  const [loyalty, setLoyalty] = useState(initialData.loyalty);
  const [platforms, setPlatforms] = useState(initialData.deliveryPlatforms);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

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
      setMsg('Loyalty rules saved.');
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
      subtitle={`Business timezone: ${initialData.timezone} · Loyalty rules, delivery platform activation, and free-tier storage`}
    >
      {err && <div className="empty-box" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>{err}</div>}
      {msg && <div className="empty-box" style={{ background: 'var(--ok-bg)', color: 'var(--ok)' }}>{msg}</div>}

      <form onSubmit={saveLoyalty} className="panel">
        <div className="panel-header"><h2 className="panel-title">Loyalty &amp; Rewards Rules</h2></div>
        <label style={{ fontSize: '0.86rem', display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
          <input type="checkbox" checked={loyalty.isEnabled} onChange={(e) => setLoyalty({ ...loyalty, isEnabled: e.target.checked })} />
          <strong>Enable Loyalty Earning &amp; Redemption</strong> (disabled by default until configured)
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
          <div>
            <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Points per ₹100</label>
            <input type="number" min="0" value={loyalty.pointsPer100Rupees} onChange={(e) => setLoyalty({ ...loyalty, pointsPer100Rupees: Number(e.target.value) })} style={{ width: '100%', padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
          </div>
          <div>
            <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Min Eligible Spend (₹)</label>
            <input type="number" min="0" value={loyalty.minEligibleSpendPaise / 100} onChange={(e) => setLoyalty({ ...loyalty, minEligibleSpendPaise: Math.round(Number(e.target.value) * 100) })} style={{ width: '100%', padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
          </div>
          <div>
            <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Redeem Value per Point (₹)</label>
            <input type="number" min="0" step="0.01" value={loyalty.redeemPaisePerPoint / 100} onChange={(e) => setLoyalty({ ...loyalty, redeemPaisePerPoint: Math.round(Number(e.target.value) * 100) })} style={{ width: '100%', padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
          </div>
          <div>
            <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Min Points to Redeem</label>
            <input type="number" min="1" value={loyalty.minRedeemPoints} onChange={(e) => setLoyalty({ ...loyalty, minRedeemPoints: Number(e.target.value) })} style={{ width: '100%', padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
          </div>
          <div>
            <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Launch Date (IST)</label>
            <input type="date" value={loyalty.launchDate} onChange={(e) => setLoyalty({ ...loyalty, launchDate: e.target.value })} style={{ width: '100%', padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
          </div>
        </div>
        <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
          <button type="submit" disabled={busy} style={{ border: 0, background: 'var(--accent)', color: '#fff', borderRadius: 8, padding: '8px 14px', fontWeight: 600 }}>Save Loyalty Settings</button>
        </div>
      </form>

      <section className="panel">
        <div className="panel-header"><h2 className="panel-title">Delivery Platforms &amp; Start Dates</h2></div>
        {platforms.map((p) => (
          <div key={p.platform} className="metric-row" style={{ gap: 10 }}>
            <strong>{p.label}</strong>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="date" value={p.startDate} onChange={(e) => savePlatform(p, p.isActive, e.target.value)} style={{ padding: '4px 6px', borderRadius: 6, border: '1px solid var(--border)' }} />
              <button type="button" className="link-btn" onClick={() => savePlatform(p, !p.isActive, p.startDate)}>
                {p.isActive ? 'Active (Pause)' : 'Inactive (Activate)'}
              </button>
            </div>
          </div>
        ))}
      </section>

      {initialData.storage && (
        <section className="panel">
          <div className="panel-header"><h2 className="panel-title">Supabase Free-Tier Storage Monitor</h2></div>
          <div className="metric-row"><span>Postgres Database</span><strong>{(initialData.storage.dbBytes / (1024 * 1024)).toFixed(2)} MB / 500 MB ({initialData.storage.dbPct}%)</strong></div>
          <div className="metric-row"><span>Tracked Private Files (Estimate)</span><strong>{(initialData.storage.trackedFileBytes / (1024 * 1024)).toFixed(2)} MB / 1024 MB ({initialData.storage.filePct}%)</strong></div>
        </section>
      )}
    </AppShell>
  );
}
