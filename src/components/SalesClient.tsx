'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import AppShell, { formatInr } from '@/components/AppShell';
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

  // Menu filters (preserved across mobile cart toggle)
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  // Current Order state
  const [activeHeldId, setActiveHeldId] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [orderType, setOrderType] = useState<OrderType>('dine_in');
  const [packagingRupees, setPackagingRupees] = useState('0');
  const [discountType, setDiscountType] = useState<DiscountType>('flat');
  const [discountInputStr, setDiscountInputStr] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => crypto.randomUUID());

  // Customer draft & lookup state
  const [linkedCustomer, setLinkedCustomer] = useState<CustomerProfile | null>(null);
  const [phoneInput, setPhoneInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [addressInput, setAddressInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [nameSuggestions, setNameSuggestions] = useState<CustomerProfile[]>([]);
  const [phoneConflict, setPhoneConflict] = useState<CustomerProfile | null>(null);
  const [redeemPointsInput, setRedeemPointsInput] = useState('');

  // Payment state
  const [tender, setTender] = useState<PaymentTender>('cash');
  const [cashReceivedRupees, setCashReceivedRupees] = useState('');
  const [upiConfirmed, setUpiConfirmed] = useState(false);

  // Feedback
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [staleChanges, setStaleChanges] = useState<string[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Line Picker / Editor modal (used for both adding & editing existing lines)
  const [pickingItem, setPickingItem] = useState<MenuItemView | null>(null);
  const [editingLineKey, setEditingLineKey] = useState<string | null>(null);
  const [pickedSizeId, setPickedSizeId] = useState<string | null>(null);
  const [pickedAddonIds, setPickedAddonIds] = useState<string[]>([]);
  const [pickedQty, setPickedQty] = useState(1);
  const [pickedPrepNote, setPickedPrepNote] = useState('');

  // History search
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyBills, setHistoryBills] = useState<SalesBillView[]>(initialData.bills);

  // Receipt & Refund modals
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

  // Phone input: exact 10-digit normalized match autofills returning customer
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

  // Name input: suggests profiles for explicit selection, checks conflict if phone already matched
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

  // Calculations (matching server order of operations)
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
      setStatusMsg(`Held order "${body.heldOrder?.ticketLabel}" (no sales or points recorded).`);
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

      // Rebuild cart lines from current Menu prices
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
      setStatusMsg(`Counter status: ${nextStatus.replace('_', ' ')}.`);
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
      subtitle={`${businessDate} · ${data.heldOrders.length} held order(s) · Day ${data.dayStatus.replace('_', ' ')}`}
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
              Held Orders ({data.heldOrders.length})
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
          <button type="button" className="link-btn" disabled={busy} onClick={() => handleDayStatus('closed')}>
            Close Day
          </button>
          <button type="button" className="link-btn" disabled={busy} onClick={() => handleDayStatus('confirmed_zero')}>
            Confirmed ₹0
          </button>
        </>
      }
    >
      {data.note && <div className="empty-box">{data.note}</div>}
      {errorMsg && (
        <div role="alert" className="empty-box" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>
          <div>{errorMsg}</div>
          {staleChanges.length > 0 && (
            <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
              {staleChanges.map((c, i) => <li key={i}>{c}</li>)}
            </ul>
          )}
        </div>
      )}
      {!errorMsg && staleChanges.length > 0 && (
        <div role="status" className="empty-box" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>
          <strong>Review changes in resumed order:</strong>
          <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
            {staleChanges.map((c, i) => <li key={i}>{c}</li>)}
          </ul>
        </div>
      )}
      {statusMsg && (
        <div role="status" className="empty-box" style={{ background: 'var(--ok-bg)', color: 'var(--ok)' }}>
          {statusMsg}
        </div>
      )}

      {activeTab === 'new' && (
        <div className="workspace-grid" style={{ padding: 0 }}>
          {/* Left: Menu */}
          <div className={`primary-stack${mobileCartOpen ? ' counter-hide-mobile' : ''}`}>
            <section className="counter-hero">
              <div><h2>Counter menu</h2><span>{data.categories.length} categories · {filteredMenu.length} matching items</span></div>
            </section>
            {data.heldOrders.length > 0 && (
              <section className="ticket-strip" aria-label="Orders on hold">
                <button className="ticket-index" onClick={() => setActiveTab('held')}>Held orders <strong>{data.heldOrders.length}</strong></button>
                {data.heldOrders.slice(0, 3).map(ticket => (
                  <button key={ticket.id} onClick={() => setActiveTab('held')}><strong>{ticket.ticketLabel}</strong><small>{ticket.orderType === 'takeaway' ? 'Takeaway' : 'Dine-in'} · {formatInr(ticket.estimatedTotalPaise)}</small></button>
                ))}
              </section>
            )}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <div className="control-group" style={{ flex: 1, minWidth: 200 }}>
                <label htmlFor="sales-search">Search</label>
                <input
                  id="sales-search"
                  type="search"
                  placeholder="Search menu…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  style={{ width: '100%' }}
                />
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="link-btn"
                  style={categoryFilter === 'all' ? { background: 'var(--accent-soft)', color: 'var(--accent-deep)', borderColor: 'var(--accent)' } : undefined}
                  onClick={() => setCategoryFilter('all')}
                >
                  All
                </button>
                {data.categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    className="link-btn"
                    style={categoryFilter === cat.id ? { background: 'var(--accent-soft)', color: 'var(--accent-deep)', borderColor: 'var(--accent)' } : undefined}
                    onClick={() => setCategoryFilter(cat.id)}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </div>

            {filteredMenu.length === 0 ? (
              <div className="empty-box">No menu items match this filter.</div>
            ) : (
              <section
                className="dish-grid" aria-label="Counter menu"
                style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))', gap: '10px' }}
              >
                {filteredMenu.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!item.isEffectivelyAvailable || !data.migrationApplied}
                    onClick={() => handleMenuCardClick(item)}
                    className="panel dish-card"
                    style={{
                      padding: 0,
                      overflow: 'hidden',
                      textAlign: 'left',
                      cursor: item.isEffectivelyAvailable ? 'pointer' : 'not-allowed',
                      opacity: item.isEffectivelyAvailable ? 1 : 0.6,
                    }}
                  >
                    {item.photoStorageId ? (
                      <div className="dish-photo" style={{ height: 84, background: 'var(--surface-muted)', borderBottom: '1px solid var(--border)', overflow: 'hidden' }}>
                        <img src={`/api/menu/photos/${item.photoStorageId}`} alt={item.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      </div>
                    ) : (
                      <div className="dish-category" style={{ padding: '6px 10px 0', fontSize: '0.7rem', color: 'var(--ink-muted)' }}>
                        {item.categoryName}
                      </div>
                    )}
                    <div style={{ padding: '8px 10px 10px' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{item.name}</div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
                        <span style={{ fontWeight: 700, color: 'var(--accent-deep)', fontSize: '0.9rem' }}>
                          {formatInr(item.walkInPricePaise)}
                        </span>
                        <span className={`status-pill ${item.isEffectivelyAvailable ? 'pill-ok' : 'pill-danger'}`}>
                          {item.isEffectivelyAvailable ? 'Add' : item.unavailableReason || 'Sold Out'}
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
              </section>
            )}
          </div>

          {/* Right: Persistent Current Order */}
          <aside className={`context-rail${!mobileCartOpen ? ' counter-hide-mobile' : ''}`} aria-label="Current order">
            <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className="panel-header" style={{ marginBottom: 0 }}>
                <div>
                  <h2 className="panel-title">Current Order</h2>
                  <p className="panel-sub">
                    {activeHeldId ? 'Resumed held ticket' : `${totalItemCount} item(s)`}
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {mobileCartOpen && (
                    <button type="button" className="link-btn" onClick={() => setMobileCartOpen(false)}>
                      Back to Menu
                    </button>
                  )}
                  {(cart.length > 0 || phoneInput || nameInput) && (
                    <button type="button" className="link-btn" onClick={resetOrder}>
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* Dine-in / Takeaway */}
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

              {/* Inline Customer Phone & Name (Guest default) */}
              <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 600 }}>Customer (leave blank for Guest)</span>
                  {(linkedCustomer || phoneInput || nameInput) && (
                    <button type="button" className="link-btn" onClick={clearCustomerDraft} style={{ padding: '2px 8px', fontSize: '0.72rem' }}>
                      Guest
                    </button>
                  )}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <input
                    type="tel"
                    placeholder="Phone (10 digits)"
                    aria-label="Customer phone"
                    value={phoneInput}
                    onChange={(e) => handlePhoneChange(e.target.value)}
                    style={{ padding: '7px 8px', borderRadius: 8, border: '1px solid var(--border)', fontSize: '0.82rem' }}
                  />
                  <input
                    type="text"
                    placeholder="Name"
                    aria-label="Customer name"
                    value={nameInput}
                    onChange={(e) => handleNameChange(e.target.value)}
                    style={{ padding: '7px 8px', borderRadius: 8, border: '1px solid var(--border)', fontSize: '0.82rem' }}
                  />
                </div>
                {linkedCustomer && (
                  <div style={{ fontSize: '0.76rem', background: 'var(--accent-soft)', color: 'var(--accent-deep)', padding: '5px 8px', borderRadius: 8 }}>
                    Returning: <strong>{linkedCustomer.name}</strong> · Last visit: {linkedCustomer.lastVisitDate ?? 'First'} ·{' '}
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
                        style={{ textAlign: 'left', fontSize: '0.76rem' }}
                        onClick={() => {
                          setLinkedCustomer(s);
                          setPhoneInput(s.phoneDisplay);
                          setNameInput(s.name);
                          setNameSuggestions([]);
                          setPhoneConflict(null);
                          resetIdempotencyKey();
                        }}
                      >
                        {s.name} ({s.phoneDisplay}) · {s.loyaltyBalance ?? 0} pts
                      </button>
                    ))}
                  </div>
                )}
                {phoneConflict && (
                  <div style={{ fontSize: '0.76rem', background: 'var(--warn-bg)', color: 'var(--warn)', padding: '6px 8px', borderRadius: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span>Phone belongs to <strong>{phoneConflict.name}</strong></span>
                    <button
                      type="button"
                      className="link-btn"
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
                <details style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                  <summary style={{ cursor: 'pointer' }}>Address &amp; private notes (optional)</summary>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
                    <input
                      type="text"
                      placeholder="Address (optional)"
                      value={addressInput}
                      onChange={(e) => setAddressInput(e.target.value)}
                      style={{ padding: '6px 8px', borderRadius: 8, border: '1px solid var(--border)', fontSize: '0.8rem' }}
                    />
                    <input
                      type="text"
                      placeholder="Private note (kept off receipts)"
                      value={notesInput}
                      onChange={(e) => setNotesInput(e.target.value)}
                      style={{ padding: '6px 8px', borderRadius: 8, border: '1px solid var(--border)', fontSize: '0.8rem' }}
                    />
                  </div>
                </details>
              </div>

              {/* Cart Lines */}
              {cart.length === 0 ? (
                <div className="empty-box">Tap any in-stock item to add it to the order.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {cart.map((line) => (
                    <div key={line.key} style={{ borderBottom: '1px solid var(--border)', paddingBottom: 8, display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                      <div style={{ fontSize: '0.82rem', minWidth: 0 }}>
                        <strong>{line.itemName}</strong>
                        {line.sizeLabel && <div style={{ color: 'var(--ink-muted)', fontSize: '0.74rem' }}>Size: {line.sizeLabel}</div>}
                        {line.addonLabels.length > 0 && <div style={{ color: 'var(--ink-muted)', fontSize: '0.74rem' }}>+ {line.addonLabels.join(', ')}</div>}
                        {line.prepNote && <div style={{ color: 'var(--accent-deep)', fontSize: '0.74rem' }}>Note: {line.prepNote}</div>}
                        <div style={{ fontSize: '0.76rem', marginTop: 2 }}>
                          {formatInr(line.unitPricePaise)} × {line.quantity} = <strong>{formatInr(line.unitPricePaise * line.quantity)}</strong>
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, shrink: 0 } as never}>
                        <button type="button" className="link-btn" style={{ padding: '3px 7px' }} onClick={() => openLineEditor(line)}>
                          Edit
                        </button>
                        <button type="button" className="link-btn" style={{ padding: '3px 7px' }} onClick={() => updateCartQty(line.key, -1)}>−</button>
                        <span style={{ minWidth: 16, textAlign: 'center', fontSize: '0.82rem' }}>{line.quantity}</span>
                        <button type="button" className="link-btn" style={{ padding: '3px 7px' }} onClick={() => updateCartQty(line.key, 1)}>+</button>
                      </div>
                    </div>
                  ))}

                  {/* Discount, Packaging & Loyalty */}
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: '0.78rem' }}>
                    <label>Discount:</label>
                    <select
                      value={discountType}
                      onChange={(e) => {
                        setDiscountType(e.target.value as DiscountType);
                        resetIdempotencyKey();
                      }}
                      style={{ padding: '4px 6px', borderRadius: 6, border: '1px solid var(--border)' }}
                    >
                      <option value="flat">₹ Flat</option>
                      <option value="percent">% Pct</option>
                    </select>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="0"
                      value={discountInputStr}
                      onChange={(e) => {
                        setDiscountInputStr(e.target.value);
                        resetIdempotencyKey();
                      }}
                      style={{ width: 78, padding: '4px 6px', borderRadius: 6, border: '1px solid var(--border)' }}
                    />
                  </div>

                  {orderType === 'takeaway' && (
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: '0.78rem' }}>
                      <label htmlFor="pkg-charge">Packaging (₹):</label>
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
                        style={{ width: 78, padding: '4px 6px', borderRadius: 6, border: '1px solid var(--border)' }}
                      />
                    </div>
                  )}

                  {linkedCustomer && data.loyaltySettings.isEnabled && (linkedCustomer.loyaltyBalance ?? 0) >= data.loyaltySettings.minRedeemPoints && (
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: '0.78rem' }}>
                      <label htmlFor="redeem-pts">Redeem pts:</label>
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
                        style={{ width: 85, padding: '4px 6px', borderRadius: 6, border: '1px solid var(--border)' }}
                      />
                    </div>
                  )}

                  {/* Explicit Totals */}
                  <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8, fontSize: '0.82rem' }}>
                    <div className="metric-row"><span>Item Subtotal</span><span>{formatInr(itemSubtotalPaise)}</span></div>
                    {discountPaise > 0 && <div className="metric-row" style={{ color: 'var(--ok)' }}><span>Discount</span><span>−{formatInr(discountPaise)}</span></div>}
                    {packagingChargePaise > 0 && <div className="metric-row"><span>Packaging (Takeaway)</span><span>+{formatInr(packagingChargePaise)}</span></div>}
                    {loyaltyDiscountPaise > 0 && <div className="metric-row" style={{ color: 'var(--ok)' }}><span>Loyalty ({redeemPoints} pts)</span><span>−{formatInr(loyaltyDiscountPaise)}</span></div>}
                    <div className="metric-row" style={{ fontSize: '1.08rem', paddingTop: 6 }}>
                      <strong>Payable Total</strong>
                      <strong style={{ color: 'var(--accent-deep)' }}>{formatInr(payableTotalPaise)}</strong>
                    </div>
                  </div>

                  {/* Tender */}
                  <div className="mode-toggle" role="group" aria-label="Payment tender" style={{ width: '100%' }}>
                    <button type="button" className={`mode-btn${tender === 'cash' ? ' active' : ''}`} style={{ flex: 1 }} onClick={() => setTender('cash')}>Cash</button>
                    <button type="button" className={`mode-btn${tender === 'upi' ? ' active' : ''}`} style={{ flex: 1 }} onClick={() => setTender('upi')}>UPI</button>
                  </div>

                  {tender === 'cash' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <input
                          id="cash-received"
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder={`Cash ₹ (${payableTotalPaise / 100})`}
                          value={cashReceivedRupees}
                          onChange={(e) => setCashReceivedRupees(e.target.value)}
                          style={{ flex: 1, padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)', fontSize: '0.84rem' }}
                        />
                        <span className="status-pill pill-ok">{formatInr(changePaise)} change due</span>
                      </div>
                    </div>
                  ) : (
                    <label style={{ fontSize: '0.82rem', display: 'flex', gap: 8, alignItems: 'center' }}>
                      <input type="checkbox" checked={upiConfirmed} onChange={(e) => setUpiConfirmed(e.target.checked)} />
                      I confirm UPI payment of {formatInr(payableTotalPaise)} was received
                    </label>
                  )}

                  {/* Actions: Hold | Pay | Pay & Print */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr 1fr', gap: 6 }}>
                    <button
                      type="button"
                      className="link-btn"
                      disabled={busy || !data.v2MigrationApplied}
                      onClick={handleHoldOrder}
                    >
                      Hold
                    </button>
                    <button
                      type="button"
                      disabled={busy || !data.migrationApplied || (tender === 'upi' && !upiConfirmed)}
                      onClick={() => submitCheckout(false)}
                      style={{ border: '1px solid var(--accent)', background: '#fff', color: 'var(--accent-deep)', borderRadius: 8, padding: '9px 10px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      Pay
                    </button>
                    <button
                      type="button"
                      disabled={busy || !data.migrationApplied || (tender === 'upi' && !upiConfirmed)}
                      onClick={() => submitCheckout(true)}
                      style={{ border: 0, background: 'var(--accent)', color: '#fff', borderRadius: 8, padding: '9px 10px', fontWeight: 700, cursor: 'pointer' }}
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
            <h2 className="panel-title">Held Orders ({data.heldOrders.length})</h2>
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
                    <button type="button" className="link-btn" onClick={() => handleResumeHeld(h)}>Resume</button>
                    <button type="button" className="link-btn" onClick={() => handleDiscardHeld(h.id)}>Discard</button>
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
              <p className="panel-sub">Search by bill number, customer name, or phone</p>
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
                      <td style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="link-btn" onClick={() => setReceiptBill(bill)}>
                          Reprint
                        </button>
                        {bill.status === 'paid' && (
                          <button
                            type="button"
                            className="link-btn"
                            style={{ color: 'var(--danger)' }}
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
      )}

      {/* Mobile Sticky Cart Bar */}
      {activeTab === 'new' && !mobileCartOpen && (
        <div className="mobile-cart-bar">
          <div>
            <strong>{totalItemCount} item(s)</strong> · {formatInr(payableTotalPaise)}
          </div>
          <button
            type="button"
            onClick={() => setMobileCartOpen(true)}
            style={{ border: 0, background: 'var(--accent)', color: '#fff', borderRadius: 8, padding: '6px 12px', fontWeight: 700 }}
          >
            View Order
          </button>
        </div>
      )}

      {/* Size / Add-on / Qty / Prep Note Picker */}
      {pickingItem && (
        <dialog open className="detail-dialog" aria-labelledby="pick-title">
          <div className="dialog-head">
            <h1 id="pick-title">{editingLineKey ? `Edit ${pickingItem.name}` : pickingItem.name}</h1>
            <button type="button" className="link-btn" onClick={() => setPickingItem(null)}>Cancel</button>
          </div>
          <div className="dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {pickingItem.sizes.filter((s) => !s.isArchived).length > 0 && (
              <div>
                <strong style={{ fontSize: '0.84rem' }}>Size</strong>
                <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                  {pickingItem.sizes.filter((s) => !s.isArchived).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className="link-btn"
                      style={pickedSizeId === s.id ? { background: 'var(--accent-soft)', borderColor: 'var(--accent)', color: 'var(--accent-deep)' } : undefined}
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
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
                  {data.addons.filter((a) => pickingItem.addonIds.includes(a.id) && a.isAvailable && !a.isArchived).map((addon) => (
                    <label key={addon.id} style={{ fontSize: '0.84rem', display: 'flex', gap: 6, alignItems: 'center' }}>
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

            <div style={{ display: 'grid', gridTemplateColumns: '90px 1fr', gap: 10 }}>
              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Qty</label>
                <input
                  type="number"
                  min="1"
                  value={pickedQty}
                  onChange={(e) => setPickedQty(Math.max(1, Number(e.target.value) || 1))}
                  style={{ width: '100%', padding: '7px 8px', borderRadius: 8, border: '1px solid var(--border)' }}
                />
              </div>
              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Preparation Note (optional)</label>
                <input
                  type="text"
                  placeholder="e.g. Less sugar, extra hot"
                  value={pickedPrepNote}
                  onChange={(e) => setPickedPrepNote(e.target.value)}
                  style={{ width: '100%', padding: '7px 8px', borderRadius: 8, border: '1px solid var(--border)' }}
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                applyLineToCart(pickingItem, pickedSizeId, pickedAddonIds, pickedQty, pickedPrepNote, editingLineKey);
                setPickingItem(null);
                setEditingLineKey(null);
              }}
              style={{ border: 0, background: 'var(--accent)', color: '#fff', borderRadius: 8, padding: '9px 14px', fontWeight: 600 }}
            >
              {editingLineKey ? 'Update Line' : 'Add to Order'}
            </button>
          </div>
        </dialog>
      )}

      {/* Printable Thermal Receipt Dialog */}
      <dialog
        ref={receiptDialogRef}
        className="detail-dialog receipt-dialog"
        aria-labelledby="receipt-title"
        onClose={() => setReceiptBill(null)}
      >
        <div className="dialog-head no-print">
          <h1 id="receipt-title">Reprint / Receipt · {receiptBill?.billNumber}</h1>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={() => window.print()}
              style={{ border: 0, background: 'var(--accent)', color: '#fff', borderRadius: 8, padding: '6px 12px', fontWeight: 600 }}
            >
              Print Receipt
            </button>
            <button type="button" className="link-btn" onClick={() => setReceiptBill(null)}>Close</button>
          </div>
        </div>
        <div className="dialog-body">
          {receiptBill && (
            <div className="receipt-sheet">
              <div style={{ textAlign: 'center', fontWeight: 700 }}>FILLINGS CAFE</div>
              <div style={{ textAlign: 'center', fontSize: '11px', marginBottom: 8 }}>
                {receiptBill.orderType === 'takeaway' ? 'TAKEAWAY' : 'DINE-IN'} RECEIPT · INR
              </div>
              <div>Bill: {receiptBill.billNumber}</div>
              <div>Date: {receiptBill.businessDate}</div>
              <div>Customer: {receiptBill.customerName || 'Guest'}</div>
              {receiptBill.customerPhone && <div>Phone: {receiptBill.customerPhone}</div>}
              <div>Tender: {receiptBill.paymentTender.toUpperCase()}</div>
              <div>Status: {receiptBill.status.toUpperCase()}</div>
              <hr style={{ border: 0, borderTop: '1px dashed #000', margin: '6px 0' }} />
              {receiptBill.items.map((item) => (
                <div key={item.id} style={{ marginBottom: 4 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>
                      {item.quantity}x {item.itemName}
                      {item.sizeLabel ? ` (${item.sizeLabel})` : ''}
                    </span>
                    <span>{formatInr(item.lineTotalPaise)}</span>
                  </div>
                  {item.addons.length > 0 && (
                    <div style={{ fontSize: '10px', paddingLeft: 10 }}>
                      + {item.addons.map((a) => a.name).join(', ')}
                    </div>
                  )}
                  {item.prepNote && (
                    <div style={{ fontSize: '10px', paddingLeft: 10 }}>
                      Note: {item.prepNote}
                    </div>
                  )}
                </div>
              ))}
              <hr style={{ border: 0, borderTop: '1px dashed #000', margin: '6px 0' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Subtotal</span>
                <span>{formatInr(receiptBill.subtotalPaise)}</span>
              </div>
              {receiptBill.discountPaise > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Discount ({receiptBill.discountType === 'percent' ? `${receiptBill.discountInput}%` : 'Flat'})</span>
                  <span>−{formatInr(receiptBill.discountPaise)}</span>
                </div>
              )}
              {receiptBill.packagingChargePaise > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Packaging (Takeaway)</span>
                  <span>+{formatInr(receiptBill.packagingChargePaise)}</span>
                </div>
              )}
              {receiptBill.loyaltyDiscountPaise > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Loyalty ({receiptBill.loyaltyPointsRedeemed} pts)</span>
                  <span>−{formatInr(receiptBill.loyaltyDiscountPaise)}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, marginTop: 4 }}>
                <span>TOTAL</span>
                <span>{formatInr(receiptBill.totalPaise)}</span>
              </div>
              {receiptBill.paymentTender === 'cash' && receiptBill.cashReceivedPaise !== null && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Cash</span><span>{formatInr(receiptBill.cashReceivedPaise)}</span></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Change</span><span>{formatInr(receiptBill.changePaise ?? 0)}</span></div>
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
              <div style={{ textAlign: 'center', marginTop: 10, fontSize: '11px' }}>
                Thank you for visiting Fillings Cafe!
              </div>
            </div>
          )}
        </div>
      </dialog>

      {/* Separate Full Refund Workflow */}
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
        <div className="dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {refundTarget && (
            <>
              <p style={{ margin: 0, fontSize: '0.86rem' }}>
                Original total: <strong>{formatInr(refundTarget.totalPaise)}</strong>. No money or loyalty points are reversed until you confirm below.
              </p>
              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>Refund Tender</label>
                <select
                  value={refundTender}
                  onChange={(e) => setRefundTender(e.target.value as PaymentTender)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border)' }}
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI (Manual return)</option>
                </select>
              </div>
              {refundTender === 'upi' && (
                <label style={{ fontSize: '0.82rem', display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input type="checkbox" checked={refundUpiConfirmed} onChange={(e) => setRefundUpiConfirmed(e.target.checked)} />
                  I confirm I sent the UPI refund of {formatInr(refundTarget.totalPaise)} manually
                </label>
              )}
              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>Refund Reason (required)</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Order cancelled"
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border)' }}
                />
              </div>
              <button
                type="button"
                disabled={busy || !refundReason.trim() || (refundTender === 'upi' && !refundUpiConfirmed)}
                onClick={handleConfirmRefund}
                style={{ border: 0, background: 'var(--danger)', color: '#fff', borderRadius: 8, padding: '9px 14px', fontWeight: 600 }}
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
