'use client';

import { useMemo, useState, type FormEvent } from 'react';
import {
  buildQrDestinationPath,
  isLocalOrExampleHost,
  sanitizeQrTokenInput,
} from '@/backend/modules/qrManagement/logic';
import type {
  QrCodeKind,
  QrCodeRecord,
  QrOrderingSettings,
  SpecialClosure,
  WeekdayHours,
} from '@/backend/modules/qrManagement/types';
import { buildQrSvgString } from '@/lib/qrSvg';

interface Props {
  initialSettings: QrOrderingSettings;
  orderingMigrationApplied: boolean;
  initialCodes: QrCodeRecord[];
  codesMigrationApplied: boolean;
  previewOrigin: string;
  growthCampaigns: Array<{ id: string; label: string }>;
  onStatus: (msg: string | null, err: string | null) => void;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function renderSafeQrSvg(url: string): { svg: string | null; err: string | null } {
  try {
    return { svg: buildQrSvgString(url, '#961F39', '#FFFAF0'), err: null };
  } catch (e) {
    return {
      svg: null,
      err:
        e instanceof Error
          ? e.message
          : 'Destination URL is too long for compact QR card encoding.',
    };
  }
}

async function buildArchCardDownloadSvg(params: {
  record: QrCodeRecord;
  destinationUrl: string;
  qrSvg: string;
  isTestQr: boolean;
}): Promise<string> {
  const { record, destinationUrl, qrSvg, isTestQr } = params;
  let archInner = '';
  try {
    const res = await fetch('/design/qr/09-Arch.svg');
    if (res.ok) {
      const raw = await res.text();
      archInner = raw
        .replace(/^<\?xml[^>]*\?>\s*/i, '')
        .replace(/^<svg[^>]*>/i, '')
        .replace(/<\/svg>\s*$/i, '');
    }
  } catch {
    // Fallback text emblem used below when offline asset fetch fails
  }

  const qrViewMatch = qrSvg.match(/viewBox="0 0 (\d+) (\d+)"/i);
  const qrSize = qrViewMatch ? Number(qrViewMatch[1]) : 45;
  const qrInner = qrSvg
    .replace(/^<svg[^>]*>/i, '')
    .replace(/<\/svg>\s*$/i, '');
  const qrTargetPx = 236;
  const qrX = (430 - qrTargetPx) / 2;
  const qrY = 398;

  const heading =
    record.tableLabel &&
    record.tableLabel.trim().toLowerCase() !== record.name.trim().toLowerCase()
      ? `${record.name} · ${record.tableLabel}`
      : record.name;
  const subline =
    record.kind === 'campaign'
      ? `Campaign QR (${record.code})`
      : record.kind === 'table'
        ? 'Scan to browse & order to your table'
        : 'Scan to browse Fillings Cafe Menu';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="860" height="1480" viewBox="0 0 430 740">
  <rect width="430" height="740" rx="28" fill="#961F39"/>
  <rect x="14" y="14" width="402" height="712" rx="22" fill="none" stroke="#FFFAF0" stroke-opacity="0.28" stroke-width="1.5"/>
  ${
    isTestQr
      ? `<rect x="44" y="24" width="342" height="28" rx="14" fill="#FDE68A"/>
  <text x="215" y="42" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="11.5" font-weight="800" fill="#78350F">TEST QR · NOT FOR PERMANENT PRINT</text>`
      : ''
  }
  ${
    archInner
      ? `<g transform="translate(47, ${isTestQr ? 54 : 30}) scale(0.78)">${archInner}</g>`
      : `<rect x="75" y="54" width="280" height="280" rx="24" fill="#FFFAF0"/>
  <text x="215" y="210" text-anchor="middle" font-family="Georgia, serif" font-size="38" font-weight="700" fill="#961F39">Fillings Cafe</text>`
  }
  <rect x="78" y="${qrY - 14}" width="274" height="264" rx="20" fill="#FFFAF0"/>
  <svg x="${qrX}" y="${qrY}" width="${qrTargetPx}" height="${qrTargetPx}" viewBox="0 0 ${qrSize} ${qrSize}">
    ${qrInner}
  </svg>
  <text x="215" y="676" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="17" font-weight="800" fill="#FFFAF0">${escapeXml(heading)}</text>
  <text x="215" y="697" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="11.5" font-weight="600" fill="#FCE7D6">${escapeXml(subline)}</text>
  <text x="215" y="716" text-anchor="middle" font-family="ui-monospace, monospace" font-size="9.5" fill="#FFFAF0" fill-opacity="0.86">${escapeXml(destinationUrl)}</text>
</svg>`;
}

export default function QrManagementPanel({
  initialSettings,
  orderingMigrationApplied,
  initialCodes,
  codesMigrationApplied,
  previewOrigin,
  growthCampaigns,
  onStatus,
}: Props) {
  const [settings, setSettings] = useState<QrOrderingSettings>(initialSettings);
  const [codes, setCodes] = useState<QrCodeRecord[]>(initialCodes);
  const [busy, setBusy] = useState(false);
  const [kindFilter, setKindFilter] = useState<'all' | QrCodeKind>('all');

  // Create form state
  const [newKind, setNewKind] = useState<QrCodeKind>('table');
  const [newName, setNewName] = useState('');
  const [newCodeSlug, setNewCodeSlug] = useState('');
  const [newTableLabel, setNewTableLabel] = useState('');
  const [newCampaignId, setNewCampaignId] = useState('');
  const [newNotes, setNewNotes] = useState('');

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editTableLabel, setEditTableLabel] = useState('');
  const [editCampaignId, setEditCampaignId] = useState('');
  const [editNotes, setEditNotes] = useState('');

  // Replace state
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [replaceCustomCode, setReplaceCustomCode] = useState('');

  // Special closure draft
  const [closureDate, setClosureDate] = useState('');
  const [closureLabel, setClosureLabel] = useState('');
  const [closureFullDay, setClosureFullDay] = useState(true);
  const [closureOpenTime, setClosureOpenTime] = useState('12:00');
  const [closureCloseTime, setClosureCloseTime] = useState('22:00');

  // Card preview modal
  const [previewRecord, setPreviewRecord] = useState<QrCodeRecord | null>(null);
  const [showRetired, setShowRetired] = useState(false);

  const effectiveOrigin = useMemo(() => {
    const clean = settings.publicBaseUrl.trim().replace(/\/+$/, '');
    return clean || previewOrigin.replace(/\/+$/, '');
  }, [settings.publicBaseUrl, previewOrigin]);

  const isPermanentReady = useMemo(() => {
    return (
      settings.publicUrlConfirmed &&
      Boolean(settings.publicBaseUrl.trim()) &&
      !isLocalOrExampleHost(settings.publicBaseUrl)
    );
  }, [settings.publicBaseUrl, settings.publicUrlConfirmed]);

  const activeOrDisabledCodes = useMemo(() => {
    return codes.filter(
      (c) =>
        c.status !== 'replaced' &&
        (kindFilter === 'all' || c.kind === kindFilter),
    );
  }, [codes, kindFilter]);

  const retiredCodes = useMemo(() => {
    return codes.filter((c) => c.status === 'replaced');
  }, [codes]);

  function destinationFor(record: Pick<QrCodeRecord, 'kind' | 'code'>): string {
    return `${effectiveOrigin}${buildQrDestinationPath(record)}`;
  }

  async function saveOrderingSettings(nextSettings: QrOrderingSettings) {
    if (
      nextSettings.publicUrlConfirmed &&
      (!nextSettings.publicBaseUrl.trim() ||
        isLocalOrExampleHost(nextSettings.publicBaseUrl))
    ) {
      onStatus(
        null,
        'Cannot confirm localhost, LAN IP, or example domain for permanent table printing. Uncheck confirmation or enter your live https:// menu host first.',
      );
      return;
    }

    setBusy(true);
    onStatus(null, null);
    try {
      const res = await fetch('/api/settings/qr-ordering', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextSettings),
      });
      const json = (await res.json()) as {
        error?: string;
        qrOrdering?: QrOrderingSettings;
      };
      if (!res.ok || !json.qrOrdering) {
        throw new Error(json.error || 'Could not save QR ordering settings.');
      }
      setSettings(json.qrOrdering);
      onStatus('Saved QR menu URL, ordering hours, and pause controls.', null);
    } catch (e) {
      onStatus(null, e instanceof Error ? e.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSettingsForm(e: FormEvent) {
    e.preventDefault();
    await saveOrderingSettings(settings);
  }

  function updateDay(dayNum: number, patch: Partial<WeekdayHours>) {
    setSettings((prev) => ({
      ...prev,
      weeklyHours: prev.weeklyHours.map((d) =>
        d.day === dayNum ? { ...d, ...patch } : d,
      ),
    }));
  }

  function addSpecialClosure() {
    if (!closureDate.trim() || !closureLabel.trim()) {
      onStatus(null, 'Enter a closure date and short label first.');
      return;
    }
    const item: SpecialClosure = {
      id: `${closureDate.trim()}-${Date.now()}`,
      date: closureDate.trim(),
      label: closureLabel.trim(),
      fullDay: closureFullDay,
      openTime: closureFullDay ? undefined : closureOpenTime,
      closeTime: closureFullDay ? undefined : closureCloseTime,
    };
    const nextClosures = [...settings.specialClosures, item].sort((a, b) =>
      a.date.localeCompare(b.date),
    );
    setSettings((prev) => ({ ...prev, specialClosures: nextClosures }));
    setClosureDate('');
    setClosureLabel('');
    onStatus('Added special closure to draft schedule. Click Save Hours & URL to apply.', null);
  }

  function removeSpecialClosure(id: string) {
    setSettings((prev) => ({
      ...prev,
      specialClosures: prev.specialClosures.filter((c) => c.id !== id),
    }));
  }

  async function handleCreateQrCode(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim()) {
      onStatus(null, 'Enter a display name for the new QR code.');
      return;
    }
    setBusy(true);
    onStatus(null, null);
    try {
      const res = await fetch('/api/settings/qr-codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: newKind,
          name: newName.trim(),
          code: newCodeSlug.trim() ? sanitizeQrTokenInput(newCodeSlug) : undefined,
          tableLabel: newKind === 'table' ? newTableLabel.trim() || undefined : undefined,
          linkedCampaignId: newKind === 'campaign' ? newCampaignId || undefined : undefined,
          notes: newNotes.trim(),
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        qrCode?: QrCodeRecord;
      };
      if (!res.ok || !json.qrCode) {
        throw new Error(json.error || 'Could not create QR code.');
      }
      setCodes((prev) => [...prev, json.qrCode!]);
      setNewName('');
      setNewCodeSlug('');
      setNewTableLabel('');
      setNewCampaignId('');
      setNewNotes('');
      onStatus(`Created QR code "${json.qrCode.name}" (${json.qrCode.code}).`, null);
    } catch (e2) {
      onStatus(null, e2 instanceof Error ? e2.message : 'Create QR code failed.');
    } finally {
      setBusy(false);
    }
  }

  function startEditCode(c: QrCodeRecord) {
    setEditingId(c.id);
    setEditName(c.name);
    setEditTableLabel(c.tableLabel ?? '');
    setEditCampaignId(c.linkedCampaignId ?? '');
    setEditNotes(c.notes ?? '');
    setReplacingId(null);
  }

  async function saveEditCode(id: string) {
    setBusy(true);
    onStatus(null, null);
    try {
      const res = await fetch(`/api/settings/qr-codes/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editName.trim(),
          tableLabel: editTableLabel.trim() || null,
          linkedCampaignId: editCampaignId || null,
          notes: editNotes.trim(),
        }),
      });
      const json = (await res.json()) as { error?: string; qrCode?: QrCodeRecord };
      if (!res.ok || !json.qrCode) {
        throw new Error(json.error || 'Could not update QR code.');
      }
      setCodes((prev) => prev.map((row) => (row.id === id ? json.qrCode! : row)));
      setEditingId(null);
      onStatus(`Updated "${json.qrCode.name}" (printed QR link /code unchanged).`, null);
    } catch (e) {
      onStatus(null, e instanceof Error ? e.message : 'Update failed.');
    } finally {
      setBusy(false);
    }
  }

  async function toggleCodeStatus(c: QrCodeRecord) {
    const nextStatus = c.status === 'active' ? 'disabled' : 'active';
    setBusy(true);
    onStatus(null, null);
    try {
      const res = await fetch(`/api/settings/qr-codes/${encodeURIComponent(c.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = (await res.json()) as { error?: string; qrCode?: QrCodeRecord };
      if (!res.ok || !json.qrCode) {
        throw new Error(json.error || 'Could not update QR status.');
      }
      setCodes((prev) => prev.map((row) => (row.id === c.id ? json.qrCode! : row)));
      onStatus(
        nextStatus === 'disabled'
          ? `Disabled "${json.qrCode.name}" — scanning it now blocks new orders.`
          : `Re-enabled "${json.qrCode.name}".`,
        null,
      );
    } catch (e) {
      onStatus(null, e instanceof Error ? e.message : 'Status update failed.');
    } finally {
      setBusy(false);
    }
  }

  async function confirmReplaceCode(c: QrCodeRecord) {
    setBusy(true);
    onStatus(null, null);
    try {
      const res = await fetch(`/api/settings/qr-codes/${encodeURIComponent(c.id)}/replace`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          newCode: replaceCustomCode.trim()
            ? sanitizeQrTokenInput(replaceCustomCode)
            : undefined,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        oldCode?: QrCodeRecord;
        newCode?: QrCodeRecord;
      };
      if (!res.ok || !json.oldCode || !json.newCode) {
        throw new Error(json.error || 'Could not replace QR code.');
      }
      setCodes((prev) => [
        ...prev.map((row) => (row.id === c.id ? json.oldCode! : row)),
        json.newCode!,
      ]);
      setReplacingId(null);
      setReplaceCustomCode('');
      setPreviewRecord(json.newCode);
      onStatus(
        `Replaced "${c.code}" with "${json.newCode.code}". Old printed card is now invalid.`,
        null,
      );
    } catch (e) {
      onStatus(null, e instanceof Error ? e.message : 'Replacement failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadSvg(record: QrCodeRecord) {
    const dest = destinationFor(record);
    const { svg, err } = renderSafeQrSvg(dest);
    if (!svg) {
      onStatus(null, err || 'Could not build SVG.');
      return;
    }
    const content = await buildArchCardDownloadSvg({
      record,
      destinationUrl: dest,
      qrSvg: svg,
      isTestQr: !isPermanentReady,
    });
    const blob = new Blob([content], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fillings-qr-${record.kind}-${record.code}${isPermanentReady ? '' : '-TEST'}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onStatus(`Downloaded Arch QR SVG for "${record.name}".`, null);
  }

  function handlePrintCard() {
    if (typeof window !== 'undefined') window.print();
  }

  async function copyUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      onStatus(`Copied ${url}`, null);
    } catch {
      onStatus(null, `Copy manually: ${url}`);
    }
  }

  const previewUrl = previewRecord ? destinationFor(previewRecord) : '';
  const previewQrResult = previewRecord
    ? renderSafeQrSvg(previewUrl)
    : { svg: null, err: null };

  return (
    <section className="panel" aria-labelledby="qr-mgmt-heading">
      <div className="panel-header">
        <div>
          <h2 id="qr-mgmt-heading" className="panel-title">
            QR Codes &amp; Ordering Hours
          </h2>
          <p className="panel-sub">
            Manage table/campaign/general QR stickers with Fillings Arch cards, configure your public QR menu host, and control ordering hours or instant pauses.
          </p>
        </div>
        <span
          className={`status-pill ${isPermanentReady ? 'status-pill-ok' : 'status-pill-warn'}`}
        >
          {isPermanentReady
            ? 'Confirmed Public Menu Host'
            : 'TEST QR MODE · Not for permanent print'}
        </span>
      </div>

      {(!orderingMigrationApplied || !codesMigrationApplied) && (
        <div className="alert-banner danger">
          Stage 6 QR migration (020) is not applied yet. Run database migrations before editing QR codes or hours.
        </div>
      )}

      {/* 1. Public Base URL & Pause + Schedule Form */}
      <form onSubmit={handleSaveSettingsForm} style={{ display: 'grid', gap: 18 }}>
        <div
          style={{
            border: '1px solid #E2D5C7',
            borderRadius: 12,
            padding: 14,
            background: '#FFFDF8',
            display: 'grid',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <strong style={{ fontSize: '0.94rem', color: '#45121B' }}>
                Public QR Menu Host &amp; Permanent Print Confirmation
              </strong>
              <p className="muted" style={{ fontSize: '0.82rem', margin: '2px 0 0' }}>
                Leave blank during Wi-Fi phone testing (active test origin: <code>{previewOrigin}</code>). Set your real domain later to separate the QR host without changing menu paths.
              </p>
            </div>
          </div>

          <div className="field-grid">
            <div className="field-group" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="qrm-base-url" className="field-label">
                Public Menu Base URL (optional during local testing)
              </label>
              <input
                id="qrm-base-url"
                type="url"
                value={settings.publicBaseUrl}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    publicBaseUrl: e.target.value,
                    publicUrlConfirmed: false,
                  }))
                }
                placeholder="e.g. https://menu.yourcafe.in (leave blank for LAN Wi-Fi test cards)"
                className="field-input"
              />
            </div>

            <div className="field-group" style={{ gridColumn: '1 / -1' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.88rem', fontWeight: 600 }}>
                <input
                  id="qrm-url-confirm"
                  type="checkbox"
                  checked={settings.publicUrlConfirmed}
                  onChange={(e) =>
                    setSettings((prev) => ({ ...prev, publicUrlConfirmed: e.target.checked }))
                  }
                />
                Confirm this public URL for permanent table cards (blocked for localhost, LAN IP, or example.com)
              </label>
              <p className="muted" style={{ fontSize: '0.8rem', margin: '4px 0 0' }}>
                Effective QR card destination prefix: <code>{effectiveOrigin}</code>
                {!isPermanentReady && (
                  <span style={{ color: '#92400E', fontWeight: 700, marginLeft: 8 }}>
                    TEST QR · NOT FOR PERMANENT PRINT
                  </span>
                )}
              </p>
            </div>
          </div>
        </div>

        {/* Emergency Pause + Additions Control */}
        <div
          style={{
            border: settings.pauseNewOrders ? '1.5px solid #B91C1C' : '1px solid #E2D5C7',
            borderRadius: 12,
            padding: 14,
            background: settings.pauseNewOrders ? '#FEF2F2' : '#FFFDF8',
            display: 'grid',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <strong style={{ fontSize: '0.94rem', color: settings.pauseNewOrders ? '#991B1B' : '#45121B' }}>
              Pause QR Ordering Controls
            </strong>
            <span className={`status-pill ${settings.pauseNewOrders ? 'status-pill-danger' : 'status-pill-ok'}`}>
              {settings.pauseNewOrders ? 'QR Ordering Paused' : 'Accepting QR Orders'}
            </span>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: '0.88rem' }}>
              <input
                id="qrm-pause-toggle"
                type="checkbox"
                checked={settings.pauseNewOrders}
                onChange={(e) =>
                  setSettings((prev) => ({ ...prev, pauseNewOrders: e.target.checked }))
                }
              />
              Pause new QR orders immediately (menu browsing &amp; live Order Status stay open)
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.86rem' }}>
              <input
                id="qrm-allow-additions"
                type="checkbox"
                checked={settings.allowAdditionsWhenPaused}
                onChange={(e) =>
                  setSettings((prev) => ({ ...prev, allowAdditionsWhenPaused: e.target.checked }))
                }
              />
              Allow active unpaid bills to add extra items while paused
            </label>
          </div>

          <div className="field-group">
            <label htmlFor="qrm-pause-reason" className="field-label">
              Message shown to guests while paused
            </label>
            <input
              id="qrm-pause-reason"
              type="text"
              value={settings.pauseReason}
              onChange={(e) =>
                setSettings((prev) => ({ ...prev, pauseReason: e.target.value }))
              }
              placeholder="e.g. Kitchen rush — please order directly at the counter or check back in 15 mins."
              className="field-input"
            />
          </div>
        </div>

        {/* Weekly Ordering Hours (IST) + Special Closures */}
        <div
          style={{
            border: '1px solid #E2D5C7',
            borderRadius: 12,
            padding: 14,
            background: '#FFFFFF',
            display: 'grid',
            gap: 12,
          }}
        >
          <strong style={{ fontSize: '0.94rem', color: '#45121B' }}>
            Weekly QR Ordering Hours (Asia/Kolkata IST)
          </strong>

          <div style={{ display: 'grid', gap: 8 }}>
            {settings.weeklyHours.map((day) => (
              <div
                key={day.day}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '140px 90px 1fr 1fr',
                  gap: 10,
                  alignItems: 'center',
                  padding: '6px 8px',
                  borderRadius: 8,
                  background: day.isOpen ? '#FFFDF8' : '#F8F4EF',
                }}
              >
                <span style={{ fontWeight: 700, fontSize: '0.86rem' }}>{day.label}</span>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.84rem' }}>
                  <input
                    type="checkbox"
                    checked={day.isOpen}
                    onChange={(e) => updateDay(day.day, { isOpen: e.target.checked })}
                  />
                  Open
                </label>
                <input
                  type="time"
                  aria-label={`${day.label} open time`}
                  disabled={!day.isOpen}
                  value={day.openTime}
                  onChange={(e) => updateDay(day.day, { openTime: e.target.value })}
                  className="field-input"
                />
                <input
                  type="time"
                  aria-label={`${day.label} close time`}
                  disabled={!day.isOpen}
                  value={day.closeTime}
                  onChange={(e) => updateDay(day.day, { closeTime: e.target.value })}
                  className="field-input"
                />
              </div>
            ))}
          </div>

          <div style={{ borderTop: '1px solid #EFE4D8', paddingTop: 12, display: 'grid', gap: 10 }}>
            <strong style={{ fontSize: '0.88rem', color: '#45121B' }}>
              Special Closures / Holiday Hours
            </strong>

            {settings.specialClosures.length > 0 && (
              <div style={{ display: 'grid', gap: 6 }}>
                {settings.specialClosures.map((c) => (
                  <div
                    key={c.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: '1px solid #E5D6C7',
                      background: '#FFF8F3',
                      gap: 10,
                    }}
                  >
                    <span style={{ fontSize: '0.85rem' }}>
                      <strong>{c.date}</strong> · {c.label} ·{' '}
                      {c.fullDay
                        ? 'Closed all day'
                        : `Open ${c.openTime ?? '12:00'}–${c.closeTime ?? '22:00'} IST`}
                    </span>
                    <button
                      type="button"
                      className="btn-secondary" style={{ minHeight: 32, padding: '5px 12px', fontSize: '0.82rem' }}
                      onClick={() => removeSpecialClosure(c.id)}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '150px 1fr auto auto',
                gap: 8,
                alignItems: 'center',
              }}
            >
              <input
                type="date"
                aria-label="Closure date"
                value={closureDate}
                onChange={(e) => setClosureDate(e.target.value)}
                className="field-input"
              />
              <input
                type="text"
                aria-label="Closure label"
                value={closureLabel}
                onChange={(e) => setClosureLabel(e.target.value)}
                placeholder="Reason (e.g. Private Event)"
                className="field-input"
              />
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.82rem', whiteSpace: 'nowrap' }}>
                <input
                  type="checkbox"
                  checked={closureFullDay}
                  onChange={(e) => setClosureFullDay(e.target.checked)}
                />
                Full day closed
              </label>
              <button
                type="button"
                className="btn-secondary" style={{ minHeight: 32, padding: '5px 12px', fontSize: '0.82rem' }}
                onClick={addSpecialClosure}
              >
                + Add Closure
              </button>
            </div>

            {!closureFullDay && (
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: '0.83rem' }}>
                <span>Custom hours:</span>
                <input
                  type="time"
                  value={closureOpenTime}
                  onChange={(e) => setClosureOpenTime(e.target.value)}
                  className="field-input"
                  style={{ width: 130 }}
                />
                <span>to</span>
                <input
                  type="time"
                  value={closureCloseTime}
                  onChange={(e) => setClosureCloseTime(e.target.value)}
                  className="field-input"
                  style={{ width: 130 }}
                />
              </div>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button
              id="qrm-save-settings-btn"
              type="submit"
              disabled={busy}
              className="btn-primary"
            >
              {busy ? 'Saving...' : 'Save Ordering Hours, Pause & URL'}
            </button>
          </div>
        </div>
      </form>

      {/* 2. QR Codes Directory & Creator */}
      <div style={{ marginTop: 22, display: 'grid', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.02rem', color: '#45121B' }}>
              Table, Campaign &amp; General QR Codes
            </h3>
            <p className="muted" style={{ margin: '2px 0 0', fontSize: '0.82rem' }}>
              Renaming updates display labels only — already-printed QR codes continue pointing to their fixed token link unless replaced or disabled.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(['all', 'table', 'campaign', 'general'] as const).map((k) => (
              <button
                key={k}
                type="button"
                className={kindFilter === k ? 'btn-primary' : 'btn-secondary'}
                style={{ minHeight: 32, padding: '5px 12px', fontSize: '0.82rem' }}
                onClick={() => setKindFilter(k)}
              >
                {k === 'all' ? 'All Codes' : k === 'table' ? 'Tables' : k === 'campaign' ? 'Campaigns' : 'General'}
              </button>
            ))}
          </div>
        </div>

        {/* Create New QR Code */}
        <form
          onSubmit={handleCreateQrCode}
          style={{
            border: '1px solid #E2D5C7',
            borderRadius: 12,
            padding: 14,
            background: '#FFFDF8',
            display: 'grid',
            gap: 10,
          }}
        >
          <strong style={{ fontSize: '0.9rem', color: '#45121B' }}>Create QR Code</strong>
          <div className="field-grid">
            <div className="field-group">
              <label htmlFor="qrm-new-kind" className="field-label">Type</label>
              <select
                id="qrm-new-kind"
                value={newKind}
                onChange={(e) => setNewKind(e.target.value as QrCodeKind)}
                className="field-select"
              >
                <option value="table">Table Card (/order/t/...)</option>
                <option value="campaign">Campaign Link (/order/c/...)</option>
                <option value="general">General Menu (/order)</option>
              </select>
            </div>
            <div className="field-group">
              <label htmlFor="qrm-new-name" className="field-label">Display Name</label>
              <input
                id="qrm-new-name"
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={
                  newKind === 'table'
                    ? 'e.g. Table 5 Window'
                    : newKind === 'campaign'
                      ? 'e.g. Instagram Monsoon Reel'
                      : 'e.g. Counter Standee'
                }
                className="field-input"
              />
            </div>
            <div className="field-group">
              <label htmlFor="qrm-new-slug" className="field-label">
                URL Token (optional — auto-created if empty)
              </label>
              <input
                id="qrm-new-slug"
                type="text"
                value={newCodeSlug}
                onChange={(e) => setNewCodeSlug(e.target.value)}
                placeholder={newKind === 'table' ? 'e.g. 5' : 'e.g. monsoon-reel'}
                className="field-input"
              />
            </div>

            {newKind === 'table' && (
              <div className="field-group">
                <label htmlFor="qrm-new-table-label" className="field-label">
                  Table Label (shown on POS &amp; guest screen)
                </label>
                <input
                  id="qrm-new-table-label"
                  type="text"
                  value={newTableLabel}
                  onChange={(e) => setNewTableLabel(e.target.value)}
                  placeholder="e.g. Table 5"
                  className="field-input"
                />
              </div>
            )}

            {newKind === 'campaign' && (
              <div className="field-group">
                <label htmlFor="qrm-new-camp" className="field-label">
                  Link to Growth Ad Campaign (optional)
                </label>
                <select
                  id="qrm-new-camp"
                  value={newCampaignId}
                  onChange={(e) => setNewCampaignId(e.target.value)}
                  className="field-select"
                >
                  <option value="">No ad campaign linked</option>
                  {growthCampaigns.map((camp) => (
                    <option key={camp.id} value={camp.id}>
                      {camp.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="field-group">
              <label htmlFor="qrm-new-notes" className="field-label">Notes (optional)</label>
              <input
                id="qrm-new-notes"
                type="text"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="Placement note"
                className="field-input"
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button id="qrm-create-btn" type="submit" disabled={busy} className="btn-primary" style={{ minHeight: 32, padding: '5px 12px', fontSize: '0.82rem' }}>
              + Create QR Code
            </button>
          </div>
        </form>

        {/* Active & Disabled List */}
        <div style={{ display: 'grid', gap: 10 }}>
          {activeOrDisabledCodes.map((c) => {
            const dest = destinationFor(c);
            const isEditing = editingId === c.id;
            const isReplacing = replacingId === c.id;
            return (
              <div
                key={c.id}
                data-qr-code={c.code}
                style={{
                  border: c.status === 'disabled' ? '1px solid #FCA5A5' : '1px solid #E2D5C7',
                  background: c.status === 'disabled' ? '#FFF5F5' : '#FFFFFF',
                  borderRadius: 12,
                  padding: 12,
                  display: 'grid',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '0.96rem', color: '#2F151A' }}>{c.name}</strong>
                      <span className="status-pill" style={{ background: '#F6ECE4', color: '#6E2634' }}>
                        {c.kind}
                      </span>
                      <span
                        className={`status-pill ${c.status === 'active' ? 'status-pill-ok' : 'status-pill-danger'}`}
                      >
                        {c.status}
                      </span>
                      {c.tableLabel && (
                        <span className="status-pill" style={{ background: '#EFF6FF', color: '#1D4ED8' }}>
                          {c.tableLabel}
                        </span>
                      )}
                      {c.linkedCampaignLabel && (
                        <span className="status-pill" style={{ background: '#F3E8FF', color: '#6B21A8' }}>
                          Ad: {c.linkedCampaignLabel}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: '#6E5A52', marginTop: 4 }}>
                      Token: <code>{c.code}</code> · URL:{' '}
                      <code style={{ wordBreak: 'break-all' }}>{dest}</code>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn-primary" style={{ minHeight: 32, padding: '5px 12px', fontSize: '0.82rem' }}
                      onClick={() => setPreviewRecord(c)}
                    >
                      Arch Card Preview / SVG
                    </button>
                    <button
                      type="button"
                      className="btn-secondary" style={{ minHeight: 32, padding: '5px 12px', fontSize: '0.82rem' }}
                      onClick={() => copyUrl(dest)}
                    >
                      Copy Link
                    </button>
                    <button
                      type="button"
                      className="btn-secondary" style={{ minHeight: 32, padding: '5px 12px', fontSize: '0.82rem' }}
                      onClick={() => (isEditing ? setEditingId(null) : startEditCode(c))}
                    >
                      {isEditing ? 'Cancel Edit' : 'Rename / Edit'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      className="btn-secondary" style={{ minHeight: 32, padding: '5px 12px', fontSize: '0.82rem' }}
                      onClick={() => toggleCodeStatus(c)}
                    >
                      {c.status === 'active' ? 'Disable' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      className="btn-secondary" style={{ minHeight: 32, padding: '5px 12px', fontSize: '0.82rem' }}
                      onClick={() => {
                        setReplacingId(isReplacing ? null : c.id);
                        setReplaceCustomCode('');
                        setEditingId(null);
                      }}
                    >
                      Replace
                    </button>
                  </div>
                </div>

                {isEditing && (
                  <div
                    style={{
                      borderTop: '1px dashed #E2D5C7',
                      paddingTop: 10,
                      display: 'grid',
                      gap: 10,
                    }}
                  >
                    <div className="field-grid">
                      <div className="field-group">
                        <label className="field-label">Display Name (keeps token &ldquo;{c.code}&rdquo;)</label>
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="field-input"
                        />
                      </div>
                      {c.kind === 'table' && (
                        <div className="field-group">
                          <label className="field-label">Table Label</label>
                          <input
                            type="text"
                            value={editTableLabel}
                            onChange={(e) => setEditTableLabel(e.target.value)}
                            className="field-input"
                          />
                        </div>
                      )}
                      {c.kind === 'campaign' && (
                        <div className="field-group">
                          <label className="field-label">Linked Growth Campaign</label>
                          <select
                            value={editCampaignId}
                            onChange={(e) => setEditCampaignId(e.target.value)}
                            className="field-select"
                          >
                            <option value="">None</option>
                            {growthCampaigns.map((camp) => (
                              <option key={camp.id} value={camp.id}>
                                {camp.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      <div className="field-group">
                        <label className="field-label">Notes</label>
                        <input
                          type="text"
                          value={editNotes}
                          onChange={(e) => setEditNotes(e.target.value)}
                          className="field-input"
                        />
                      </div>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                      <button
                        type="button"
                        disabled={busy}
                        className="btn-primary" style={{ minHeight: 32, padding: '5px 12px', fontSize: '0.82rem' }}
                        onClick={() => saveEditCode(c.id)}
                      >
                        Save Changes
                      </button>
                    </div>
                  </div>
                )}

                {isReplacing && (
                  <div
                    style={{
                      borderTop: '1px dashed #FCA5A5',
                      background: '#FFF1F2',
                      borderRadius: 8,
                      padding: 10,
                      display: 'grid',
                      gap: 8,
                    }}
                  >
                    <p style={{ margin: 0, fontSize: '0.83rem', color: '#9F1239', fontWeight: 600 }}>
                      Replacing invalidates the existing printed link ({c.code}) immediately and issues a brand-new token.
                    </p>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <input
                        type="text"
                        value={replaceCustomCode}
                        onChange={(e) => setReplaceCustomCode(e.target.value)}
                        placeholder={`Optional new code (auto: ${c.code}-2)`}
                        className="field-input"
                        style={{ maxWidth: 280 }}
                      />
                      <button
                        type="button"
                        disabled={busy}
                        className="btn-primary" style={{ minHeight: 32, padding: '5px 12px', fontSize: '0.82rem' }}
                        onClick={() => confirmReplaceCode(c)}
                      >
                        Confirm Replace &amp; Retire Old QR
                      </button>
                      <button
                        type="button"
                        className="btn-secondary" style={{ minHeight: 32, padding: '5px 12px', fontSize: '0.82rem' }}
                        onClick={() => setReplacingId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Retired / Replaced Audit Section */}
        {retiredCodes.length > 0 && (
          <div style={{ borderTop: '1px solid #EFE4D8', paddingTop: 10 }}>
            <button
              type="button"
              className="btn-secondary" style={{ minHeight: 32, padding: '5px 12px', fontSize: '0.82rem' }}
              onClick={() => setShowRetired((s) => !s)}
            >
              {showRetired ? 'Hide' : 'Show'} Retired / Replaced QR Codes ({retiredCodes.length})
            </button>
            {showRetired && (
              <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
                {retiredCodes.map((r) => (
                  <div
                    key={r.id}
                    style={{
                      padding: '8px 12px',
                      borderRadius: 8,
                      border: '1px solid #E5D6C7',
                      background: '#F9F6F2',
                      fontSize: '0.82rem',
                      color: '#6E5A52',
                      display: 'flex',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 8,
                    }}
                  >
                    <span>
                      <strong>{r.name}</strong> ({r.kind}) · Old token: <code>{r.code}</code> · Status:{' '}
                      <code>replaced</code>
                    </span>
                    <span>Blocked for new scans</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Arch Card Preview Modal */}
      {previewRecord && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Arch QR Card for ${previewRecord.name}`}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(20, 8, 12, 0.65)',
            zIndex: 80,
            display: 'grid',
            placeItems: 'center',
            padding: 16,
          }}
        >
          <div
            style={{
              background: '#FFFDF8',
              borderRadius: 18,
              maxWidth: 440,
              width: '100%',
              padding: 18,
              boxShadow: '0 24px 60px rgba(0,0,0,0.3)',
              display: 'grid',
              gap: 14,
              maxHeight: '92vh',
              overflowY: 'auto',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ color: '#45121B', fontSize: '1rem' }}>
                Fillings Arch QR Card Preview
              </strong>
              <button
                type="button"
                className="btn-secondary" style={{ minHeight: 32, padding: '5px 12px', fontSize: '0.82rem' }}
                onClick={() => setPreviewRecord(null)}
              >
                Close
              </button>
            </div>

            {/* Print Card Graphic */}
            <div
              style={{
                background: '#961F39',
                borderRadius: 20,
                padding: '16px 18px 20px',
                color: '#FFFAF0',
                display: 'grid',
                justifyItems: 'center',
                gap: 10,
                textAlign: 'center',
                border: '2px solid rgba(255,250,240,0.28)',
              }}
            >
              {!isPermanentReady && (
                <div
                  style={{
                    background: '#FDE68A',
                    color: '#78350F',
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    padding: '4px 12px',
                    borderRadius: 999,
                    letterSpacing: '0.04em',
                  }}
                >
                  TEST QR · NOT FOR PERMANENT PRINT
                </div>
              )}

              {/* Original Fillings Arch SVG artwork */}
              <img
                src="/design/qr/09-Arch.svg"
                alt="Fillings Cafe Arch Emblem"
                style={{ width: 170, height: 'auto', display: 'block' }}
              />

              {previewQrResult.svg ? (
                <div
                  style={{
                    background: '#FFFAF0',
                    padding: 10,
                    borderRadius: 14,
                    width: 200,
                    height: 200,
                    display: 'grid',
                    placeItems: 'center',
                  }}
                  dangerouslySetInnerHTML={{ __html: previewQrResult.svg }}
                />
              ) : (
                <div className="alert-banner danger">{previewQrResult.err}</div>
              )}

              <div>
                <div style={{ fontWeight: 800, fontSize: '1.05rem' }}>
                  {previewRecord.tableLabel &&
                  previewRecord.tableLabel.trim().toLowerCase() !==
                    previewRecord.name.trim().toLowerCase()
                    ? `${previewRecord.name} · ${previewRecord.tableLabel}`
                    : previewRecord.name}
                </div>
                <div style={{ fontSize: '0.8rem', color: '#FCE7D6', marginTop: 2 }}>
                  Scan to browse &amp; order at Fillings Cafe
                </div>
                <div
                  style={{
                    fontSize: '0.72rem',
                    fontFamily: 'monospace',
                    color: 'rgba(255,250,240,0.85)',
                    marginTop: 4,
                    wordBreak: 'break-all',
                  }}
                >
                  {previewUrl}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'space-between' }}>
              <button
                type="button"
                className="btn-primary" style={{ minHeight: 32, padding: '5px 12px', fontSize: '0.82rem' }}
                onClick={() => handleDownloadSvg(previewRecord)}
              >
                Download SVG
              </button>
              <button
                type="button"
                className="btn-secondary" style={{ minHeight: 32, padding: '5px 12px', fontSize: '0.82rem' }}
                onClick={handlePrintCard}
              >
                Print Card
              </button>
              <a
                href={previewUrl}
                target="_blank"
                rel="noreferrer"
                className="btn-secondary"
                style={{
                  minHeight: 32,
                  padding: '5px 12px',
                  fontSize: '0.82rem',
                  textDecoration: 'none',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                Open Page
              </a>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
