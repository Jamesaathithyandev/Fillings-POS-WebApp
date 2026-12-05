'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { APP_NAV } from '@/lib/nav';
import type { CustomerProfile } from '@/backend/modules/customers/types';
import type { MenuItemView } from '@/backend/modules/menu/types';
import type {
  PaymentTender,
  SalesBillView,
  SalesWorkspacePayload,
  WalkInDayStatus,
} from '@/backend/modules/sales/types';

function formatInr(paise: number): string {
  const rupees = paise / 100;
  return Number.isInteger(rupees)
    ? `₹${rupees.toLocaleString('en-IN')}`
    : `₹${rupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

interface CartLine {
  key: string;
  itemId: string;
  itemName: string;
  sizeId: string | null;
  sizeLabel: string | null;
  addonIds: string[];
  addonLabels: string[];
  quantity: number;
  unitPricePaise: number;
}

const NAV_MODULES = APP_NAV.map((item) => ({
  ...item,
  active: item.href === '/sales',
}));

export default function SalesClient({ initialData }: { initialData: SalesWorkspacePayload }) {
  const router = useRouter();
  const [data, setData] = useState<SalesWorkspacePayload>(initialData);
  const [businessDate, setBusinessDate] = useState(initialData.businessDate);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const [cart, setCart] = useState<CartLine[]>([]);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => crypto.randomUUID());
  const [tender, setTender] = useState<PaymentTender>('cash');
  const [cashReceivedRupees, setCashReceivedRupees] = useState('');
  const [upiConfirmed, setUpiConfirmed] = useState(false);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [staleChanges, setStaleChanges] = useState<string[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Optional walk-in customer link
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerProfile | null>(null);
  const [custQuery, setCustQuery] = useState('');
  const [custMatches, setCustMatches] = useState<CustomerProfile[]>([]);
  const [quickName, setQuickName] = useState('');
  const [duplicateCustomer, setDuplicateCustomer] = useState<CustomerProfile | null>(null);
  const [redeemPointsInput, setRedeemPointsInput] = useState('');

  // Size / Add-on picker modal
  const [pickingItem, setPickingItem] = useState<MenuItemView | null>(null);
  const [pickedSizeId, setPickedSizeId] = useState<string | null>(null);
  const [pickedAddonIds, setPickedAddonIds] = useState<string[]>([]);

  // Receipt modal
  const [receiptBill, setReceiptBill] = useState<SalesBillView | null>(null);
  const receiptDialogRef = useRef<HTMLDialogElement | null>(null);

  // Refund modal
  const [refundTarget, setRefundTarget] = useState<SalesBillView | null>(null);
  const [refundTender, setRefundTender] = useState<PaymentTender>('cash');
  const [refundReason, setRefundReason] = useState('');
  const [refundUpiConfirmed, setRefundUpiConfirmed] = useState(false);
  const refundDialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dlg = receiptDialogRef.current;
    if (!dlg) return;
    if (receiptBill && !dlg.open) dlg.showModal();
    else if (!receiptBill && dlg.open) dlg.close();
  }, [receiptBill]);

  useEffect(() => {
    const dlg = refundDialogRef.current;
    if (!dlg) return;
    if (refundTarget && !dlg.open) dlg.showModal();
    else if (!refundTarget && dlg.open) dlg.close();
  }, [refundTarget]);

  async function refreshWorkspace(targetDate = businessDate) {
    const res = await fetch(`/api/sales?date=${encodeURIComponent(targetDate)}`, { cache: 'no-store' });
    if (res.status === 401) {
      router.replace('/login');
      return;
    }
    if (res.ok) {
      const json = (await res.json()) as SalesWorkspacePayload;
      setData(json);
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace('/login');
    router.refresh();
  }

  function resetIdempotencyKey() {
    setIdempotencyKey(crypto.randomUUID());
  }

  async function handleCustomerSearch(q: string) {
    setCustQuery(q);
    setDuplicateCustomer(null);
    if (!data.customersAvailable || q.trim().length < 2) {
      setCustMatches([]);
      return;
    }
    const res = await fetch(`/api/customers/lookup?q=${encodeURIComponent(q.trim())}`, {
      cache: 'no-store',
    });
    if (res.ok) {
      const json = (await res.json()) as { customers: CustomerProfile[] };
      setCustMatches(json.customers);
    }
  }

  async function handleQuickAddCustomer() {
    if (!quickName.trim() || !custQuery.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    setDuplicateCustomer(null);
    try {
      const res = await fetch('/api/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: quickName.trim(), phone: custQuery.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        customer?: CustomerProfile;
        error?: string;
        code?: string;
        existingCustomer?: CustomerProfile;
      };
      if (res.status === 409 && body.code === 'DUPLICATE_PHONE' && body.existingCustomer) {
        setDuplicateCustomer(body.existingCustomer);
        return;
      }
      if (!res.ok || !body.customer) {
        throw new Error(body.error || 'Could not create customer.');
      }
      setSelectedCustomer(body.customer);
      setCustQuery('');
      setQuickName('');
      setCustMatches([]);
      resetIdempotencyKey();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not add customer.');
    } finally {
      setBusy(false);
    }
  }

  function addLineToCart(item: MenuItemView, sizeId: string | null, addonIds: string[]) {
    const size = sizeId ? item.sizes.find((s) => s.id === sizeId && !s.isArchived) : null;
    const basePaise = size ? size.effectiveWalkInPaise : item.walkInPricePaise;
    const chosenAddons = data.addons.filter((a) => addonIds.includes(a.id) && a.isAvailable);
    const addonsPaise = chosenAddons.reduce((sum, a) => sum + a.pricePaise, 0);
    const unitPricePaise = basePaise + addonsPaise;

    const sortedAddons = [...chosenAddons.map((a) => a.id)].sort();
    const lineKey = `${item.id}::${size?.id ?? 'base'}::${sortedAddons.join(',')}`;

    setCart((prev) => {
      const existing = prev.find((l) => l.key === lineKey);
      if (existing) {
        return prev.map((l) => (l.key === lineKey ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [
        ...prev,
        {
          key: lineKey,
          itemId: item.id,
          itemName: item.name,
          sizeId: size?.id ?? null,
          sizeLabel: size?.label ?? null,
          addonIds: sortedAddons,
          addonLabels: chosenAddons.map((a) => a.name),
          quantity: 1,
          unitPricePaise,
        },
      ];
    });
    setStaleChanges([]);
    setErrorMsg(null);
    resetIdempotencyKey();
  }

  function handleMenuCardClick(item: MenuItemView) {
    if (!item.isEffectivelyAvailable) return;
    const activeSizes = item.sizes.filter((s) => !s.isArchived);
    const availableAddons = data.addons.filter(
      (a) => item.addonIds.includes(a.id) && a.isAvailable && !a.isArchived,
    );
    if (activeSizes.length === 0 && availableAddons.length === 0) {
      addLineToCart(item, null, []);
      return;
    }
    setPickingItem(item);
    setPickedSizeId(activeSizes[0]?.id ?? null);
    setPickedAddonIds([]);
  }

  function updateCartQty(lineKey: string, delta: number) {
    setCart((prev) =>
      prev
        .map((l) => (l.key === lineKey ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0),
    );
    setStaleChanges([]);
    resetIdempotencyKey();
  }

  const cartTotalPaise = cart.reduce((sum, l) => sum + l.unitPricePaise * l.quantity, 0);
  const redeemPoints =
    selectedCustomer && data.loyaltySettings.isEnabled && redeemPointsInput.trim() !== ''
      ? Math.max(0, Math.floor(Number(redeemPointsInput) || 0))
      : 0;
  const loyaltyDiscountPaise =
    redeemPoints >= data.loyaltySettings.minRedeemPoints &&
    redeemPoints <= (selectedCustomer?.loyaltyBalance ?? 0)
      ? Math.min(redeemPoints * data.loyaltySettings.redeemPaisePerPoint, cartTotalPaise)
      : 0;
  const payableTotalPaise = Math.max(0, cartTotalPaise - loyaltyDiscountPaise);
  const cashReceivedPaise =
    cashReceivedRupees.trim() === ''
      ? payableTotalPaise
      : Math.round(Number(cashReceivedRupees) * 100);
  const changePaise =
    tender === 'cash' && !Number.isNaN(cashReceivedPaise)
      ? Math.max(0, cashReceivedPaise - payableTotalPaise)
      : 0;

  async function handlePay() {
    if (cart.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    setStaleChanges([]);
    setStatusMsg(null);

    try {
      const res = await fetch('/api/sales/bills', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey,
          businessDate,
          customerId: selectedCustomer?.id ?? null,
          paymentTender: tender,
          cashReceivedPaise: tender === 'cash' ? cashReceivedPaise : null,
          upiConfirmed: tender === 'upi' ? upiConfirmed : false,
          expectedTotalPaise: payableTotalPaise,
          loyaltyPointsToRedeem: redeemPoints,
          items: cart.map((l) => ({
            itemId: l.itemId,
            sizeId: l.sizeId,
            addonIds: l.addonIds,
            quantity: l.quantity,
            expectedUnitPricePaise: l.unitPricePaise,
          })),
        }),
      });

      if (res.status === 401) {
        router.replace('/login');
        return;
      }

      const body = (await res.json().catch(() => ({}))) as {
        bill?: SalesBillView;
        idempotentReplay?: boolean;
        error?: string;
        code?: string;
        changes?: string[];
      };

      if (!res.ok) {
        if (body.code === 'CART_STALE' && Array.isArray(body.changes)) {
          setStaleChanges(body.changes);
          await refreshWorkspace();
        }
        setErrorMsg(body.error || 'Could not complete checkout.');
        return;
      }

      if (body.bill) {
        setCart([]);
        setSelectedCustomer(null);
        setRedeemPointsInput('');
        setCustQuery('');
        setCustMatches([]);
        setCashReceivedRupees('');
        setUpiConfirmed(false);
        resetIdempotencyKey();
        setStatusMsg(
          body.idempotentReplay
            ? `Returned existing bill ${body.bill.billNumber} (duplicate prevented).`
            : `Saved bill ${body.bill.billNumber}.`,
        );
        setReceiptBill(body.bill);
        await refreshWorkspace();
      }
    } catch {
      // Keep the same idempotencyKey so retrying after connection error does not double-charge
      setErrorMsg('Connection error while saving bill. Click Pay again to safely retry with the same checkout key.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDayStatus(nextStatus: WalkInDayStatus) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/sales/day-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ businessDate, status: nextStatus }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not update day status.');
      setStatusMsg(`Day status updated to ${nextStatus.replace('_', ' ')}.`);
      await refreshWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Day status update failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmRefund() {
    if (!refundTarget) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/sales/bills/${refundTarget.id}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: refundReason,
          refundTender,
          upiConfirmed: refundTender === 'upi' ? refundUpiConfirmed : false,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; bill?: SalesBillView };
      if (!res.ok) throw new Error(body.error || 'Refund failed.');
      setStatusMsg(`Full refund recorded for ${refundTarget.billNumber}.`);
      setRefundTarget(null);
      setRefundReason('');
      setRefundUpiConfirmed(false);
      await refreshWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Refund failed.');
    } finally {
      setBusy(false);
    }
  }

  const filteredMenu = data.menuItems.filter((item) => {
    if (categoryFilter !== 'all' && item.categoryId !== categoryFilter) return false;
    if (search.trim() !== '') {
      return item.name.toLowerCase().includes(search.trim().toLowerCase());
    }
    return true;
  });

  return (
    <div className="app-shell">
      <aside className="left-rail" aria-label="Workspace navigation">
        <div className="brand-mark">
          <div className="brand-dot" aria-hidden="true">F</div>
          <div>
            <div className="brand-title">Fillings Cafe</div>
            <div className="brand-sub">Owner POS · INR</div>
          </div>
        </div>
        <ul className="nav-list">
          {NAV_MODULES.map((item) => (
            <li key={item.name} className={`nav-item${item.active ? ' active' : ''}`}>
              {item.href ? (
                <Link href={item.href} style={{ color: 'inherit', textDecoration: 'none', flex: 1 }}>
                  {item.name}
                </Link>
              ) : (
                <span>{item.name}</span>
              )}
              {!item.active && <span className="nav-tag">{item.state}</span>}
            </li>
          ))}
        </ul>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="topbar-title">
            <h1>Counter Billing</h1>
            <p>
              Business date: <strong>{businessDate}</strong> · Walk-in status:{' '}
              <strong>{data.dayStatus.replace('_', ' ')}</strong>
            </p>
          </div>

          <div className="topbar-controls">
            <div className="control-group">
              <label htmlFor="sales-date">Date</label>
              <input
                id="sales-date"
                type="date"
                value={businessDate}
                onChange={(e) => {
                  setBusinessDate(e.target.value);
                  refreshWorkspace(e.target.value);
                }}
              />
            </div>

            <div className="control-group">
              <label htmlFor="sales-search">Search</label>
              <input
                id="sales-search"
                type="search"
                placeholder="Find item…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <button type="button" className="link-btn" disabled={busy} onClick={() => handleDayStatus('open')}>
              Open Day
            </button>
            <button type="button" className="link-btn" disabled={busy} onClick={() => handleDayStatus('closed')}>
              Close Day
            </button>
            <button
              type="button"
              className="link-btn"
              disabled={busy}
              onClick={() => handleDayStatus('confirmed_zero')}
            >
              Confirmed ₹0
            </button>

            <button type="button" className="link-btn" onClick={handleLogout}>
              Sign out
            </button>
          </div>
        </header>

        <main className="workspace-grid">
          <div className="primary-stack">
            {data.note && <div className="empty-box">{data.note}</div>}
            {errorMsg && (
              <div
                role="alert"
                style={{
                  background: 'var(--danger-bg)',
                  color: 'var(--danger)',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  fontSize: '0.84rem',
                }}
              >
                <div>{errorMsg}</div>
                {staleChanges.length > 0 && (
                  <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
                    {staleChanges.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {statusMsg && (
              <div
                role="status"
                style={{
                  background: 'var(--ok-bg)',
                  color: 'var(--ok)',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  fontSize: '0.84rem',
                }}
              >
                {statusMsg}
              </div>
            )}

            {/* Category tabs */}
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="link-btn"
                style={
                  categoryFilter === 'all'
                    ? { background: 'var(--accent-soft)', color: 'var(--accent-deep)', borderColor: 'var(--accent)' }
                    : undefined
                }
                onClick={() => setCategoryFilter('all')}
              >
                All Items
              </button>
              {data.categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  className="link-btn"
                  style={
                    categoryFilter === cat.id
                      ? { background: 'var(--accent-soft)', color: 'var(--accent-deep)', borderColor: 'var(--accent)' }
                      : undefined
                  }
                  onClick={() => setCategoryFilter(cat.id)}
                >
                  {cat.name}
                </button>
              ))}
            </div>

            {/* Menu Grid */}
            {filteredMenu.length === 0 ? (
              <div className="empty-box">No active menu items match this filter.</div>
            ) : (
              <section
                aria-label="Counter menu"
                style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '12px' }}
              >
                {filteredMenu.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!item.isEffectivelyAvailable || !data.migrationApplied}
                    onClick={() => handleMenuCardClick(item)}
                    className="panel"
                    style={{
                      padding: 0,
                      overflow: 'hidden',
                      textAlign: 'left',
                      cursor: item.isEffectivelyAvailable ? 'pointer' : 'not-allowed',
                      opacity: item.isEffectivelyAvailable ? 1 : 0.6,
                    }}
                  >
                    <div
                      style={{
                        height: '92px',
                        background: 'var(--surface-muted)',
                        borderBottom: '1px solid var(--border)',
                        display: 'grid',
                        placeItems: 'center',
                        overflow: 'hidden',
                      }}
                    >
                      {item.photoStorageId ? (
                        <img
                          src={`/api/menu/photos/${item.photoStorageId}`}
                          alt={item.name}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      ) : (
                        <span style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>{item.categoryName}</span>
                      )}
                    </div>
                    <div style={{ padding: '10px 12px' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{item.name}</div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                        <span style={{ fontWeight: 700, color: 'var(--accent-deep)', fontSize: '0.88rem' }}>
                          {formatInr(item.walkInPricePaise)}
                        </span>
                        <span className={`status-pill ${item.isEffectivelyAvailable ? 'pill-ok' : 'pill-danger'}`}>
                          {item.isEffectivelyAvailable ? 'Add' : 'Sold Out'}
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
              </section>
            )}

            {/* Today's Saved Bills */}
            <section className="panel" aria-label="Saved bills for selected date">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Bills on {businessDate}</h2>
                  <p className="panel-sub">Reprint saved receipts or issue a confirmed full refund</p>
                </div>
              </div>

              {data.bills.length === 0 ? (
                <div className="empty-box">No walk-in bills recorded on this date yet.</div>
              ) : (
                <div className="table-wrapper" tabIndex={0} role="region" aria-label="Saved bills">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Bill #</th>
                        <th>Tender</th>
                        <th>Status</th>
                        <th className="num">Total</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.bills.map((bill) => (
                        <tr key={bill.id}>
                          <td>{bill.billNumber}</td>
                          <td style={{ textTransform: 'uppercase' }}>{bill.paymentTender}</td>
                          <td>
                            <span
                              className={`status-pill ${bill.status === 'paid' ? 'pill-ok' : 'pill-warn'}`}
                            >
                              {bill.status === 'paid' ? 'Paid' : 'Refunded'}
                            </span>
                          </td>
                          <td className="num">{formatInr(bill.totalPaise)}</td>
                          <td style={{ display: 'flex', gap: '6px' }}>
                            <button type="button" className="link-btn" onClick={() => setReceiptBill(bill)}>
                              Reprint
                            </button>
                            {bill.status === 'paid' && (
                              <button
                                type="button"
                                className="link-btn"
                                onClick={() => {
                                  setRefundTarget(bill);
                                  setRefundTender(bill.paymentTender);
                                  setRefundReason('');
                                  setRefundUpiConfirmed(false);
                                }}
                              >
                                Refund
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          {/* Right Checkout Cart */}
          <aside className="context-rail" aria-label="Current bill checkout">
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Current Bill</h2>
                  <p className="panel-sub">
                    Guest Checkout (default) ·{' '}
                    {data.customersAvailable ? 'Customer lookup ready' : 'Customer lookup queued'}
                  </p>
                </div>
                {cart.length > 0 && (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      setCart([]);
                      setStaleChanges([]);
                      resetIdempotencyKey();
                    }}
                  >
                    Clear
                  </button>
                )}
              </div>

              {cart.length === 0 ? (
                <div className="empty-box">Tap any in-stock menu item to add it to the bill.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {cart.map((line) => (
                    <div
                      key={line.key}
                      style={{
                        borderBottom: '1px solid var(--border)',
                        paddingBottom: '8px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: '8px',
                      }}
                    >
                      <div style={{ fontSize: '0.84rem' }}>
                        <strong>{line.itemName}</strong>
                        {line.sizeLabel && <div style={{ color: 'var(--ink-muted)', fontSize: '0.76rem' }}>Size: {line.sizeLabel}</div>}
                        {line.addonLabels.length > 0 && (
                          <div style={{ color: 'var(--ink-muted)', fontSize: '0.76rem' }}>
                            + {line.addonLabels.join(', ')}
                          </div>
                        )}
                        <div style={{ fontSize: '0.78rem', marginTop: 2 }}>
                          {formatInr(line.unitPricePaise)} × {line.quantity} ={' '}
                          <strong>{formatInr(line.unitPricePaise * line.quantity)}</strong>
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <button type="button" className="link-btn" onClick={() => updateCartQty(line.key, -1)}>
                          −
                        </button>
                        <span style={{ minWidth: 20, textAlign: 'center', fontSize: '0.84rem' }}>{line.quantity}</span>
                        <button type="button" className="link-btn" onClick={() => updateCartQty(line.key, 1)}>
                          +
                        </button>
                      </div>
                    </div>
                  ))}

                  {loyaltyDiscountPaise > 0 && (
                    <div className="metric-row" style={{ fontSize: '0.86rem', color: 'var(--ok)' }}>
                      <span>Loyalty Discount ({redeemPoints} pts)</span>
                      <strong>−{formatInr(loyaltyDiscountPaise)}</strong>
                    </div>
                  )}

                  <div className="metric-row" style={{ fontSize: '1rem' }}>
                    <strong>Payable Total</strong>
                    <strong>{formatInr(payableTotalPaise)}</strong>
                  </div>

                  {data.customersAvailable && (
                    <div style={{ borderTop: '1px solid var(--border)', paddingTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <div style={{ fontSize: '0.78rem', fontWeight: 600 }}>Walk-in Customer (optional)</div>
                      {selectedCustomer ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--accent-soft)', padding: '6px 10px', borderRadius: '8px', fontSize: '0.82rem' }}>
                            <span>
                              <strong>{selectedCustomer.name}</strong> ({selectedCustomer.phoneDisplay}) ·{' '}
                              <strong>{selectedCustomer.loyaltyBalance ?? 0} pts</strong>
                            </span>
                            <button
                              type="button"
                              className="link-btn"
                              onClick={() => {
                                setSelectedCustomer(null);
                                setRedeemPointsInput('');
                                resetIdempotencyKey();
                              }}
                            >
                              Guest
                            </button>
                          </div>
                          {data.loyaltySettings.isEnabled && (selectedCustomer.loyaltyBalance ?? 0) >= data.loyaltySettings.minRedeemPoints && (
                            <div style={{ display: 'flex', gap: '6px', alignItems: 'center', fontSize: '0.78rem' }}>
                              <label htmlFor="redeem-pts">Redeem pts:</label>
                              <input
                                id="redeem-pts"
                                type="number"
                                min="0"
                                max={selectedCustomer.loyaltyBalance ?? 0}
                                placeholder={`Min ${data.loyaltySettings.minRedeemPoints}`}
                                value={redeemPointsInput}
                                onChange={(e) => {
                                  setRedeemPointsInput(e.target.value);
                                  resetIdempotencyKey();
                                }}
                                style={{ width: 90, padding: '4px 6px', borderRadius: '6px', border: '1px solid var(--border)' }}
                              />
                              {loyaltyDiscountPaise > 0 && (
                                <span style={{ color: 'var(--ok)', fontWeight: 600 }}>
                                  −{formatInr(loyaltyDiscountPaise)}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      ) : (
                        <>
                          <input
                            type="search"
                            placeholder="Phone or name…"
                            value={custQuery}
                            onChange={(e) => handleCustomerSearch(e.target.value)}
                            style={{ padding: '7px 9px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.82rem' }}
                          />
                          {custMatches.length > 0 && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                              {custMatches.map((m) => (
                                <button
                                  key={m.id}
                                  type="button"
                                  className="link-btn"
                                  style={{ textAlign: 'left' }}
                                  onClick={() => {
                                    setSelectedCustomer(m);
                                    setCustMatches([]);
                                    setCustQuery('');
                                    resetIdempotencyKey();
                                  }}
                                >
                                  Link {m.name} ({m.phoneDisplay})
                                </button>
                              ))}
                            </div>
                          )}
                          {custQuery.replace(/\D/g, '').length >= 10 && custMatches.length === 0 && (
                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                              <input
                                type="text"
                                placeholder="New customer name"
                                value={quickName}
                                onChange={(e) => setQuickName(e.target.value)}
                                style={{ flex: 1, minWidth: 120, padding: '6px 8px', borderRadius: '8px', border: '1px solid var(--border)', fontSize: '0.8rem' }}
                              />
                              <button
                                type="button"
                                className="link-btn"
                                disabled={busy || !quickName.trim()}
                                onClick={handleQuickAddCustomer}
                              >
                                Add &amp; Link
                              </button>
                            </div>
                          )}
                          {duplicateCustomer && (
                            <div style={{ fontSize: '0.78rem', background: 'var(--warn-bg)', color: 'var(--warn)', padding: '6px 8px', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                              <span>Existing: <strong>{duplicateCustomer.name}</strong></span>
                              <button
                                type="button"
                                className="link-btn"
                                onClick={() => {
                                  setSelectedCustomer(duplicateCustomer);
                                  setDuplicateCustomer(null);
                                  setCustQuery('');
                                  setQuickName('');
                                  resetIdempotencyKey();
                                }}
                              >
                                Link Existing
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {/* Payment Tender */}
                  <div className="mode-toggle" role="group" aria-label="Payment tender" style={{ width: '100%' }}>
                    <button
                      type="button"
                      className={`mode-btn${tender === 'cash' ? ' active' : ''}`}
                      style={{ flex: 1 }}
                      onClick={() => setTender('cash')}
                    >
                      Cash
                    </button>
                    <button
                      type="button"
                      className={`mode-btn${tender === 'upi' ? ' active' : ''}`}
                      style={{ flex: 1 }}
                      onClick={() => setTender('upi')}
                    >
                      UPI
                    </button>
                  </div>

                  {tender === 'cash' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <label htmlFor="cash-received" style={{ fontSize: '0.78rem', fontWeight: 600 }}>
                        Cash Received (₹ · blank = exact)
                      </label>
                      <input
                        id="cash-received"
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder={String(payableTotalPaise / 100)}
                        value={cashReceivedRupees}
                        onChange={(e) => setCashReceivedRupees(e.target.value)}
                        style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                      />
                      <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                        Change due: <strong>{formatInr(changePaise)}</strong>
                      </div>
                    </div>
                  ) : (
                    <label style={{ fontSize: '0.82rem', display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <input
                        type="checkbox"
                        checked={upiConfirmed}
                        onChange={(e) => setUpiConfirmed(e.target.checked)}
                      />
                      I confirm UPI payment of {formatInr(payableTotalPaise)} was received
                    </label>
                  )}

                  <button
                    type="button"
                    disabled={busy || !data.migrationApplied || (tender === 'upi' && !upiConfirmed)}
                    onClick={handlePay}
                    style={{
                      border: 0,
                      background: 'var(--accent)',
                      color: '#fff',
                      borderRadius: '10px',
                      padding: '11px 14px',
                      fontWeight: 700,
                      cursor: busy ? 'wait' : 'pointer',
                    }}
                  >
                    {busy ? 'Saving bill…' : `Pay ${formatInr(payableTotalPaise)} & Print`}
                  </button>
                </div>
              )}
            </section>
          </aside>
        </main>
      </div>

      {/* Size & Add-on Picker Modal */}
      {pickingItem && (
        <dialog open className="detail-dialog" aria-labelledby="pick-title">
          <div className="dialog-head">
            <h1 id="pick-title">{pickingItem.name}</h1>
            <button type="button" className="link-btn" onClick={() => setPickingItem(null)}>
              Cancel
            </button>
          </div>
          <div className="dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {pickingItem.sizes.filter((s) => !s.isArchived).length > 0 && (
              <div>
                <strong style={{ fontSize: '0.84rem' }}>Select Size</strong>
                <div style={{ display: 'flex', gap: '8px', marginTop: '6px', flexWrap: 'wrap' }}>
                  {pickingItem.sizes
                    .filter((s) => !s.isArchived)
                    .map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        className="link-btn"
                        style={
                          pickedSizeId === s.id
                            ? { background: 'var(--accent-soft)', borderColor: 'var(--accent)', color: 'var(--accent-deep)' }
                            : undefined
                        }
                        onClick={() => setPickedSizeId(s.id)}
                      >
                        {s.label} ({formatInr(s.effectiveWalkInPaise)})
                      </button>
                    ))}
                </div>
              </div>
            )}

            {data.addons.filter((a) => pickingItem.addonIds.includes(a.id) && a.isAvailable && !a.isArchived).length > 0 && (
              <div>
                <strong style={{ fontSize: '0.84rem' }}>Add-ons</strong>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '6px' }}>
                  {data.addons
                    .filter((a) => pickingItem.addonIds.includes(a.id) && a.isAvailable && !a.isArchived)
                    .map((addon) => (
                      <label key={addon.id} style={{ fontSize: '0.84rem', display: 'flex', gap: '6px', alignItems: 'center' }}>
                        <input
                          type="checkbox"
                          checked={pickedAddonIds.includes(addon.id)}
                          onChange={(e) =>
                            setPickedAddonIds((prev) =>
                              e.target.checked ? [...prev, addon.id] : prev.filter((id) => id !== addon.id),
                            )
                          }
                        />
                        {addon.name} (+{formatInr(addon.pricePaise)})
                      </label>
                    ))}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                addLineToCart(pickingItem, pickedSizeId, pickedAddonIds);
                setPickingItem(null);
              }}
              style={{
                border: 0,
                background: 'var(--accent)',
                color: '#fff',
                borderRadius: '8px',
                padding: '9px 14px',
                fontWeight: 600,
              }}
            >
              Add to Bill
            </button>
          </div>
        </dialog>
      )}

      {/* Printable Thermal Receipt Dialog (80mm / 58mm compatible) */}
      <dialog
        ref={receiptDialogRef}
        className="detail-dialog receipt-dialog"
        aria-labelledby="receipt-title"
        onClose={() => setReceiptBill(null)}
      >
        <div className="dialog-head no-print">
          <h1 id="receipt-title">Receipt · {receiptBill?.billNumber}</h1>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              onClick={() => window.print()}
              style={{
                border: 0,
                background: 'var(--accent)',
                color: '#fff',
                borderRadius: '8px',
                padding: '6px 12px',
                fontWeight: 600,
              }}
            >
              Print Receipt
            </button>
            <button type="button" className="link-btn" onClick={() => setReceiptBill(null)}>
              Close
            </button>
          </div>
        </div>
        <div className="dialog-body">
          {receiptBill && (
            <div className="receipt-sheet">
              <div style={{ textAlign: 'center', fontWeight: 700 }}>FILLINGS CAFE</div>
              <div style={{ textAlign: 'center', fontSize: '11px', marginBottom: '8px' }}>
                Walk-in Receipt · INR
              </div>
              <div>Bill: {receiptBill.billNumber}</div>
              <div>Date: {receiptBill.businessDate}</div>
              <div>Tender: {receiptBill.paymentTender.toUpperCase()}</div>
              <div>Status: {receiptBill.status.toUpperCase()}</div>
              <hr style={{ border: 0, borderTop: '1px dashed #000', margin: '6px 0' }} />
              {receiptBill.items.map((item) => (
                <div key={item.id} style={{ marginBottom: '4px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>
                      {item.quantity}x {item.itemName}
                      {item.sizeLabel ? ` (${item.sizeLabel})` : ''}
                    </span>
                    <span>{formatInr(item.lineTotalPaise)}</span>
                  </div>
                  {item.addons.length > 0 && (
                    <div style={{ fontSize: '10px', paddingLeft: '10px' }}>
                      + {item.addons.map((a) => a.name).join(', ')}
                    </div>
                  )}
                </div>
              ))}
              <hr style={{ border: 0, borderTop: '1px dashed #000', margin: '6px 0' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                <span>TOTAL</span>
                <span>{formatInr(receiptBill.totalPaise)}</span>
              </div>
              {receiptBill.paymentTender === 'cash' && receiptBill.cashReceivedPaise !== null && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Cash</span>
                    <span>{formatInr(receiptBill.cashReceivedPaise)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Change</span>
                    <span>{formatInr(receiptBill.changePaise ?? 0)}</span>
                  </div>
                </>
              )}
              {receiptBill.refund && (
                <>
                  <hr style={{ border: 0, borderTop: '1px dashed #000', margin: '6px 0' }} />
                  <div>REFUNDED: {formatInr(receiptBill.refund.refundAmountPaise)}</div>
                  <div>Tender: {receiptBill.refund.refundTender.toUpperCase()}</div>
                  <div>Reason: {receiptBill.refund.reason}</div>
                </>
              )}
              <div style={{ textAlign: 'center', marginTop: '10px', fontSize: '11px' }}>
                Thank you for visiting Fillings Cafe!
              </div>
            </div>
          )}
        </div>
      </dialog>

      {/* Full Refund Confirmation Dialog */}
      <dialog
        ref={refundDialogRef}
        className="detail-dialog"
        aria-labelledby="refund-title"
        onClose={() => setRefundTarget(null)}
      >
        <div className="dialog-head">
          <h1 id="refund-title">Full Refund · {refundTarget?.billNumber}</h1>
          <button type="button" className="link-btn" onClick={() => setRefundTarget(null)}>
            Cancel
          </button>
        </div>
        <div className="dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {refundTarget && (
            <>
              <p style={{ margin: 0, fontSize: '0.86rem' }}>
                Original bill total: <strong>{formatInr(refundTarget.totalPaise)}</strong>. Original
                receipt is preserved; this records a full refund and removes the bill from net sales.
              </p>
              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>Refund Tender</label>
                <select
                  value={refundTender}
                  onChange={(e) => setRefundTender(e.target.value as PaymentTender)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI (Manual return)</option>
                </select>
              </div>
              {refundTender === 'upi' && (
                <label style={{ fontSize: '0.82rem', display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={refundUpiConfirmed}
                    onChange={(e) => setRefundUpiConfirmed(e.target.checked)}
                  />
                  I confirm I sent the UPI refund of {formatInr(refundTarget.totalPaise)} manually
                </label>
              )}
              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>Refund Reason (required)</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Order cancelled before preparation"
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                />
              </div>
              <button
                type="button"
                disabled={busy || !refundReason.trim() || (refundTender === 'upi' && !refundUpiConfirmed)}
                onClick={handleConfirmRefund}
                style={{
                  border: 0,
                  background: 'var(--danger)',
                  color: '#fff',
                  borderRadius: '8px',
                  padding: '9px 14px',
                  fontWeight: 600,
                }}
              >
                {busy ? 'Recording refund…' : 'Confirm Full Refund'}
              </button>
            </>
          )}
        </div>
      </dialog>
    </div>
  );
}
