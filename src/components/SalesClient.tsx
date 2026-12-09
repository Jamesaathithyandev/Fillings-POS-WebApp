'use client';

import './counter.css';
import { KitchenTicket } from './CounterTickets';
import { usePackaging } from './PackagingSettings';
import QrOrderInsightsCard from './QrOrderInsightsCard';
import { CategoryIcon, ProductImage, SearchBar, PagedItems, navigateTabs } from './WorkspaceUI';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import AppShell, { formatInr } from '@/components/AppShell';
import ReceiptPreview from '@/components/ReceiptPreview';
import type { CustomerProfile } from '@/backend/modules/customers/types';
import type { MenuItemView } from '@/backend/modules/menu/types';
import type { MascotSuggestionMeta } from '@/backend/modules/qrManagement/types';
import {
  buildKotLineKey,
  computeKotDelta,
  type KitchenStatus,
  type KotDeltaResult,
  type KotLineSnapshot,
} from '@/backend/modules/sales/qrIntegration';
import type {
  DiscountType,
  HeldOrderView,
  OrderType,
  PaymentTender,
  SalesAddonSnapshot,
  SalesBillView,
  SalesComboSnapshot,
  SalesWorkspacePayload,
  WalkInDayStatus,
} from '@/backend/modules/sales/types';

type CounterTab = 'new' | 'orders';

interface CartLine {
  key: string;
  itemId: string;
  itemName: string;
  sizeId: string | null;
  sizeLabel: string | null;
  addonIds: string[];
  addonLabels: string[];
  addonsSnapshot?: SalesAddonSnapshot[];
  slotChoiceIds?: Record<string, string>;
  comboComponentsSnapshot?: SalesComboSnapshot[];
  summaryText?: string;
  prepNote: string;
  quantity: number;
  unitPricePaise: number;
  agreedUnitPricePaise?: number;
  regularUnitPricePaise?: number;
  offerId?: string | null;
  offerHeadline?: string | null;
  mascotMeta?: MascotSuggestionMeta | null;
}

function normalize10Digits(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits;
}

export default function SalesClient({
  initialData,
  initialHistoryBills,
  initialTab = 'new',
  initialOpenOrderId,
}: {
  initialData: SalesWorkspacePayload;
  initialHistoryBills?: SalesBillView[];
  initialTab?: CounterTab;
  initialOpenOrderId?: string;
}) {
  return (
    <Counter
      sample={false}
      initialHistoryBills={initialHistoryBills}
      initialTab={initialTab}
      initialOpenOrderId={initialOpenOrderId}
      initialData={initialData}
    />
  );
}

