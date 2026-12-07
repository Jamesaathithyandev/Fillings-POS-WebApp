'use client';

import { useState } from 'react';
import { buildCashierCustomerSummary } from '@/backend/modules/qrCheckout/insights';
import type {
  EligibleDiscountEvaluation,
  KitchenStatus,
} from '@/backend/modules/sales/qrIntegration';
import type { HeldOrderView } from '@/backend/modules/sales/types';

function formatInr(paise: number): string {
  const r = paise / 100;
  return Number.isInteger(r) ? `₹${r}` : `₹${r.toFixed(2)}`;
}

interface Props {
  heldOrder: HeldOrderView;
  busy: boolean;
  onApplyDiscount: (ruleId: string | null, reason: string) => Promise<void>;
  onUpdateStatus: (status: KitchenStatus, cancelReason?: string) => Promise<void>;
}

export default function QrOrderInsightsCard({
  heldOrder,
  busy,
  onApplyDiscount,
  onUpdateStatus,
}: Props) {
  const [reasonInput, setReasonInput] = useState('Staff verified guest eligibility');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const summary = heldOrder.guestInsight
    ? buildCashierCustomerSummary(heldOrder.guestInsight)
    : null;
  const evals: EligibleDiscountEvaluation[] = heldOrder.eligibleDiscounts ?? [];
  const approved = heldOrder.approvedCustomerDiscount ?? null;

  return (
    <div
      aria-label="QR Order Insights & Staff Approval"
      style={{
        border: '1.5px solid var(--accent)',
        borderRadius: 'var(--radius-md)',
        padding: 10,
        background: '#fffaf5',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        fontSize: '0.78rem',
      }}
    >
      {/* Header + Kitchen Status */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <div>
          <strong style={{ color: 'var(--accent-deep)', fontSize: '0.82rem' }}>
            {heldOrder.orderNumber || heldOrder.ticketLabel} · Unpaid QR Order
          </strong>
          {heldOrder.lastGuestNote && (
            <div style={{ fontSize: '0.72rem', color: 'var(--accent)', fontWeight: 700 }}>
              {heldOrder.lastGuestNote}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {(['placed', 'preparing', 'ready'] as const).map((st) => (
            <button
              key={st}
              type="button"
              disabled={busy}
              className={heldOrder.kitchenStatus === st ? 'btn-primary' : 'btn-secondary'}
              style={{ minHeight: 26, padding: '2px 8px', fontSize: '0.7rem', textTransform: 'capitalize' }}
              onClick={() => void onUpdateStatus(st)}
            >
              {st}
            </button>
          ))}
          <button
            type="button"
            disabled={busy}
            className="btn-danger"
            style={{ minHeight: 26, padding: '2px 8px', fontSize: '0.7rem' }}
            onClick={() => setCancelOpen((v) => !v)}
          >
            Cancel
          </button>
        </div>
      </div>

      {cancelOpen && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', background: '#fff', padding: 6, borderRadius: 8, border: '1px solid var(--border)' }}>
          <input
            type="text"
            placeholder="Reason for cancelling (required)"
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            className="field-input"
            style={{ minHeight: 30, padding: '2px 8px', fontSize: '0.74rem', flex: 1 }}
          />
          <button
            type="button"
            className="btn-danger"
            disabled={busy || !cancelReason.trim()}
            style={{ minHeight: 30, padding: '2px 10px', fontSize: '0.72rem' }}
            onClick={() => {
              void onUpdateStatus('cancelled', cancelReason.trim());
              setCancelOpen(false);
            }}
          >
            Confirm Cancel
          </button>
        </div>
      )}

      {/* Stage 4 Customer Insights Summary */}
      {summary && (
        <div
          style={{
            background: '#fff',
            border: '1px dashed var(--border)',
            borderRadius: 8,
            padding: '6px 9px',
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
        >
          <strong style={{ fontSize: '0.76rem' }}>{summary.orderContextLine} · Unpaid</strong>
          {summary.customerLines.map((line) => (
            <span key={line} style={{ fontSize: '0.74rem', color: 'var(--ink)' }}>
              {line}
            </span>
          ))}
        </div>
      )}

      {/* Staff-Approved Eligible Discounts */}
      {(evals.length > 0 || approved) && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: '0.76rem', color: 'var(--ink)' }}>
              Eligible Customer Discounts (Staff Approval)
            </strong>
            {approved && (
              <button
                type="button"
                className="link-btn"
                disabled={busy}
                style={{ minHeight: 22, padding: '1px 6px', fontSize: '0.7rem' }}
                onClick={() => void onApplyDiscount(null, 'Staff removed discount')}
              >
                Remove Applied
              </button>
            )}
          </div>

          {approved && (
            <div style={{ background: '#dcfce7', color: '#166534', padding: '5px 8px', borderRadius: 8, fontSize: '0.74rem' }}>
              Applied: <strong>{approved.ruleName}</strong> (−{formatInr(approved.discountPaise)}) ·
              Approved by {approved.approvedBy} ({approved.approvedReason})
            </div>
          )}

          {evals.length > 0 && (
            <>
              <input
                type="text"
                aria-label="Approval reason"
                placeholder="Approval reason / verification note"
                value={reasonInput}
                onChange={(e) => setReasonInput(e.target.value)}
                className="field-input"
                style={{ minHeight: 28, padding: '2px 8px', fontSize: '0.72rem' }}
              />
              {evals.map((ev) => {
                const isApplied = approved?.ruleId === ev.rule.id;
                return (
                  <div
                    key={ev.rule.id}
                    style={{
                      background: '#fff',
                      border: ev.isBestSaving ? '1.5px solid var(--ok)' : '1px solid var(--border)',
                      borderRadius: 8,
                      padding: '6px 8px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                        <strong style={{ fontSize: '0.75rem' }}>{ev.rule.name}</strong>
                        {ev.isBestSaving && (
                          <span style={{ background: '#dcfce7', color: '#166534', fontSize: '0.66rem', fontWeight: 800, padding: '1px 6px', borderRadius: 999 }}>
                            Best Saving
                          </span>
                        )}
                        <span style={{ background: '#fef3c7', color: '#92400e', fontSize: '0.66rem', fontWeight: 700, padding: '1px 6px', borderRadius: 999 }}>
                          {ev.selfReported ? 'Self-reported' : 'Tracked campaign'}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.71rem', color: 'var(--muted)' }}>
                        {ev.eligible
                          ? `Save ${formatInr(ev.savingPaise)} · Final ${formatInr(ev.finalTotalBeforeLoyaltyPaise)}`
                          : ev.reason}
                        {ev.identityVerificationNote && ` · ${ev.identityVerificationNote}`}
                      </div>
                    </div>
                    {ev.eligible && (
                      <button
                        type="button"
                        disabled={busy || isApplied}
                        className={isApplied ? 'btn-secondary' : 'btn-primary'}
                        style={{ minHeight: 28, padding: '2px 9px', fontSize: '0.72rem', flexShrink: 0 }}
                        onClick={() => void onApplyDiscount(ev.rule.id, reasonInput)}
                      >
                        {isApplied ? 'Applied' : 'Apply'}
                      </button>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
}
