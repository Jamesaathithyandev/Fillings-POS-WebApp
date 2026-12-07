'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { KitchenTicket } from '@/components/CounterTickets';
import { formatInr } from '@/components/AppShell';
import './counter.css';
import { type KotDeltaResult } from '@/backend/modules/sales/qrIntegration';
import type { ReceiptSettings } from '@/backend/modules/receipt/types';
import type { QrPendingAlertView, SalesBillView } from '@/backend/modules/sales/types';

export interface QrAudioIndicatorState {
  unlocked: boolean;
  blocked: boolean;
  pendingCount: number;
  demoMode: boolean;
}

interface PrintedKotJob {
  bill: SalesBillView;
  settings: ReceiptSettings;
  label: string;
  updated: boolean;
  delta: KotDeltaResult;
}

export default function QrOrderAlertCenter({
  activePath,
  onAudioStateChange,
}: {
  activePath: string;
  onAudioStateChange?: (state: QrAudioIndicatorState) => void;
}) {
  const router = useRouter();
  const [alerts, setAlerts] = useState<QrPendingAlertView[]>([]);
  const [receiptSettings, setReceiptSettings] = useState<ReceiptSettings | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [kotJob, setKotJob] = useState<PrintedKotJob | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const alertDialogRef = useRef<HTMLDialogElement | null>(null);
  const kotDialogRef = useRef<HTMLDialogElement | null>(null);
  const alertsCountRef = useRef(0);
  const kotOpenRef = useRef(false);
  const audioUnlockedRef = useRef(false);

  alertsCountRef.current = alerts.length;
  kotOpenRef.current = Boolean(kotJob);
  audioUnlockedRef.current = audioUnlocked;

  useEffect(() => {
    onAudioStateChange?.({
      unlocked: audioUnlocked,
      blocked: soundBlocked,
      pendingCount: alerts.length,
      demoMode,
    });
  }, [audioUnlocked, soundBlocked, alerts.length, demoMode, onAudioStateChange]);

  function stopAlarm() {
    const audio = audioRef.current;
    if (!audio) return;
    try {
      audio.pause();
      audio.currentTime = 0;
    } catch {
      // Ignore media pause error
    }
  }

  async function playAlarmNow(): Promise<boolean> {
    const audio = audioRef.current;
    if (!audio) return false;
    try {
      audio.muted = false;
      audio.loop = true;
      await audio.play();
      setAudioUnlocked(true);
      setSoundBlocked(false);
      return true;
    } catch {
      setSoundBlocked(true);
      return false;
    }
  }

  async function unlockAudioSilently() {
    const audio = audioRef.current;
    if (!audio) return;
    if (alertsCountRef.current > 0 && !kotOpenRef.current) {
      await playAlarmNow();
      return;
    }
    if (audioUnlockedRef.current) return;
    try {
      audio.muted = true;
      audio.loop = false;
      await audio.play();
      audio.pause();
      audio.currentTime = 0;
      audio.muted = false;
      audio.loop = true;
      setAudioUnlocked(true);
      setSoundBlocked(false);
    } catch {
      audio.muted = false;
    }
  }

  async function fetchAlerts() {
    try {
      const res = await fetch('/api/sales/qr-alerts', { cache: 'no-store' });
      if (!res.ok) return;
      const body = (await res.json()) as {
        alerts?: QrPendingAlertView[];
        receiptSettings?: ReceiptSettings | null;
        demoMode?: boolean;
      };
      if (typeof body.demoMode === 'boolean') {
        setDemoMode(body.demoMode);
      }
      if (Array.isArray(body.alerts)) {
        setAlerts(body.alerts);
      }
      if (body.receiptSettings) {
        setReceiptSettings(body.receiptSettings);
      }
    } catch {
      // Ignore transient network poll failure
    }
  }

  // Background polling across every open POS screen + manual event hooks
  useEffect(() => {
    void fetchAlerts();
    const poll = () => {
      if (document.visibilityState === 'visible') {
        void fetchAlerts();
      }
    };
    const timer = window.setInterval(poll, 3000);
    const onUpdated = () => void fetchAlerts();
    const onUnlock = () => void unlockAudioSilently();
    const onGesture = () => {
      if (!audioUnlockedRef.current || (alertsCountRef.current > 0 && audioRef.current?.paused)) {
        void unlockAudioSilently();
      }
    };

    window.addEventListener('focus', poll);
    document.addEventListener('visibilitychange', poll);
    window.addEventListener('fillings:qr-orders-updated', onUpdated);
    window.addEventListener('fillings:unlock-qr-audio', onUnlock);
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', poll);
      document.removeEventListener('visibilitychange', poll);
      window.removeEventListener('fillings:qr-orders-updated', onUpdated);
      window.removeEventListener('fillings:unlock-qr-audio', onUnlock);
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
      stopAlarm();
    };
  }, []);

  // Keep Radar alarm looping repeatedly whenever unaccepted QR alerts exist (unless print modal is open)
  useEffect(() => {
    if (alerts.length === 0 || kotJob) {
      stopAlarm();
      return;
    }

    void playAlarmNow();
    const watchdog = window.setInterval(() => {
      const audio = audioRef.current;
      if (alertsCountRef.current > 0 && !kotOpenRef.current && audio && audio.paused) {
        void playAlarmNow();
      }
    }, 1800);

    return () => {
      window.clearInterval(watchdog);
    };
  }, [alerts.length, alerts[0]?.alertEventId, kotJob]);

  const currentAlert = alerts.length > 0 && !kotJob ? alerts[0] : null;

  useEffect(() => {
    const dlg = alertDialogRef.current;
    if (!dlg) return;
    if (currentAlert && !dlg.open) dlg.showModal();
    else if (!currentAlert && dlg.open) dlg.close();
  }, [currentAlert]);

  useEffect(() => {
    const dlg = kotDialogRef.current;
    if (!dlg) return;
    if (kotJob && !dlg.open) dlg.showModal();
    else if (!kotJob && dlg.open) dlg.close();
  }, [kotJob]);

  async function handleAcceptAlert(alert: QrPendingAlertView, andOpenCounter = false) {
    if (actionBusy) return;
    stopAlarm();
    setActionBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/sales/held/${encodeURIComponent(alert.heldOrderId)}/accept-alert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alertEventId: alert.alertEventId }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        await fetchAlerts();
        setActionError(body.error || 'Order changed while accepting — please review.');
        return;
      }
      setAlerts((prev) => prev.filter((a) => a.heldOrderId !== alert.heldOrderId));
      window.dispatchEvent(
        new CustomEvent('fillings:qr-orders-updated', { detail: { heldOrderId: alert.heldOrderId } }),
      );
      if (andOpenCounter) {
        if (activePath === '/sales' || activePath === '/orders') {
          window.dispatchEvent(
            new CustomEvent('fillings:open-held-order', { detail: { heldOrderId: alert.heldOrderId } }),
          );
        } else {
          router.push(`/sales?openOrder=${encodeURIComponent(alert.heldOrderId)}`);
        }
      }
    } catch {
      setActionError('Network error accepting order — please tap Accept again.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleAcceptAndPrintKot(alert: QrPendingAlertView) {
    if (actionBusy) return;
    stopAlarm();
    setActionBusy(true);
    setActionError(null);
    try {
      const kRes = await fetch(`/api/sales/held/${encodeURIComponent(alert.heldOrderId)}/kitchen`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          heldVersion: alert.heldVersion,
          printedLines: alert.currentKotLines,
        }),
      });
      const body = (await kRes.json().catch(() => ({}))) as { error?: string };
      if (!kRes.ok) {
        await fetchAlerts();
        setActionError(body.error || 'Order was updated just now — review the latest items and tap Print KOT.');
        return;
      }

      setAlerts((prev) => prev.filter((a) => a.heldOrderId !== alert.heldOrderId));
      window.dispatchEvent(
        new CustomEvent('fillings:qr-orders-updated', { detail: { heldOrderId: alert.heldOrderId } }),
      );

      if (receiptSettings) {
        setKotJob({
          bill: alert.billSnapshot,
          settings: receiptSettings,
          label: alert.ticketLabel,
          updated: alert.kotPrintCount > 0,
          delta: alert.kotDelta,
        });
        window.setTimeout(() => {
          window.print();
        }, 120);
      }
    } catch {
      setActionError('Could not connect to record KOT print. Tap Print KOT to retry.');
    } finally {
      setActionBusy(false);
    }
  }

  const alarmBannerColor = currentAlert?.alertKind === 'added' ? '#b45309' : 'var(--accent-deep)';

  return (
    <>
      <audio ref={audioRef} src="/audio/radar-alarm.mp3" loop preload="auto" playsInline />

      {/* Incoming QR Order Modal Popup */}
      <dialog
        ref={alertDialogRef}
        className="detail-dialog no-print"
        aria-labelledby="qr-alert-title"
        onCancel={(e) => {
          // Keep modal open until explicitly accepted so incoming orders aren't silently missed
          e.preventDefault();
        }}
        style={{ maxWidth: 520, border: '2.5px solid var(--accent)' }}
      >
        {currentAlert && (
          <>
            <div
              className="dialog-head"
              style={{
                background: alarmBannerColor,
                color: '#fff',
                borderBottom: 'none',
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span
                    style={{
                      background: 'rgba(255,255,255,0.22)',
                      color: '#fff',
                      padding: '2px 9px',
                      borderRadius: 999,
                      fontSize: '0.72rem',
                      fontWeight: 900,
                      letterSpacing: '0.04em',
                    }}
                  >
                    {currentAlert.alertKind === 'added' ? 'NEW ITEMS ADDED TO ACTIVE TAB' : 'NEW QR ORDER'}
                  </span>
                  {alerts.length > 1 && (
                    <span
                      style={{
                        background: '#fff',
                        color: 'var(--accent-deep)',
                        padding: '2px 8px',
                        borderRadius: 999,
                        fontSize: '0.72rem',
                        fontWeight: 900,
                      }}
                    >
                      1 of {alerts.length} waiting
                    </span>
                  )}
                </div>
                <h1 id="qr-alert-title" style={{ margin: 0, color: '#fff', fontSize: '1.15rem' }}>
                  {currentAlert.guestName} ·{' '}
                  {currentAlert.tableCode ? `Table ${currentAlert.tableCode}` : currentAlert.ticketLabel}
                </h1>
              </div>
              <div style={{ textAlign: 'right', fontSize: '0.8rem', opacity: 0.95 }}>
                <div>
                  <strong>{currentAlert.orderNumber}</strong>
                </div>
                <div>{currentAlert.orderType === 'takeaway' ? 'Takeaway' : 'Dine-in'}</div>
              </div>
            </div>

            <div className="dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {soundBlocked ? (
                <button
                  type="button"
                  onClick={() => void playAlarmNow()}
                  style={{
                    background: '#fef2f2',
                    border: '2px solid #dc2626',
                    color: '#991b1b',
                    borderRadius: 12,
                    padding: '10px 14px',
                    fontWeight: 800,
                    fontSize: '0.86rem',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  Tap here to enable continuous iPhone Radar alarm sound
                </button>
              ) : (
                <div
                  style={{
                    background: 'var(--accent-soft)',
                    border: '1px solid var(--border)',
                    borderRadius: 10,
                    padding: '7px 12px',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    color: 'var(--accent-deep)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <span>Radar alarm playing until accepted</span>
                  <span>
                    {new Date(currentAlert.alertCreatedAt).toLocaleTimeString('en-IN', {
                      timeZone: 'Asia/Kolkata',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                    IST
                  </span>
                </div>
              )}

              {actionError && (
                <div role="alert" className="alert-banner danger" style={{ margin: 0 }}>
                  {actionError}
                </div>
              )}

              <div
                style={{
                  border: '1.5px solid var(--border)',
                  borderRadius: 12,
                  padding: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  background: 'var(--surface)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: '0.9rem' }}>
                    {currentAlert.alertKind === 'added'
                      ? `${currentAlert.guestName} added these new items:`
                      : `${currentAlert.guestName} ordered:`}
                  </strong>
                  <span style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--accent-deep)' }}>
                    {currentAlert.batchTotalPaise > 0
                      ? `+${formatInr(currentAlert.batchTotalPaise)}`
                      : formatInr(currentAlert.estimatedTotalPaise)}
                  </span>
                </div>

                {currentAlert.batchItems.map((line, idx) => (
                  <div
                    key={`${line.itemName}-${idx}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 10,
                      paddingTop: idx === 0 ? 4 : 6,
                      borderTop: idx === 0 ? 'none' : '1px dashed var(--border)',
                      fontSize: '0.88rem',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <strong>
                        {line.quantity} × {line.itemName}
                        {line.sizeLabel ? ` (${line.sizeLabel})` : ''}
                      </strong>
                      {line.summaryText && (
                        <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>{line.summaryText}</div>
                      )}
                      {line.prepNote && (
                        <div style={{ fontSize: '0.76rem', color: 'var(--accent-deep)', fontWeight: 700 }}>
                          Note: {line.prepNote}
                        </div>
                      )}
                    </div>
                    {line.lineTotalPaise > 0 && (
                      <strong style={{ whiteSpace: 'nowrap' }}>{formatInr(line.lineTotalPaise)}</strong>
                    )}
                  </div>
                ))}
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: '0.84rem',
                  color: 'var(--ink-secondary)',
                  background: 'var(--surface-muted)',
                  padding: '8px 12px',
                  borderRadius: 10,
                }}
              >
                <span>
                  Active tab ({currentAlert.fullItemsCount} item{currentAlert.fullItemsCount === 1 ? '' : 's'} total · stays open until Pay &amp; Close)
                </span>
                <strong style={{ color: 'var(--ink)', fontSize: '0.96rem' }}>
                  {formatInr(currentAlert.estimatedTotalPaise)}
                </strong>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ flex: 1, minWidth: 160, minHeight: 44 }}
                  disabled={actionBusy}
                  onClick={() => void handleAcceptAndPrintKot(currentAlert)}
                >
                  {actionBusy ? 'Working…' : 'Print KOT & Accept'}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ minHeight: 44 }}
                  disabled={actionBusy}
                  onClick={() => void handleAcceptAlert(currentAlert, false)}
                >
                  Accept Only
                </button>
                <button
                  type="button"
                  className="link-btn"
                  style={{ minHeight: 44 }}
                  disabled={actionBusy}
                  onClick={() => void handleAcceptAlert(currentAlert, true)}
                >
                  Open in Counter
                </button>
              </div>
            </div>
          </>
        )}
      </dialog>

      {/* Thermal KOT Print Preview (works from any POS page) */}
      <dialog
        ref={kotDialogRef}
        className="detail-dialog receipt-dialog"
        aria-labelledby="global-kot-title"
        onClose={() => setKotJob(null)}
      >
        {kotJob && (
          <>
            <div className="dialog-head no-print">
              <h1 id="global-kot-title">Kitchen ticket · {kotJob.bill.billNumber}</h1>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {kotJob.delta.mode !== 'reprint' && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() =>
                      setKotJob((prev) =>
                        prev
                          ? {
                              ...prev,
                              delta: {
                                mode: 'reprint',
                                label: 'DELIBERATE REPRINT · FULL ORDER',
                                addedOrIncreasedLines: [],
                                cancelledOrReducedLines: [],
                              },
                            }
                          : null,
                      )
                    }
                  >
                    Full Order Reprint
                  </button>
                )}
                <button type="button" className="btn-primary" onClick={() => window.print()}>
                  Print ({kotJob.settings.paperWidth})
                </button>
                <button type="button" className="link-btn" onClick={() => setKotJob(null)}>
                  Close
                </button>
              </div>
            </div>
            <div className="dialog-body">
              <KitchenTicket
                bill={kotJob.bill}
                settings={kotJob.settings}
                sample={false}
                updated={kotJob.updated}
                label={kotJob.label}
                delta={kotJob.delta}
              />
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