function Counter({
  initialData,
  initialHistoryBills,
  sample = false,
  initialTab = 'new',
  initialOpenOrderId,
}: {
  initialData: SalesWorkspacePayload;
  initialHistoryBills?: SalesBillView[];
  sample?: boolean;
  initialTab?: CounterTab;
  initialOpenOrderId?: string;
}) {
  const { options, scope } = usePackaging();
  const [draftId, setDraftId] = useState(() => crypto.randomUUID());
  const [ticketLabel, setTicketLabel] = useState('');
  const [heldVersion, setHeldVersion] = useState<string>();
  const [printJob, setPrintJob] = useState<{
    both: boolean;
    updated: boolean;
    label: string;
    delta: KotDeltaResult | null;
    heldOrderId?: string;
    heldVersion?: string;
    currentKotLines?: KotLineSnapshot[];
  } | null>(null);
  const router = useRouter();
  const [data, setData] = useState<SalesWorkspacePayload>(initialData);
  const [businessDate, setBusinessDate] = useState(initialData.businessDate);
  const [activeTab, setActiveTab] = useState<CounterTab>(initialTab);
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
  const historyRequest = useRef(0);
  const [historyBills, setHistoryBills] = useState<SalesBillView[]>(initialHistoryBills ?? initialData.bills);

  useEffect(() => {
    if (!sample && activeTab === 'orders' && !initialHistoryBills && !historyQuery.trim()) {
      void searchHistory('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, sample]);

  const [receiptBill, setReceiptBill] = useState<SalesBillView | null>(null);
  const receiptDialogRef = useRef<HTMLDialogElement | null>(null);
  const [refundTarget, setRefundTarget] = useState<SalesBillView | null>(null);
  const [refundTender, setRefundTender] = useState<PaymentTender>('cash');
  const [refundReason, setRefundReason] = useState('');
  const [refundUpiConfirmed, setRefundUpiConfirmed] = useState(false);
  const refundDialogRef = useRef<HTMLDialogElement | null>(null);
  const [confirmPrompt, setConfirmPrompt] = useState<{
    title: string;
    message: string;
    details?: string[];
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);
  const confirmDialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dlg = receiptDialogRef.current;
    if (!dlg) return;
    if (receiptBill && !dlg.open) {
      dlg.showModal();
    } else if (!receiptBill && dlg.open) dlg.close();
  }, [receiptBill]);

  useEffect(() => {
    const dlg = refundDialogRef.current;
    if (!dlg) return;
    if (refundTarget && !dlg.open) dlg.showModal();
    else if (!refundTarget && dlg.open) dlg.close();
  }, [refundTarget]);

  useEffect(() => {
    const dlg = confirmDialogRef.current;
    if (!dlg) return;
    if (confirmPrompt && !dlg.open) dlg.showModal();
    else if (!confirmPrompt && dlg.open) dlg.close();
  }, [confirmPrompt]);

  const [sampleReady, setSampleReady] = useState(false);
  const demoKey = 'fillings.counter.sample.v1';
  useEffect(() => {
    if (!sample) return;
    try {
      const saved = JSON.parse(localStorage.getItem(demoKey) ?? 'null');
      if (saved && Array.isArray(saved.heldOrders) && Array.isArray(saved.bills)) {
        setData((prev) => ({ ...prev, heldOrders: saved.heldOrders, bills: saved.bills }));
        setHistoryBills(saved.bills);
      }
    } catch {
      setStatusMsg('Sample orders are available for this session.');
    }
    setSampleReady(true);
  }, [sample]);
  useEffect(() => {
    if (sample && sampleReady) {
      try {
        localStorage.setItem(demoKey, JSON.stringify({ heldOrders: data.heldOrders, bills: data.bills }));
      } catch {
        setStatusMsg('Browser storage is full. Sample changes last for this session.');
      }
    }
  }, [sample, sampleReady, data.heldOrders, data.bills]);

  function resetIdempotencyKey() {
    setUpiConfirmed(false);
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
    setDraftId(crypto.randomUUID());
    setActiveHeldId(null);
    setTicketLabel('');
    setHeldVersion(undefined);
    setCart([]);
    setOrderType('dine_in');
    setPackagingRupees('0');
    setDiscountType('flat');
    setDiscountInputStr('');
    setCashReceivedRupees('');
    setUpiConfirmed(false);
    setTender('cash');
    setStaleChanges([]);
    clearCustomerDraft();
  }

  async function refreshWorkspace(targetDate = businessDate) {
    if (sample) return data;
    const res = await fetch(`/api/sales?date=${encodeURIComponent(targetDate)}`, { cache: 'no-store' });
    if (res.status === 401) {
      router.replace('/login');
      return;
    }
    if (res.ok) {
      const json = (await res.json()) as SalesWorkspacePayload;
      setData(json);
      if (!historyQuery.trim() && activeTab === 'new') setHistoryBills(json.bills);
      return json;
    }
  }

  async function searchHistory(q = historyQuery) {
    if (sample) {
      setHistoryBills(
        data.bills.filter((b) =>
          [b.billNumber, b.customerName, b.customerPhone, b.id]
            .join(' ')
            .toLowerCase()
            .includes(q.toLowerCase()),
        ),
      );
      return;
    }
    const request = ++historyRequest.current;
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    else params.set('scope', 'all');
    try {
      const res = await fetch(`/api/sales/history?${params.toString()}`, { cache: 'no-store' });
      if (res.ok) {
        const json = (await res.json()) as { bills: SalesBillView[] };
        if (request === historyRequest.current) setHistoryBills(json.bills);
      } else throw new Error();
    } catch {
      if (request === historyRequest.current)
        setErrorMsg('Could not load order history. Reopen Orders to retry.');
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
    if (!data.customersAvailable || norm.length < 3) {
      setNameSuggestions([]);
      return;
    }

    const res = await fetch(`/api/customers/lookup?q=${encodeURIComponent(norm)}`, { cache: 'no-store' });
    if (res.ok) {
      const json = (await res.json()) as { customers: CustomerProfile[] };
      if (norm.length >= 10) {
        const exact = json.customers.find((c) => c.phoneNormalized === norm);
        if (exact) {
          if (nameInput.trim() && nameInput.trim().toLowerCase() !== exact.name.toLowerCase()) {
            setPhoneConflict(exact);
            setNameSuggestions(json.customers);
          } else {
            setLinkedCustomer(exact);
            setNameInput(exact.name);
            setNameSuggestions([]);
          }
          return;
        }
      }
      setNameSuggestions(json.customers);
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
    const res = await fetch(`/api/customers/lookup?q=${encodeURIComponent(raw.trim())}`, {
      cache: 'no-store',
    });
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
        return filtered.map((l) => (l.key === lineKey ? { ...l, quantity: l.quantity + qty } : l));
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
      ? Math.min(
          itemSubtotalPaise,
          Math.round((itemSubtotalPaise * Math.min(100, Math.max(0, rawDiscInput))) / 100),
        )
      : Math.min(itemSubtotalPaise, Math.round(Math.max(0, rawDiscInput) * 100));
  const packagingChargePaise =
    cart.length && orderType === 'takeaway'
      ? Math.max(0, Math.round((Number(packagingRupees) || 0) * 100))
      : 0;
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
    cashReceivedRupees.trim() === '' ? payableTotalPaise : Math.round(Number(cashReceivedRupees) * 100);
  const changePaise =
    tender === 'cash' && !Number.isNaN(cashReceivedPaise)
      ? Math.max(0, cashReceivedPaise - payableTotalPaise)
      : 0;

  // Non-destructive background polling so incoming QR orders and guest additions
  // appear immediately in Sales & Orders without overwriting an open cashier draft.
  useEffect(() => {
    if (sample) return;
    const poll = () => {
      if (document.visibilityState !== 'visible' || busy) return;
      void refreshWorkspace(businessDate);
    };
    const onQrUpdated = () => {
      void refreshWorkspace(businessDate);
    };
    const onOpenHeld = async (evt: Event) => {
      const heldId = (evt as CustomEvent<{ heldOrderId?: string }>).detail?.heldOrderId;
      if (!heldId) return;
      const latest = await refreshWorkspace(businessDate);
      const found = (latest?.heldOrders ?? data.heldOrders).find((h) => h.id === heldId);
      if (found) {
        await handleResumeHeld(found, cart.length === 0);
      }
    };
    const timer = window.setInterval(poll, 4000);
    window.addEventListener('focus', poll);
    window.addEventListener('fillings:qr-orders-updated', onQrUpdated);
    window.addEventListener('fillings:open-held-order', onOpenHeld);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', poll);
      window.removeEventListener('fillings:qr-orders-updated', onQrUpdated);
      window.removeEventListener('fillings:open-held-order', onOpenHeld);
    };
  }, [sample, businessDate, busy, cart.length]);

  const openedInitialRef = useRef(false);
  useEffect(() => {
    if (sample || !initialOpenOrderId || openedInitialRef.current) return;
    const target = initialData.heldOrders.find((h) => h.id === initialOpenOrderId);
    if (target) {
      openedInitialRef.current = true;
      void handleResumeHeld(target, true);
    }
  }, [sample, initialOpenOrderId, initialData.heldOrders]);

  function snapshot(id: string, number: string): SalesBillView {
    const activeHeld = data.heldOrders.find((h) => h.id === id);
    const regularSubtotalPaise = cart.reduce(
      (sum, l) => sum + Math.max(l.unitPricePaise, l.regularUnitPricePaise ?? l.unitPricePaise) * l.quantity,
      0,
    );
    return {
      id,
      billNumber: number,
      businessDate,
      channel: 'walk_in',
      customerId: linkedCustomer?.id ?? null,
      customerName: nameInput || null,
      customerPhone: phoneInput || null,
      orderType,
      subtotalPaise: itemSubtotalPaise,
      regularSubtotalPaise,
      discountType,
      discountInput: rawDiscInput,
      discountPaise,
      packagingChargePaise,
      paymentTender: tender,
      cashReceivedPaise: tender === 'cash' ? cashReceivedPaise : null,
      changePaise,
      loyaltyPointsRedeemed: redeemPoints,
      loyaltyDiscountPaise,
      orderSource: activeHeld?.orderSource ?? 'counter',
      guestInsight: activeHeld?.guestInsight ?? null,
      approvedCustomerDiscount: activeHeld?.approvedCustomerDiscount ?? null,
      totalPaise: payableTotalPaise,
      status: 'paid',
      paidAt: new Date().toISOString(),
      refund: null,
      items: cart.map((l) => ({
        id: l.key,
        menuItemId: l.itemId,
        sizeId: l.sizeId,
        itemName: l.itemName,
        sizeLabel: l.sizeLabel,
        addons: l.addonsSnapshot ?? data.addons.filter((a) => l.addonIds.includes(a.id)),
        comboComponents:
          l.comboComponentsSnapshot ??
          data.menuItems.find((i) => i.id === l.itemId)?.comboComponents ??
          [],
        prepNote: l.prepNote,
        quantity: l.quantity,
        unitPricePaise: l.unitPricePaise,
        regularUnitPricePaise: l.regularUnitPricePaise ?? l.unitPricePaise,
        lineTotalPaise: l.quantity * l.unitPricePaise,
      })),
    };
  }

  function validateOrder(skipStaleCheck = false, onStaleConfirmed?: () => void) {
    if (busy || !cart.length) return false;
    if (
      !Number.isFinite(rawDiscInput) ||
      rawDiscInput < 0 ||
      (discountType === 'percent' && rawDiscInput > 100) ||
      !document.querySelector<HTMLInputElement>('#disc-val')?.reportValidity()
    ) {
      setErrorMsg('Check the discount. Percentages must be between 0 and 100.');
      return false;
    }
    if (orderType === 'takeaway' && ['loading', 'error'].includes(scope) && !sample) {
      setErrorMsg('Wait for packaging settings to load, or refresh the counter.');
      return false;
    }
    if (
      cart.some(
        (l) =>
          l.agreedUnitPricePaise === undefined &&
          !l.itemId.startsWith('daily-pick:') &&
          !data.menuItems.find((i) => i.id === l.itemId)?.isEffectivelyAvailable,
      )
    ) {
      setErrorMsg('Remove or replace unavailable items before saving.');
      return false;
    }
    if (staleChanges.length && !skipStaleCheck) {
      setConfirmPrompt({
        title: 'Menu details changed',
        message: 'Menu items or prices changed while this order was open. Confirm you reviewed the updated order?',
        details: staleChanges,
        confirmLabel: 'Confirm & Continue',
        onConfirm: () => {
          onStaleConfirmed?.();
        },
      });
      return false;
    }
    return true;
  }

  async function submitCheckout(skipConfirm = false, skipStaleCheck = false) {
    if (!validateOrder(skipStaleCheck, () => void submitCheckout(false, true))) return;
    if (
      tender === 'cash' &&
      (!Number.isSafeInteger(cashReceivedPaise) || cashReceivedPaise < payableTotalPaise)
    ) {
      setErrorMsg('Cash received must cover the amount due.');
      return;
    }
    if (!skipConfirm) {
      setConfirmPrompt({
        title: `Confirm Payment & Close ${sample ? 'Sample ' : ''}Order`,
        message: `Do you want to confirm closing ${ticketLabel || (activeHeldId ? 'this active order' : 'this order')} and record ${formatInr(payableTotalPaise)} by ${tender.toUpperCase()}?`,
        details: [
          `${totalItemCount} item(s) · Amount due: ${formatInr(payableTotalPaise)}`,
          tender === 'cash'
            ? `Cash received: ${formatInr(cashReceivedPaise)} · Change due: ${formatInr(changePaise)}`
            : 'UPI payment confirmed at counter',
          'Once closed, this order cannot be edited.',
        ],
        confirmLabel: `Confirm & Pay ${formatInr(payableTotalPaise)}`,
        onConfirm: () => void submitCheckout(true, true),
      });
      return;
    }
    if (sample) {
      const bill = snapshot(
        activeHeldId ?? idempotencyKey,
        'DEMO-' + idempotencyKey.slice(0, 6).toUpperCase(),
      );
      const bills = [bill, ...data.bills];
      setData({ ...data, bills, heldOrders: data.heldOrders.filter((h) => h.id !== activeHeldId) });
      setHistoryBills(bills);
      setHistoryQuery('');
      resetOrder();
      setPrintJob(null);
      setReceiptBill(bill);
      setErrorMsg(null);
      setStatusMsg('Sample order closed. Find the receipt in Orders.');
      return;
    }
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
          heldVersion,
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
            slotChoiceIds: l.slotChoiceIds,
            quantity: l.quantity,
            prepNote: l.prepNote,
            expectedUnitPricePaise: l.unitPricePaise,
            agreedUnitPricePaise: l.agreedUnitPricePaise,
            regularUnitPricePaise: l.regularUnitPricePaise,
            offerId: l.offerId ?? null,
            offerHeadline: l.offerHeadline ?? null,
            mascotMeta: l.mascotMeta ?? null,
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
        window.dispatchEvent(new Event('fillings:qr-orders-updated'));
        await refreshWorkspace();
      }
    } catch {
      setErrorMsg('Connection error while saving bill. Press Pay again to retry safely.');
    } finally {
      setBusy(false);
    }
  }

  async function saveOrder(print?: 'kot' | 'both', skipStaleCheck = false) {
    if (!validateOrder(skipStaleCheck, () => void saveOrder(print, true))) return;
    if (redeemPoints > 0) {
      setErrorMsg('Apply loyalty points at payment. Clear redemption to save or print an unpaid order.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const draft = {
        ticketLabel: ticketLabel.trim() || nameInput.trim() || 'Guest',
        businessDate,
        orderType,
        packagingChargePaise,
        discountType,
        discountInput: rawDiscInput,
        customerId: linkedCustomer?.id ?? null,
        customerDraft: { phone: phoneInput, name: nameInput, address: addressInput, notes: notesInput },
        estimatedTotalPaise: payableTotalPaise,
        items: cart.map((l) => ({
          itemId: l.itemId,
          itemName: l.itemName,
          sizeId: l.sizeId,
          sizeLabel: l.sizeLabel,
          addonIds: l.addonIds,
          addonsSnapshot: l.addonsSnapshot,
          slotChoiceIds: l.slotChoiceIds,
          comboComponentsSnapshot: l.comboComponentsSnapshot,
          summaryText: l.summaryText,
          quantity: l.quantity,
          prepNote: l.prepNote,
          expectedUnitPricePaise: l.unitPricePaise,
          agreedUnitPricePaise: l.agreedUnitPricePaise,
          regularUnitPricePaise: l.regularUnitPricePaise,
          offerId: l.offerId ?? null,
          offerHeadline: l.offerHeadline ?? null,
          mascotMeta: l.mascotMeta ?? null,
        })),
      };
      let held: HeldOrderView;
      if (sample) {
        const now = new Date().toISOString();
        held = { ...draft, id: activeHeldId ?? 'hold-' + draftId, createdAt: now, updatedAt: now };
      } else {
        const res = await fetch('/api/sales/held', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...draft, id: activeHeldId ?? undefined, draftId, heldVersion }),
        });
        const body = await res.json();
        if (!res.ok || !body.heldOrder) throw new Error(body.error || 'Order not saved.');
        held = body.heldOrder;
      }
      setData((prev) => ({
        ...prev,
        heldOrders: [held, ...prev.heldOrders.filter((h) => h.id !== held.id)],
      }));
      setStatusMsg(
        `Saved ${held.ticketLabel} · ${held.orderNumber || '#' + held.id.slice(-6).toUpperCase()} in Orders. Still active and unpaid.`,
      );
      if (print) {
        const currentKotLines: KotLineSnapshot[] = cart.map((l) => ({
          lineKey: buildKotLineKey({
            itemId: l.itemId,
            sizeId: l.sizeId,
            addonIds: l.addonIds,
            slotChoiceIds: l.slotChoiceIds,
            comboComponents: l.comboComponentsSnapshot,
            prepNote: l.prepNote,
          }),
          itemName: l.itemName,
          sizeLabel: l.sizeLabel,
          addons: l.addonsSnapshot ?? data.addons.filter((a) => l.addonIds.includes(a.id)),
          comboComponents:
            l.comboComponentsSnapshot ??
            data.menuItems.find((i) => i.id === l.itemId)?.comboComponents ??
            [],
          prepNote: l.prepNote,
          quantity: l.quantity,
        }));
        const delta = computeKotDelta({
          currentLines: currentKotLines,
          printedLines: held.kotPrintedLines ?? [],
          kotPrintCount: held.kotPrintCount ?? 0,
        });

        let finalVersion = held.updatedAt;
        if (!sample && delta.mode !== 'none') {
          const kRes = await fetch(`/api/sales/held/${encodeURIComponent(held.id)}/kitchen`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              heldVersion: held.updatedAt,
              printedLines: currentKotLines,
            }),
          });
          if (kRes.ok) {
            const kj = (await kRes.json()) as {
              kotPrintCount: number;
              kotPrintedLines: KotLineSnapshot[];
              hasUnprintedChanges: boolean;
              updatedAt: string;
            };
            finalVersion = kj.updatedAt;
            setData((prev) => ({
              ...prev,
              heldOrders: prev.heldOrders.map((o) =>
                o.id === held.id
                  ? {
                      ...o,
                      kotPrintCount: kj.kotPrintCount,
                      kotPrintedLines: kj.kotPrintedLines,
                      hasUnprintedChanges: kj.hasUnprintedChanges,
                      lastGuestNote: '',
                      updatedAt: kj.updatedAt,
                    }
                  : o,
              ),
            }));
          }
        }

        setActiveHeldId(held.id);
        setHeldVersion(finalVersion);
        setStaleChanges([]);
        window.dispatchEvent(new Event('fillings:qr-orders-updated'));
        setPrintJob({
          both: print === 'both',
          updated: (held.kotPrintCount ?? 0) > 0,
          label: held.ticketLabel,
          delta,
          heldOrderId: held.id,
          heldVersion: finalVersion,
          currentKotLines,
        });
        setReceiptBill(snapshot(held.id, held.orderNumber || held.id.slice(-6).toUpperCase()));
      } else {
        resetOrder();
        setMobileCartOpen(false);
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Save failed. Check Orders before retrying.');
    } finally {
      setBusy(false);
    }
  }

  async function handleResumeHeld(held: HeldOrderView, skipConfirm = false) {
    if (busy) return;
    if (!skipConfirm && cart.length) {
      setConfirmPrompt({
        title: 'Replace unsaved counter order?',
        message: `Open "${held.ticketLabel}" and replace your unsaved items currently on the counter?`,
        confirmLabel: 'Open Saved Order',
        onConfirm: () => void handleResumeHeld(held, true),
      });
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStaleChanges([]);
    try {
      let body: { heldOrder: HeldOrderView; staleChanges?: string[] } = { heldOrder: held };
      if (!sample) {
        const res = await fetch(`/api/sales/held/${held.id}/resume`, { method: 'POST' });
        const json = await res.json();
        if (!res.ok || !json.heldOrder) throw new Error(json.error || 'Order unavailable.');
        body = json;
      }
      const latest = await refreshWorkspace();
      if (!latest?.migrationApplied) throw new Error('Menu unavailable. Reload Orders to retry.');
      const h = body.heldOrder;
      resetOrder();
      setBusinessDate(h.businessDate);
      setHeldVersion(h.updatedAt);
      setTicketLabel(h.ticketLabel);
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
        if (typeof line.agreedUnitPricePaise === 'number' || line.itemId.startsWith('daily-pick:')) {
          const chosenAddons = line.addonsSnapshot ?? [];
          const cleanNote = (line.prepNote ?? '').trim();
          rebuilt.push({
            key: buildKotLineKey(line),
            itemId: line.itemId,
            itemName: line.itemName || 'QR Item',
            sizeId: line.sizeId ?? null,
            sizeLabel: line.sizeLabel ?? null,
            addonIds: line.addonIds ?? [],
            addonLabels: chosenAddons.map((a) => a.name),
            addonsSnapshot: chosenAddons,
            slotChoiceIds: line.slotChoiceIds,
            comboComponentsSnapshot: line.comboComponentsSnapshot,
            summaryText: line.summaryText,
            prepNote: cleanNote,
            quantity: line.quantity,
            unitPricePaise: line.agreedUnitPricePaise ?? line.expectedUnitPricePaise ?? 0,
            agreedUnitPricePaise: line.agreedUnitPricePaise ?? line.expectedUnitPricePaise ?? 0,
            regularUnitPricePaise: line.regularUnitPricePaise ?? line.expectedUnitPricePaise ?? 0,
            offerId: line.offerId ?? null,
            offerHeadline: line.offerHeadline ?? null,
            mascotMeta: line.mascotMeta ?? null,
          });
          continue;
        }

        const item = latest.menuItems.find((i) => i.id === line.itemId);
        if (!item || !item.isEffectivelyAvailable) {
          rebuilt.push({
            key: crypto.randomUUID(),
            itemId: line.itemId,
            itemName: (item?.name ?? line.itemName ?? 'Removed item') + ' (unavailable)',
            sizeId: line.sizeId,
            sizeLabel: null,
            addonIds: line.addonIds,
            addonLabels: [],
            prepNote: line.prepNote ?? '',
            quantity: line.quantity,
            unitPricePaise: line.expectedUnitPricePaise ?? 0,
          });
          continue;
        }
        const size = line.sizeId ? item.sizes.find((s) => s.id === line.sizeId && !s.isArchived) : null;
        const basePaise = size ? size.effectiveWalkInPaise : item.walkInPricePaise;
        const chosenAddons = latest.addons.filter(
          (a) => (line.addonIds ?? []).includes(a.id) && a.isAvailable,
        );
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
      setStatusMsg(`Resumed "${h.ticketLabel}" (${h.orderNumber || '#' + h.id.slice(-6).toUpperCase()}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Resume failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleParkDraftAndOpenQr(qrOrder: HeldOrderView) {
    if (busy || sample) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      if (cart.length > 0 && !activeHeldId) {
        const res = await fetch('/api/sales/held', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            draftId,
            ticketLabel: ticketLabel.trim() || nameInput.trim() || 'Counter Draft',
            businessDate,
            orderType,
            packagingChargePaise,
            discountType,
            discountInput: rawDiscInput,
            customerId: linkedCustomer?.id ?? null,
            customerDraft: { phone: phoneInput, name: nameInput, address: addressInput, notes: notesInput },
            estimatedTotalPaise: payableTotalPaise,
            items: cart.map((l) => ({
              itemId: l.itemId,
              itemName: l.itemName,
              sizeId: l.sizeId,
              addonIds: l.addonIds,
              quantity: l.quantity,
              prepNote: l.prepNote,
              expectedUnitPricePaise: l.unitPricePaise,
            })),
          }),
        });
        if (!res.ok) throw new Error('Could not save your current counter draft first.');
      }
      setBusy(false);
      await handleResumeHeld(qrOrder, true);
    } catch (err) {
      setBusy(false);
      setErrorMsg(err instanceof Error ? err.message : 'Could not switch orders.');
    }
  }

  async function handleApplyQrDiscount(ruleId: string | null, reason: string) {
    if (!activeHeldId || !heldVersion || sample) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/sales/held/${encodeURIComponent(activeHeldId)}/discount`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ heldVersion, ruleId, approvedReason: reason }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        updatedAt?: string;
        discountType?: DiscountType;
        discountInput?: number;
      };
      if (!res.ok) throw new Error(body.error || 'Could not apply discount.');
      if (body.updatedAt) setHeldVersion(body.updatedAt);
      if (body.discountType) setDiscountType(body.discountType);
      setDiscountInputStr(body.discountInput && body.discountInput > 0 ? String(body.discountInput) : '');
      resetIdempotencyKey();
      await refreshWorkspace();
      setStatusMsg(ruleId ? 'Approved customer discount applied to order.' : 'Customer discount removed.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Discount action failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateKitchenStatus(nextStatus: KitchenStatus, cancelReason?: string) {
    if (!activeHeldId || !heldVersion || sample) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/sales/held/${encodeURIComponent(activeHeldId)}/kitchen`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ heldVersion, kitchenStatus: nextStatus, cancelReason }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        updatedAt?: string;
      };
      if (!res.ok) throw new Error(body.error || 'Could not update kitchen status.');
      if (body.updatedAt) setHeldVersion(body.updatedAt);
      window.dispatchEvent(new Event('fillings:qr-orders-updated'));
      await refreshWorkspace();
      setStatusMsg(`Order marked ${nextStatus}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Status update failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDiscardHeld(h: HeldOrderView, skipConfirm = false) {
    if (busy) return;
    if (!skipConfirm) {
      setConfirmPrompt({
        title: `Delete ${h.ticketLabel}?`,
        message: `Delete unpaid order ${h.ticketLabel} #${h.id.slice(-6).toUpperCase()}? This cannot be undone. Notify the kitchen if a KOT was already printed.`,
        confirmLabel: 'Delete Order',
        danger: true,
        onConfirm: () => void handleDiscardHeld(h, true),
      });
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      if (!sample) {
        const res = await fetch('/api/sales/held/' + h.id + '?version=' + encodeURIComponent(h.updatedAt), {
          method: 'DELETE',
        });
        if (!res.ok) throw new Error('Could not delete. Refresh Orders to check its status.');
      }
      if (activeHeldId === h.id) resetOrder();
      setData((prev) => ({ ...prev, heldOrders: prev.heldOrders.filter((o) => o.id !== h.id) }));
      setStatusMsg('Active order deleted.');
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Delete failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDayStatus(nextStatus: WalkInDayStatus, skipConfirm = false) {
    if (sample) return;
    if (!skipConfirm) {
      setConfirmPrompt({
        title: `Confirm ${nextStatus === 'closed' ? 'Close Day' : 'Confirmed ₹0'}`,
        message: `Update the counter register status for ${businessDate} to "${nextStatus.replace('_', ' ')}"?`,
        confirmLabel: 'Confirm Status',
        onConfirm: () => void handleDayStatus(nextStatus, true),
      });
      return;
    }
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
    if (sample || !refundTarget) return;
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

  function jumpToOrder(order: boolean) {
    setMobileCartOpen(order);
    const target = document.getElementById(order ? 'current-order' : 'counter-menu');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'start' });
  }

  const filteredMenu = data.menuItems.filter((item) => {
    if (categoryFilter !== 'all' && item.categoryId !== categoryFilter) return false;
    if (search.trim() !== '') {
      return item.name.toLowerCase().includes(search.trim().toLowerCase());
    }
    return true;
  });

  const canSave = !busy && cart.length > 0 && data.v2MigrationApplied;
  const totalItemCount = cart.reduce((s, l) => s + l.quantity, 0);

  return (
    <AppShell
      activePath="/sales"
      title="Sales & Counter"
      subtitle={`${sample ? 'Sample counter' : 'Live counter'} · ${businessDate} · ${data.dayStatus.replace('_', ' ')}`}
      controls={
        <>
          <div className="mode-toggle" role="tablist" onKeyDown={navigateTabs} aria-label="Counter views">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'new'}
              tabIndex={activeTab === 'new' ? 0 : -1}
              className={`mode-btn${activeTab === 'new' ? ' active' : ''}`}
              onClick={() => setActiveTab('new')}
            >
              New Order
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'orders'}
              tabIndex={activeTab === 'orders' ? 0 : -1}
              className={'mode-btn' + (activeTab === 'orders' ? ' active' : '')}
              onClick={() => {
                setActiveTab('orders');
                void searchHistory();
              }}
            >
              Orders ({data.heldOrders.length} active)
            </button>
          </div>
          <div className="control-group">
            <label htmlFor="sales-date">Date</label>
            <input
              id="sales-date"
              disabled={sample || busy || !!cart.length}
              type="date"
              value={businessDate}
              onChange={(e) => {
                setBusinessDate(e.target.value);
                refreshWorkspace(e.target.value);
              }}
            />
          </div>
          <button
            type="button"
            className="btn-secondary"
            disabled={sample || busy}
            onClick={() => handleDayStatus('closed')}
          >
            Close Day
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={sample || busy}
            onClick={() => handleDayStatus('confirmed_zero')}
          >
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
              {staleChanges.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {!errorMsg && staleChanges.length > 0 && (
        <div role="status" className="alert-banner warn">
          <strong>Review changes in resumed order:</strong>
          <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
            {staleChanges.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </div>
      )}
      {statusMsg && (
        <div role="status" className="alert-banner ok">
          {statusMsg}
        </div>
      )}

      {/* Non-destructive live QR order & guest-update alerts */}
      {(() => {
        const activeHeld = activeHeldId ? data.heldOrders.find((h) => h.id === activeHeldId) : undefined;
        const incomingAlerts = data.heldOrders.filter(
          (h) =>
            h.orderSource === 'qr' &&
            h.kitchenStatus !== 'cancelled' &&
            h.id !== activeHeldId &&
            (h.kotPrintCount === 0 || h.hasUnprintedChanges),
        );
        return (
          <>
            {activeHeld && heldVersion && activeHeld.updatedAt !== heldVersion && (
              <div
                role="alert"
                className="alert-banner warn"
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}
              >
                <span>
                  <strong>Guest updated open bill:</strong>{' '}
                  {activeHeld.lastGuestNote || 'Items were added on phone.'} Reload before printing or closing.
                </span>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ minHeight: 32, padding: '4px 12px', fontSize: '0.8rem' }}
                  onClick={() => void handleResumeHeld(activeHeld, true)}
                >
                  Sync Latest Order
                </button>
              </div>
            )}

            {incomingAlerts.map((qr) => (
              <div
                key={qr.id}
                role="status"
                className="alert-banner info"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                  flexWrap: 'wrap',
                  borderLeft: '4px solid var(--accent)',
                }}
              >
                <div>
                  <span
                    style={{
                      background: 'var(--accent)',
                      color: '#fff',
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      padding: '2px 8px',
                      borderRadius: 999,
                      marginRight: 8,
                    }}
                  >
                    {(qr.kotPrintCount ?? 0) === 0 ? 'New QR order' : 'Guest added items'}
                  </span>
                  <strong>
                    {qr.orderNumber || qr.ticketLabel} · {qr.ticketLabel}
                  </strong>{' '}
                  · {qr.items.reduce((s, l) => s + l.quantity, 0)} item(s) ·{' '}
                  <strong>{formatInr(qr.estimatedTotalPaise)}</strong>
                  {qr.lastGuestNote && (
                    <span style={{ color: 'var(--muted)', fontSize: '0.8rem', marginLeft: 8 }}>
                      ({qr.lastGuestNote})
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  {cart.length > 0 && !activeHeldId && (
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ minHeight: 32, padding: '4px 12px', fontSize: '0.78rem' }}
                      disabled={busy}
                      onClick={() => void handleParkDraftAndOpenQr(qr)}
                    >
                      Save Current Draft &amp; Open
                    </button>
                  )}
                  <button
                    type="button"
                    className={cart.length > 0 && !activeHeldId ? 'btn-secondary' : 'btn-primary'}
                    style={{ minHeight: 32, padding: '4px 12px', fontSize: '0.78rem' }}
                    disabled={busy}
                    onClick={() => void handleResumeHeld(qr)}
                  >
                    Open
                  </button>
                </div>
              </div>
            ))}
          </>
        );
      })()}

      {activeTab === 'new' && (
        <div className="pos-workspace counter-layout" inert={busy} aria-busy={busy}>
          {/* Left: Product List & Held Queue */}
          <div className="primary-stack" id="counter-menu" tabIndex={-1}>
            <header className="counter-menu-head">
              <div>
                <h2>Menu</h2>
                <p>{data.menuItems.length} items</p>
              </div>
              <button
                className="link-btn"
                type="button"
                onClick={() => {
                  setActiveTab('orders');
                  void searchHistory();
                }}
              >
                View orders →
              </button>
            </header>
            {(() => {
              const openQr = activeHeldId
                ? data.heldOrders.find((h) => h.id === activeHeldId && h.orderSource === 'qr')
                : undefined;
              return openQr ? (
                <div style={{ marginBottom: 10 }}>
                  <QrOrderInsightsCard
                    heldOrder={openQr}
                    busy={busy}
                    onApplyDiscount={handleApplyQrDiscount}
                    onUpdateStatus={handleUpdateKitchenStatus}
                  />
                </div>
              ) : null;
            })()}
            <div className="pos-toolbar">
              <SearchBar
                id="sales-search"
                label="Search the counter menu"
                value={search}
                onChange={setSearch}
              />

              <fieldset className="pos-cat-strip" aria-label="Menu categories">
                <button
                  type="button"
                  className={`pos-cat-pill${categoryFilter === 'all' ? ' active' : ''}`}
                  aria-pressed={categoryFilter === 'all'}
                  onClick={() => setCategoryFilter('all')}
                >
                  <CategoryIcon name="" />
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
                      aria-pressed={categoryFilter === cat.id}
                      onClick={() => setCategoryFilter(cat.id)}
                    >
                      <CategoryIcon name={cat.name} />
                      {cat.name}
                      <span style={{ opacity: 0.78, fontSize: '0.72rem' }}>({cnt})</span>
                    </button>
                  );
                })}
              </fieldset>
            </div>

            {filteredMenu.length === 0 ? (
              <div className="empty-box">No menu items match this filter.</div>
            ) : (
              <section className="dish-grid" aria-label="Counter menu">
                <PagedItems key={JSON.stringify([search, categoryFilter])}>
                  {filteredMenu.map((item) => {
                    const hasModifiers =
                      item.sizes.some((s) => !s.isArchived) ||
                      data.addons.some((a) => item.addonIds.includes(a.id) && a.isAvailable && !a.isArchived);
                    return (
                      <article
                        key={item.id}
                        className={`pos-dish-card${!item.isEffectivelyAvailable ? ' unavailable' : ''}`}
                      >
                        <div className="pos-dish-thumb">
                          <ProductImage name={item.name} photo={item.photoStorageId} />
                          <span
                            style={{
                              position: 'absolute',
                              top: 8,
                              left: 8,
                              background: 'var(--surface)',
                              color: 'var(--ink-secondary)',
                              fontSize: '0.68rem',
                              fontWeight: 700,
                              padding: '2px 8px',
                              borderRadius: 'var(--round)',
                              border: '1px solid var(--border)',
                            }}
                          >
                            {item.categoryName}
                          </span>
                        </div>

                        <div
                          style={{
                            padding: '12px 13px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 8,
                            flex: 1,
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 700, fontSize: '0.93rem', lineHeight: 1.25 }}>
                              {item.name}
                            </div>
                            {item.description && <p className="dish-description">{item.description}</p>}
                            {(hasModifiers || item.itemType === 'combo') && (
                              <div style={{ fontSize: '0.72rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                                {item.itemType === 'combo' ? 'Combo meal' : 'Customizable'}
                              </div>
                            )}
                          </div>

                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              marginTop: 'auto',
                              paddingTop: 4,
                              gap: 6,
                            }}
                          >
                            <strong
                              style={{
                                fontSize: '1rem',
                                fontWeight: 800,
                                color: 'var(--ink)',
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {formatInr(item.walkInPricePaise)}
                            </strong>

                            {!item.isEffectivelyAvailable ? (
                              <span className="status-pill pill-danger" style={{ fontSize: '0.7rem' }}>
                                {item.unavailableReason || 'Sold Out'}
                              </span>
                            ) : (
                              <button
                                type="button"
                                className="counter-add"
                                aria-label={`Add ${item.name}`}
                                disabled={!data.migrationApplied}
                                onClick={() => handleMenuCardClick(item)}
                              >
                                + Add
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </PagedItems>
              </section>
            )}
          </div>

          {/* Right: Persistent Current order Drawer */}
          <aside className="context-rail" id="current-order" tabIndex={-1} aria-label="Current order">
            <section className="panel pos-cart-panel">
              <div className="panel-header" style={{ marginBottom: 0, gap: 8, flexWrap: 'wrap' }}>
                <div style={{ minWidth: 0 }}>
                  <h2 className="panel-title">
                    Current order{' '}
                    <span style={{ fontWeight: 600, fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                      ({totalItemCount} {totalItemCount === 1 ? 'item' : 'items'})
                    </span>
                  </h2>
                  {activeHeldId && (
                    <p className="panel-sub" style={{ color: 'var(--accent-deep)', fontWeight: 600 }}>
                      {ticketLabel || 'Active tab'} · #{activeHeldId.slice(-6).toUpperCase()} · Active &amp; open
                    </p>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginLeft: 'auto' }}>
                  <fieldset
                    className="mode-toggle"
                    aria-label="Service type"
                    style={{ width: 'auto', padding: 2, gap: 2 }}
                  >
                    <button
                      type="button"
                      className={`mode-btn${orderType === 'dine_in' ? ' active' : ''}`}
                      style={{ padding: '4px 9px', fontSize: '0.75rem', minHeight: 28 }}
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
                      style={{ padding: '4px 9px', fontSize: '0.75rem', minHeight: 28 }}
                      onClick={() => {
                        setOrderType('takeaway');
                        setPackagingRupees('0');
                        resetIdempotencyKey();
                      }}
                    >
                      Takeaway
                    </button>
                  </fieldset>
                  {mobileCartOpen && (
                    <button
                      type="button"
                      className="link-btn"
                      style={{ minHeight: 30, padding: '3px 8px', fontSize: '0.76rem' }}
                      onClick={() => jumpToOrder(false)}
                    >
                      Menu
                    </button>
                  )}
                  {(cart.length > 0 || phoneInput || nameInput) && (
                    <button
                      type="button"
                      className="btn-danger"
                      style={{ minHeight: 30, padding: '3px 8px', fontSize: '0.74rem' }}
                      onClick={() => {
                        if (!cart.length) {
                          resetOrder();
                          return;
                        }
                        setConfirmPrompt({
                          title: 'Clear counter draft?',
                          message: 'Clear the items currently shown on the counter? Any saved open orders stay active in Orders.',
                          confirmLabel: 'Clear Draft',
                          danger: true,
                          onConfirm: () => resetOrder(),
                        });
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* Cart Items */}
              <div className="counter-cart-scroll">
                {cart.length === 0 ? (
                  <div className="empty-box" style={{ textAlign: 'center' }}>
                    Your order is empty. Choose + Add on a menu item.
                  </div>
                ) : (
                  cart.map((line) => (
                    <div
                      className="bill-line"
                      key={line.key}
                      style={{
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius-md)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <ProductImage
                        name={line.itemName}
                        photo={data.menuItems.find((item) => item.id === line.itemId)?.photoStorageId}
                      />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 700, fontSize: '0.82rem' }}>{line.itemName}</div>
                        {line.sizeLabel && (
                          <div style={{ color: 'var(--ink-muted)', fontSize: '0.72rem' }}>
                            Size: {line.sizeLabel}
                          </div>
                        )}
                        {line.addonLabels.length > 0 && (
                          <div style={{ color: 'var(--ink-muted)', fontSize: '0.72rem' }}>
                            + {line.addonLabels.join(', ')}
                          </div>
                        )}
                        {line.prepNote && (
                          <div
                            className="note-chip"
                            style={{ color: 'var(--accent-deep)', fontSize: '0.72rem' }}
                          >
                            Note: {line.prepNote}
                          </div>
                        )}
                        <div style={{ fontSize: '0.76rem', marginTop: 2, fontWeight: 600 }}>
                          {formatInr(line.unitPricePaise)} × {line.quantity} ={' '}
                          <strong>{formatInr(line.unitPricePaise * line.quantity)}</strong>
                        </div>
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'flex-end',
                          gap: 3,
                          flexShrink: 0,
                        }}
                      >
                        <div className="qty-stepper">
                          <button
                            type="button"
                            onClick={() => updateCartQty(line.key, -1)}
                            aria-label="Decrease quantity"
                          >
                            −
                          </button>
                          <span>{line.quantity}</span>
                          <button
                            type="button"
                            onClick={() => updateCartQty(line.key, 1)}
                            aria-label="Increase quantity"
                          >
                            +
                          </button>
                        </div>
                        <button
                          type="button"
                          className="link-btn"
                          style={{ minHeight: 22, padding: '1px 6px', fontSize: '0.68rem' }}
                          onClick={() => openLineEditor(line)}
                        >
                          Edit / Note
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 7, flexShrink: 0 }}>
                {/* Customer Box with Phone & Name Pop-down */}
                <div className="customer-pop-wrap">
                  {(linkedCustomer || phoneInput || nameInput) && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--ink-secondary)' }}>
                        Customer
                      </span>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={clearCustomerDraft}
                        style={{ minHeight: 20, padding: '1px 6px', fontSize: '0.68rem' }}
                      >
                        Switch to Guest
                      </button>
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    <input
                      type="tel"
                      inputMode="numeric"
                      placeholder="Guest phone (optional)"
                      aria-label="Customer phone"
                      value={phoneInput}
                      onChange={(e) => handlePhoneChange(e.target.value)}
                      className="field-input"
                      style={{ minHeight: 32, padding: '3px 8px', fontSize: '0.78rem' }}
                    />
                    <input
                      type="text"
                      placeholder="Guest name"
                      aria-label="Customer name"
                      value={nameInput}
                      onChange={(e) => handleNameChange(e.target.value)}
                      className="field-input"
                      style={{ minHeight: 32, padding: '3px 8px', fontSize: '0.78rem' }}
                    />
                  </div>

                  {linkedCustomer && (
                    <div
                      className="status-pill pill-accent"
                      style={{ justifyContent: 'space-between', width: '100%', padding: '3px 8px', fontSize: '0.72rem' }}
                    >
                      <span>
                        {linkedCustomer.name} · {linkedCustomer.lastVisitDate ?? 'First visit'}
                      </span>
                      <strong>{linkedCustomer.loyaltyBalance ?? 0} pts</strong>
                    </div>
                  )}

                  {nameSuggestions.length > 0 && !linkedCustomer && (
                    <div className="customer-popdown" role="listbox" aria-label="Matching customers">
                      {nameSuggestions.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          role="option"
                          aria-selected={false}
                          className="link-btn"
                          style={{
                            justifyContent: 'space-between',
                            width: '100%',
                            fontSize: '0.76rem',
                            minHeight: 30,
                            padding: '4px 8px',
                            border: 0,
                          }}
                          onClick={() => {
                            setLinkedCustomer(s);
                            setPhoneInput(s.phoneDisplay);
                            setNameInput(s.name);
                            setNameSuggestions([]);
                            setPhoneConflict(null);
                            resetIdempotencyKey();
                          }}
                        >
                          <span>
                            <strong>{s.name}</strong> ({s.phoneDisplay})
                          </span>
                          <span style={{ color: 'var(--accent-deep)', fontWeight: 700 }}>{s.loyaltyBalance ?? 0} pts</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {phoneConflict && (
                    <div
                      className="alert-banner warn"
                      style={{
                        padding: '5px 8px',
                        fontSize: '0.73rem',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <span>
                        Phone belongs to <strong>{phoneConflict.name}</strong>
                      </span>
                      <button
                        type="button"
                        className="link-btn"
                        style={{ minHeight: 24, padding: '1px 7px', fontSize: '0.7rem' }}
                        onClick={() => {
                          setLinkedCustomer(phoneConflict);
                          setNameInput(phoneConflict.name);
                          setPhoneInput(phoneConflict.phoneDisplay);
                          setPhoneConflict(null);
                          setNameSuggestions([]);
                          resetIdempotencyKey();
                        }}
                      >
                        Use Existing
                      </button>
                    </div>
                  )}

                  <details style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                    <summary style={{ cursor: 'pointer' }}>Optional address &amp; private notes</summary>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 4 }}>
                      <input
                        aria-label="Customer address"
                        type="text"
                        placeholder="Address"
                        value={addressInput}
                        onChange={(e) => setAddressInput(e.target.value)}
                        className="field-input"
                        style={{ minHeight: 30, padding: '3px 7px', fontSize: '0.76rem' }}
                      />
                      <input
                        aria-label="Private customer note"
                        type="text"
                        placeholder="Private note"
                        value={notesInput}
                        onChange={(e) => setNotesInput(e.target.value)}
                        className="field-input"
                        style={{ minHeight: 30, padding: '3px 7px', fontSize: '0.76rem' }}
                      />
                    </div>
                  </details>
                </div>

                {/* Discount / Packaging / Loyalty */}
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                    background: 'var(--surface-muted)',
                    padding: '6px 9px',
                    borderRadius: 'var(--radius-sm)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      gap: 6,
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: '0.76rem',
                    }}
                  >
                    <label htmlFor="disc-val" style={{ fontWeight: 600 }}>
                      Discount
                    </label>
                    <div style={{ display: 'flex', gap: 5 }}>
                      <select
                        aria-label="Discount type"
                        value={discountType}
                        onChange={(e) => {
                          setDiscountType(e.target.value as DiscountType);
                          resetIdempotencyKey();
                        }}
                        className="field-select"
                        style={{ minHeight: 30, padding: '2px 6px', fontSize: '0.76rem', width: 'auto' }}
                      >
                        <option value="flat">₹ Flat</option>
                        <option value="percent">% Pct</option>
                      </select>
                      <input
                        id="disc-val"
                        max={discountType === 'percent' ? 100 : undefined}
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
                        style={{ minHeight: 30, width: 76, padding: '2px 6px', fontSize: '0.78rem' }}
                      />
                    </div>
                  </div>

                  {orderType === 'takeaway' && (
                    <div
                      style={{
                        display: 'flex',
                        gap: 6,
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        fontSize: '0.76rem',
                      }}
                    >
                      <label htmlFor="pkg-charge" style={{ fontWeight: 600 }}>
                        Packaging (₹)
                      </label>
                      <select
                        disabled={!sample && (scope === 'loading' || scope === 'error')}
                        id="pkg-charge"
                        className="field-select"
                        style={{ minHeight: 30, padding: '2px 6px', fontSize: '0.76rem', width: 'auto', maxWidth: '70%' }}
                        value={packagingRupees}
                        onChange={(e) => {
                          setPackagingRupees(e.target.value);
                          resetIdempotencyKey();
                        }}
                      >
                        <option value="0">No charge</option>
                        {options.map((o) => (
                          <option key={o.paise} value={String(o.paise / 100)}>
                            {o.label} · {formatInr(o.paise)}
                          </option>
                        ))}
                        {Number(packagingRupees) > 0 &&
                          !options.some((o) => o.paise === Math.round(Number(packagingRupees) * 100)) && (
                            <option value={packagingRupees}>Saved charge · ₹{packagingRupees}</option>
                          )}
                      </select>
                    </div>
                  )}

                  {linkedCustomer &&
                    data.loyaltySettings.isEnabled &&
                    (linkedCustomer.loyaltyBalance ?? 0) >= data.loyaltySettings.minRedeemPoints && (
                      <div
                        style={{
                          display: 'flex',
                          gap: 6,
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontSize: '0.76rem',
                        }}
                      >
                        <label htmlFor="redeem-pts" style={{ fontWeight: 600 }}>
                          Redeem pts ({linkedCustomer.loyaltyBalance})
                        </label>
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
                          style={{ minHeight: 30, width: 84, padding: '2px 6px', fontSize: '0.78rem' }}
                        />
                      </div>
                    )}
                </div>

                {/* Payment Summary */}
                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 4 }}>
                  {(discountPaise > 0 || packagingChargePaise > 0 || loyaltyDiscountPaise > 0) && (
                    <div className="metric-row" style={{ padding: '2px 0', fontSize: '0.8rem' }}>
                      <span>Item Subtotal</span>
                      <span>{formatInr(itemSubtotalPaise)}</span>
                    </div>
                  )}
                  {discountPaise > 0 && (
                    <div className="metric-row" style={{ padding: '2px 0', fontSize: '0.8rem', color: 'var(--ok)' }}>
                      <span>Discount</span>
                      <span>−{formatInr(discountPaise)}</span>
                    </div>
                  )}
                  {packagingChargePaise > 0 && (
                    <div className="metric-row" style={{ padding: '2px 0', fontSize: '0.8rem' }}>
                      <span>Packaging (Takeaway)</span>
                      <span>+{formatInr(packagingChargePaise)}</span>
                    </div>
                  )}
                  {loyaltyDiscountPaise > 0 && (
                    <div className="metric-row" style={{ padding: '2px 0', fontSize: '0.8rem', color: 'var(--ok)' }}>
                      <span>Loyalty ({redeemPoints} pts)</span>
                      <span>−{formatInr(loyaltyDiscountPaise)}</span>
                    </div>
                  )}
                  <div
                    className="metric-row bill-total"
                    style={{ fontSize: '1.05rem', padding: '4px 0 2px' }}
                  >
                    <strong>Amount Due</strong>
                    <strong style={{ color: 'var(--accent-deep)' }}>{formatInr(payableTotalPaise)}</strong>
                  </div>
                </div>

                <fieldset className="mode-toggle" aria-label="Payment tender" style={{ width: '100%' }}>
                  <button
                    type="button"
                    className={`mode-btn${tender === 'cash' ? ' active' : ''}`}
                    style={{ flex: 1, padding: '4px 10px' }}
                    onClick={() => {
                      setTender('cash');
                      resetIdempotencyKey();
                    }}
                  >
                    Cash
                  </button>
                  <button
                    type="button"
                    className={`mode-btn${tender === 'upi' ? ' active' : ''}`}
                    style={{ flex: 1, padding: '4px 10px' }}
                    onClick={() => {
                      setTender('upi');
                      resetIdempotencyKey();
                    }}
                  >
                    UPI
                  </button>
                </fieldset>

                {tender === 'cash' ? (
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <input
                      id="cash-received"
                      type="number"
                      min="0"
                      step="0.01"
                      aria-label="Cash received in rupees"
                      placeholder={`Exact ${payableTotalPaise / 100}`}
                      value={cashReceivedRupees}
                      onChange={(e) => {
                        setCashReceivedRupees(e.target.value);
                        resetIdempotencyKey();
                      }}
                      className="field-input"
                      style={{ minHeight: 34, flex: 1, fontSize: '0.8rem', padding: '4px 8px' }}
                    />
                    <span className="status-pill pill-amber">{formatInr(changePaise)} change</span>
                  </div>
                ) : (
                  <label
                    style={{
                      fontSize: '0.78rem',
                      display: 'flex',
                      gap: 6,
                      alignItems: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={upiConfirmed}
                      onChange={(e) => setUpiConfirmed(e.target.checked)}
                      style={{ accentColor: 'var(--accent)', width: 15, height: 15 }}
                    />
                    I confirm UPI payment of <strong>{formatInr(payableTotalPaise)}</strong> was received
                  </label>
                )}

                <div className="counter-actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={!canSave}
                    onClick={() => saveOrder('kot')}
                  >
                    Print KOT only
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={!canSave}
                    onClick={() => saveOrder('both')}
                  >
                    Print KOT + bill
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={!canSave}
                    onClick={() => saveOrder()}
                  >
                    Save active order
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={
                      !cart.length || busy || !data.migrationApplied || (tender === 'upi' && !upiConfirmed)
                    }
                    onClick={() => submitCheckout()}
                  >
                    {busy ? 'Saving…' : 'Pay & close order'}
                  </button>
                </div>
              </div>
            </section>
          </aside>
        </div>
      )}

      {activeTab === 'orders' && (
        <section className="panel" aria-label="Active orders">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Active orders ({data.heldOrders.length})</h2>
              <p className="panel-sub">Open an order to add items, print or take payment.</p>
            </div>
          </div>
          {data.heldOrders.length === 0 ? (
            <div className="empty-box">No active orders.</div>
          ) : (
            <div className="attention-list">
              {data.heldOrders.map((h) => (
                <div
                  key={h.id}
                  className="attention-item"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      {h.orderSource === 'qr' && (
                        <span className="status-pill pill-accent" style={{ fontSize: '0.68rem', padding: '1px 7px' }}>
                          QR
                        </span>
                      )}
                      <strong>
                        {h.orderNumber ? `${h.orderNumber} · ` : ''}
                        {h.ticketLabel} · #{h.id.slice(-6).toUpperCase()}
                      </strong>{' '}
                      · {h.orderType === 'takeaway' ? 'Takeaway' : 'Dine-in'}
                      {h.kitchenStatus && (
                        <span className="status-pill pill-muted" style={{ fontSize: '0.68rem', padding: '1px 7px', textTransform: 'capitalize' }}>
                          {h.kitchenStatus}
                        </span>
                      )}
                      {h.hasUnprintedChanges && (
                        <span className="status-pill pill-warn" style={{ fontSize: '0.68rem', padding: '1px 7px' }}>
                          Needs KOT
                        </span>
                      )}
                    </div>
                    <div className="attention-item-detail">
                      {h.items.reduce((s, l) => s + l.quantity, 0)} item(s) · Est.{' '}
                      {formatInr(h.estimatedTotalPaise)} ·{' '}
                      {new Date(h.updatedAt).toLocaleTimeString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      {h.guestInsight?.firstVisit?.status === 'first_visit' && ' · First visit (self-reported)'}
                      {h.guestInsight?.discovery?.labelSnapshot &&
                        ` · ${h.guestInsight.discovery.labelSnapshot}`}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ minHeight: 34, padding: '4px 12px' }}
                      disabled={busy}
                      onClick={() => handleResumeHeld(h)}
                    >
                      Open order
                    </button>
                    <button
                      type="button"
                      className="btn-danger"
                      style={{ minHeight: 34, padding: '4px 12px' }}
                      disabled={busy}
                      onClick={() => handleDiscardHeld(h)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {activeTab === 'orders' && (
        <section className="panel" aria-label="Bill history">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Previous orders</h2>
              <p className="panel-sub">
                Showing up to 500 closed orders across all dates. Search by bill, order ID, customer or phone.
              </p>
            </div>
            <div className="control-group">
              <label htmlFor="hist-search">Search</label>
              <SearchBar
                id="hist-search"
                label="Bill number, name or phone"
                value={historyQuery}
                onChange={(value) => {
                  setHistoryQuery(value);
                  searchHistory(value);
                }}
              />
            </div>
          </div>

          {historyBills.length > 0 && (() => {
            const paid = historyBills.filter((b) => b.status === 'paid');
            const totalPaise = paid.reduce((s, b) => s + b.totalPaise, 0);
            const cashPaise = paid.filter((b) => b.paymentTender === 'cash').reduce((s, b) => s + b.totalPaise, 0);
            const upiPaise = paid.filter((b) => b.paymentTender === 'upi').reduce((s, b) => s + b.totalPaise, 0);
            return (
              <section className="kpi-grid" style={{ marginBottom: 14 }}>
                <div className="kpi-card">
                  <div className="kpi-label"><span>Listed Paid Bills</span></div>
                  <div className="kpi-value">{paid.length}</div>
                  <div className="kpi-sub">{historyBills.length} total rows shown</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label"><span>Cash Sales</span></div>
                  <div className="kpi-value">{formatInr(cashPaise)}</div>
                  <div className="kpi-sub">{paid.filter((b) => b.paymentTender === 'cash').length} cash bills</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label"><span>UPI Sales</span></div>
                  <div className="kpi-value">{formatInr(upiPaise)}</div>
                  <div className="kpi-sub">{paid.filter((b) => b.paymentTender === 'upi').length} UPI bills</div>
                </div>
                <div className="kpi-card hero-amber">
                  <div className="kpi-label"><span>Total Shown Sales</span></div>
                  <div className="kpi-value">{formatInr(totalPaise)}</div>
                  <div className="kpi-sub">Walk-in Cash + UPI</div>
                </div>
              </section>
            );
          })()}

          {historyBills.length === 0 ? (
            <div className="empty-box">No matching bills found.</div>
          ) : (
            <section className="table-wrapper" tabIndex={0} aria-label="Bill history table">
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
                <PagedItems key={historyQuery} table columns={7}>
                  {historyBills.map((bill) => (
                    <tr key={bill.id}>
                      <td>
                        <strong>{bill.billNumber}</strong>
                        {bill.id.startsWith('hold-') && (
                          <small className="order-code">Order #{bill.id.slice(-6).toUpperCase()}</small>
                        )}
                      </td>
                      <td>{bill.businessDate}</td>
                      <td>{bill.customerName ? `${bill.customerName} (${bill.customerPhone})` : 'Guest'}</td>
                      <td style={{ textTransform: 'uppercase' }}>{bill.paymentTender}</td>
                      <td>
                        <span className={`status-pill ${bill.status === 'paid' ? 'pill-ok' : 'pill-warn'}`}>
                          {bill.status === 'paid' ? 'Paid' : 'Refunded'}
                        </span>
                      </td>
                      <td className="num">
                        <strong>{formatInr(bill.totalPaise)}</strong>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="link-btn"
                            style={{ minHeight: 32, padding: '3px 10px' }}
                            onClick={() => setReceiptBill(bill)}
                          >
                            Reprint
                          </button>
                          {!sample && bill.status === 'paid' && (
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
                </PagedItems>
              </table>
            </section>
          )}
        </section>
      )}

      {activeTab === 'new' && (
        <div className="mobile-cart-bar">
          <div>
            <strong>{totalItemCount} item(s)</strong> · {formatInr(payableTotalPaise)}
          </div>
          <button
            type="button"
            className="btn-primary"
            style={{ minHeight: 34, padding: '5px 14px' }}
            onClick={() => jumpToOrder(!mobileCartOpen)}
          >
            {mobileCartOpen ? 'View menu' : 'View order'}
          </button>
        </div>
      )}

      {/* Modifier / Prep Note Picker */}
      {pickingItem && (
        <dialog
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={() => setPickingItem(null)}
          className="detail-dialog"
          aria-labelledby="pick-title"
        >
          <div className="dialog-head">
            <h1 id="pick-title">{editingLineKey ? `Edit ${pickingItem.name}` : pickingItem.name}</h1>
            <button type="button" className="link-btn" onClick={() => setPickingItem(null)}>
              Cancel
            </button>
          </div>
          <div className="dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="pick-summary">
              <ProductImage name={pickingItem.name} photo={pickingItem.photoStorageId} />
              <div>
                <strong>{formatInr(pickingItem.walkInPricePaise)}</strong>
                <p>{pickingItem.categoryName}</p>
                {pickingItem.description}
              </div>
            </div>
            {pickingItem.sizes.filter((s) => !s.isArchived).length > 0 && (
              <div>
                <div className="field-label" style={{ marginBottom: 6 }}>
                  Size
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {pickingItem.sizes
                    .filter((s) => !s.isArchived)
                    .map((s) => (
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

            {data.addons.filter((a) => pickingItem.addonIds.includes(a.id) && a.isAvailable && !a.isArchived)
              .length > 0 && (
              <div>
                <div className="field-label" style={{ marginBottom: 6 }}>
                  Add-ons
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {data.addons
                    .filter((a) => pickingItem.addonIds.includes(a.id) && a.isAvailable && !a.isArchived)
                    .map((addon) => (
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
                        <span style={{ fontSize: '0.84rem' }}>
                          {addon.name} (+{formatInr(addon.pricePaise)})
                        </span>
                      </label>
                    ))}
                </div>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '100px 1fr', gap: 12 }}>
              <div className="field-group">
                <label htmlFor="pick-qty" className="field-label">
                  Quantity
                </label>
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
                <label htmlFor="pick-note" className="field-label">
                  Preparation Note (optional)
                </label>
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
                applyLineToCart(
                  pickingItem,
                  pickedSizeId,
                  pickedAddonIds,
                  pickedQty,
                  pickedPrepNote,
                  editingLineKey,
                );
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
        onClose={() => {
          setReceiptBill(null);
          setPrintJob(null);
        }}
      >
        <div className="dialog-head no-print">
          <h1 id="receipt-title">
            {printJob ? (printJob.both ? 'Kitchen ticket and unpaid bill' : 'Kitchen ticket') : 'Receipt'} ·{' '}
            {receiptBill?.billNumber}
          </h1>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {printJob && printJob.delta && printJob.delta.mode !== 'reprint' && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() =>
                  setPrintJob((pj) =>
                    pj && pj.currentKotLines
                      ? {
                          ...pj,
                          delta: computeKotDelta({
                            currentLines: pj.currentKotLines,
                            printedLines: pj.currentKotLines,
                            kotPrintCount: 1,
                            forceFullReprint: true,
                          }),
                        }
                      : pj,
                  )
                }
              >
                Deliberate Full Reprint
              </button>
            )}
            {printJob && printJob.heldOrderId && printJob.heldVersion && !sample && (
              <button
                type="button"
                className="btn-danger"
                onClick={async () => {
                  const res = await fetch(
                    `/api/sales/held/${encodeURIComponent(printJob.heldOrderId!)}/kitchen`,
                    {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        heldVersion: printJob.heldVersion,
                        markPrintFailed: true,
                      }),
                    },
                  );
                  if (res.ok) {
                    const j = (await res.json()) as { updatedAt: string };
                    setHeldVersion(j.updatedAt);
                    setErrorMsg('Print marked as NOT sent — tap Print KOT to retry safely.');
                    setReceiptBill(null);
                    await refreshWorkspace();
                  }
                }}
              >
                Print Failed? Retry Later
              </button>
            )}
            <button type="button" className="btn-primary" onClick={() => window.print()}>
              Print ({data.receiptSettings.paperWidth})
            </button>
            <button type="button" className="link-btn" onClick={() => setReceiptBill(null)}>
              Close
            </button>
          </div>
        </div>
        <div className="dialog-body">
          {receiptBill && printJob && (
            <KitchenTicket
              bill={receiptBill}
              settings={data.receiptSettings}
              sample={sample}
              updated={printJob.updated}
              label={printJob.label}
              delta={printJob.delta}
            />
          )}
          {receiptBill && (!printJob || printJob.both) && (
            <ReceiptPreview
              bill={receiptBill}
              settings={data.receiptSettings}
              unpaid={!!printJob}
              sample={sample}
            />
          )}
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
          <button type="button" className="link-btn" onClick={() => setRefundTarget(null)}>
            Cancel
          </button>
        </div>
        <div className="dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {refundTarget && (
            <>
              <p style={{ margin: 0, fontSize: '0.88rem' }}>
                Original bill total: <strong>{formatInr(refundTarget.totalPaise)}</strong>. No money or
                loyalty points are reversed until you confirm below.
              </p>
              <div className="field-group">
                <label htmlFor="ref-tender" className="field-label">
                  Refund Tender
                </label>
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
                  <input
                    type="checkbox"
                    checked={refundUpiConfirmed}
                    onChange={(e) => setRefundUpiConfirmed(e.target.checked)}
                  />
                  <span style={{ fontSize: '0.84rem' }}>
                    I confirm I sent the UPI refund of {formatInr(refundTarget.totalPaise)} manually
                  </span>
                </label>
              )}
              <div className="field-group">
                <label htmlFor="ref-reason" className="field-label">
                  Refund Reason (required)
                </label>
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

      {/* Custom In-App Confirmation Dialog */}
      <dialog
        ref={confirmDialogRef}
        className="detail-dialog no-print"
        aria-labelledby="sales-confirm-title"
        onClose={() => setConfirmPrompt(null)}
        onClick={(e) => {
          if (e.target === confirmDialogRef.current) setConfirmPrompt(null);
        }}
        style={{ maxWidth: 440 }}
      >
        {confirmPrompt && (
          <>
            <div className="dialog-head">
              <h1 id="sales-confirm-title">{confirmPrompt.title}</h1>
              <button type="button" className="link-btn" onClick={() => setConfirmPrompt(null)}>
                Cancel
              </button>
            </div>
            <div className="dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p style={{ margin: 0, fontSize: '0.94rem', lineHeight: 1.45, color: 'var(--ink)' }}>
                {confirmPrompt.message}
              </p>
              {confirmPrompt.details && confirmPrompt.details.length > 0 && (
                <div
                  style={{
                    background: 'var(--surface-muted)',
                    border: '1px solid var(--border)',
                    borderRadius: 10,
                    padding: '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    fontSize: '0.84rem',
                    color: 'var(--ink-secondary)',
                  }}
                >
                  {confirmPrompt.details.map((line, i) => (
                    <div key={i} style={{ fontWeight: i === 0 ? 700 : 500 }}>
                      {line}
                    </div>
                  ))}
                </div>
              )}
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ minHeight: 40 }}
                  onClick={() => setConfirmPrompt(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className={confirmPrompt.danger ? 'btn-danger' : 'btn-primary'}
                  style={{ minHeight: 40, fontWeight: 700 }}
                  disabled={busy}
                  onClick={() => {
                    const action = confirmPrompt.onConfirm;
                    setConfirmPrompt(null);
                    action();
                  }}
                >
                  {confirmPrompt.confirmLabel}
                </button>
              </div>
            </div>
          </>
        )}
      </dialog>
    </AppShell>
  );
}
