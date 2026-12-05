'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import AppShell, { formatInr } from '@/components/AppShell';
import ReceiptPreview from '@/components/ReceiptPreview';
import type { CustomerProfile } from '@/backend/modules/customers/types';
import type { MenuItemView } from '@/backend/modules/menu/types';
import type {
  DiscountType,
  HeldOrderView,
  OrderType,
  PaymentTender,
  SalesBillView,
  SalesWorkspacePayload,
  WalkInDayStatus,
} from '@/backend/modules/sales/types';

type CounterTab = 'new' | 'held' | 'history';

interface CartLine {
  key: string;
  itemId: string;
  itemName: string;
  sizeId: string | null;
  sizeLabel: string | null;
  addonIds: string[];
  addonLabels: string[];
  prepNote: string;
  quantity: number;
  unitPricePaise: number;
}

function normalize10Digits(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits;
}

export default function SalesClient({ initialData }: { initialData: SalesWorkspacePayload }) {
  const router = useRouter();
  const [data, setData] = useState<SalesWorkspacePayload>(initialData);
  const [businessDate, setBusinessDate] = useState(initialData.businessDate);
  const [activeTab, setActiveTab] = useState<CounterTab>('new');
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const [activeHeldId, setActiveHeldId] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [orderType, setOrderType] = useState<OrderType>('dine_in');
  const [packagingRupees, setPackagingRupees] = useState('0');
  const [discountType, setDiscountType] = useState<DiscountType>('flat');
  const [discountInputStr, setDiscountInputStr] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => crypto.randomUUID());

  const [linkedCustomer, setLinkedCustomer] = useState<CustomerProfile | null>(null);
  const [phoneInput, setPhoneInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [addressInput, setAddressInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [nameSuggestions, setNameSuggestions] = useState<CustomerProfile[]>([]);
  const [phoneConflict, setPhoneConflict] = useState<CustomerProfile | null>(null);
  const [redeemPointsInput, setRedeemPointsInput] = useState('');

  const [tender, setTender] = useState<PaymentTender>('cash');
  const [cashReceivedRupees, setCashReceivedRupees] = useState('');
  const [upiConfirmed, setUpiConfirmed] = useState(false);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [staleChanges, setStaleChanges] = useState<string[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [pickingItem, setPickingItem] = useState<MenuItemView | null>(null);
  const [editingLineKey, setEditingLineKey] = useState<string | null>(null);
  const [pickedSizeId, setPickedSizeId] = useState<string | null>(null);
  const [pickedAddonIds, setPickedAddonIds] = useState<string[]>([]);
  const [pickedQty, setPickedQty] = useState(1);
  const [pickedPrepNote, setPickedPrepNote] = useState('');

  const [historyQuery, setHistoryQuery] = useState('');
  const [historyBills, setHistoryBills] = useState<SalesBillView[]>(initialData.bills);

  const [receiptBill, setReceiptBill] = useState<SalesBillView | null>(null);
  const receiptDialogRef = useRef<HTMLDialogElement | null>(null);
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

  function resetIdempotencyKey() {
    setIdempotencyKey(crypto.randomUUID());
  }

  function clearCustomerDraft() {
    setLinkedCustomer(null);
    setPhoneInput('');
    setNameInput('');
    setAddressInput('');
    setNotesInput('');
    setNameSuggestions([]);
    setPhoneConflict(null);
    setRedeemPointsInput('');
    resetIdempotencyKey();
  }

  function resetOrder() {
    setActiveHeldId(null);
    setCart([]);
    setOrderType('dine_in');
    setPackagingRupees('0');
    setDiscountType('flat');
    setDiscountInputStr('');
    setCashReceivedRupees('');
    setUpiConfirmed(false);
    setStaleChanges([]);
    clearCustomerDraft();
  }

  async function refreshWorkspace(targetDate = businessDate) {
    const res = await fetch(`/api/sales?date=${encodeURIComponent(targetDate)}`, { cache: 'no-store' });
    if (res.status === 401) {
      router.replace('/login');
      return;
    }
    if (res.ok) {
      const json = (await res.json()) as SalesWorkspacePayload;
      setData(json);
      if (!historyQuery.trim()) setHistoryBills(json.bills);
    }
  }

  async function searchHistory(q = historyQuery) {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    else params.set('date', businessDate);
    const res = await fetch(`/api/sales/history?${params.toString()}`, { cache: 'no-store' });
    if (res.ok) {
      const json = (await res.json()) as { bills: SalesBillView[] };
      setHistoryBills(json.bills);
    }
  }

  async function handlePhoneChange(raw: string) {
    setPhoneInput(raw);
    setPhoneConflict(null);
    resetIdempotencyKey();

    const norm = normalize10Digits(raw);
    if (linkedCustomer && linkedCustomer.phoneNormalized !== norm) {
      setLinkedCustomer(null);
      setRedeemPointsInput('');
    }
    if (!data.customersAvailable || norm.length < 10) return;

    const res = await fetch(`/api/customers/lookup?q=${encodeURIComponent(norm)}`, { cache: 'no-store' });
    if (res.ok) {
      const json = (await res.json()) as { customers: CustomerProfile[] };
      const exact = json.customers.find((c) => c.phoneNormalized === norm);
      if (exact) {
        if (nameInput.trim() && nameInput.trim().toLowerCase() !== exact.name.toLowerCase()) {
          setPhoneConflict(exact);
        } else {
          setLinkedCustomer(exact);
          setNameInput(exact.name);
        }
      }
    }
  }

  async function handleNameChange(raw: string) {
    setNameInput(raw);
    setPhoneConflict(null);
    resetIdempotencyKey();

    if (linkedCustomer && raw.trim().toLowerCase() !== linkedCustomer.name.toLowerCase()) {
      setPhoneConflict(linkedCustomer);
      setLinkedCustomer(null);
      setRedeemPointsInput('');
    }
    if (!data.customersAvailable || raw.trim().length < 2) {
      setNameSuggestions([]);
      return;
    }
    const res = await fetch(`/api/customers/lookup?q=${encodeURIComponent(raw.trim())}`, { cache: 'no-store' });
    if (res.ok) {
      const json = (await res.json()) as { customers: CustomerProfile[] };
      setNameSuggestions(json.customers);
    }
  }

  function applyLineToCart(
    item: MenuItemView,
    sizeId: string | null,
    addonIds: string[],
    qty: number,
    prepNote: string,
    replaceKey: string | null,
  ) {
    const size = sizeId ? item.sizes.find((s) => s.id === sizeId && !s.isArchived) : null;
    const basePaise = size ? size.effectiveWalkInPaise : item.walkInPricePaise;
    const chosenAddons = data.addons.filter((a) => addonIds.includes(a.id) && a.isAvailable);
    const addonsPaise = chosenAddons.reduce((sum, a) => sum + a.pricePaise, 0);
    const unitPricePaise = basePaise + addonsPaise;

    const sortedAddons = [...chosenAddons.map((a) => a.id)].sort();
    const cleanNote = prepNote.trim();
    const lineKey = `${item.id}::${size?.id ?? 'base'}::${sortedAddons.join(',')}::${cleanNote.toLowerCase()}`;

    setCart((prev) => {
      const filtered = replaceKey ? prev.filter((l) => l.key !== replaceKey) : prev;
      const existing = filtered.find((l) => l.key === lineKey);
      if (existing) {
        return filtered.map((l) =>
          l.key === lineKey ? { ...l, quantity: l.quantity + qty } : l,
        );
      }
      return [
        ...filtered,
        {
          key: lineKey,
          itemId: item.id,
          itemName: item.name,
          sizeId: size?.id ?? null,
          sizeLabel: size?.label ?? null,
          addonIds: sortedAddons,
          addonLabels: chosenAddons.map((a) => a.name),
          prepNote: cleanNote,
          quantity: qty,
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
      applyLineToCart(item, null, [], 1, '', null);
      return;
    }
    setEditingLineKey(null);
    setPickingItem(item);
    setPickedSizeId(activeSizes[0]?.id ?? null);
    setPickedAddonIds([]);
    setPickedQty(1);
    setPickedPrepNote('');
  }

  function openLineEditor(line: CartLine) {
    const item = data.menuItems.find((i) => i.id === line.itemId);
    if (!item) return;
    setEditingLineKey(line.key);
    setPickingItem(item);
    setPickedSizeId(line.sizeId);
    setPickedAddonIds(line.addonIds);
    setPickedQty(line.quantity);
    setPickedPrepNote(line.prepNote);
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

  const itemSubtotalPaise = cart.reduce((sum, l) => sum + l.unitPricePaise * l.quantity, 0);
  const rawDiscInput = Number(discountInputStr) || 0;
  const discountPaise =
    discountType === 'percent'
      ? Math.min(itemSubtotalPaise, Math.round((itemSubtotalPaise * Math.min(100, Math.max(0, rawDiscInput))) / 100))
      : Math.min(itemSubtotalPaise, Math.round(Math.max(0, rawDiscInput) * 100));
  const packagingChargePaise =
    orderType === 'takeaway' ? Math.max(0, Math.round((Number(packagingRupees) || 0) * 100)) : 0;
  const beforeLoyaltyPaise = Math.max(0, itemSubtotalPaise - discountPaise + packagingChargePaise);

  const redeemPoints =
    linkedCustomer && data.loyaltySettings.isEnabled && redeemPointsInput.trim() !== ''
      ? Math.max(0, Math.floor(Number(redeemPointsInput) || 0))
      : 0;
  const loyaltyDiscountPaise =
    redeemPoints >= data.loyaltySettings.minRedeemPoints &&
    redeemPoints <= (linkedCustomer?.loyaltyBalance ?? 0)
      ? Math.min(redeemPoints * data.loyaltySettings.redeemPaisePerPoint, beforeLoyaltyPaise)
      : 0;
  const payableTotalPaise = Math.max(0, beforeLoyaltyPaise - loyaltyDiscountPaise);

  const cashReceivedPaise =
    cashReceivedRupees.trim() === ''
      ? payableTotalPaise
      : Math.round(Number(cashReceivedRupees) * 100);
  const changePaise =
    tender === 'cash' && !Number.isNaN(cashReceivedPaise)
      ? Math.max(0, cashReceivedPaise - payableTotalPaise)
      : 0;

  async function submitCheckout(andPrint: boolean) {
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
          heldOrderId: activeHeldId,
          customerId: linkedCustomer?.id ?? null,
          customerDraft: linkedCustomer
            ? undefined
            : {
                phone: phoneInput,
                name: nameInput,
                address: addressInput,
                notes: notesInput,
              },
          orderType,
          packagingChargePaise,
          discountType,
          discountInput: rawDiscInput,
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
            prepNote: l.prepNote,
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
        existingCustomer?: CustomerProfile;
      };

      if (!res.ok) {
        if (body.code === 'CART_STALE' && Array.isArray(body.changes)) {
          setStaleChanges(body.changes);
          await refreshWorkspace();
        }
        if (body.code === 'CUSTOMER_PHONE_CONFLICT' && body.existingCustomer) {
          setPhoneConflict(body.existingCustomer);
        }
        setErrorMsg(body.error || 'Could not complete checkout.');
        return;
      }

      if (body.bill) {
        resetOrder();
        setMobileCartOpen(false);
        setStatusMsg(
          body.idempotentReplay
            ? `Returned saved bill ${body.bill.billNumber}.`
            : `Saved bill ${body.bill.billNumber}.`,
        );
        setReceiptBill(body.bill);
        await refreshWorkspace();
        if (andPrint) {
          setTimeout(() => window.print(), 120);
        }
      }
    } catch {
      setErrorMsg('Connection error while saving bill. Press Pay again to retry safely.');
    } finally {
      setBusy(false);
    }
  }

  async function handleHoldOrder() {
    if (cart.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/sales/held', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: activeHeldId ?? undefined,
          businessDate,
          orderType,
          packagingChargePaise,
          discountType,
          discountInput: rawDiscInput,
          customerId: linkedCustomer?.id ?? null,
          customerDraft: {
            phone: phoneInput,
            name: nameInput,
            address: addressInput,
            notes: notesInput,
          },
          estimatedTotalPaise: payableTotalPaise,
          items: cart.map((l) => ({
            itemId: l.itemId,
            sizeId: l.sizeId,
            addonIds: l.addonIds,
            quantity: l.quantity,
            prepNote: l.prepNote,
            expectedUnitPricePaise: l.unitPricePaise,
          })),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; heldOrder?: HeldOrderView };
      if (!res.ok) throw new Error(body.error || 'Could not hold order.');
      resetOrder();
      setMobileCartOpen(false);
      setStatusMsg(`Held order "${body.heldOrder?.ticketLabel}" (no sales or loyalty recorded).`);
      await refreshWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Hold failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleResumeHeld(held: HeldOrderView) {
    setBusy(true);
    setErrorMsg(null);
    setStaleChanges([]);
    try {
      const res = await fetch(`/api/sales/held/${held.id}/resume`, { method: 'POST' });
      const body = (await res.json().catch(() => ({}))) as {
        heldOrder?: HeldOrderView;
        staleChanges?: string[];
        error?: string;
      };
      if (!res.ok || !body.heldOrder) throw new Error(body.error || 'Could not resume held order.');

      await refreshWorkspace();
      const h = body.heldOrder;
      setActiveHeldId(h.id);
      setOrderType(h.orderType);
      setPackagingRupees(h.orderType === 'takeaway' ? String(h.packagingChargePaise / 100) : '0');
      setDiscountType(h.discountType);
      setDiscountInputStr(h.discountInput > 0 ? String(h.discountInput) : '');
      setPhoneInput(h.customerDraft?.phone ?? '');
      setNameInput(h.customerDraft?.name ?? '');
      setAddressInput(h.customerDraft?.address ?? '');
      setNotesInput(h.customerDraft?.notes ?? '');
      setLinkedCustomer(null);

      if (h.customerId) {
        const lookupRes = await fetch(
          `/api/customers/lookup?q=${encodeURIComponent(h.customerDraft?.phone || h.customerDraft?.name || '')}`,
          { cache: 'no-store' },
        );
        if (lookupRes.ok) {
          const lj = (await lookupRes.json()) as { customers: CustomerProfile[] };
          const found = lj.customers.find((c) => c.id === h.customerId);
          if (found) {
            setLinkedCustomer(found);
            setPhoneInput(found.phoneDisplay);
            setNameInput(found.name);
          }
        }
      }

      const rebuilt: CartLine[] = [];
      for (const line of h.items) {
        const item = data.menuItems.find((i) => i.id === line.itemId);
        if (!item || !item.isEffectivelyAvailable) continue;
        const size = line.sizeId ? item.sizes.find((s) => s.id === line.sizeId && !s.isArchived) : null;
        const basePaise = size ? size.effectiveWalkInPaise : item.walkInPricePaise;
        const chosenAddons = data.addons.filter((a) => (line.addonIds ?? []).includes(a.id) && a.isAvailable);
        const unitPricePaise = basePaise + chosenAddons.reduce((s, a) => s + a.pricePaise, 0);
        const sortedAddons = [...chosenAddons.map((a) => a.id)].sort();
        const cleanNote = (line.prepNote ?? '').trim();
        rebuilt.push({
          key: `${item.id}::${size?.id ?? 'base'}::${sortedAddons.join(',')}::${cleanNote.toLowerCase()}`,
          itemId: item.id,
          itemName: item.name,
          sizeId: size?.id ?? null,
          sizeLabel: size?.label ?? null,
          addonIds: sortedAddons,
          addonLabels: chosenAddons.map((a) => a.name),
          prepNote: cleanNote,
          quantity: line.quantity,
          unitPricePaise,
        });
      }
      setCart(rebuilt);
      if (body.staleChanges && body.staleChanges.length > 0) {
        setStaleChanges(body.staleChanges);
      }
      resetIdempotencyKey();
      setActiveTab('new');
      setStatusMsg(`Resumed "${h.ticketLabel}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Resume failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDiscardHeld(heldId: string) {
    await fetch(`/api/sales/held/${heldId}`, { method: 'DELETE' });
    if (activeHeldId === heldId) resetOrder();
    await refreshWorkspace();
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
      setStatusMsg(`Counter status updated: ${nextStatus.replace('_', ' ')}.`);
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
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Refund failed.');
      setStatusMsg(`Full refund recorded for ${refundTarget.billNumber}.`);
      setRefundTarget(null);
      setRefundReason('');
      setRefundUpiConfirmed(false);
      await refreshWorkspace();
      await searchHistory();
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

  const totalItemCount = cart.reduce((s, l) => s + l.quantity, 0);

  return (
    <AppShell
      activePath="/sales"
      title="Counter Billing"
      subtitle={`${businessDate} · ${data.bills.length} bill(s) today · Day ${data.dayStatus.replace('_', ' ')}`}
      controls={
        <>
          <div className="mode-toggle" role="tablist" aria-label="Counter views">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'new'}
              className={`mode-btn${activeTab === 'new' ? ' active' : ''}`}
              onClick={() => setActiveTab('new')}
            >
              New Order
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'held'}
              className={`mode-btn${activeTab === 'held' ? ' active' : ''}`}
              onClick={() => setActiveTab('held')}
            >
              Held ({data.heldOrders.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'history'}
              className={`mode-btn${activeTab === 'history' ? ' active' : ''}`}
              onClick={() => {
                setActiveTab('history');
                searchHistory();
              }}
            >
              Bill History
            </button>
          </div>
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
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => handleDayStatus('closed')}>
            Close Day
          </button>
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => handleDayStatus('confirmed_zero')}>
            Confirm ₹0
          </button>
        </>
      }
    >
      {data.note && <div className="alert-banner info">{data.note}</div>}
      {errorMsg && (
        <div role="alert" className="alert-banner danger">
          <div>{errorMsg}</div>
          {staleChanges.length > 0 && (
            <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
              {staleChanges.map((c, i) => <li key={i}>{c}</li>)}
            </ul>
          )}
        </div>
      )}
      {!errorMsg && staleChanges.length > 0 && (
        <div role="status" className="alert-banner warn">
          <strong>Review changes in resumed order:</strong>
          <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
            {staleChanges.map((c, i) => <li key={i}>{c}</li>)}
          </ul>
        </div>
      )}
      {statusMsg && (
        <div role="status" className="alert-banner ok">
          {statusMsg}
        </div>
      )}

      {activeTab === 'new' && (
        <div className="pos-workspace">
          {/* Left: Product List & Held Queue */}
          <div className={`primary-stack${mobileCartOpen ? ' counter-hide-mobile' : ''}`}>
            {data.heldOrders.length > 0 && (
              <section aria-label="Held orders queue">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <strong style={{ fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
                    Order Queue · Held ({data.heldOrders.length})
                  </strong>
                  <button type="button" className="link-btn" style={{ minHeight: 30, padding: '3px 10px', fontSize: '0.75rem' }} onClick={() => setActiveTab('held')}>
                    View all
                  </button>
                </div>
                <div className="ticket-strip">
                  {data.heldOrders.slice(0, 6).map((ticket) => (
                    <button
                      key={ticket.id}
                      type="button"
                      className="ticket-card"
                      onClick={() => handleResumeHeld(ticket)}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <strong style={{ fontSize: '0.86rem' }}>{ticket.ticketLabel}</strong>
                        <span className="status-pill pill-warn" style={{ fontSize: '0.68rem', padding: '2px 7px' }}>
                          {ticket.orderType === 'takeaway' ? 'Takeaway' : 'Dine-in'}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                        {ticket.items.reduce((s, l) => s + l.quantity, 0)} item(s) · <strong>{formatInr(ticket.estimatedTotalPaise)}</strong>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            <div className="pos-toolbar">
              <search>
                <div className="pos-search-box">
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--ink-muted)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21-4.3-4.3" />
                  </svg>
                  <label htmlFor="sales-search" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' }}>
                    Search menu
                  </label>
                  <input
                    id="sales-search"
                    type="search"
                    placeholder="Search drinks, snacks, combos…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
              </search>

              <div className="pos-cat-strip" role="group" aria-label="Menu categories">
                <button
                  type="button"
                  className={`pos-cat-pill${categoryFilter === 'all' ? ' active' : ''}`}
                  onClick={() => setCategoryFilter('all')}
                >
                  All Items
                  <span style={{ opacity: 0.78, fontSize: '0.72rem' }}>({data.menuItems.length})</span>
                </button>
                {data.categories.map((cat) => {
                  const cnt = data.menuItems.filter((i) => i.categoryId === cat.id).length;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      className={`pos-cat-pill${categoryFilter === cat.id ? ' active' : ''}`}
                      onClick={() => setCategoryFilter(cat.id)}
                    >
                      {cat.name}
                      <span style={{ opacity: 0.78, fontSize: '0.72rem' }}>({cnt})</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredMenu.length === 0 ? (
              <div className="empty-box">No menu items match this filter.</div>
            ) : (
              <section className="dish-grid" aria-label="Counter menu">
                {filteredMenu.map((item) => {
                  const hasModifiers =
                    item.sizes.some((s) => !s.isArchived) ||
                    data.addons.some((a) => item.addonIds.includes(a.id) && a.isAvailable && !a.isArchived);
                  const plainLine = !hasModifiers
                    ? cart.find((l) => l.itemId === item.id && !l.sizeId && l.addonIds.length === 0 && !l.prepNote)
                    : undefined;

                  return (
                    <article
                      key={item.id}
                      className={`pos-dish-card${!item.isEffectivelyAvailable ? ' unavailable' : ''}`}
                    >
                      <div className="pos-dish-thumb">
                        {item.photoStorageId ? (
                          <img src={`/api/menu/photos/${item.photoStorageId}`} alt={item.name} />
                        ) : (
                          <svg aria-hidden="true" width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="#c87d55" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M17 8h1a4 4 0 1 1 0 8h-1" />
                            <path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z" />
                            <line x1="6" x2="6" y1="2" y2="4" />
                            <line x1="10" x2="10" y1="2" y2="4" />
                            <line x1="14" x2="14" y1="2" y2="4" />
                          </svg>
                        )}
                        <span
                          style={{
                            position: 'absolute',
                            top: 8,
                            left: 8,
                            background: 'rgba(255,255,255,0.92)',
                            color: 'var(--ink-secondary)',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: 999,
                            border: '1px solid var(--border)',
                          }}
                        >
                          {item.categoryName}
                        </span>
                      </div>

                      <div style={{ padding: '12px 13px', display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: '0.93rem', lineHeight: 1.25 }}>{item.name}</div>
                          {(hasModifiers || item.itemType === 'combo') && (
                            <div style={{ fontSize: '0.72rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                              {item.itemType === 'combo' ? 'Combo meal' : 'Customizable'}
                            </div>
                          )}
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto', paddingTop: 4, gap: 6 }}>
                          <strong style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--ink)', fontVariantNumeric: 'tabular-nums' }}>
                            {formatInr(item.walkInPricePaise)}
                          </strong>

                          {!item.isEffectivelyAvailable ? (
                            <span className="status-pill pill-danger" style={{ fontSize: '0.7rem' }}>
                              {item.unavailableReason || 'Sold Out'}
                            </span>
                          ) : plainLine ? (
                            <div className="qty-stepper" aria-label={`Quantity of ${item.name}`}>
                              <button type="button" onClick={() => updateCartQty(plainLine.key, -1)} aria-label={`Decrease ${item.name}`}>−</button>
                              <span>{plainLine.quantity}</span>
                              <button type="button" disabled={!data.migrationApplied} onClick={() => updateCartQty(plainLine.key, 1)} aria-label={`Increase ${item.name}`}>+</button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="btn-primary"
                              disabled={!data.migrationApplied}
                              onClick={() => handleMenuCardClick(item)}
                              style={{ minHeight: 32, padding: '4px 12px', fontSize: '0.78rem', borderRadius: 999 }}
                            >
                              + Add
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </section>
            )}
          </div>

          {/* Right: Persistent Cart Details Drawer */}
          <aside className={`context-rail${!mobileCartOpen ? ' counter-hide-mobile' : ''}`} aria-label="Current order">
            <section className="panel pos-cart-panel">
              <div className="panel-header" style={{ marginBottom: 0 }}>
                <div>
                  <h2 className="panel-title">Cart Details</h2>
                  <p className="panel-sub">
                    {activeHeldId ? 'Resumed held ticket' : `${totalItemCount} item(s) in order`}
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {mobileCartOpen && (
                    <button type="button" className="link-btn" style={{ minHeight: 32, padding: '4px 10px' }} onClick={() => setMobileCartOpen(false)}>
                      Menu
                    </button>
                  )}
                  {(cart.length > 0 || phoneInput || nameInput) && (
                    <button type="button" className="btn-danger" style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.76rem' }} onClick={resetOrder}>
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div className="mode-toggle" role="group" aria-label="Service type" style={{ width: '100%' }}>
                <button
                  type="button"
                  className={`mode-btn${orderType === 'dine_in' ? ' active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => {
                    setOrderType('dine_in');
                    setPackagingRupees('0');
                    resetIdempotencyKey();
                  }}
                >
                  Dine-in
                </button>
                <button
                  type="button"
                  className={`mode-btn${orderType === 'takeaway' ? ' active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => {
                    setOrderType('takeaway');
                    if (packagingRupees === '0' || packagingRupees === '') setPackagingRupees('10');
                    resetIdempotencyKey();
                  }}
                >
                  Takeaway
                </button>
              </div>

              {/* Customer Box */}
              <div style={{ background: 'var(--surface-muted)', border: '1px solid var(--border)', borderRadius: 12, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 7 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--ink-secondary)' }}>
                    Customer Information
                  </span>
                  {(linkedCustomer || phoneInput || nameInput) ? (
                    <button type="button" className="link-btn" onClick={clearCustomerDraft} style={{ minHeight: 24, padding: '2px 8px', fontSize: '0.7rem' }}>
                      Switch to Guest
                    </button>
                  ) : (
                    <span className="status-pill pill-muted" style={{ fontSize: '0.68rem', padding: '1px 7px' }}>Guest checkout</span>
                  )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>
                  <input
                    type="tel"
                    inputMode="numeric"
                    placeholder="Phone (10 digits)"
                    aria-label="Customer phone"
                    value={phoneInput}
                    onChange={(e) => handlePhoneChange(e.target.value)}
                    className="field-input"
                    style={{ minHeight: 36, padding: '6px 9px', fontSize: '0.82rem' }}
                  />
                  <input
                    type="text"
                    placeholder="Customer name"
                    aria-label="Customer name"
                    value={nameInput}
                    onChange={(e) => handleNameChange(e.target.value)}
                    className="field-input"
                    style={{ minHeight: 36, padding: '6px 9px', fontSize: '0.82rem' }}
                  />
                </div>

                {linkedCustomer && (
                  <div className="status-pill pill-accent" style={{ justifyContent: 'space-between', width: '100%', padding: '5px 9px' }}>
                    <span>{linkedCustomer.name} · {linkedCustomer.lastVisitDate ?? 'First visit'}</span>
                    <strong>{linkedCustomer.loyaltyBalance ?? 0} pts</strong>
                  </div>
                )}

                {nameSuggestions.length > 0 && !linkedCustomer && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {nameSuggestions.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        className="link-btn"
                        style={{ justifyContent: 'space-between', width: '100%', fontSize: '0.76rem', minHeight: 32, padding: '4px 9px' }}
                        onClick={() => {
                          setLinkedCustomer(s);
                          setPhoneInput(s.phoneDisplay);
                          setNameInput(s.name);
                          setNameSuggestions([]);
                          setPhoneConflict(null);
                          resetIdempotencyKey();
                        }}
                      >
                        <span>{s.name} ({s.phoneDisplay})</span>
                        <strong>{s.loyaltyBalance ?? 0} pts</strong>
                      </button>
                    ))}
                  </div>
                )}

                {phoneConflict && (
                  <div className="alert-banner warn" style={{ padding: '7px 9px', fontSize: '0.76rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span>Phone belongs to <strong>{phoneConflict.name}</strong></span>
                    <button
                      type="button"
                      className="link-btn"
                      style={{ minHeight: 28, padding: '2px 8px', fontSize: '0.72rem' }}
                      onClick={() => {
                        setLinkedCustomer(phoneConflict);
                        setNameInput(phoneConflict.name);
                        setPhoneInput(phoneConflict.phoneDisplay);
                        setPhoneConflict(null);
                        resetIdempotencyKey();
                      }}
                    >
                      Use Existing
                    </button>
                  </div>
                )}

                <details style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                  <summary style={{ cursor: 'pointer' }}>Optional address &amp; private notes</summary>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
                    <input
                      type="text"
                      placeholder="Address (optional)"
                      value={addressInput}
                      onChange={(e) => setAddressInput(e.target.value)}
                      className="field-input"
                      style={{ minHeight: 34, padding: '5px 8px', fontSize: '0.8rem' }}
                    />
                    <input
                      type="text"
                      placeholder="Private note (kept off receipts)"
                      value={notesInput}
                      onChange={(e) => setNotesInput(e.target.value)}
                      className="field-input"
                      style={{ minHeight: 34, padding: '5px 8px', fontSize: '0.8rem' }}
                    />
                  </div>
                </details>
              </div>

              {/* Cart Items */}
              {cart.length === 0 ? (
                <div className="empty-box" style={{ textAlign: 'center' }}>
                  Tap any in-stock item on the left to start an order.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {cart.map((line) => (
                      <div key={line.key} style={{ border: '1px solid var(--border)', borderRadius: 11, padding: '9px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>{line.itemName}</div>
                          {line.sizeLabel && <div style={{ color: 'var(--ink-muted)', fontSize: '0.73rem' }}>Size: {line.sizeLabel}</div>}
                          {line.addonLabels.length > 0 && <div style={{ color: 'var(--ink-muted)', fontSize: '0.73rem' }}>+ {line.addonLabels.join(', ')}</div>}
                          {line.prepNote && <div style={{ color: 'var(--accent-deep)', fontSize: '0.73rem' }}>Note: {line.prepNote}</div>}
                          <div style={{ fontSize: '0.78rem', marginTop: 3, fontWeight: 600 }}>
                            {formatInr(line.unitPricePaise)} × {line.quantity} = <strong>{formatInr(line.unitPricePaise * line.quantity)}</strong>
                          </div>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, flexShrink: 0 }}>
                          <div className="qty-stepper">
                            <button type="button" onClick={() => updateCartQty(line.key, -1)} aria-label="Decrease quantity">−</button>
                            <span>{line.quantity}</span>
                            <button type="button" onClick={() => updateCartQty(line.key, 1)} aria-label="Increase quantity">+</button>
                          </div>
                          <button type="button" className="link-btn" style={{ minHeight: 24, padding: '1px 7px', fontSize: '0.7rem' }} onClick={() => openLineEditor(line)}>
                            Edit / Note
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Discount / Packaging / Loyalty */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 7, background: 'var(--surface-muted)', padding: '9px 11px', borderRadius: 10 }}>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'space-between', fontSize: '0.78rem' }}>
                      <label htmlFor="disc-val" style={{ fontWeight: 600 }}>Discount</label>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <select
                          aria-label="Discount type"
                          value={discountType}
                          onChange={(e) => {
                            setDiscountType(e.target.value as DiscountType);
                            resetIdempotencyKey();
                          }}
                          className="field-select"
                          style={{ minHeight: 32, padding: '3px 7px', fontSize: '0.78rem', width: 'auto' }}
                        >
                          <option value="flat">₹ Flat</option>
                          <option value="percent">% Pct</option>
                        </select>
                        <input
                          id="disc-val"
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="0"
                          value={discountInputStr}
                          onChange={(e) => {
                            setDiscountInputStr(e.target.value);
                            resetIdempotencyKey();
                          }}
                          className="field-input"
                          style={{ minHeight: 32, width: 82, padding: '3px 7px', fontSize: '0.8rem' }}
                        />
                      </div>
                    </div>

                    {orderType === 'takeaway' && (
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'space-between', fontSize: '0.78rem' }}>
                        <label htmlFor="pkg-charge" style={{ fontWeight: 600 }}>Packaging (₹)</label>
                        <input
                          id="pkg-charge"
                          type="number"
                          min="0"
                          step="1"
                          value={packagingRupees}
                          onChange={(e) => {
                            setPackagingRupees(e.target.value);
                            resetIdempotencyKey();
                          }}
                          className="field-input"
                          style={{ minHeight: 32, width: 82, padding: '3px 7px', fontSize: '0.8rem' }}
                        />
                      </div>
                    )}

                    {linkedCustomer && data.loyaltySettings.isEnabled && (linkedCustomer.loyaltyBalance ?? 0) >= data.loyaltySettings.minRedeemPoints && (
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'space-between', fontSize: '0.78rem' }}>
                        <label htmlFor="redeem-pts" style={{ fontWeight: 600 }}>Redeem pts ({linkedCustomer.loyaltyBalance})</label>
                        <input
                          id="redeem-pts"
                          type="number"
                          min="0"
                          max={linkedCustomer.loyaltyBalance ?? 0}
                          placeholder={`Min ${data.loyaltySettings.minRedeemPoints}`}
                          value={redeemPointsInput}
                          onChange={(e) => {
                            setRedeemPointsInput(e.target.value);
                            resetIdempotencyKey();
                          }}
                          className="field-input"
                          style={{ minHeight: 32, width: 90, padding: '3px 7px', fontSize: '0.8rem' }}
                        />
                      </div>
                    )}
                  </div>

                  {/* Payment Summary */}
                  <div style={{ borderTop: '1px solid var(--border)', paddingTop: 6 }}>
                    <div className="metric-row" style={{ padding: '4px 0' }}><span>Item Subtotal</span><span>{formatInr(itemSubtotalPaise)}</span></div>
                    {discountPaise > 0 && <div className="metric-row" style={{ padding: '4px 0', color: 'var(--ok)' }}><span>Discount</span><span>−{formatInr(discountPaise)}</span></div>}
                    {packagingChargePaise > 0 && <div className="metric-row" style={{ padding: '4px 0' }}><span>Packaging (Takeaway)</span><span>+{formatInr(packagingChargePaise)}</span></div>}
                    {loyaltyDiscountPaise > 0 && <div className="metric-row" style={{ padding: '4px 0', color: 'var(--ok)' }}><span>Loyalty ({redeemPoints} pts)</span><span>−{formatInr(loyaltyDiscountPaise)}</span></div>}
                    <div className="metric-row" style={{ fontSize: '1.12rem', padding: '8px 0 4px' }}>
                      <strong>Amount Due</strong>
                      <strong style={{ color: 'var(--accent-deep)' }}>{formatInr(payableTotalPaise)}</strong>
                    </div>
                  </div>

                  <div className="mode-toggle" role="group" aria-label="Payment tender" style={{ width: '100%' }}>
                    <button type="button" className={`mode-btn${tender === 'cash' ? ' active' : ''}`} style={{ flex: 1 }} onClick={() => setTender('cash')}>Cash</button>
                    <button type="button" className={`mode-btn${tender === 'upi' ? ' active' : ''}`} style={{ flex: 1 }} onClick={() => setTender('upi')}>UPI</button>
                  </div>

                  {tender === 'cash' ? (
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <input
                        id="cash-received"
                        type="number"
                        min="0"
                        step="0.01"
                        aria-label="Cash received in rupees"
                        placeholder={`Exact ${payableTotalPaise / 100}`}
                        value={cashReceivedRupees}
                        onChange={(e) => setCashReceivedRupees(e.target.value)}
                        className="field-input"
                        style={{ minHeight: 38, flex: 1, fontSize: '0.84rem' }}
                      />
                      <span className="status-pill pill-teal">{formatInr(changePaise)} change</span>
                    </div>
                  ) : (
                    <label style={{ fontSize: '0.82rem', display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
                      <input type="checkbox" checked={upiConfirmed} onChange={(e) => setUpiConfirmed(e.target.checked)} style={{ accentColor: 'var(--accent)', width: 16, height: 16 }} />
                      I confirm UPI payment of <strong>{formatInr(payableTotalPaise)}</strong> was received
                    </label>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr 1.25fr', gap: 7 }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={busy || !data.v2MigrationApplied}
                      onClick={handleHoldOrder}
                    >
                      Hold
                    </button>
                    <button
                      type="button"
                      className="btn-teal"
                      disabled={busy || !data.migrationApplied || (tender === 'upi' && !upiConfirmed)}
                      onClick={() => submitCheckout(false)}
                    >
                      Pay
                    </button>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={busy || !data.migrationApplied || (tender === 'upi' && !upiConfirmed)}
                      onClick={() => submitCheckout(true)}
                    >
                      {busy ? 'Saving…' : 'Pay & Print'}
                    </button>
                  </div>
                </div>
              )}
            </section>
          </aside>
        </div>
      )}

      {activeTab === 'held' && (
        <section className="panel" aria-label="Held orders">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Held Orders ({data.heldOrders.length})</h2>
              <p className="panel-sub">Resuming revalidates live menu stock and prices cleanly.</p>
            </div>
          </div>
          {data.heldOrders.length === 0 ? (
            <div className="empty-box">No held orders right now.</div>
          ) : (
            <div className="attention-list">
              {data.heldOrders.map((h) => (
                <div key={h.id} className="attention-item" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <strong>{h.ticketLabel}</strong> · {h.orderType === 'takeaway' ? 'Takeaway' : 'Dine-in'}
                    <div className="attention-item-detail">
                      {h.items.reduce((s, l) => s + l.quantity, 0)} item(s) · Est. {formatInr(h.estimatedTotalPaise)} ·{' '}
                      {new Date(h.updatedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" className="btn-primary" style={{ minHeight: 34, padding: '4px 12px' }} onClick={() => handleResumeHeld(h)}>Resume</button>
                    <button type="button" className="btn-danger" style={{ minHeight: 34, padding: '4px 12px' }} onClick={() => handleDiscardHeld(h.id)}>Discard</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {activeTab === 'history' && (
        <section className="panel" aria-label="Bill history">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Bill History</h2>
              <p className="panel-sub">Search by bill number, customer name, or mobile number</p>
            </div>
            <div className="control-group">
              <label htmlFor="hist-search">Search</label>
              <input
                id="hist-search"
                type="search"
                placeholder="FC-..., name, or phone…"
                value={historyQuery}
                onChange={(e) => {
                  setHistoryQuery(e.target.value);
                  searchHistory(e.target.value);
                }}
              />
            </div>
          </div>

          {historyBills.length === 0 ? (
            <div className="empty-box">No matching bills found.</div>
          ) : (
            <div className="table-wrapper" tabIndex={0} role="region" aria-label="Bill history table">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Bill #</th>
                    <th>Date</th>
                    <th>Customer</th>
                    <th>Method</th>
                    <th>Status</th>
                    <th className="num">Total</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {historyBills.map((bill) => (
                    <tr key={bill.id}>
                      <td><strong>{bill.billNumber}</strong></td>
                      <td>{bill.businessDate}</td>
                      <td>{bill.customerName ? `${bill.customerName} (${bill.customerPhone})` : 'Guest'}</td>
                      <td style={{ textTransform: 'uppercase' }}>{bill.paymentTender}</td>
                      <td>
                        <span className={`status-pill ${bill.status === 'paid' ? 'pill-ok' : 'pill-warn'}`}>
                          {bill.status === 'paid' ? 'Paid' : 'Refunded'}
                        </span>
                      </td>
                      <td className="num"><strong>{formatInr(bill.totalPaise)}</strong></td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button type="button" className="link-btn" style={{ minHeight: 32, padding: '3px 10px' }} onClick={() => setReceiptBill(bill)}>
                            Reprint
                          </button>
                          {bill.status === 'paid' && (
                            <button
                              type="button"
                              className="btn-danger"
                              style={{ minHeight: 32, padding: '3px 10px' }}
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
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {activeTab === 'new' && !mobileCartOpen && (
        <div className="mobile-cart-bar">
          <div>
            <strong>{totalItemCount} item(s)</strong> · {formatInr(payableTotalPaise)}
          </div>
          <button
            type="button"
            className="btn-primary"
            style={{ minHeight: 34, padding: '5px 14px' }}
            onClick={() => setMobileCartOpen(true)}
          >
            View Order
          </button>
        </div>
      )}

      {/* Modifier / Prep Note Picker */}
      {pickingItem && (
        <dialog open className="detail-dialog" aria-labelledby="pick-title">
          <div className="dialog-head">
            <h1 id="pick-title">{editingLineKey ? `Edit ${pickingItem.name}` : pickingItem.name}</h1>
            <button type="button" className="link-btn" onClick={() => setPickingItem(null)}>Cancel</button>
          </div>
          <div className="dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {pickingItem.sizes.filter((s) => !s.isArchived).length > 0 && (
              <div>
                <div className="field-label" style={{ marginBottom: 6 }}>Size</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {pickingItem.sizes.filter((s) => !s.isArchived).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className={pickedSizeId === s.id ? 'btn-primary' : 'link-btn'}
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
                <div className="field-label" style={{ marginBottom: 6 }}>Add-ons</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {data.addons.filter((a) => pickingItem.addonIds.includes(a.id) && a.isAvailable && !a.isArchived).map((addon) => (
                    <label key={addon.id} className="toggle-tile" style={{ padding: '8px 10px' }}>
                      <input
                        type="checkbox"
                        checked={pickedAddonIds.includes(addon.id)}
                        onChange={(e) =>
                          setPickedAddonIds((prev) =>
                            e.target.checked ? [...prev, addon.id] : prev.filter((id) => id !== addon.id),
                          )
                        }
                      />
                      <span style={{ fontSize: '0.84rem' }}>{addon.name} (+{formatInr(addon.pricePaise)})</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '100px 1fr', gap: 12 }}>
              <div className="field-group">
                <label htmlFor="pick-qty" className="field-label">Quantity</label>
                <input
                  id="pick-qty"
                  type="number"
                  min="1"
                  value={pickedQty}
                  onChange={(e) => setPickedQty(Math.max(1, Number(e.target.value) || 1))}
                  className="field-input"
                />
              </div>
              <div className="field-group">
                <label htmlFor="pick-note" className="field-label">Preparation Note (optional)</label>
                <input
                  id="pick-note"
                  type="text"
                  placeholder="e.g. Less sugar, extra hot"
                  value={pickedPrepNote}
                  onChange={(e) => setPickedPrepNote(e.target.value)}
                  className="field-input"
                />
              </div>
            </div>

            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                applyLineToCart(pickingItem, pickedSizeId, pickedAddonIds, pickedQty, pickedPrepNote, editingLineKey);
                setPickingItem(null);
                setEditingLineKey(null);
              }}
            >
              {editingLineKey ? 'Update Order Line' : 'Add to Order'}
            </button>
          </div>
        </dialog>
      )}

      {/* Printable Thermal Receipt Dialog (Settings-driven) */}
      <dialog
        ref={receiptDialogRef}
        className="detail-dialog receipt-dialog"
        aria-labelledby="receipt-title"
        onClose={() => setReceiptBill(null)}
      >
        <div className="dialog-head no-print">
          <h1 id="receipt-title">Receipt · {receiptBill?.billNumber}</h1>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn-primary" onClick={() => window.print()}>
              Print Receipt ({data.receiptSettings.paperWidth})
            </button>
            <button type="button" className="link-btn" onClick={() => setReceiptBill(null)}>Close</button>
          </div>
        </div>
        <div className="dialog-body">
          {receiptBill && <ReceiptPreview bill={receiptBill} settings={data.receiptSettings} />}
        </div>
      </dialog>

      {/* Refund Dialog */}
      <dialog
        ref={refundDialogRef}
        className="detail-dialog"
        aria-labelledby="refund-title"
        onClose={() => setRefundTarget(null)}
      >
        <div className="dialog-head">
          <h1 id="refund-title">Refund Workflow · {refundTarget?.billNumber}</h1>
          <button type="button" className="link-btn" onClick={() => setRefundTarget(null)}>Cancel</button>
        </div>
        <div className="dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {refundTarget && (
            <>
              <p style={{ margin: 0, fontSize: '0.88rem' }}>
                Original bill total: <strong>{formatInr(refundTarget.totalPaise)}</strong>. No money or loyalty points are reversed until you confirm below.
              </p>
              <div className="field-group">
                <label htmlFor="ref-tender" className="field-label">Refund Tender</label>
                <select
                  id="ref-tender"
                  value={refundTender}
                  onChange={(e) => setRefundTender(e.target.value as PaymentTender)}
                  className="field-select"
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI (Manual return)</option>
                </select>
              </div>
              {refundTender === 'upi' && (
                <label className="toggle-tile" style={{ padding: '10px 12px' }}>
                  <input type="checkbox" checked={refundUpiConfirmed} onChange={(e) => setRefundUpiConfirmed(e.target.checked)} />
                  <span style={{ fontSize: '0.84rem' }}>I confirm I sent the UPI refund of {formatInr(refundTarget.totalPaise)} manually</span>
                </label>
              )}
              <div className="field-group">
                <label htmlFor="ref-reason" className="field-label">Refund Reason (required)</label>
                <input
                  id="ref-reason"
                  type="text"
                  required
                  placeholder="e.g. Customer changed order"
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  className="field-input"
                />
              </div>
              <button
                type="button"
                className="btn-danger"
                style={{ minHeight: 42, fontWeight: 700 }}
                disabled={busy || !refundReason.trim() || (refundTender === 'upi' && !refundUpiConfirmed)}
                onClick={handleConfirmRefund}
              >
                {busy ? 'Recording refund…' : 'Confirm Full Refund'}
              </button>
            </>
          )}
        </div>
      </dialog>
    </AppShell>
  );
}
