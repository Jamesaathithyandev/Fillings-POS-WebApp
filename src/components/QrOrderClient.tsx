'use client';

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { DEFAULT_PUBLIC_QR_CHECKOUT } from '@/backend/modules/qrCheckout/insights';
import type { PublicQrCatalog, PublicQrOffer } from '@/backend/modules/menu/types';
import type {
  MascotSuggestionMeta,
  QrTelemetryEventInput,
} from '@/backend/modules/qrManagement/types';
import type {
  PublicGuestOrderItemInput,
  PublicGuestOrderView,
} from '@/backend/modules/sales/qrIntegration';
import {
  addOrMergeCartLine,
  applyCartDriftConfirmation,
  applyCartUpgrade,
  computeItemPricing,
  createEmptyQrCartState,
  detectCartDrift,
  dietaryLabel,
  findCartUpgradeOpportunity,
  recommendFromPreferences,
  undoCartUpgrade,
  verifyUpgradeBeforeAccept,
  type CartSelection,
  type GuidedPreferences,
  type QrAppliedPromo,
  type QrCartState,
  type UpgradeOpportunity,
} from '@/lib/qrCartLogic';
import {
  formatRupees,
  type DemoCategory,
  type DemoMenuItem,
  type QrEntryType,
  type QrVisitAttribution,
} from '@/lib/qrDemoMenu';
import { buildQrSvgString } from '@/lib/qrSvg';
import '@/app/order/order.css';

const CART_STORAGE_KEY = 'fillings_qr_cart_v1';
const GREETING_STORAGE_KEY = 'fillings_qr_greeted_v1';

interface QrOrderClientProps {
  entryType: QrEntryType;
  initialTableCode: string | null;
  initialCampaignCode: string | null;
  previewOrigin: string;
  initialCatalog: PublicQrCatalog;
  isAdminPreview?: boolean;
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `qr_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

function formatKitchenStatusLabel(order: PublicGuestOrderView): string {
  if (order.isPaid) return order.kitchenStatus === 'cancelled' ? 'Refunded / Closed' : 'Paid & Closed';
  switch (order.kitchenStatus) {
    case 'preparing':
      return 'Preparing';
    case 'ready':
      return 'Ready';
    case 'cancelled':
      return 'Cancelled';
    case 'placed':
    default:
      return 'Placed · Sent to Counter';
  }
}

function kitchenStatusTone(order: PublicGuestOrderView): { bg: string; color: string; border: string } {
  if (order.isPaid) {
    return { bg: '#ecfdf5', color: '#065f46', border: '#6ee7b7' };
  }
  switch (order.kitchenStatus) {
    case 'preparing':
      return { bg: '#fffbeb', color: '#92400e', border: '#fcd34d' };
    case 'ready':
      return { bg: '#ecfdf5', color: '#047857', border: '#34d399' };
    case 'cancelled':
      return { bg: '#fef2f2', color: '#991b1b', border: '#fca5a5' };
    case 'placed':
    default:
      return { bg: 'var(--qr-blush-soft)', color: 'var(--qr-cherry-deep)', border: 'var(--qr-cherry)' };
  }
}

function toClientItems(catalog: PublicQrCatalog): DemoMenuItem[] {
  return catalog.items.map((item) => ({
    id: item.id,
    kind: item.kind,
    categoryId: item.categoryId,
    name: item.name,
    description: item.description,
    photo: item.photo,
    dietary: item.dietary,
    allergens: item.allergens,
    pairRole: item.pairRole,
    badge: item.badge,
    isSpecial: item.isSpecial,
    pricePaise: item.pricePaise,
    regularPricePaise: item.regularPricePaise,
    isAvailable: item.isAvailable,
    unavailableReason: item.unavailableReason,
    moodTags: item.kind === 'combo' ? ['meal', 'coffee_sweet'] : ['meal', 'light'],
    sizes: item.sizes,
    addons: item.addons,
    comboSlots: item.comboSlots,
    fixedComponentsSummary: item.fixedComponentsSummary,
    upgradeFromItemIds: item.upgradeFromItemIds,
  }));
}

function defaultSelectionForItem(item: DemoMenuItem): CartSelection {
  const slotChoiceIds: Record<string, string> = {};
  if (item.comboSlots) {
    for (const slot of item.comboSlots) {
      const def =
        slot.choices.find((c) => c.isDefault && c.isAvailable !== false) ??
        slot.choices.find((c) => c.isAvailable !== false) ??
        slot.choices[0];
      if (def) slotChoiceIds[slot.id] = def.itemId;
    }
  }
  return {
    sizeId: item.sizes?.[0]?.id ?? null,
    slotChoiceIds,
    addonIds: [],
    prepNote: '',
  };
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function makeInitialAttribution(
  entryType: QrEntryType,
  tableCode: string | null,
  campaignCode: string | null,
): QrVisitAttribution {
  return {
    entryType,
    tableCode,
    campaignCode,
    orderChannel:
      entryType === 'campaign'
        ? 'qr_campaign'
        : tableCode
          ? 'qr_table'
          : 'qr_takeaway',
    discoveryState: 'unanswered',
    discoverySource: null,
    discoveryLabelSnapshot: null,
    discoveryOtherText: null,
    firstVisit: null,
  };
}

export default function QrOrderClient({
  entryType,
  initialTableCode,
  initialCampaignCode,
  previewOrigin,
  initialCatalog,
  isAdminPreview = false,
}: QrOrderClientProps) {
  const titleId = useId();
  const drawerRef = useRef<HTMLDialogElement>(null);
  const itemDialogRef = useRef<HTMLDialogElement>(null);
  const cartDialogRef = useRef<HTMLDialogElement>(null);
  const assistantDialogRef = useRef<HTMLDialogElement>(null);
  const qrCardDialogRef = useRef<HTMLDialogElement>(null);
  const orderStatusDialogRef = useRef<HTMLDialogElement>(null);
  const submitInFlightRef = useRef(false);

  const offersRegionRef = useRef<HTMLElement>(null);
  const offersTrackRef = useRef<HTMLDivElement>(null);
  const savedBrowseScrollRef = useRef(0);
  const scrollProgrammaticRef = useRef(false);

  const [catalog, setCatalog] = useState<PublicQrCatalog>(initialCatalog);

  // Browse vs Category vertical view
  const [activeCategoryView, setActiveCategoryView] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Mascot greeting & guided waiter
  const [showWelcomePopup, setShowWelcomePopup] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantView, setAssistantView] = useState<'menu' | 'whats_new'>('menu');
  const [guideStep, setGuideStep] = useState<0 | 1 | 2 | 3>(0);
  const [guideDone, setGuideDone] = useState(false);
  const [prefs, setPrefs] = useState<GuidedPreferences>({
    appetite: 'skip',
    dietary: 'any',
    excludeAllergens: [],
    budget: 'any',
  });
  const [nearCartSuggestionHiddenForKey, setNearCartSuggestionHiddenForKey] = useState<string | null>(null);
  const [upgradeBusy, setUpgradeBusy] = useState(false);

  // Offers carousel
  const [activeOfferIdx, setActiveOfferIdx] = useState(0);
  const [carouselPaused, setCarouselPaused] = useState(false);
  const [carouselInteracting, setCarouselInteracting] = useState(false);
  const [carouselInView, setCarouselInView] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [offerLiveText, setOfferLiveText] = useState('');

  // Cart persisted across refreshes
  const [cart, setCart] = useState<QrCartState>(() =>
    createEmptyQrCartState(entryType, initialTableCode, initialCampaignCode),
  );
  const [cartHydrated, setCartHydrated] = useState(false);

  // Bottom sheet state (item or combo customization)
  const [sheetItem, setSheetItem] = useState<DemoMenuItem | null>(null);
  const [sheetOfferContext, setSheetOfferContext] = useState<PublicQrOffer | null>(null);
  const [sheetMascotMeta, setSheetMascotMeta] = useState<Omit<MascotSuggestionMeta, 'telemetryEventId'> | null>(null);
  const [sheetSelection, setSheetSelection] = useState<CartSelection>({
    sizeId: null,
    slotChoiceIds: {},
    addonIds: [],
    prepNote: '',
  });
  const [sheetQty, setSheetQty] = useState(1);

  // Privacy-safe visit session ID (does not identify a person; never fires in preview mode)
  const [qrSessionId, setQrSessionId] = useState<string>('');
  const sentTelemetryRef = useRef<Set<string>>(new Set());

  // Cart sheet, live guest order session & Admin demo preview
  const [cartOpen, setCartOpen] = useState(false);
  const [previewSubmitted, setPreviewSubmitted] = useState(false);
  const [qrCardOpen, setQrCardOpen] = useState(false);
  const [embeddedIframe, setEmbeddedIframe] = useState(false);
  const [activeOrder, setActiveOrder] = useState<PublicGuestOrderView | null>(null);
  const [myOrders, setMyOrders] = useState<PublicGuestOrderView[]>([]);
  const [guestName, setGuestName] = useState('');
  const [orderStatusOpen, setOrderStatusOpen] = useState(false);
  const [addingToOrderMode, setAddingToOrderMode] = useState(true);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [promoApplying, setPromoApplying] = useState(false);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [questionsMissingHighlight, setQuestionsMissingHighlight] = useState(false);
  const questionsSectionRef = useRef<HTMLElement | null>(null);
  const [serverStaleChanges, setServerStaleChanges] = useState<string[]>([]);
  const [lastAppendedNotice, setLastAppendedNotice] = useState<string | null>(null);
  const [tableSwitchNotice, setTableSwitchNotice] = useState<{
    fromLabel: string;
    toLabel: string;
  } | null>(null);

  const isDemoPreviewMode = Boolean(isAdminPreview || catalog.previewAsOfIst || embeddedIframe);
  const allKnownOrders = useMemo(() => {
    if (myOrders.length > 0) return myOrders;
    return activeOrder ? [activeOrder] : [];
  }, [myOrders, activeOrder]);

  const openBills = useMemo(
    () =>
      isDemoPreviewMode
        ? []
        : allKnownOrders.filter(
            (o) =>
              !o.isPaid &&
              o.kitchenStatus !== 'cancelled' &&
              (entryType !== 'table' ||
                !initialTableCode ||
                !o.tableCode ||
                o.tableCode === initialTableCode),
          ),
    [allKnownOrders, isDemoPreviewMode, entryType, initialTableCode],
  );

  const openActiveOrder =
    (activeOrder && openBills.find((o) => o.orderId === activeOrder.orderId)) ??
    openBills[0] ??
    null;
  const targetAppendOrder = !isDemoPreviewMode && addingToOrderMode ? openActiveOrder : null;

  function getFriendlyBillLabel(orderId: string): string {
    if (allKnownOrders.length <= 1) {
      return openBills.length <= 1 ? 'Current Bill' : 'Bill 1';
    }
    const chronological = [...allKnownOrders].reverse();
    const idx = chronological.findIndex((o) => o.orderId === orderId);
    return idx >= 0 ? `Bill ${idx + 1}` : 'Current Bill';
  }

  // Toast with optional Undo
  const [toast, setToast] = useState<{ text: string; undoLineKey?: string } | null>(null);

  const clientItems = useMemo(() => toClientItems(catalog), [catalog]);
  const categories: DemoCategory[] = useMemo(
    () =>
      catalog.categories.map((c) => ({
        id: c.id,
        name: c.name,
        subtitle: c.subtitle,
        sortOrder: c.sortOrder,
      })),
    [catalog.categories],
  );
  const activeOffers = catalog.offers;
  const qrValidation = catalog.qrValidation;
  const orderingAvailability = catalog.orderingAvailability;
  const isQrCodeBlocked = qrValidation ? !qrValidation.valid : false;
  const canPlaceNewOrder = !isQrCodeBlocked && (orderingAvailability ? orderingAvailability.isOpenForNewOrders : true);
  const canAddToExistingOrder = !isQrCodeBlocked && (orderingAvailability ? orderingAvailability.isOpenForAdditions : true);

  function buildCatalogQuery(): string {
    const urlQr =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('qr') : null;
    const code =
      entryType === 'table'
        ? initialTableCode
        : entryType === 'campaign'
          ? initialCampaignCode
          : urlQr;
    const p = new URLSearchParams();
    p.set('entryType', entryType);
    if (code) p.set('code', code);
    return p.toString();
  }

  function fireTelemetry(payload: QrTelemetryEventInput) {
    if (isDemoPreviewMode || isQrCodeBlocked) return;
    if (!payload.sessionId || !payload.dedupKey) return;
    const memKey = `${payload.eventType}:${payload.dedupKey}`;
    if (sentTelemetryRef.current.has(memKey)) return;
    sentTelemetryRef.current.add(memKey);
    void fetch('/api/public/menu/telemetry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => undefined);
  }

  async function refreshLiveCatalog() {
    if (catalog.previewAsOfIst) return;
    try {
      const res = await fetch(`/api/public/menu?${buildCatalogQuery()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const next = (await res.json()) as PublicQrCatalog;
      if (next.source === 'database') {
        setCatalog(next);
      }
    } catch {
      // Keep current catalog if offline
    }
  }

  // 1. Hydrate cart + greeting once per visit + live focus refresh
  useEffect(() => {
    setReducedMotion(prefersReducedMotion());
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onMq = () => setReducedMotion(Boolean(mq?.matches));
    mq?.addEventListener?.('change', onMq);

    try {
      setEmbeddedIframe(window.self !== window.top);
    } catch {
      setEmbeddedIframe(true);
    }

    try {
      const raw = localStorage.getItem(CART_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<QrCartState>;
        if (Array.isArray(parsed.lines)) {
          const contextLabelOf = (
            ep?: string | null,
            tc?: string | null,
            cc?: string | null,
          ) => {
            if (ep === 'table' && tc) return `Table ${tc}`;
            if (ep === 'campaign' && cc) return `Campaign ${cc}`;
            return 'General Menu';
          };
          const prevLabel = contextLabelOf(
            parsed.attribution?.entryType,
            parsed.attribution?.tableCode,
            parsed.attribution?.campaignCode,
          );
          const nextLabel = contextLabelOf(entryType, initialTableCode, initialCampaignCode);
          if (parsed.lines.length > 0 && prevLabel !== nextLabel) {
            setTableSwitchNotice({ fromLabel: prevLabel, toLabel: nextLabel });
          }

          setCart({
            lines: parsed.lines,
            rejectedUpgradeComboIds: Array.isArray(parsed.rejectedUpgradeComboIds)
              ? parsed.rejectedUpgradeComboIds
              : [],
            orderType:
              parsed.orderType === 'dine_in' || parsed.orderType === 'takeaway'
                ? parsed.orderType
                : initialTableCode
                  ? 'dine_in'
                  : 'takeaway',
            packagingPaise:
              typeof parsed.packagingPaise === 'number' && parsed.packagingPaise >= 0
                ? Math.round(parsed.packagingPaise)
                : 0,
            appliedPromo: parsed.appliedPromo ?? null,
            pendingSubmitIdempotencyKey:
              typeof parsed.pendingSubmitIdempotencyKey === 'string'
                ? parsed.pendingSubmitIdempotencyKey
                : undefined,
            pendingSubmitPayloadHash:
              typeof parsed.pendingSubmitPayloadHash === 'string'
                ? parsed.pendingSubmitPayloadHash
                : undefined,
            attribution: {
              ...makeInitialAttribution(entryType, initialTableCode, initialCampaignCode),
              discoveryState:
                parsed.attribution?.discoveryState === 'answered'
                  ? 'answered'
                  : 'unanswered',
              discoverySource: parsed.attribution?.discoverySource ?? null,
              discoveryLabelSnapshot: parsed.attribution?.discoveryLabelSnapshot ?? null,
              discoveryOtherText: parsed.attribution?.discoveryOtherText ?? null,
              firstVisit:
                parsed.attribution?.firstVisit === 'yes' || parsed.attribution?.firstVisit === 'no'
                  ? parsed.attribution.firstVisit
                  : null,
            },
          });
        }
      }
    } catch {
      // Ignore corrupt storage
    }
    setCartHydrated(true);

    try {
      const savedGuest = sessionStorage.getItem('fillings_qr_guest_name_v1');
      if (savedGuest) setGuestName(savedGuest);
    } catch {
      // Ignore storage error
    }

    if (!isAdminPreview && !catalog.previewAsOfIst) {
      let inIframe = false;
      try {
        inIframe = window.self !== window.top;
      } catch {
        inIframe = true;
      }
      if (!inIframe) {
        try {
          const storageKey = 'fillings_qr_session_v1';
          let sid = sessionStorage.getItem(storageKey);
          if (!sid) {
            sid = generateIdempotencyKey();
            sessionStorage.setItem(storageKey, sid);
          }
          setQrSessionId(sid);
          const scanCode =
            entryType === 'table'
              ? initialTableCode
              : entryType === 'campaign'
                ? initialCampaignCode
                : new URLSearchParams(window.location.search).get('qr');
          if (!catalog.qrValidation || catalog.qrValidation.valid) {
            const visitDedup = `${sid}:visit:${entryType}:${scanCode ?? 'main'}`;
            const memKey = `menu_visit:${visitDedup}`;
            if (!sentTelemetryRef.current.has(memKey)) {
              sentTelemetryRef.current.add(memKey);
              void fetch('/api/public/menu/telemetry', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  sessionId: sid,
                  eventType: 'menu_visit',
                  dedupKey: visitDedup,
                  entryType,
                  codeValue: scanCode,
                }),
                keepalive: true,
              }).catch(() => undefined);
            }
          }
        } catch {
          // Ignore session storage quota
        }
        void refreshActiveOrder();
      }
    }

    try {
      const alreadyGreeted = sessionStorage.getItem(GREETING_STORAGE_KEY);
      if (!alreadyGreeted) {
        sessionStorage.setItem(GREETING_STORAGE_KEY, '1');
        setShowWelcomePopup(true);
      }
    } catch {
      setShowWelcomePopup(true);
    }

    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshLiveCatalog();
    };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      mq?.removeEventListener?.('change', onMq);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [entryType, initialTableCode, initialCampaignCode]);

  useEffect(() => {
    if (!cartHydrated) return;
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage quota
    }
  }, [cart, cartHydrated]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5500);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Clamp activeOfferIdx if offers shrink dynamically
  useEffect(() => {
    if (activeOfferIdx >= activeOffers.length && activeOffers.length > 0) {
      setActiveOfferIdx(0);
    }
  }, [activeOffers.length, activeOfferIdx]);

  // Intersection observer to pause carousel while offscreen
  useEffect(() => {
    const el = offersRegionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        const last = entries[entries.length - 1];
        setCarouselInView(last.isIntersecting);
      },
      { threshold: 0.2 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [activeCategoryView, activeOffers.length]);

  // Auto-advance Today's Offers every ~6s
  useEffect(() => {
    if (
      activeCategoryView !== null ||
      activeOffers.length <= 1 ||
      carouselPaused ||
      carouselInteracting ||
      !carouselInView ||
      reducedMotion
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      scrollToOffer((activeOfferIdx + 1) % activeOffers.length, false);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [
    activeOfferIdx,
    activeCategoryView,
    activeOffers.length,
    carouselPaused,
    carouselInteracting,
    carouselInView,
    reducedMotion,
  ]);

  useLayoutEffect(() => {
    if (activeCategoryView === null && savedBrowseScrollRef.current > 0) {
      const y = savedBrowseScrollRef.current;
      requestAnimationFrame(() => {
        window.scrollTo({ top: y, behavior: 'auto' });
      });
    }
  }, [activeCategoryView]);

  useEffect(() => {
    const d = drawerRef.current;
    if (!d) return;
    if (drawerOpen && !d.open) d.showModal();
    else if (!drawerOpen && d.open) d.close();
  }, [drawerOpen]);

  useEffect(() => {
    const d = itemDialogRef.current;
    if (!d) return;
    if (sheetItem && !d.open) d.showModal();
    else if (!sheetItem && d.open) d.close();
  }, [sheetItem]);

  useEffect(() => {
    const d = cartDialogRef.current;
    if (!d) return;
    if (cartOpen && !d.open) d.showModal();
    else if (!cartOpen && d.open) d.close();
  }, [cartOpen]);

  useEffect(() => {
    const d = assistantDialogRef.current;
    if (!d) return;
    if (assistantOpen && !d.open) d.showModal();
    else if (!assistantOpen && d.open) d.close();
  }, [assistantOpen]);

  useEffect(() => {
    const d = orderStatusDialogRef.current;
    if (!d) return;
    if (orderStatusOpen && !d.open) d.showModal();
    else if (!orderStatusOpen && d.open) d.close();
  }, [orderStatusOpen]);

  useEffect(() => {
    if (isDemoPreviewMode) return;
    const hasOpen =
      (activeOrder && !activeOrder.isPaid && activeOrder.kitchenStatus !== 'cancelled') ||
      openBills.length > 0;
    if (!hasOpen) return;

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshActiveOrder(activeOrder?.orderId);
      }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [isDemoPreviewMode, activeOrder?.orderId, activeOrder?.isPaid, activeOrder?.kitchenStatus, openBills.length]);

  useEffect(() => {
    const d = qrCardDialogRef.current;
    if (!d) return;
    if (qrCardOpen && !d.open) d.showModal();
    else if (!qrCardOpen && d.open) d.close();
  }, [qrCardOpen]);

  function backdropLightDismiss(e: React.MouseEvent<HTMLDialogElement>, closeFn: () => void) {
    if (e.target === e.currentTarget) closeFn();
  }

  function scrollToOffer(idx: number, announce = true) {
    if (activeOffers.length === 0) return;
    const track = offersTrackRef.current;
    const bounded = ((idx % activeOffers.length) + activeOffers.length) % activeOffers.length;
    setActiveOfferIdx(bounded);
    if (announce) {
      setOfferLiveText(`Offer ${bounded + 1} of ${activeOffers.length}: ${activeOffers[bounded].headline}`);
    }
    if (!track) return;
    const card = track.children[bounded] as HTMLElement | undefined;
    if (!card) return;
    scrollProgrammaticRef.current = true;
    const targetLeft = card.offsetLeft - Math.max(0, (track.clientWidth - card.clientWidth) / 2);
    track.scrollTo({
      left: targetLeft,
      behavior: reducedMotion ? 'auto' : 'smooth',
    });
    window.setTimeout(() => {
      scrollProgrammaticRef.current = false;
    }, 550);
  }

  function handleOfferScroll() {
    if (scrollProgrammaticRef.current) return;
    const track = offersTrackRef.current;
    if (!track) return;
    const center = track.scrollLeft + track.clientWidth / 2;
    let best = 0;
    let bestDist = Infinity;
    Array.from(track.children).forEach((el, idx) => {
      const h = el as HTMLElement;
      const dist = Math.abs(h.offsetLeft + h.clientWidth / 2 - center);
      if (dist < bestDist) {
        bestDist = dist;
        best = idx;
      }
    });
    if (best !== activeOfferIdx) setActiveOfferIdx(best);
  }

  function openCategoryVertical(catId: string) {
    if (activeCategoryView === null) {
      savedBrowseScrollRef.current = window.scrollY;
    }
    setDrawerOpen(false);
    setActiveCategoryView(catId);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function backToHomeBrowse() {
    setActiveCategoryView(null);
  }

  function openItemSheet(
    item: DemoMenuItem,
    offer?: PublicQrOffer,
    mascotOrigin?: Omit<MascotSuggestionMeta, 'telemetryEventId'> | null,
  ) {
    if (item.isAvailable === false || isQrCodeBlocked) return;
    setSheetItem(item);
    setSheetOfferContext(offer ?? null);
    setSheetMascotMeta(mascotOrigin ?? null);
    setSheetSelection(defaultSelectionForItem(item));
    setSheetQty(1);
  }

  function handleAddFromSheet() {
    if (!sheetItem) return;
    let effectiveItem = sheetItem;
    if (
      sheetOfferContext &&
      sheetOfferContext.dealPricePaise !== null &&
      sheetOfferContext.targetItemIds.includes(sheetItem.id)
    ) {
      effectiveItem = {
        ...sheetItem,
        regularPricePaise: sheetItem.regularPricePaise ?? sheetItem.pricePaise,
        pricePaise: sheetOfferContext.dealPricePaise,
      };
    }

    let mascotPayload: MascotSuggestionMeta | null = null;
    if (sheetMascotMeta) {
      const eventId = generateIdempotencyKey();
      mascotPayload = { ...sheetMascotMeta, telemetryEventId: eventId };
      if (qrSessionId) {
        fireTelemetry({
          sessionId: qrSessionId,
          eventType: 'suggestion_accepted',
          dedupKey: eventId,
          entryType,
          codeValue: initialTableCode ?? initialCampaignCode ?? null,
          suggestionKind: mascotPayload.suggestionKind,
          suggestionKey: mascotPayload.suggestionKey,
          targetItemId: mascotPayload.targetItemId,
          targetItemName: sheetItem.name,
          originalUnitPricePaise: mascotPayload.originalUnitPricePaise,
          extraPaidPerUnitPaise: mascotPayload.extraPaidPerUnitPaise,
        });
      }
    }

    setCart((prev) => ({
      ...prev,
      lines: addOrMergeCartLine(
        prev.lines,
        effectiveItem,
        sheetSelection,
        sheetQty,
        undefined,
        sheetOfferContext?.id ?? null,
        mascotPayload,
      ),
    }));
    setSubmitError(null);
    setServerStaleChanges([]);
    const addedName = sheetItem.name;
    setNearCartSuggestionHiddenForKey(null);
    setSheetItem(null);
    setSheetOfferContext(null);
    setSheetMascotMeta(null);
    setToast({ text: `Added ${sheetQty} × ${addedName}` });
  }

  function handleUpdateQty(lineKey: string, delta: number) {
    setSubmitError(null);
    setServerStaleChanges([]);
    setCart((prev) => {
      const removing = prev.lines.find((l) => l.lineKey === lineKey && l.quantity + delta <= 0);
      if (removing?.mascotMeta && qrSessionId) {
        fireTelemetry({
          sessionId: qrSessionId,
          eventType: 'suggestion_undone',
          dedupKey: `${removing.mascotMeta.telemetryEventId}:removed`,
          entryType,
          codeValue: initialTableCode ?? initialCampaignCode ?? null,
          suggestionKind: removing.mascotMeta.suggestionKind,
          suggestionKey: removing.mascotMeta.suggestionKey,
          targetItemId: removing.mascotMeta.targetItemId,
          targetItemName: removing.name,
          originalUnitPricePaise: removing.mascotMeta.originalUnitPricePaise,
          extraPaidPerUnitPaise: removing.mascotMeta.extraPaidPerUnitPaise,
        });
      }
      return {
        ...prev,
        lines: prev.lines
          .map((l) => (l.lineKey === lineKey ? { ...l, quantity: l.quantity + delta } : l))
          .filter((l) => l.quantity > 0),
      };
    });
  }

  async function handleApplyUpgrade(opp: UpgradeOpportunity) {
    if (upgradeBusy || isQrCodeBlocked) return;
    setUpgradeBusy(true);
    try {
      let freshClientItems = clientItems;
      if (!catalog.previewAsOfIst) {
        try {
          const res = await fetch(`/api/public/menu?${buildCatalogQuery()}`, { cache: 'no-store' });
          if (res.ok) {
            const nextCatalog = (await res.json()) as PublicQrCatalog;
            if (nextCatalog.source === 'database') {
              setCatalog(nextCatalog);
              freshClientItems = toClientItems(nextCatalog);
            }
          }
        } catch {
          // Offline fallback to current state
        }
      }

      const check = verifyUpgradeBeforeAccept(opp, freshClientItems);
      if (!check.ok) {
        setToast({ text: check.reason });
        return;
      }

      const verified = check.refreshedOpportunity;
      const telemetryEventId = generateIdempotencyKey();
      const sKind = verified.mode === 'combo_upgrade' ? 'combo_upgrade' : 'pairing_add';
      const origUnit =
        verified.mode === 'combo_upgrade' && verified.sourceLine
          ? verified.sourceLine.unitPricePaise
          : 0;
      if (qrSessionId) {
        fireTelemetry({
          sessionId: qrSessionId,
          eventType: 'suggestion_accepted',
          dedupKey: telemetryEventId,
          entryType,
          codeValue: initialTableCode ?? initialCampaignCode ?? null,
          suggestionKind: sKind,
          suggestionKey: verified.suggestionKey,
          targetItemId: verified.targetItem.id,
          targetItemName: verified.targetItem.name,
          originalUnitPricePaise: origUnit,
          extraPaidPerUnitPaise: verified.extraCostPaise,
        });
      }

      let insertedKey = '';
      setCart((prev) => {
        const res = applyCartUpgrade(prev.lines, verified, telemetryEventId);
        insertedKey = res.upgradedLineKey;
        return { ...prev, lines: res.lines };
      });
      setToast({
        text:
          verified.mode === 'combo_upgrade'
            ? `Upgraded to ${verified.targetItem.name}${verified.savingVsSeparatePaise > 0 ? ` (saved ${formatRupees(verified.savingVsSeparatePaise)})` : ''}`
            : `Added ${verified.targetItem.name} to your order`,
        undoLineKey: insertedKey,
      });
    } finally {
      setUpgradeBusy(false);
    }
  }

  function handleDeclineUpgrade(suggestionKey: string) {
    setNearCartSuggestionHiddenForKey(suggestionKey);
    if (qrSessionId && upgradeOpportunity) {
      fireTelemetry({
        sessionId: qrSessionId,
        eventType: 'suggestion_dismissed',
        dedupKey: `${qrSessionId}:dismissed:${suggestionKey}`,
        entryType,
        codeValue: initialTableCode ?? initialCampaignCode ?? null,
        suggestionKind:
          upgradeOpportunity.mode === 'combo_upgrade' ? 'combo_upgrade' : 'pairing_add',
        suggestionKey,
        targetItemId: upgradeOpportunity.targetItem.id,
        targetItemName: upgradeOpportunity.targetItem.name,
        originalUnitPricePaise:
          upgradeOpportunity.mode === 'combo_upgrade' && upgradeOpportunity.sourceLine
            ? upgradeOpportunity.sourceLine.unitPricePaise
            : 0,
        extraPaidPerUnitPaise: upgradeOpportunity.extraCostPaise,
      });
    }
    setCart((prev) => ({
      ...prev,
      rejectedUpgradeComboIds: prev.rejectedUpgradeComboIds.includes(suggestionKey)
        ? prev.rejectedUpgradeComboIds
        : [...prev.rejectedUpgradeComboIds, suggestionKey],
    }));
  }

  function handleUndoUpgrade(lineKey: string) {
    setCart((prev) => {
      const target = prev.lines.find((l) => l.lineKey === lineKey);
      if (target?.mascotMeta && qrSessionId) {
        fireTelemetry({
          sessionId: qrSessionId,
          eventType: 'suggestion_undone',
          dedupKey: `${target.mascotMeta.telemetryEventId}:undone`,
          entryType,
          codeValue: initialTableCode ?? initialCampaignCode ?? null,
          suggestionKind: target.mascotMeta.suggestionKind,
          suggestionKey: target.mascotMeta.suggestionKey,
          targetItemId: target.mascotMeta.targetItemId,
          targetItemName: target.name,
          originalUnitPricePaise: target.mascotMeta.originalUnitPricePaise,
          extraPaidPerUnitPaise: target.mascotMeta.extraPaidPerUnitPaise,
        });
      }
      return {
        ...prev,
        lines: undoCartUpgrade(prev.lines, lineKey),
      };
    });
    setToast({ text: 'Upgrade undone — original item restored' });
  }

  function handleOpenCart() {
    void refreshLiveCatalog();
    void refreshActiveOrder();
    setPreviewSubmitted(false);
    setSubmitError(null);
    setCartOpen(true);
  }

  function handleConfirmCartDrift() {
    setCart((prev) => ({
      ...prev,
      lines: applyCartDriftConfirmation(prev.lines, clientItems),
      pendingSubmitIdempotencyKey: undefined,
      pendingSubmitPayloadHash: undefined,
    }));
    setServerStaleChanges([]);
    setSubmitError(null);
    setToast({ text: 'Order updated to match current menu prices and availability.' });
  }

  async function refreshActiveOrder(preferredOrderId?: string) {
    if (isDemoPreviewMode) return;
    try {
      const qs = preferredOrderId ? `?orderId=${encodeURIComponent(preferredOrderId)}` : '';
      const res = await fetch(`/api/public/orders/active${qs}`, { cache: 'no-store' });
      if (!res.ok) return;
      const body = (await res.json()) as {
        order?: PublicGuestOrderView | null;
        orders?: PublicGuestOrderView[];
      };
      const list = Array.isArray(body.orders)
        ? body.orders
        : body.order
          ? [body.order]
          : [];
      setMyOrders(list);
      const nextActive = body.order ?? list[0] ?? null;
      if (nextActive) {
        setActiveOrder(nextActive);
        if (nextActive.isPaid || nextActive.kitchenStatus === 'cancelled') {
          const stillHasOpen = list.some((o) => !o.isPaid && o.kitchenStatus !== 'cancelled');
          if (!stillHasOpen) {
            setAddingToOrderMode(false);
          }
        }
      } else {
        setActiveOrder(null);
        setAddingToOrderMode(false);
      }
    } catch {
      // Keep current state when offline
    }
  }

  async function handleConfirmServerStale() {
    try {
      const res = await fetch('/api/public/menu', { cache: 'no-store' });
      if (res.ok) {
        const next = (await res.json()) as PublicQrCatalog;
        if (next.source === 'database') {
          setCatalog(next);
          const freshItems = toClientItems(next);
          setCart((prev) => ({
            ...prev,
            lines: applyCartDriftConfirmation(prev.lines, freshItems),
            pendingSubmitIdempotencyKey: undefined,
            pendingSubmitPayloadHash: undefined,
          }));
        }
      }
    } catch {
      setCart((prev) => ({
        ...prev,
        lines: applyCartDriftConfirmation(prev.lines, clientItems),
        pendingSubmitIdempotencyKey: undefined,
        pendingSubmitPayloadHash: undefined,
      }));
    }
    setServerStaleChanges([]);
    setSubmitError(null);
    setToast({ text: 'Cart synced with latest counter menu & prices.' });
  }

  function buildOrderPayloadItems(): PublicGuestOrderItemInput[] {
    return cart.lines.map((l) => ({
      itemId: l.itemId,
      sizeId: l.selection.sizeId,
      slotChoiceIds: l.selection.slotChoiceIds,
      addonIds: l.selection.addonIds,
      quantity: l.quantity,
      prepNote: l.selection.prepNote,
      offerId: l.offerId ?? null,
      expectedUnitPricePaise: l.unitPricePaise,
      mascotMeta: l.mascotMeta ?? null,
    }));
  }

  function computeCurrentAttemptFingerprint(appendingToOrderId: string | null): string {
    return JSON.stringify({
      appendingToOrderId,
      entryType: cart.attribution.entryType,
      tableCode: cart.attribution.tableCode,
      campaignCode: cart.attribution.campaignCode,
      promoCode: cart.appliedPromo?.code ?? null,
      orderType: effectiveOrderType,
      packagingChargePaise,
      discoveryState: cart.attribution.discoveryState,
      discoverySource: cart.attribution.discoverySource,
      discoveryOtherText: cart.attribution.discoveryOtherText,
      firstVisit: cart.attribution.firstVisit,
      lines: cart.lines.map((l) => ({
        itemId: l.itemId,
        qty: l.quantity,
        unit: l.unitPricePaise,
        offerId: l.offerId ?? null,
        sizeId: l.selection.sizeId,
        slotChoiceIds: l.selection.slotChoiceIds,
        addonIds: l.selection.addonIds,
        prepNote: l.selection.prepNote,
      })),
    });
  }

  async function handleApplyPromoCode(codeOverride?: string) {
    const raw = (codeOverride ?? promoCodeInput).replace(/\s+/g, '').toUpperCase();
    if (!raw) {
      setPromoError('Enter a promo code to apply.');
      return;
    }
    setPromoApplying(true);
    setPromoError(null);
    try {
      const res = await fetch('/api/public/orders/promo/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          promoCode: raw,
          orderType: effectiveOrderType,
          packagingChargePaise,
          items: buildOrderPayloadItems(),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        promo?: QrAppliedPromo;
        error?: string;
      };
      if (!res.ok || !body.promo) {
        setPromoError(body.error || 'This promo code could not be applied.');
        return;
      }
      const nextPromo = body.promo;
      setPromoCodeInput(nextPromo.code);
      setQuestionsMissingHighlight(false);
      setSubmitError(null);
      setCart((prev) => {
        const metaAttribution = nextPromo.attributionChannel === 'meta';
        return {
          ...prev,
          appliedPromo: nextPromo,
          attribution: metaAttribution
            ? {
                ...prev.attribution,
                discoveryState: 'answered',
                discoverySource: 'src-meta-ad',
                discoveryLabelSnapshot: 'Ads online (Instagram / Facebook)',
                discoveryOtherText: `Promo: ${nextPromo.code}`,
              }
            : prev.attribution,
        };
      });
    } catch {
      setPromoError('Could not validate promo code right now.');
    } finally {
      setPromoApplying(false);
    }
  }

  function handleRemovePromoCode() {
    setPromoError(null);
    setCart((prev) => {
      const wasAutoMeta =
        prev.appliedPromo?.attributionChannel === 'meta' &&
        prev.attribution.discoverySource === 'src-meta-ad' &&
        prev.attribution.discoveryOtherText === `Promo: ${prev.appliedPromo.code}`;
      return {
        ...prev,
        appliedPromo: null,
        attribution: wasAutoMeta
          ? {
              ...prev.attribution,
              discoveryState: 'unanswered',
              discoverySource: null,
              discoveryLabelSnapshot: null,
              discoveryOtherText: null,
            }
          : prev.attribution,
      };
    });
  }

  async function handleSubmitOrder() {
    if (isDemoPreviewMode) {
      setPreviewSubmitted(true);
      return;
    }
    if (cart.lines.length === 0 || cartDriftIssues.length > 0) return;
    if (submitInFlightRef.current || submittingOrder) return;

    const appendOrder = targetAppendOrder;
    const isMetaPromoApplied = cart.appliedPromo?.attributionChannel === 'meta';
    const needsDiscovery =
      !appendOrder &&
      openBills.length === 0 &&
      checkoutQuestions.discoveryEnabled &&
      !isMetaPromoApplied &&
      (cart.attribution.discoveryState !== 'answered' ||
        !cart.attribution.discoverySource ||
        (cart.attribution.discoverySource === 'src-other' &&
          !cart.attribution.discoveryOtherText?.trim()));
    const needsFirstVisit =
      !appendOrder &&
      openBills.length === 0 &&
      checkoutQuestions.firstVisitEnabled &&
      cart.attribution.firstVisit !== 'yes' &&
      cart.attribution.firstVisit !== 'no';

    if (needsDiscovery || needsFirstVisit) {
      setQuestionsMissingHighlight(true);
      setSubmitError(
        'Please complete the required questions above (how you found us & first visit) before placing your order.',
      );
      questionsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setQuestionsMissingHighlight(false);

    const fingerprint = computeCurrentAttemptFingerprint(appendOrder?.orderId ?? null);
    const attemptKey =
      cart.pendingSubmitPayloadHash === fingerprint && cart.pendingSubmitIdempotencyKey
        ? cart.pendingSubmitIdempotencyKey
        : generateIdempotencyKey();

    if (
      attemptKey !== cart.pendingSubmitIdempotencyKey ||
      cart.pendingSubmitPayloadHash !== fingerprint
    ) {
      const updatedCart: QrCartState = {
        ...cart,
        pendingSubmitIdempotencyKey: attemptKey,
        pendingSubmitPayloadHash: fingerprint,
      };
      setCart(updatedCart);
      try {
        localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(updatedCart));
      } catch {
        // Ignore storage quota
      }
    }

    submitInFlightRef.current = true;
    setSubmittingOrder(true);
    setSubmitError(null);
    setServerStaleChanges([]);

    try {
      const items = buildOrderPayloadItems();
      const trimmedGuestName = guestName.trim() || null;
      const res = appendOrder
        ? await fetch(`/api/public/orders/${encodeURIComponent(appendOrder.orderId)}/items`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              additionIdempotencyKey: attemptKey,
              guestName: trimmedGuestName,
              items,
            }),
          })
        : await fetch('/api/public/orders', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              idempotencyKey: attemptKey,
              adminPreview: isAdminPreview,
              previewAsOfIst: catalog.previewAsOfIst,
              qrSessionId: qrSessionId || null,
              generalCode:
                entryType === 'general' && typeof window !== 'undefined'
                  ? new URLSearchParams(window.location.search).get('qr')
                  : null,
              entryType: cart.attribution.entryType,
              tableCode: cart.attribution.tableCode,
              campaignCode: cart.attribution.campaignCode,
              promoCode: cart.appliedPromo?.code ?? null,
              orderType: effectiveOrderType,
              packagingChargePaise,
              guestName: trimmedGuestName,
              discoveryState: cart.attribution.discoveryState,
              discoverySource: cart.attribution.discoverySource,
              discoveryLabelSnapshot: cart.attribution.discoveryLabelSnapshot,
              discoveryOtherText: cart.attribution.discoveryOtherText,
              firstVisit: cart.attribution.firstVisit,
              items,
            }),
          });

      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        order?: PublicGuestOrderView;
        discountNotice?: string | null;
        error?: string;
        code?: string;
        changes?: string[];
      };

      if (!res.ok || !body.order) {
        if (res.status === 409 && body.code === 'CART_STALE') {
          setServerStaleChanges(
            Array.isArray(body.changes) && body.changes.length > 0
              ? body.changes
              : [body.error || 'Menu prices or item availability changed while checking out.'],
          );
          setSubmitError('Please confirm the updated prices before placing your order.');
          return;
        }
        if (res.status === 409 && body.code === 'ORDER_CLOSED') {
          setAddingToOrderMode(false);
          await refreshActiveOrder(appendOrder?.orderId);
          setSubmitError(
            body.error || 'Your earlier bill was closed & paid. You can place this basket as a new order.',
          );
          return;
        }
        setSubmitError(body.error || 'Could not reach the counter right now. Your cart is safe — tap Retry.');
        if (res.status === 403) {
          void refreshLiveCatalog();
        }
        return;
      }

      const hadOpenBillsBefore = openBills.length > 0;
      setActiveOrder(body.order);
      setMyOrders((prev) => [body.order!, ...prev.filter((o) => o.orderId !== body.order!.orderId)]);
      setLastAppendedNotice(body.discountNotice ?? null);
      setAddingToOrderMode(true);
      setServerStaleChanges([]);
      setSubmitError(null);
      setNearCartSuggestionHiddenForKey(null);
      setPromoCodeInput('');
      setPromoError(null);
      setCart({
        ...createEmptyQrCartState(entryType, initialTableCode, initialCampaignCode),
        attribution: cart.attribution,
      });
      setCartOpen(false);
      setOrderStatusOpen(true);
      setToast({
        text: appendOrder
          ? 'Added to your current bill!'
          : hadOpenBillsBefore
            ? 'New separate bill sent to counter!'
            : 'Order sent to counter!',
      });
    } catch {
      setSubmitError('Network interrupted — your cart and order answers are safe. Tap Retry to send.');
    } finally {
      submitInFlightRef.current = false;
      setSubmittingOrder(false);
    }
  }

  function handleStartNewOrder() {
    setCart(createEmptyQrCartState(entryType, initialTableCode, initialCampaignCode));
    setGuestName('');
    try {
      sessionStorage.removeItem('fillings_qr_guest_name_v1');
    } catch {
      // Ignore storage error
    }
    setNearCartSuggestionHiddenForKey(null);
    setPreviewSubmitted(false);
    setAddingToOrderMode(true);
    setSubmitError(null);
    setServerStaleChanges([]);
    setLastAppendedNotice(null);
    setActiveOrder(null);
    setMyOrders([]);
    setOrderStatusOpen(false);
    setCartOpen(false);
    if (!isDemoPreviewMode) {
      const nextSid = generateIdempotencyKey();
      setQrSessionId(nextSid);
      try {
        sessionStorage.setItem('fillings_qr_session_v1', nextSid);
      } catch {
        // Ignore storage error
      }
      const scanCode =
        entryType === 'table'
          ? initialTableCode
          : entryType === 'campaign'
            ? initialCampaignCode
            : typeof window !== 'undefined'
              ? new URLSearchParams(window.location.search).get('qr')
              : null;
      fireTelemetry({
        sessionId: nextSid,
        eventType: 'menu_visit',
        dedupKey: `${nextSid}:visit:${entryType}:${scanCode ?? 'main'}`,
        entryType,
        codeValue: scanCode,
      });
    }
    setToast({ text: 'Started a fresh order — items and questions cleared.' });
  }

  function handleShowTodaysOffers() {
    setShowWelcomePopup(false);
    const featured = activeOffers.find((o) => o.isAvailable) ?? activeOffers[0];
    const linked = featured?.primaryTargetItemId
      ? clientItems.find((i) => i.id === featured.primaryTargetItemId)
      : undefined;
    if (linked && featured && featured.isAvailable) {
      openItemSheet(linked, featured);
    } else if (activeOffers.length > 0) {
      offersRegionRef.current?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
    }
  }

  function handleHelpMeChoose() {
    setShowWelcomePopup(false);
    setAssistantView('menu');
    setGuideStep(1);
    setGuideDone(false);
    setAssistantOpen(true);
  }

  const newLaunchItems = useMemo(
    () =>
      clientItems
        .filter((item) => item.isAvailable !== false && item.badge === 'New')
        .slice(0, 3),
    [clientItems],
  );

  const cartDriftIssues = useMemo(
    () => detectCartDrift(cart.lines, clientItems),
    [cart.lines, clientItems],
  );

  const totalItems = cart.lines.reduce((sum, l) => sum + l.quantity, 0);
  const payableTotalPaise = cart.lines.reduce((sum, l) => sum + l.unitPricePaise * l.quantity, 0);
  const regularTotalPaise = cart.lines.reduce(
    (sum, l) => sum + l.regularUnitPricePaise * l.quantity,
    0,
  );
  const totalSavingsPaise = Math.max(0, regularTotalPaise - payableTotalPaise);

  const checkoutQuestions = catalog.checkoutQuestions ?? DEFAULT_PUBLIC_QR_CHECKOUT;
  const showCheckoutQuestions =
    checkoutQuestions.discoveryEnabled || checkoutQuestions.firstVisitEnabled;
  const effectiveOrderType: 'dine_in' | 'takeaway' =
    cart.orderType ?? (cart.attribution.tableCode ? 'dine_in' : 'takeaway');
  const packagingChargePaise =
    effectiveOrderType === 'takeaway' ? Math.max(0, cart.packagingPaise ?? 0) : 0;
  const promoDiscountPaise =
    !targetAppendOrder && cart.appliedPromo
      ? Math.min(payableTotalPaise, Math.max(0, cart.appliedPromo.savingPaise))
      : 0;
  const finalPayablePaise = Math.max(0, payableTotalPaise - promoDiscountPaise) + packagingChargePaise;

  // Keep applied promo savings synced when items or order type change
  useEffect(() => {
    const activePromo = cart.appliedPromo;
    if (!activePromo || targetAppendOrder || cart.lines.length === 0) return;
    let cancelled = false;
    void fetch('/api/public/orders/promo/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        promoCode: activePromo.code,
        orderType: effectiveOrderType,
        packagingChargePaise,
        items: cart.lines.map((l) => ({
          itemId: l.itemId,
          sizeId: l.selection.sizeId,
          slotChoiceIds: l.selection.slotChoiceIds,
          addonIds: l.selection.addonIds,
          quantity: l.quantity,
          prepNote: l.selection.prepNote,
          offerId: l.offerId ?? null,
          expectedUnitPricePaise: l.unitPricePaise,
          mascotMeta: l.mascotMeta ?? null,
        })),
      }),
    })
      .then(async (res) => ({
        ok: res.ok,
        body: (await res.json().catch(() => ({}))) as { promo?: QrAppliedPromo; error?: string },
      }))
      .then(({ ok, body }) => {
        if (cancelled) return;
        if (!ok || !body.promo) {
          setPromoError(body.error || `Promo ${activePromo.code} is no longer eligible on current items.`);
          setCart((prev) => ({ ...prev, appliedPromo: null }));
          return;
        }
        setPromoError(null);
        if (body.promo.savingPaise !== activePromo.savingPaise) {
          setCart((prev) => (prev.appliedPromo ? { ...prev, appliedPromo: body.promo! } : prev));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [cart.lines, effectiveOrderType, packagingChargePaise, cart.appliedPromo?.code, targetAppendOrder]);

  const upgradeOpportunity = useMemo(
    () => findCartUpgradeOpportunity(cart.lines, clientItems, cart.rejectedUpgradeComboIds),
    [cart.lines, clientItems, cart.rejectedUpgradeComboIds],
  );

  useEffect(() => {
    if (!qrSessionId || isDemoPreviewMode || !upgradeOpportunity || isQrCodeBlocked) return;
    fireTelemetry({
      sessionId: qrSessionId,
      eventType: 'suggestion_shown',
      dedupKey: `${qrSessionId}:shown:${upgradeOpportunity.suggestionKey}`,
      entryType,
      codeValue: initialTableCode ?? initialCampaignCode ?? null,
      suggestionKind:
        upgradeOpportunity.mode === 'combo_upgrade' ? 'combo_upgrade' : 'pairing_add',
      suggestionKey: upgradeOpportunity.suggestionKey,
      targetItemId: upgradeOpportunity.targetItem.id,
      targetItemName: upgradeOpportunity.targetItem.name,
      originalUnitPricePaise:
        upgradeOpportunity.mode === 'combo_upgrade' && upgradeOpportunity.sourceLine
          ? upgradeOpportunity.sourceLine.unitPricePaise
          : 0,
      extraPaidPerUnitPaise: upgradeOpportunity.extraCostPaise,
    });
  }, [qrSessionId, isDemoPreviewMode, upgradeOpportunity?.suggestionKey, isQrCodeBlocked]);

  const combos = useMemo(
    () => clientItems.filter((i) => i.kind === 'combo'),
    [clientItems],
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return clientItems.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.description.toLowerCase().includes(q),
    );
  }, [searchQuery, clientItems]);

  const guidedRecommendationResult = useMemo(
    () => recommendFromPreferences(clientItems, prefs),
    [clientItems, prefs],
  );

  useEffect(() => {
    if (!qrSessionId || isDemoPreviewMode || !assistantOpen || isQrCodeBlocked) return;
    if (assistantView === 'whats_new') {
      for (const item of newLaunchItems) {
        fireTelemetry({
          sessionId: qrSessionId,
          eventType: 'suggestion_shown',
          dedupKey: `${qrSessionId}:cat-new:${item.id}`,
          entryType,
          codeValue: initialTableCode ?? initialCampaignCode ?? null,
          suggestionKind: 'cat_whats_new',
          suggestionKey: `cat-new:${item.id}`,
          targetItemId: item.id,
          targetItemName: item.name,
          originalUnitPricePaise: 0,
          extraPaidPerUnitPaise: item.pricePaise,
        });
      }
    } else if (assistantView === 'menu' && guideDone) {
      for (const { item } of guidedRecommendationResult.picks) {
        fireTelemetry({
          sessionId: qrSessionId,
          eventType: 'suggestion_shown',
          dedupKey: `${qrSessionId}:cat-guide:${item.id}`,
          entryType,
          codeValue: initialTableCode ?? initialCampaignCode ?? null,
          suggestionKind: 'cat_guide',
          suggestionKey: `cat-guide:${item.id}`,
          targetItemId: item.id,
          targetItemName: item.name,
          originalUnitPricePaise: 0,
          extraPaidPerUnitPaise: item.pricePaise,
        });
      }
    }
  }, [
    qrSessionId,
    isDemoPreviewMode,
    assistantOpen,
    assistantView,
    guideDone,
    isQrCodeBlocked,
    newLaunchItems,
    guidedRecommendationResult.picks,
  ]);

  const effectiveSheetItem = useMemo(() => {
    if (!sheetItem) return null;
    if (
      sheetOfferContext &&
      sheetOfferContext.dealPricePaise !== null &&
      sheetOfferContext.targetItemIds.includes(sheetItem.id)
    ) {
      return {
        ...sheetItem,
        regularPricePaise: sheetItem.regularPricePaise ?? sheetItem.pricePaise,
        pricePaise: sheetOfferContext.dealPricePaise,
      };
    }
    return sheetItem;
  }, [sheetItem, sheetOfferContext]);

  const sheetPricing = effectiveSheetItem
    ? computeItemPricing(effectiveSheetItem, sheetSelection)
    : null;

  // Keep renamed table label visible to dine-in guests while hiding internal campaign tracking codes
  const headerContextLabel =
    qrValidation?.record?.kind === 'table' && qrValidation.record.tableLabel
      ? qrValidation.record.tableLabel
      : cart.attribution.tableCode
        ? `Table ${cart.attribution.tableCode}`
        : 'Takeaway / Walk-in';

  const testQrUrl = useMemo(() => {
    const path = cart.attribution.tableCode
      ? `/order/t/${encodeURIComponent(cart.attribution.tableCode)}`
      : '/order/t/4';
    return `${previewOrigin}${path}`;
  }, [previewOrigin, cart.attribution.tableCode]);

  const testQrSvgDataUrl = useMemo(() => {
    const svg = buildQrSvgString(testQrUrl, '#961F39', '#FFFAF0');
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  }, [testQrUrl]);

  return (
    <div className="qr-shell">
      <div className="qr-preview-bar">
        <span>
          {catalog.previewAsOfIst
            ? `OWNER PREVIEW · ${catalog.previewAsOfIst}`
            : isDemoPreviewMode
              ? 'ADMIN MOBILE PREVIEW · DEMO MODE'
            : catalog.source === 'database'
              ? catalog.demoMode
                ? 'DEMO MODE · FILLINGS CAFE'
                : 'LIVE MENU · FILLINGS CAFE'
              : 'SAMPLE MENU PREVIEW'}
        </span>
        <span>{isDemoPreviewMode ? 'Demo preview only' : 'Pay at the counter'}</span>
      </div>

      {/* 1. Compact sticky header */}
      <header className="qr-header">
        <div className="qr-header-row">
          <button
            type="button"
            className="qr-icon-btn"
            aria-label="Open menu categories"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen(true)}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>

          <button
            type="button"
            className="qr-wordmark-wrap"
            aria-label="Fillings Cafe home"
            onClick={() => {
              setSearchOpen(false);
              setSearchQuery('');
              setActiveCategoryView(null);
            }}
          >
            <img
              src="/design/qr/01-Wordmark.svg"
              alt="Fillings"
              className="qr-wordmark-img"
            />
          </button>

          <span className="qr-table-pill">{headerContextLabel}</span>

          <button
            type="button"
            className="qr-icon-btn"
            aria-label={searchOpen ? 'Close search' : 'Search menu'}
            onClick={() => setSearchOpen((v) => !v)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
          </button>

          <button
            type="button"
            className="qr-cart-btn"
            aria-label={`View order (${totalItems} items)`}
            onClick={handleOpenCart}
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 7h14l-1.5 9H7.5z" />
              <path d="M6 7 5 4H2" />
              <circle cx="9" cy="20" r="1.4" />
              <circle cx="18" cy="20" r="1.4" />
            </svg>
            <span>{totalItems}</span>
          </button>
        </div>

        {searchOpen && (
          <div className="qr-search-panel">
            <input
              type="search"
              className="qr-search-input"
              placeholder="Search sandwiches, coffee, pizza, brownies…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              autoFocus
            />
          </div>
        )}

        {!isDemoPreviewMode && activeOrder && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '6px 12px',
              background: kitchenStatusTone(activeOrder).bg,
              borderTop: `1px solid ${kitchenStatusTone(activeOrder).border}`,
              fontSize: '0.78rem',
              color: kitchenStatusTone(activeOrder).color,
            }}
          >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flexWrap: 'wrap' }}>
              {openBills.length > 1 ? (
                <>
                  <strong>{openBills.length} Open Bills</strong>
                  <span>
                    · Total{' '}
                    {formatRupees(openBills.reduce((s, o) => s + o.payableTotalPaise, 0))}
                  </span>
                </>
              ) : (
                <>
                  <strong>{getFriendlyBillLabel(activeOrder.orderId)}</strong>
                  <span>· {formatKitchenStatusLabel(activeOrder)}</span>
                  <span>· {formatRupees(activeOrder.payableTotalPaise)}</span>
                </>
              )}
              {openActiveOrder && (
                <span
                  style={{
                    background: 'var(--qr-cherry)',
                    color: '#fff',
                    padding: '1px 7px',
                    borderRadius: 999,
                    fontSize: '0.68rem',
                    fontWeight: 800,
                  }}
                >
                  Open
                </span>
              )}
            </div>
            <button
              type="button"
              className="qr-pill-btn"
              style={{ minHeight: 28, padding: '3px 10px', fontSize: '0.74rem', flexShrink: 0 }}
              onClick={() => {
                void refreshActiveOrder(activeOrder.orderId);
                setOrderStatusOpen(true);
              }}
            >
              {openBills.length > 1 ? 'View bills' : 'View bill'}
            </button>
          </div>
        )}
      </header>

      <main className="qr-main">
        {isQrCodeBlocked && qrValidation && (
          <section
            role="alert"
            style={{
              background: '#fef2f2',
              border: '2px solid #dc2626',
              color: '#991b1b',
              borderRadius: 16,
              padding: '14px 16px',
              margin: '0 14px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <strong style={{ fontSize: '0.95rem' }}>QR Code Unavailable</strong>
            <span style={{ fontSize: '0.84rem', lineHeight: 1.4 }}>{qrValidation.reason}</span>
            {entryType !== 'general' && (
              <a
                href="/order"
                className="qr-btn-secondary"
                style={{ alignSelf: 'flex-start', textDecoration: 'none', minHeight: 38 }}
              >
                Open General Menu
              </a>
            )}
          </section>
        )}

        {!isQrCodeBlocked && orderingAvailability && !orderingAvailability.isOpenForNewOrders && (
          <section
            role="status"
            style={{
              background: '#fffbeb',
              border: '2px solid #d97706',
              color: '#92400e',
              borderRadius: 16,
              padding: '12px 14px',
              margin: '0 14px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <strong style={{ fontSize: '0.9rem' }}>
              {orderingAvailability.mode === 'paused'
                ? 'Ordering Paused Right Now'
                : 'Ordering Closed Right Now'}
            </strong>
            <span style={{ fontSize: '0.8rem', lineHeight: 1.4 }}>
              {orderingAvailability.reason}
              {orderingAvailability.nextOpenLabel ? ` (${orderingAvailability.nextOpenLabel})` : ''}
            </span>
            <span style={{ fontSize: '0.76rem', fontWeight: 700 }}>
              You can browse the menu and check your active order status.
              {orderingAvailability.isOpenForAdditions
                ? ' Existing unpaid bills can still add items.'
                : ' New orders & additions resume when open.'}
            </span>
          </section>
        )}

        {catalog.activeFestival && !searchOpen && activeCategoryView === null && (
          <section
            aria-label="Festive Celebration"
            style={{
              background: 'linear-gradient(135deg, #961F39 0%, #5c0f20 100%)',
              color: '#FFFAF0',
              borderRadius: 18,
              padding: '14px 16px',
              marginBottom: 14,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              boxShadow: '0 8px 20px rgba(150, 31, 57, 0.18)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: '0.72rem', fontWeight: 900, letterSpacing: '0.06em', background: '#FFE2DC', color: '#961F39', padding: '2px 9px', borderRadius: 999 }}>
                {catalog.activeFestival.title.toUpperCase()}
              </span>
              {catalog.activeFestival.offerTerms && (
                <span style={{ fontSize: '0.74rem', opacity: 0.9 }}>{catalog.activeFestival.offerTerms}</span>
              )}
            </div>
            <strong style={{ fontSize: '1.08rem', lineHeight: 1.25 }}>
              {catalog.activeFestival.bannerHeadline}
            </strong>
            {catalog.activeFestival.bannerSubtitle && (
              <span style={{ fontSize: '0.84rem', opacity: 0.94 }}>
                {catalog.activeFestival.bannerSubtitle}
              </span>
            )}
          </section>
        )}

        {searchOpen && searchQuery.trim() ? (
          <section aria-label="Search results">
            <div className="qr-section-head">
              <div>
                <h1 className="qr-section-title">Search results</h1>
                <p className="qr-section-sub">
                  {searchResults.length} match{searchResults.length === 1 ? '' : 'es'} for “
                  {searchQuery.trim()}”
                </p>
              </div>
              <button
                type="button"
                className="qr-view-all-btn"
                onClick={() => {
                  setSearchQuery('');
                  setSearchOpen(false);
                }}
              >
                Clear
              </button>
            </div>
            <div className="qr-vlist">
              {searchResults.length === 0 ? (
                <div className="qr-vcard" style={{ justifyContent: 'center', padding: 20 }}>
                  <span>No published menu items match that search.</span>
                </div>
              ) : (
                searchResults.map((item) => (
                  <article key={item.id} className="qr-vcard" onClick={() => openItemSheet(item)}>
                    <div className="qr-vcard-media">
                      <img src={item.photo} alt={item.name} />
                      {item.isSpecial && (
                        <img src="/design/qr/07-Seal.svg" alt="" className="qr-card-seal" />
                      )}
                    </div>
                    <div className="qr-vcard-body">
                      <div className="qr-diet-row">
                        <span className={`qr-diet-box ${item.dietary}`} />
                        <span>{dietaryLabel(item.dietary)}</span>
                        {item.badge && <span>· {item.badge}</span>}
                      </div>
                      <h2 className="qr-card-title">{item.name}</h2>
                      <p className="qr-card-desc">{item.description}</p>
                      <div className="qr-card-foot">
                        <span className="qr-price-now">{formatRupees(item.pricePaise)}</span>
                        <button
                          type="button"
                          className="qr-add-btn"
                          disabled={item.isAvailable === false}
                          onClick={(e) => {
                            e.stopPropagation();
                            openItemSheet(item);
                          }}
                        >
                          {item.isAvailable === false
                            ? 'Sold out'
                            : item.kind === 'combo'
                              ? 'Customise'
                              : '+ Add'}
                        </button>
                      </div>
                    </div>
                  </article>
                ))
              )}
            </div>
          </section>
        ) : activeCategoryView !== null ? (
          (() => {
            const isCombos = activeCategoryView === 'combos';
            const cat = categories.find((c) => c.id === activeCategoryView);
            const list = isCombos
              ? combos
              : clientItems.filter((i) => i.kind === 'item' && i.categoryId === activeCategoryView);
            return (
              <section aria-label={isCombos ? 'Combos' : cat?.name ?? 'Category'}>
                <div className="qr-section-head">
                  <div>
                    <button
                      type="button"
                      className="qr-view-all-btn"
                      style={{ paddingLeft: 0, marginBottom: 4 }}
                      onClick={backToHomeBrowse}
                    >
                      ← Back to menu
                    </button>
                    <h1 className="qr-section-title">
                      {isCombos ? 'Combos' : cat?.name ?? 'Menu'}
                    </h1>
                    <p className="qr-section-sub">
                      {isCombos
                        ? 'Customise pairings and see live savings vs. buying separately'
                        : cat?.subtitle}
                    </p>
                  </div>
                </div>

                <div className="qr-vlist">
                  {list.map((item) => (
                    <article
                      key={item.id}
                      className="qr-vcard"
                      style={item.isAvailable === false ? { opacity: 0.62 } : undefined}
                      onClick={() => openItemSheet(item)}
                    >
                      <div className="qr-vcard-media">
                        <img src={item.photo} alt={item.name} />
                        {item.isSpecial && (
                          <img src="/design/qr/07-Seal.svg" alt="Special" className="qr-card-seal" />
                        )}
                      </div>
                      <div className="qr-vcard-body">
                        <div className="qr-diet-row">
                          <span className={`qr-diet-box ${item.dietary}`} />
                          <span>{dietaryLabel(item.dietary)}</span>
                          {item.badge && <span>· {item.badge}</span>}
                        </div>
                        <h2 className="qr-card-title">{item.name}</h2>
                        <p className="qr-card-desc">
                          {item.isAvailable === false && item.unavailableReason
                            ? item.unavailableReason
                            : item.description}
                        </p>
                        <div className="qr-card-foot">
                          <div className="qr-price-col">
                            {item.regularPricePaise && item.regularPricePaise > item.pricePaise && (
                              <span className="qr-price-was">
                                {formatRupees(item.regularPricePaise)}
                              </span>
                            )}
                            <span className="qr-price-now">
                              {item.comboSlots && item.comboSlots.length > 0 ? 'From ' : ''}
                              {formatRupees(item.pricePaise)}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="qr-add-btn"
                            disabled={item.isAvailable === false}
                            onClick={(e) => {
                              e.stopPropagation();
                              openItemSheet(item);
                            }}
                          >
                            {item.isAvailable === false
                              ? 'Sold out'
                              : item.kind === 'combo'
                                ? 'Customise'
                                : '+ Add'}
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            );
          })()
        ) : (
          <>
            {/* 2. Today's Offers — Hidden when no offer is active */}
            {activeOffers.length > 0 && (
              <section
                ref={offersRegionRef}
                className="qr-offers-wrap"
                aria-roledescription="carousel"
                aria-label="Today's Offers"
                onMouseEnter={() => setCarouselInteracting(true)}
                onMouseLeave={() => setCarouselInteracting(false)}
                onTouchStart={() => setCarouselInteracting(true)}
                onTouchEnd={() => setCarouselInteracting(false)}
                onFocus={() => setCarouselInteracting(true)}
                onBlur={() => setCarouselInteracting(false)}
              >
                <div className="qr-section-head">
                  <div>
                    <h1 className="qr-section-title">Today’s Offers</h1>
                    <p className="qr-section-sub">Swipe or tap a deal to customise</p>
                  </div>
                  {activeOffers.length > 1 && (
                    <div className="qr-offers-header-controls">
                      <button
                        type="button"
                        className="qr-mini-ctrl"
                        aria-label="Previous offer"
                        onClick={() => scrollToOffer(activeOfferIdx - 1)}
                      >
                        ‹
                      </button>
                      <button
                        type="button"
                        className="qr-mini-ctrl"
                        aria-label="Next offer"
                        onClick={() => scrollToOffer(activeOfferIdx + 1)}
                      >
                        ›
                      </button>
                      <button
                        type="button"
                        className="qr-mini-ctrl"
                        onClick={() => setCarouselPaused((p) => !p)}
                      >
                        {carouselPaused ? 'Play' : 'Pause'}
                      </button>
                    </div>
                  )}
                </div>

                <div
                  ref={offersTrackRef}
                  className="qr-offers-track"
                  role="group"
                  aria-label="Offer slides"
                  tabIndex={0}
                  onScroll={handleOfferScroll}
                >
                  {activeOffers.map((offer, idx) => {
                    const linked = offer.primaryTargetItemId
                      ? clientItems.find((m) => m.id === offer.primaryTargetItemId)
                      : undefined;
                    return (
                      <article
                        key={offer.id}
                        className="qr-offer-card"
                        style={!offer.isAvailable ? { opacity: 0.72 } : undefined}
                        role="group"
                        aria-roledescription="slide"
                        aria-label={`${idx + 1} of ${activeOffers.length}: ${offer.headline}`}
                      >
                        <div className="qr-offer-media">
                          <img src={offer.photo} alt={offer.headline} className="qr-offer-photo" />
                          <img
                            src="/design/qr/07-Seal.svg"
                            alt="Fillings Special"
                            className="qr-seal-badge"
                          />
                          <span className="qr-offer-deadline">{offer.deadlineLabel}</span>
                        </div>
                        <div className="qr-offer-body">
                          <h2 className="qr-offer-headline">{offer.headline}</h2>
                          <p className="qr-offer-sub">
                            {!offer.isAvailable
                              ? offer.unavailableReason || 'Deal currently unavailable'
                              : offer.description}
                          </p>
                          <div className="qr-offer-foot">
                            <div className="qr-offer-prices">
                              {offer.regularPricePaise !== null &&
                                offer.dealPricePaise !== null &&
                                offer.regularPricePaise > offer.dealPricePaise && (
                                  <span className="qr-strike">
                                    {formatRupees(offer.regularPricePaise)}
                                  </span>
                                )}
                              {offer.dealPricePaise !== null && (
                                <span className="qr-deal-price">
                                  {formatRupees(offer.dealPricePaise)}
                                </span>
                              )}
                              {offer.savingsPaise !== null && offer.savingsPaise > 0 && (
                                <span className="qr-save-chip">
                                  Save {formatRupees(offer.savingsPaise)}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              className="qr-offer-cta"
                              disabled={!offer.isAvailable || !linked}
                              onClick={() => linked && openItemSheet(linked, offer)}
                            >
                              {!offer.isAvailable ? 'Sold out' : 'Claim deal'}
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>

                <p className="qr-visually-hidden" role="status" aria-live="polite">
                  {offerLiveText}
                </p>

                {activeOffers.length > 1 && (
                  <nav className="qr-dots" aria-label="Choose an offer">
                    {activeOffers.map((o, idx) => (
                      <button
                        key={o.id}
                        type="button"
                        className="qr-dot-btn"
                        aria-label={`Go to offer ${idx + 1}: ${o.headline}`}
                        aria-current={activeOfferIdx === idx ? 'true' : undefined}
                        onClick={() => scrollToOffer(idx)}
                      >
                        <span className="qr-dot-shape" />
                      </button>
                    ))}
                  </nav>
                )}
              </section>
            )}

            {/* 3. Combos — Manually Swipeable Row + View all */}
            {combos.length > 0 && (
              <section aria-label="Combos">
                <div className="qr-section-head">
                  <div>
                    <h2 className="qr-section-title">Combos</h2>
                    <p className="qr-section-sub">Pairings with live separate-price savings</p>
                  </div>
                  <button
                    type="button"
                    className="qr-view-all-btn"
                    onClick={() => openCategoryVertical('combos')}
                  >
                    View all →
                  </button>
                </div>

                <div className="qr-hscroll">
                  {combos.map((combo) => (
                    <article
                      key={combo.id}
                      className="qr-card qr-card-combo"
                      style={combo.isAvailable === false ? { opacity: 0.62 } : undefined}
                      onClick={() => openItemSheet(combo)}
                    >
                      <div className="qr-card-media">
                        <img src={combo.photo} alt={combo.name} className="qr-card-photo" />
                        {combo.badge && <span className="qr-card-badge">{combo.badge}</span>}
                        {combo.isSpecial && (
                          <img src="/design/qr/07-Seal.svg" alt="" className="qr-card-seal" />
                        )}
                      </div>
                      <div className="qr-card-body">
                        <div className="qr-diet-row">
                          <span className={`qr-diet-box ${combo.dietary}`} />
                          <span>{dietaryLabel(combo.dietary)}</span>
                          {combo.regularPricePaise && combo.regularPricePaise > combo.pricePaise && (
                            <span style={{ color: 'var(--qr-cherry)', fontWeight: 900 }}>
                              · Save {formatRupees(combo.regularPricePaise - combo.pricePaise)}
                            </span>
                          )}
                        </div>
                        <h3 className="qr-card-title">{combo.name}</h3>
                        <p className="qr-card-desc">
                          {combo.isAvailable === false && combo.unavailableReason
                            ? combo.unavailableReason
                            : combo.description}
                        </p>
                        <div className="qr-card-foot">
                          <div className="qr-price-col">
                            {combo.regularPricePaise && combo.regularPricePaise > combo.pricePaise && (
                              <span className="qr-price-was">
                                {formatRupees(combo.regularPricePaise)}
                              </span>
                            )}
                            <span className="qr-price-now">
                              {combo.comboSlots && combo.comboSlots.length > 0 ? 'From ' : ''}
                              {formatRupees(combo.pricePaise)}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="qr-add-btn"
                            disabled={combo.isAvailable === false}
                            onClick={(e) => {
                              e.stopPropagation();
                              openItemSheet(combo);
                            }}
                          >
                            {combo.isAvailable === false ? 'Sold out' : 'Customise'}
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}

            {/* 4. Every Published Category */}
            {categories.map((cat) => {
              const items = clientItems.filter(
                (i) => i.kind === 'item' && i.categoryId === cat.id,
              );
              if (items.length === 0) return null;
              return (
                <section key={cat.id} aria-label={cat.name}>
                  <div className="qr-section-head">
                    <div>
                      <h2 className="qr-section-title">{cat.name}</h2>
                      <p className="qr-section-sub">{cat.subtitle}</p>
                    </div>
                    <button
                      type="button"
                      className="qr-view-all-btn"
                      onClick={() => openCategoryVertical(cat.id)}
                    >
                      View all →
                    </button>
                  </div>

                  <div className="qr-hscroll">
                    {items.map((item) => (
                      <article
                        key={item.id}
                        className="qr-card"
                        style={item.isAvailable === false ? { opacity: 0.62 } : undefined}
                        onClick={() => openItemSheet(item)}
                      >
                        <div className="qr-card-media">
                          <img src={item.photo} alt={item.name} className="qr-card-photo" />
                          {item.badge && <span className="qr-card-badge">{item.badge}</span>}
                          {item.isSpecial && (
                            <img src="/design/qr/07-Seal.svg" alt="" className="qr-card-seal" />
                          )}
                        </div>
                        <div className="qr-card-body">
                          <div className="qr-diet-row">
                            <span className={`qr-diet-box ${item.dietary}`} />
                            <span>{dietaryLabel(item.dietary)}</span>
                          </div>
                          <h3 className="qr-card-title">{item.name}</h3>
                          <p className="qr-card-desc">
                            {item.isAvailable === false && item.unavailableReason
                              ? item.unavailableReason
                              : item.description}
                          </p>
                          <div className="qr-card-foot">
                            <span className="qr-price-now">{formatRupees(item.pricePaise)}</span>
                            <button
                              type="button"
                              className="qr-add-btn"
                              disabled={item.isAvailable === false}
                              onClick={(e) => {
                                e.stopPropagation();
                                openItemSheet(item);
                              }}
                            >
                              {item.isAvailable === false ? 'Sold out' : '+ Add'}
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
              );
            })}
          </>
        )}
      </main>

      {/* First-visit Compact Mascot Welcome Popup */}
      {showWelcomePopup && (
        <div
          className="qr-welcome-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowWelcomePopup(false);
          }}
        >
          <div className="qr-welcome-card">
            <div className="qr-mascot-head">
              <div className="qr-mascot-avatar">
                <img src="/design/qr/04-Mascot.svg" alt="Fillings Cat Waiter" />
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', fontWeight: 800, opacity: 0.9 }}>
                  {catalog.activeFestival ? `${catalog.activeFestival.title} · ${headerContextLabel}` : headerContextLabel}
                </div>
                <strong id={titleId} style={{ fontSize: '1.02rem', lineHeight: 1.25 }}>
                  {catalog.activeFestival?.mascotGreeting || 'Welcome to Fillings! Hungry? I can help you pick.'}
                </strong>
              </div>
              <button
                type="button"
                className="qr-welcome-close"
                aria-label="Close welcome greeting"
                onClick={() => setShowWelcomePopup(false)}
              >
                ✕
              </button>
            </div>
            <div className="qr-welcome-actions">
              {activeOffers.length > 0 && (
                <button
                  type="button"
                  className="qr-btn-primary"
                  onClick={handleShowTodaysOffers}
                >
                  Show today’s offers
                </button>
              )}
              <button
                type="button"
                className="qr-btn-secondary"
                onClick={handleHelpMeChoose}
              >
                Help me choose
              </button>
              <button
                type="button"
                className="qr-btn-ghost"
                onClick={() => setShowWelcomePopup(false)}
              >
                Let me browse
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Near-Cart Compact Upgrade Suggestion (shown after adding an item) */}
      {upgradeOpportunity &&
        nearCartSuggestionHiddenForKey !== upgradeOpportunity.suggestionKey &&
        !showWelcomePopup &&
        !qrCardOpen &&
        !cartOpen &&
        !sheetItem &&
        !assistantOpen &&
        !drawerOpen && (
          <div
            role="region"
            aria-label="Suggested upgrade"
            style={{
              position: 'fixed',
              left: '50%',
              transform: 'translateX(-50%)',
              bottom: 76,
              width: 'min(440px, calc(100vw - 24px))',
              background: '#FFFAF0',
              border: '2px solid var(--qr-cherry)',
              borderRadius: 16,
              padding: '10px 12px',
              boxShadow: '0 10px 26px rgba(43, 9, 18, 0.18)',
              zIndex: 45,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div className="qr-mascot-avatar" style={{ width: 32, height: 32, borderRadius: 9, flexShrink: 0 }}>
                <img src="/design/qr/04-Mascot.svg" alt="" />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--qr-cherry-deep)', lineHeight: 1.25 }}>
                  {upgradeOpportunity.headline}
                </div>
                <div style={{ fontSize: '0.73rem', color: 'var(--qr-ink-muted)', marginTop: 2 }}>
                  New total: <strong>{formatRupees(payableTotalPaise + upgradeOpportunity.extraCostPaise)}</strong>
                  {upgradeOpportunity.savingVsSeparatePaise > 0 && (
                    <span style={{ color: 'var(--qr-cherry)', fontWeight: 800 }}>
                      {' '}· Save {formatRupees(upgradeOpportunity.savingVsSeparatePaise)}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="qr-btn-primary"
                disabled={upgradeBusy}
                style={{ flex: 1, minHeight: 36, fontSize: '0.8rem', padding: '6px 10px' }}
                onClick={() => void handleApplyUpgrade(upgradeOpportunity)}
              >
                {upgradeOpportunity.mode === 'combo_upgrade'
                  ? `Upgrade for ${formatRupees(upgradeOpportunity.extraCostPaise)}`
                  : `Add for ${formatRupees(upgradeOpportunity.extraCostPaise)}`}
              </button>
              <button
                type="button"
                className="qr-btn-ghost"
                style={{ minHeight: 36, fontSize: '0.78rem', padding: '6px 10px' }}
                onClick={() => handleDeclineUpgrade(upgradeOpportunity.suggestionKey)}
              >
                No thanks
              </button>
            </div>
          </div>
        )}

      {/* Thumb-reach Sticky Bottom Dock */}
      <div className="qr-bottom-dock">
        <div className="qr-bottom-dock-inner">
          <button
            type="button"
            className="qr-ask-cat-btn"
            aria-label="Ask the cat assistant"
            onClick={() => {
              setAssistantView('menu');
              setGuideStep(0);
              setGuideDone(false);
              setAssistantOpen(true);
            }}
          >
            <img src="/design/qr/04-Mascot.svg" alt="" />
            <span>Ask the cat</span>
          </button>

          <button
            type="button"
            className="qr-view-order-btn"
            style={
              totalItems === 0
                ? {
                    background: 'var(--qr-blush)',
                    color: 'var(--qr-cherry)',
                    boxShadow: 'none',
                    border: '1px solid var(--qr-border)',
                  }
                : undefined
            }
            onClick={handleOpenCart}
          >
            <span>
              {totalItems === 0
                ? activeOrder && !activeOrder.isPaid
                  ? `${activeOrder.orderNumber} · ${formatKitchenStatusLabel(activeOrder)}`
                  : 'View order · 0 items'
                : addingToOrderMode && activeOrder && !activeOrder.isPaid
                  ? `Add ${totalItems} to ${activeOrder.orderNumber}`
                  : `View order · ${totalItems} ${totalItems === 1 ? 'item' : 'items'}`}
              {cartDriftIssues.length > 0 ? ' (Review changes)' : ''}
            </span>
            <span>
              {totalItems === 0
                ? activeOrder && !activeOrder.isPaid
                  ? `${formatRupees(activeOrder.payableTotalPaise)} →`
                  : isDemoPreviewMode
                    ? 'Preview'
                    : 'Empty'
                : `${formatRupees(payableTotalPaise)} →`}
            </span>
          </button>
        </div>
      </div>

      {/* Undo / Feedback Toast */}
      {toast && (
        <div className="qr-toast" role="status" aria-live="polite">
          <span>{toast.text}</span>
          {toast.undoLineKey && (
            <button
              type="button"
              className="qr-mini-ctrl"
              style={{ background: 'var(--qr-cream)', color: 'var(--qr-cherry)' }}
              onClick={() => handleUndoUpgrade(toast.undoLineKey!)}
            >
              Undo
            </button>
          )}
        </div>
      )}

      {/* Hamburger Category Drawer */}
      <dialog
        ref={drawerRef}
        className="qr-drawer-dialog"
        aria-label="Menu categories"
        closedby="any"
        onClose={() => setDrawerOpen(false)}
        onClick={(e) => backdropLightDismiss(e, () => setDrawerOpen(false))}
      >
        <div className="qr-sheet-head">
          <strong style={{ color: 'var(--qr-cherry)', fontSize: '1.02rem' }}>Browse Menu</strong>
          <button
            type="button"
            className="qr-icon-btn"
            aria-label="Close drawer"
            onClick={() => setDrawerOpen(false)}
          >
            ✕
          </button>
        </div>
        <div className="qr-sheet-body">
          {activeOffers.length > 0 && (
            <button
              type="button"
              className="qr-choice-chip"
              onClick={() => {
                setDrawerOpen(false);
                setActiveCategoryView(null);
                window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
              }}
            >
              <span>Today’s Offers ({activeOffers.length})</span>
              <span>★</span>
            </button>
          )}
          {combos.length > 0 && (
            <button
              type="button"
              className="qr-choice-chip"
              aria-pressed={activeCategoryView === 'combos'}
              onClick={() => openCategoryVertical('combos')}
            >
              <span>Combos ({combos.length})</span>
              <span>→</span>
            </button>
          )}
          {categories.map((c) => {
            const count = clientItems.filter(
              (i) => i.kind === 'item' && i.categoryId === c.id,
            ).length;
            return (
              <button
                key={c.id}
                type="button"
                className="qr-choice-chip"
                aria-pressed={activeCategoryView === c.id}
                onClick={() => openCategoryVertical(c.id)}
              >
                <span>{c.name}</span>
                <span style={{ color: 'var(--qr-ink-muted)', fontSize: '0.78rem' }}>
                  {count} items →
                </span>
              </button>
            );
          })}

          <hr style={{ border: 0, borderTop: '1px solid var(--qr-border)', margin: '4px 0' }} />

          <button
            type="button"
            className="qr-btn-secondary"
            onClick={() => {
              setDrawerOpen(false);
              setQrCardOpen(true);
            }}
          >
            Test QR Table Card (09-Arch)
          </button>
        </div>
      </dialog>

      {/* Mascot Assistant & Guided "Help me choose" Dialog */}
      <dialog
        ref={assistantDialogRef}
        className="qr-sheet-dialog"
        aria-label="Ask the Fillings cat"
        closedby="any"
        onClose={() => setAssistantOpen(false)}
        onClick={(e) => backdropLightDismiss(e, () => setAssistantOpen(false))}
      >
        <div className="qr-mascot-head">
          <div className="qr-mascot-avatar">
            <img src="/design/qr/04-Mascot.svg" alt="Fillings Cat" />
          </div>
          <div>
            <strong>Fillings Cat Waiter</strong>
            <div style={{ fontSize: '0.78rem', opacity: 0.9 }}>
              {guideStep > 0 && !guideDone
                ? `Quick question ${guideStep} of 3 (skippable)`
                : 'Ready to help you pick'}
            </div>
          </div>
          <button
            type="button"
            className="qr-welcome-close"
            aria-label="Close cat assistant"
            onClick={() => setAssistantOpen(false)}
          >
            ✕
          </button>
        </div>

        <div className="qr-sheet-body">
          {assistantView === 'whats_new' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>Fresh &amp; New at Fillings:</strong>
                <button
                  type="button"
                  className="qr-view-all-btn"
                  onClick={() => {
                    setAssistantView('menu');
                    setGuideStep(0);
                    setGuideDone(false);
                  }}
                >
                  Back
                </button>
              </div>
              {newLaunchItems.map((item) => (
                <div key={item.id} className="qr-vcard">
                  <div className="qr-vcard-media" style={{ width: 82, height: 82 }}>
                    <img src={item.photo} alt={item.name} />
                  </div>
                  <div className="qr-vcard-body">
                    <strong style={{ fontSize: '0.92rem' }}>{item.name}</strong>
                    <span style={{ fontSize: '0.76rem', color: 'var(--qr-ink-muted)' }}>
                      New launch · {dietaryLabel(item.dietary)}
                    </span>
                    <div className="qr-card-foot">
                      <span className="qr-price-now">{formatRupees(item.pricePaise)}</span>
                      <button
                        type="button"
                        className="qr-add-btn"
                        onClick={() => {
                          setAssistantOpen(false);
                          openItemSheet(item, undefined, {
                            suggestionKind: 'cat_whats_new',
                            suggestionKey: `cat-new:${item.id}`,
                            label: item.name,
                            targetItemId: item.id,
                            originalUnitPricePaise: 0,
                            extraPaidPerUnitPaise: item.pricePaise,
                          });
                        }}
                      >
                        {item.kind === 'combo' ? 'Customise' : '+ Add'}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : guideStep === 0 && !guideDone && (
            <>
              <button
                type="button"
                className="qr-btn-primary"
                onClick={() => {
                  setGuideStep(1);
                  setGuideDone(false);
                }}
              >
                Help me choose
              </button>
              {newLaunchItems.length > 0 && (
                <button
                  type="button"
                  className="qr-btn-secondary"
                  onClick={() => setAssistantView('whats_new')}
                >
                  What’s new? ({newLaunchItems.length})
                </button>
              )}
              {activeOffers.length > 0 && (
                <button
                  type="button"
                  className="qr-btn-secondary"
                  onClick={() => {
                    setAssistantOpen(false);
                    handleShowTodaysOffers();
                  }}
                >
                  Today’s offers ({activeOffers.length})
                </button>
              )}
              {upgradeOpportunity && (
                <div
                  style={{
                    border: '1.5px solid var(--qr-cherry)',
                    borderRadius: 16,
                    padding: 12,
                    background: 'var(--qr-blush-soft)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <strong style={{ color: 'var(--qr-cherry)', fontSize: '0.9rem' }}>
                    {upgradeOpportunity.headline}
                  </strong>
                  <span style={{ fontSize: '0.76rem', color: 'var(--qr-ink-muted)' }}>
                    New total: {formatRupees(payableTotalPaise + upgradeOpportunity.extraCostPaise)}
                    {upgradeOpportunity.savingVsSeparatePaise > 0 &&
                      ` · Save ${formatRupees(upgradeOpportunity.savingVsSeparatePaise)}`}
                  </span>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="qr-btn-primary"
                      disabled={upgradeBusy}
                      style={{ flex: 1 }}
                      onClick={() => {
                        void handleApplyUpgrade(upgradeOpportunity);
                        setAssistantOpen(false);
                      }}
                    >
                      {upgradeOpportunity.mode === 'combo_upgrade'
                        ? `Upgrade for ${formatRupees(upgradeOpportunity.extraCostPaise)}`
                        : `Add for ${formatRupees(upgradeOpportunity.extraCostPaise)}`}
                    </button>
                    <button
                      type="button"
                      className="qr-btn-ghost"
                      onClick={() => handleDeclineUpgrade(upgradeOpportunity.suggestionKey)}
                    >
                      No thanks
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {assistantView === 'menu' && guideStep === 1 && !guideDone && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <strong>1. Quick bite, full meal or something to share?</strong>
              {(
                [
                  ['quick_bite', 'Quick bite (coffee, snack or dessert)'],
                  ['full_meal', 'Full meal (sandwich, main or combo)'],
                  ['share', 'Something to share (combo or shareable sides)'],
                  ['skip', 'Skip this question'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className="qr-choice-chip"
                  onClick={() => {
                    setPrefs((p) => ({ ...p, appetite: val }));
                    setGuideStep(2);
                  }}
                >
                  <span>{label}</span>
                  <span>→</span>
                </button>
              ))}
            </div>
          )}

          {assistantView === 'menu' && guideStep === 2 && !guideDone && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <strong>2. Any food preferences?</strong>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {(
                  [
                    ['veg', 'Vegetarian only'],
                    ['any', 'No dietary restriction (show Veg & Egg)'],
                    ['skip', 'Skip dietary filter'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    className="qr-choice-chip"
                    style={prefs.dietary === val ? { borderColor: 'var(--qr-cherry)', fontWeight: 800 } : undefined}
                    onClick={() => setPrefs((p) => ({ ...p, dietary: val }))}
                  >
                    <span>{label}</span>
                    <span>{prefs.dietary === val ? '✓' : ''}</span>
                  </button>
                ))}
              </div>
              <div>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, marginBottom: 6 }}>
                  Exclude confirmed allergens (optional):
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {(['dairy', 'gluten', 'nuts', 'soy', 'egg'] as const).map((alg) => {
                    const active = prefs.excludeAllergens.includes(alg);
                    return (
                      <button
                        key={alg}
                        type="button"
                        className="qr-choice-chip"
                        style={{
                          padding: '6px 10px',
                          width: 'auto',
                          background: active ? 'var(--qr-cherry)' : undefined,
                          color: active ? '#FFFAF0' : undefined,
                        }}
                        onClick={() =>
                          setPrefs((p) => ({
                            ...p,
                            excludeAllergens: active
                              ? p.excludeAllergens.filter((a) => a !== alg)
                              : [...p.excludeAllergens, alg],
                          }))
                        }
                      >
                        No {alg}
                      </button>
                    );
                  })}
                </div>
              </div>
              <button
                type="button"
                className="qr-btn-primary"
                onClick={() => setGuideStep(3)}
              >
                Continue to Budget →
              </button>
            </div>
          )}

          {assistantView === 'menu' && guideStep === 3 && !guideDone && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <strong>3. What’s your budget per person?</strong>
              {(
                [
                  ['under_180', 'Under ₹180 per person'],
                  ['180_300', '₹180 – ₹300 per person'],
                  ['over_300', '₹300+ (signature specials & combos)'],
                  ['any', 'No limit / show best picks'],
                  ['skip', 'Skip'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className="qr-choice-chip"
                  onClick={() => {
                    setPrefs((p) => ({ ...p, budget: val }));
                    setGuideDone(true);
                  }}
                >
                  <span>{label}</span>
                  <span>→</span>
                </button>
              ))}
            </div>
          )}

          {assistantView === 'menu' && guideDone && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <strong>Here are picks for you:</strong>
                <button
                  type="button"
                  className="qr-view-all-btn"
                  onClick={() => {
                    setGuideStep(1);
                    setGuideDone(false);
                  }}
                >
                  Change all
                </button>
              </div>
              {/* Tap any answer chip to change it without starting over */}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="qr-choice-chip"
                  style={{ width: 'auto', padding: '5px 10px', fontSize: '0.76rem' }}
                  onClick={() => {
                    setGuideStep(1);
                    setGuideDone(false);
                  }}
                >
                  Portion: {prefs.appetite === 'skip' ? 'Any' : prefs.appetite.replace('_', ' ')} ✎
                </button>
                <button
                  type="button"
                  className="qr-choice-chip"
                  style={{ width: 'auto', padding: '5px 10px', fontSize: '0.76rem' }}
                  onClick={() => {
                    setGuideStep(2);
                    setGuideDone(false);
                  }}
                >
                  Prefs: {prefs.dietary === 'veg' ? 'Veg' : 'Any'}
                  {prefs.excludeAllergens.length > 0 ? ` (−${prefs.excludeAllergens.join(',')})` : ''} ✎
                </button>
                <button
                  type="button"
                  className="qr-choice-chip"
                  style={{ width: 'auto', padding: '5px 10px', fontSize: '0.76rem' }}
                  onClick={() => {
                    setGuideStep(3);
                    setGuideDone(false);
                  }}
                >
                  Budget: {prefs.budget === 'under_180' ? '<₹180' : prefs.budget === '180_300' ? '₹180–300' : prefs.budget === 'over_300' ? '₹300+' : 'Any'} ✎
                </button>
              </div>

              {guidedRecommendationResult.picks.length === 0 ? (
                <div
                  style={{
                    border: '1px solid var(--qr-border)',
                    borderRadius: 14,
                    padding: 12,
                    background: '#fff',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <strong style={{ fontSize: '0.86rem', color: 'var(--qr-cherry)' }}>
                    No exact match right now
                  </strong>
                  <span style={{ fontSize: '0.8rem', color: 'var(--qr-ink-muted)' }}>
                    {guidedRecommendationResult.emptyExplanation}
                  </span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {guidedRecommendationResult.relaxSuggestions.map((rel) => (
                      <button
                        key={rel.label}
                        type="button"
                        className="qr-btn-secondary"
                        style={{ minHeight: 34, padding: '6px 10px', fontSize: '0.78rem' }}
                        onClick={() => setPrefs((p) => ({ ...p, ...rel.patch }))}
                      >
                        {rel.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                guidedRecommendationResult.picks.map(({ item, reason }) => (
                  <div key={item.id} className="qr-vcard">
                    <div className="qr-vcard-media" style={{ width: 82, height: 82 }}>
                      <img src={item.photo} alt={item.name} />
                    </div>
                    <div className="qr-vcard-body">
                      <strong style={{ fontSize: '0.92rem' }}>{item.name}</strong>
                      <span style={{ fontSize: '0.76rem', color: 'var(--qr-ink-muted)' }}>
                        {reason}
                      </span>
                      <div className="qr-card-foot">
                        <span className="qr-price-now">{formatRupees(item.pricePaise)}</span>
                        <button
                          type="button"
                          className="qr-add-btn"
                          onClick={() => {
                            if (qrSessionId) {
                              fireTelemetry({
                                sessionId: qrSessionId,
                                eventType: 'suggestion_shown',
                                dedupKey: `${qrSessionId}:cat-guide:${item.id}`,
                                entryType,
                                codeValue: initialTableCode ?? initialCampaignCode ?? null,
                                suggestionKind: 'cat_guide',
                                suggestionKey: `cat-guide:${item.id}`,
                                targetItemId: item.id,
                                targetItemName: item.name,
                                originalUnitPricePaise: 0,
                                extraPaidPerUnitPaise: item.pricePaise,
                              });
                            }
                            setAssistantOpen(false);
                            openItemSheet(item, undefined, {
                              suggestionKind: 'cat_guide',
                              suggestionKey: `cat-guide:${item.id}`,
                              label: item.name,
                              targetItemId: item.id,
                              originalUnitPricePaise: 0,
                              extraPaidPerUnitPaise: item.pricePaise,
                            });
                          }}
                        >
                          {item.kind === 'combo' ? 'Customise' : '+ Add'}
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </dialog>

      {/* Item / Customisable Combo Bottom Sheet */}
      <dialog
        ref={itemDialogRef}
        className="qr-sheet-dialog"
        aria-label={effectiveSheetItem?.name ?? 'Customise item'}
        closedby="any"
        onClose={() => {
          setSheetItem(null);
          setSheetOfferContext(null);
        }}
        onClick={(e) =>
          backdropLightDismiss(e, () => {
            setSheetItem(null);
            setSheetOfferContext(null);
          })
        }
      >
        {effectiveSheetItem && sheetPricing && (
          <>
            <div className="qr-sheet-head">
              <div>
                <div style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--qr-cherry)' }}>
                  {sheetOfferContext
                    ? `${sheetOfferContext.deadlineLabel} · Featured Deal`
                    : effectiveSheetItem.kind === 'combo'
                      ? 'CUSTOMISABLE COMBO'
                      : dietaryLabel(effectiveSheetItem.dietary)}
                </div>
                <strong style={{ fontSize: '1.05rem' }}>{effectiveSheetItem.name}</strong>
              </div>
              <button
                type="button"
                className="qr-icon-btn"
                aria-label="Close item customiser"
                onClick={() => {
                  setSheetItem(null);
                  setSheetOfferContext(null);
                }}
              >
                ✕
              </button>
            </div>

            <div className="qr-sheet-body">
              <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                <img
                  src={effectiveSheetItem.photo}
                  alt={effectiveSheetItem.name}
                  style={{ width: 78, height: 78, borderRadius: 14, objectFit: 'cover' }}
                />
                <div>
                  <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--qr-ink-muted)' }}>
                    {effectiveSheetItem.description}
                  </p>
                  {sheetPricing.savingsPerUnitPaise > 0 && (
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                      <span className="qr-price-was">
                        Bought separately {formatRupees(sheetPricing.regularUnitPricePaise)}
                      </span>
                      <span className="qr-price-now" style={{ fontSize: '1.1rem' }}>
                        {formatRupees(sheetPricing.unitPricePaise)}
                      </span>
                      <span
                        className="qr-save-chip"
                        style={{ background: 'var(--qr-cherry)', color: 'var(--qr-cream)' }}
                      >
                        Save {formatRupees(sheetPricing.savingsPerUnitPaise)}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {effectiveSheetItem.fixedComponentsSummary &&
                effectiveSheetItem.fixedComponentsSummary.length > 0 && (
                  <div
                    style={{
                      background: 'var(--qr-blush-soft)',
                      border: '1px solid var(--qr-border)',
                      borderRadius: 12,
                      padding: '8px 12px',
                      fontSize: '0.82rem',
                    }}
                  >
                    <strong>Includes:</strong> {effectiveSheetItem.fixedComponentsSummary.join(' · ')}
                  </div>
                )}

              {effectiveSheetItem.sizes && effectiveSheetItem.sizes.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <strong style={{ fontSize: '0.86rem' }}>Choose Size</strong>
                  {effectiveSheetItem.sizes.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className="qr-choice-chip"
                      aria-pressed={sheetSelection.sizeId === s.id}
                      onClick={() => setSheetSelection((p) => ({ ...p, sizeId: s.id }))}
                    >
                      <span>{s.label}</span>
                      <span>
                        {s.deltaPaise === 0
                          ? formatRupees(effectiveSheetItem.pricePaise)
                          : `+${formatRupees(s.deltaPaise)}`}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* Combo Choice Slots (disable sold-out choices while keeping combo active if alternatives exist) */}
              {effectiveSheetItem.comboSlots?.map((slot) => {
                const chosenId = sheetSelection.slotChoiceIds[slot.id];
                return (
                  <div key={slot.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <strong style={{ fontSize: '0.86rem' }}>{slot.title}</strong>
                    {slot.choices.map((ch) => {
                      const soldOut = ch.isAvailable === false;
                      return (
                        <button
                          key={ch.itemId}
                          type="button"
                          className="qr-choice-chip"
                          disabled={soldOut}
                          style={soldOut ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}
                          aria-pressed={chosenId === ch.itemId}
                          onClick={() =>
                            setSheetSelection((p) => ({
                              ...p,
                              slotChoiceIds: { ...p.slotChoiceIds, [slot.id]: ch.itemId },
                            }))
                          }
                        >
                          <span>
                            {ch.name}{' '}
                            <small style={{ color: 'var(--qr-ink-muted)', fontWeight: 600 }}>
                              (reg {formatRupees(ch.regularPricePaise)})
                            </small>
                          </span>
                          <span style={{ fontWeight: 900, color: soldOut ? 'var(--qr-ink-muted)' : 'var(--qr-cherry)' }}>
                            {soldOut
                              ? 'Sold out'
                              : ch.deltaPaise === 0
                                ? 'Included'
                                : ch.deltaPaise > 0
                                  ? `+${formatRupees(ch.deltaPaise)}`
                                  : `−${formatRupees(Math.abs(ch.deltaPaise))}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}

              {effectiveSheetItem.addons && effectiveSheetItem.addons.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <strong style={{ fontSize: '0.86rem' }}>Optional Extras</strong>
                  {effectiveSheetItem.addons.map((ad) => {
                    const checked = sheetSelection.addonIds.includes(ad.id);
                    return (
                      <button
                        key={ad.id}
                        type="button"
                        className="qr-choice-chip"
                        aria-pressed={checked}
                        onClick={() =>
                          setSheetSelection((p) => ({
                            ...p,
                            addonIds: checked
                              ? p.addonIds.filter((id) => id !== ad.id)
                              : [...p.addonIds, ad.id],
                          }))
                        }
                      >
                        <span>{ad.name}</span>
                        <span>+{formatRupees(ad.pricePaise)}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: '0.84rem', fontWeight: 800 }}>
                Preparation Notes (optional)
                <input
                  type="text"
                  className="qr-search-input"
                  style={{ borderRadius: 12 }}
                  placeholder="e.g. Less ice, extra toasted, no onion"
                  value={sheetSelection.prepNote}
                  onChange={(e) =>
                    setSheetSelection((p) => ({ ...p, prepNote: e.target.value }))
                  }
                />
              </label>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className="qr-icon-btn"
                    aria-label="Decrease quantity"
                    onClick={() => setSheetQty((q) => Math.max(1, q - 1))}
                  >
                    −
                  </button>
                  <strong style={{ minWidth: 24, textAlign: 'center' }}>{sheetQty}</strong>
                  <button
                    type="button"
                    className="qr-icon-btn"
                    aria-label="Increase quantity"
                    onClick={() => setSheetQty((q) => Math.min(20, q + 1))}
                  >
                    +
                  </button>
                </div>

                <button
                  type="button"
                  className="qr-btn-primary"
                  style={{ flex: 1 }}
                  disabled={sheetPricing.missingRequiredSlot}
                  onClick={handleAddFromSheet}
                >
                  {effectiveSheetItem.kind === 'combo' ? 'Add combo' : 'Add'} ·{' '}
                  {formatRupees(sheetPricing.unitPricePaise * sheetQty)}
                </button>
              </div>
            </div>
          </>
        )}
      </dialog>

      {/* Cart Review & Preview Checkout Dialog */}
      <dialog
        ref={cartDialogRef}
        className="qr-sheet-dialog"
        aria-label="Your Order Preview"
        closedby="any"
        onClose={() => setCartOpen(false)}
        onClick={(e) => backdropLightDismiss(e, () => setCartOpen(false))}
      >
        <div className="qr-sheet-head">
          <div>
            <div style={{ fontSize: '0.72rem', fontWeight: 900, color: 'var(--qr-cherry)' }}>
              CHECKOUT PREVIEW · NO REAL BILL SENT
            </div>
            <strong style={{ fontSize: '1.05rem' }}>
              Your Order ({totalItems} {totalItems === 1 ? 'item' : 'items'})
            </strong>
          </div>
          <button
            type="button"
            className="qr-icon-btn"
            aria-label="Close order review"
            onClick={() => setCartOpen(false)}
          >
            ✕
          </button>
        </div>

        <div className="qr-sheet-body">
          {toast && (
            <div
              role="status"
              aria-live="polite"
              style={{
                background: '#2b1318',
                color: 'var(--qr-cream)',
                borderRadius: 12,
                padding: '9px 12px',
                fontSize: '0.8rem',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <span>{toast.text}</span>
              {toast.undoLineKey && (
                <button
                  type="button"
                  className="qr-mini-ctrl"
                  style={{ width: 'auto', padding: '0 10px', background: 'var(--qr-cream)', color: 'var(--qr-cherry)' }}
                  onClick={() => handleUndoUpgrade(toast.undoLineKey!)}
                >
                  Undo
                </button>
              )}
            </div>
          )}

          <div
            style={{
              background: isDemoPreviewMode ? '#fffbeb' : 'var(--qr-blush)',
              border: `1.5px solid ${isDemoPreviewMode ? '#d97706' : 'var(--qr-cherry)'}`,
              borderRadius: 14,
              padding: '10px 12px',
              fontSize: '0.8rem',
              fontWeight: 700,
              color: isDemoPreviewMode ? '#92400e' : 'var(--qr-cherry-deep)',
            }}
          >
            {isDemoPreviewMode
              ? 'Admin Mobile Preview (Demo Mode): Explore flows safely — preview mode never sends real orders to Sales & Counter.'
              : addingToOrderMode && activeOrder && !activeOrder.isPaid && activeOrder.kitchenStatus !== 'cancelled'
                ? `Adding items to unpaid Order ${activeOrder.orderNumber}. Pay at the counter when ready.`
                : 'Pay at the counter — your order goes straight to the kitchen & counter bill.'}
          </div>

          {tableSwitchNotice && !isDemoPreviewMode && cart.lines.length > 0 && (
            <div
              role="alert"
              style={{
                background: '#fffbeb',
                border: '1.5px solid #d97706',
                borderRadius: 14,
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                fontSize: '0.8rem',
                color: '#92400e',
              }}
            >
              <div>
                <strong>Table / QR Changed:</strong> Your saved basket came from{' '}
                <strong>{tableSwitchNotice.fromLabel}</strong> and will now send to{' '}
                <strong>{tableSwitchNotice.toLabel}</strong>. Please confirm before ordering.
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="qr-pill-btn"
                  onClick={() => setTableSwitchNotice(null)}
                >
                  Keep items for {tableSwitchNotice.toLabel}
                </button>
                <button
                  type="button"
                  className="qr-pill-btn"
                  onClick={() => {
                    setCart(
                      createEmptyQrCartState(
                        entryType,
                        initialTableCode ?? null,
                        initialCampaignCode ?? null,
                      ),
                    );
                    setTableSwitchNotice(null);
                  }}
                >
                  Clear old basket
                </button>
              </div>
            </div>
          )}

          {!isDemoPreviewMode && openActiveOrder && cart.lines.length > 0 && (
              <div
                style={{
                  background: '#fff',
                  border: '1.5px solid var(--qr-border)',
                  borderRadius: 14,
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  fontSize: '0.8rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <strong>Add to open bill or start a separate one?</strong>
                  <span style={{ color: 'var(--qr-ink-muted)', fontSize: '0.74rem' }}>
                    {openBills.length > 1
                      ? `${openBills.length} bills open`
                      : `Current bill ${formatRupees(openActiveOrder.payableTotalPaise)}`}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="qr-pill-btn"
                    aria-pressed={addingToOrderMode}
                    style={{ flex: 1, minHeight: 36, padding: '5px 10px', fontSize: '0.78rem' }}
                    onClick={() => setAddingToOrderMode(true)}
                  >
                    {openBills.length > 1
                      ? `Add to ${getFriendlyBillLabel(openActiveOrder.orderId)}`
                      : `Add to current bill`}
                  </button>
                  <button
                    type="button"
                    className="qr-pill-btn"
                    aria-pressed={!addingToOrderMode}
                    style={{ flex: 1, minHeight: 36, padding: '5px 10px', fontSize: '0.78rem' }}
                    onClick={() => setAddingToOrderMode(false)}
                  >
                    New separate bill
                  </button>
                </div>
                {addingToOrderMode && openBills.length > 1 && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.72rem', color: 'var(--qr-ink-muted)' }}>Add to:</span>
                    {openBills.map((b) => (
                      <button
                        key={b.orderId}
                        type="button"
                        className="qr-pill-btn"
                        aria-pressed={openActiveOrder.orderId === b.orderId}
                        style={{ minHeight: 28, padding: '2px 9px', fontSize: '0.72rem' }}
                        onClick={() => setActiveOrder(b)}
                      >
                        {getFriendlyBillLabel(b.orderId)} ({formatRupees(b.payableTotalPaise)})
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

          {serverStaleChanges.length > 0 && (
            <div
              role="alert"
              style={{
                background: '#fff4e5',
                border: '2px solid #b45309',
                borderRadius: 14,
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <strong style={{ color: '#92400e', fontSize: '0.88rem' }}>
                Counter menu updated during checkout
              </strong>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: '0.8rem', color: '#78350f' }}>
                {serverStaleChanges.map((reason, idx) => (
                  <li key={`${idx}-${reason}`}>{reason}</li>
                ))}
              </ul>
              <button
                type="button"
                className="qr-btn-primary"
                style={{ background: '#92400e' }}
                onClick={() => void handleConfirmServerStale()}
              >
                Refresh &amp; confirm updated prices
              </button>
            </div>
          )}

          {/* Menu Price / Availability Drift Reconfirmation */}
          {cartDriftIssues.length > 0 && (
            <div
              role="alert"
              style={{
                background: '#fff4e5',
                border: '2px solid #b45309',
                borderRadius: 14,
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <strong style={{ color: '#92400e', fontSize: '0.88rem' }}>
                Menu changed while items were in your cart
              </strong>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: '0.8rem', color: '#78350f' }}>
                {cartDriftIssues.map((iss) => (
                  <li key={iss.lineKey}>
                    <strong>{iss.itemName}</strong>: {iss.reason}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="qr-btn-primary"
                style={{ background: '#92400e' }}
                onClick={handleConfirmCartDrift}
              >
                Confirm updated prices &amp; remove unavailable items
              </button>
            </div>
          )}

          {cart.lines.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '24px 8px', color: 'var(--qr-ink-muted)', display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
              <span>Your basket is empty. Tap + Add on any item or Ask the cat to pick!</span>
              {!isDemoPreviewMode && activeOrder && (
                <button
                  type="button"
                  className="qr-btn-secondary"
                  style={{ minHeight: 40, width: 'auto', padding: '8px 16px' }}
                  onClick={() => {
                    setCartOpen(false);
                    void refreshActiveOrder(activeOrder.orderId);
                    setOrderStatusOpen(true);
                  }}
                >
                  {openBills.length > 1
                    ? `View Your ${openBills.length} Open Bills`
                    : `View ${getFriendlyBillLabel(activeOrder.orderId)} (${formatRupees(activeOrder.payableTotalPaise)})`}
                </button>
              )}
            </div>
          ) : (
            <>
              {upgradeOpportunity && (
                <div
                  style={{
                    border: '2px solid var(--qr-cherry)',
                    borderRadius: 16,
                    padding: 12,
                    background: 'var(--qr-blush-soft)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <div className="qr-mascot-avatar" style={{ width: 36, height: 36, borderRadius: 10 }}>
                      <img src="/design/qr/04-Mascot.svg" alt="" />
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <strong style={{ fontSize: '0.86rem', color: 'var(--qr-cherry-deep)', display: 'block' }}>
                        {upgradeOpportunity.headline}
                      </strong>
                      <span style={{ fontSize: '0.74rem', color: 'var(--qr-ink-muted)' }}>
                        New total: <strong>{formatRupees(payableTotalPaise + upgradeOpportunity.extraCostPaise)}</strong>
                        {upgradeOpportunity.savingVsSeparatePaise > 0 &&
                          ` · Save ${formatRupees(upgradeOpportunity.savingVsSeparatePaise)}`}
                      </span>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="qr-btn-primary"
                      disabled={upgradeBusy}
                      style={{ flex: 1, minHeight: 40, fontSize: '0.84rem' }}
                      onClick={() => void handleApplyUpgrade(upgradeOpportunity)}
                    >
                      {upgradeOpportunity.mode === 'combo_upgrade'
                        ? `Upgrade for ${formatRupees(upgradeOpportunity.extraCostPaise)}${upgradeOpportunity.savingVsSeparatePaise > 0 ? ` (Save ${formatRupees(upgradeOpportunity.savingVsSeparatePaise)})` : ''}`
                        : `Add for ${formatRupees(upgradeOpportunity.extraCostPaise)}`}
                    </button>
                    <button
                      type="button"
                      className="qr-btn-ghost"
                      onClick={() => handleDeclineUpgrade(upgradeOpportunity.suggestionKey)}
                    >
                      No thanks
                    </button>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {cart.lines.map((line) => (
                  <div
                    key={line.lineKey}
                    style={{
                      background: '#fff',
                      border: '1px solid var(--qr-border)',
                      borderRadius: 14,
                      padding: 10,
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: '0.9rem', display: 'block' }}>{line.name}</strong>
                      {line.summaryText && (
                        <span style={{ fontSize: '0.75rem', color: 'var(--qr-ink-muted)' }}>
                          {line.summaryText}
                        </span>
                      )}
                      {line.regularUnitPricePaise > line.unitPricePaise && (
                        <div style={{ fontSize: '0.74rem', color: 'var(--qr-cherry)', fontWeight: 800, marginTop: 2 }}>
                          Saved{' '}
                          {formatRupees(
                            (line.regularUnitPricePaise - line.unitPricePaise) * line.quantity,
                          )}
                        </div>
                      )}
                      {line.upgradedFrom && (
                        <button
                          type="button"
                          className="qr-view-all-btn"
                          style={{ paddingLeft: 0, fontSize: '0.75rem', marginTop: 4 }}
                          onClick={() => handleUndoUpgrade(line.lineKey)}
                        >
                          Undo upgrade
                        </button>
                      )}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                      <strong>{formatRupees(line.unitPricePaise * line.quantity)}</strong>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <button
                          type="button"
                          className="qr-mini-ctrl"
                          aria-label={`Decrease ${line.name}`}
                          onClick={() => handleUpdateQty(line.lineKey, -1)}
                        >
                          −
                        </button>
                        <strong style={{ minWidth: 16, textAlign: 'center' }}>{line.quantity}</strong>
                        <button
                          type="button"
                          className="qr-mini-ctrl"
                          aria-label={`Increase ${line.name}`}
                          onClick={() => handleUpdateQty(line.lineKey, 1)}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {targetAppendOrder ? (
                <div
                  style={{
                    background: 'var(--qr-blush-soft)',
                    border: '1.5px solid var(--qr-cherry)',
                    borderRadius: 14,
                    padding: '10px 12px',
                    fontSize: '0.8rem',
                    color: 'var(--qr-cherry-deep)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <strong>
                    Adding to {getFriendlyBillLabel(targetAppendOrder.orderId)} (
                    {targetAppendOrder.items.length} item
                    {targetAppendOrder.items.length === 1 ? '' : 's'} already ordered ·{' '}
                    {formatRupees(targetAppendOrder.payableTotalPaise)})
                  </strong>
                  <span>
                    Only the new items in your basket will be sent to the kitchen &amp; added to this bill.
                  </span>
                </div>
              ) : (
                <>
                  {!isDemoPreviewMode && (
                    <div
                      style={{
                        background: '#fff',
                        border: '1px solid var(--qr-border)',
                        borderRadius: 14,
                        padding: '10px 12px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <label htmlFor="qr-guest-name" style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                        {openBills.length > 0
                          ? 'Your name (kept from your previous order)'
                          : 'Your name (optional, helps counter call out your order)'}
                      </label>
                      <input
                        id="qr-guest-name"
                        type="text"
                        maxLength={60}
                        placeholder="e.g. Aarav"
                        value={guestName}
                        onChange={(e) => {
                          const v = e.target.value;
                          setGuestName(v);
                          try {
                            sessionStorage.setItem('fillings_qr_guest_name_v1', v);
                          } catch {
                            // Ignore storage error
                          }
                        }}
                        style={{
                          width: '100%',
                          minHeight: 38,
                          padding: '6px 10px',
                          borderRadius: 10,
                          border: '1px solid var(--qr-border)',
                          fontSize: '0.86rem',
                        }}
                      />
                      {openBills.length > 0 && (
                        <span style={{ fontSize: '0.73rem', color: 'var(--qr-ink-muted)' }}>
                          This will create a new separate bill at the counter using your same details.
                        </span>
                      )}
                    </div>
                  )}
                  {checkoutQuestions.takeawayOptions.length > 0 && (
                <div
                  style={{
                    background: '#fff',
                    border: '1px solid var(--qr-border)',
                    borderRadius: 14,
                    padding: '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: '0.82rem' }}>Order type</strong>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="qr-pill-btn"
                        aria-pressed={effectiveOrderType === 'dine_in'}
                        style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.76rem' }}
                        onClick={() =>
                          setCart((prev) => ({ ...prev, orderType: 'dine_in', packagingPaise: 0 }))
                        }
                      >
                        Dine-in (₹0)
                      </button>
                      <button
                        type="button"
                        className="qr-pill-btn"
                        aria-pressed={effectiveOrderType === 'takeaway'}
                        style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.76rem' }}
                        onClick={() =>
                          setCart((prev) => ({
                            ...prev,
                            orderType: 'takeaway',
                            packagingPaise:
                              prev.packagingPaise && prev.packagingPaise > 0
                                ? prev.packagingPaise
                                : checkoutQuestions.takeawayOptions[0]?.paise ?? 0,
                          }))
                        }
                      >
                        Takeaway
                      </button>
                    </div>
                  </div>
                  {effectiveOrderType === 'takeaway' && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="qr-pill-btn"
                        aria-pressed={packagingChargePaise === 0}
                        style={{ minHeight: 30, padding: '3px 9px', fontSize: '0.74rem' }}
                        onClick={() => setCart((prev) => ({ ...prev, packagingPaise: 0 }))}
                      >
                        No bag · ₹0
                      </button>
                      {checkoutQuestions.takeawayOptions.map((opt) => (
                        <button
                          key={`${opt.label}-${opt.paise}`}
                          type="button"
                          className="qr-pill-btn"
                          aria-pressed={packagingChargePaise === opt.paise}
                          style={{ minHeight: 30, padding: '3px 9px', fontSize: '0.74rem' }}
                          onClick={() => setCart((prev) => ({ ...prev, packagingPaise: opt.paise }))}
                        >
                          {opt.label} · {formatRupees(opt.paise)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                  )}
                </>
              )}

              {/* Promo / Campaign Code */}
              {!targetAppendOrder && (
                <section
                  aria-label="Promo code"
                  style={{
                    background: '#fff',
                    border: '1.5px solid var(--qr-border)',
                    borderRadius: 16,
                    padding: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <strong style={{ fontSize: '0.84rem', color: 'var(--qr-cherry)' }}>
                    Have an ad / promo code?
                  </strong>
                  {cart.appliedPromo ? (
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                        background: '#ecfdf5',
                        border: '1.5px solid #10b981',
                        borderRadius: 12,
                        padding: '8px 10px',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ fontSize: '0.82rem', color: '#065f46' }}>
                          {cart.appliedPromo.code} applied (−{formatRupees(promoDiscountPaise)})
                        </strong>
                        <div style={{ fontSize: '0.74rem', color: '#047857' }}>
                          {cart.appliedPromo.ruleName}
                          {cart.appliedPromo.attributionChannel === 'meta'
                            ? ' · Listed under Ads online'
                            : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="qr-view-all-btn"
                        style={{ color: '#065f46' }}
                        onClick={handleRemovePromoCode}
                      >
                        Remove
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        type="text"
                        aria-label="Enter promo code"
                        placeholder="Enter promo code (e.g. META50)"
                        value={promoCodeInput}
                        onFocus={(e) =>
                          e.currentTarget.scrollIntoView({ block: 'center', behavior: 'smooth' })
                        }
                        onChange={(e) => {
                          setPromoCodeInput(e.target.value.toUpperCase());
                          setPromoError(null);
                        }}
                        style={{
                          flex: 1,
                          minHeight: 40,
                          border: '1.5px solid var(--qr-border)',
                          borderRadius: 12,
                          padding: '6px 10px',
                          background: 'var(--qr-cream)',
                          color: 'var(--qr-ink)',
                          fontSize: '0.84rem',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                        }}
                      />
                      <button
                        type="button"
                        className="qr-btn-secondary"
                        disabled={promoApplying || !promoCodeInput.trim()}
                        style={{ width: 'auto', minHeight: 40, padding: '6px 14px', fontSize: '0.82rem' }}
                        onClick={() => void handleApplyPromoCode()}
                      >
                        {promoApplying ? 'Checking…' : 'Apply'}
                      </button>
                    </div>
                  )}
                  {promoError && (
                    <span role="alert" style={{ fontSize: '0.76rem', color: '#b91c1c', fontWeight: 700 }}>
                      {promoError}
                    </span>
                  )}
                </section>
              )}

              {showCheckoutQuestions && !targetAppendOrder && openBills.length === 0 && (
                <section
                  ref={questionsSectionRef}
                  aria-label="Tell us about your visit"
                  style={{
                    background: '#fff',
                    border: questionsMissingHighlight ? '2px solid #ef4444' : '1.5px solid var(--qr-border)',
                    borderRadius: 16,
                    padding: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: '0.88rem', color: 'var(--qr-cherry)' }}>
                      Tell us about your visit
                    </strong>
                    <span
                      style={{
                        fontSize: '0.7rem',
                        fontWeight: 800,
                        color: 'var(--qr-cherry-deep)',
                        background: 'var(--qr-blush-soft)',
                        padding: '2px 8px',
                        borderRadius: 99,
                      }}
                    >
                      Required *
                    </span>
                  </div>

                  {/* Fillings cat compact speech bubble */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      background: 'var(--qr-blush-soft)',
                      borderRadius: 12,
                      padding: '8px 10px',
                    }}
                  >
                    <div className="qr-mascot-avatar" style={{ width: 32, height: 32, borderRadius: 9, flexShrink: 0 }}>
                      <img src="/design/qr/04-Mascot.svg" alt="Fillings Cat" />
                    </div>
                    <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--qr-cherry-deep)', lineHeight: 1.3 }}>
                      {checkoutQuestions.introCopy}
                    </span>
                  </div>

                  {checkoutQuestions.questionsOrder.map((qKey) => {
                    if (qKey === 'discovery' && checkoutQuestions.discoveryEnabled) {
                      if (cart.appliedPromo?.attributionChannel === 'meta') {
                        return (
                          <div
                            key="discovery"
                            style={{
                              background: '#ecfdf5',
                              border: '1px solid #10b981',
                              borderRadius: 12,
                              padding: '8px 10px',
                              fontSize: '0.8rem',
                              color: '#065f46',
                              fontWeight: 700,
                            }}
                          >
                            How you found us: <strong>Ads online (Meta promo {cart.appliedPromo.code})</strong>
                          </div>
                        );
                      }

                      const selectVal =
                        cart.attribution.discoveryState === 'answered' && cart.attribution.discoverySource
                          ? cart.attribution.discoverySource
                          : '';
                      const selectedOpt = checkoutQuestions.discoveryOptions.find(
                        (o) => o.id === cart.attribution.discoverySource,
                      );
                      const showOtherText =
                        cart.attribution.discoveryState === 'answered' &&
                        Boolean(selectedOpt?.requiresOtherText);
                      const isMissingDiscovery =
                        questionsMissingHighlight &&
                        (cart.attribution.discoveryState !== 'answered' ||
                          !cart.attribution.discoverySource ||
                          (showOtherText && !cart.attribution.discoveryOtherText?.trim()));

                      return (
                        <div key="discovery" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <label htmlFor="qr-discovery-select" style={{ fontSize: '0.82rem', fontWeight: 700 }}>
                              {checkoutQuestions.discoveryPrompt} <span style={{ color: '#b91c1c' }}>*</span>
                            </label>
                          </div>
                          <select
                            id="qr-discovery-select"
                            required
                            value={selectVal}
                            onFocus={(e) =>
                              e.currentTarget.scrollIntoView({ block: 'center', behavior: 'smooth' })
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              setQuestionsMissingHighlight(false);
                              setSubmitError(null);
                              if (val === '') {
                                setCart((prev) => ({
                                  ...prev,
                                  attribution: {
                                    ...prev.attribution,
                                    discoveryState: 'unanswered',
                                    discoverySource: null,
                                    discoveryLabelSnapshot: null,
                                    discoveryOtherText: null,
                                  },
                                }));
                              } else {
                                const opt = checkoutQuestions.discoveryOptions.find((o) => o.id === val);
                                setCart((prev) => ({
                                  ...prev,
                                  attribution: {
                                    ...prev.attribution,
                                    discoveryState: 'answered',
                                    discoverySource: val,
                                    discoveryLabelSnapshot: opt?.label ?? val,
                                    discoveryOtherText: opt?.requiresOtherText
                                      ? prev.attribution.discoveryOtherText
                                      : null,
                                  },
                                }));
                              }
                            }}
                            style={{
                              width: '100%',
                              minHeight: 44,
                              border: isMissingDiscovery
                                ? '1.5px solid #ef4444'
                                : '1.5px solid var(--qr-border)',
                              borderRadius: 12,
                              padding: '8px 12px',
                              background: 'var(--qr-cream)',
                              color: 'var(--qr-ink)',
                              fontSize: '0.88rem',
                              fontWeight: 600,
                            }}
                          >
                            <option value="">Select where you found us (required)</option>
                            {checkoutQuestions.discoveryOptions.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </select>

                          {showOtherText && (
                            <input
                              type="text"
                              required
                              aria-label="Other discovery source details"
                              placeholder="Tell us where you heard about Fillings (required)"
                              maxLength={120}
                              value={cart.attribution.discoveryOtherText ?? ''}
                              onFocus={(e) =>
                                e.currentTarget.scrollIntoView({ block: 'center', behavior: 'smooth' })
                              }
                              onChange={(e) => {
                                setQuestionsMissingHighlight(false);
                                setSubmitError(null);
                                setCart((prev) => ({
                                  ...prev,
                                  attribution: {
                                    ...prev.attribution,
                                    discoveryOtherText: e.target.value,
                                  },
                                }));
                              }}
                              style={{
                                width: '100%',
                                minHeight: 42,
                                border:
                                  questionsMissingHighlight && !cart.attribution.discoveryOtherText?.trim()
                                    ? '1.5px solid #ef4444'
                                    : '1.5px solid var(--qr-border)',
                                borderRadius: 12,
                                padding: '8px 12px',
                                background: '#fff',
                                color: 'var(--qr-ink)',
                                fontSize: '0.86rem',
                              }}
                            />
                          )}
                        </div>
                      );
                    }

                    if (qKey === 'first_visit' && checkoutQuestions.firstVisitEnabled) {
                      const isMissingFv =
                        questionsMissingHighlight &&
                        cart.attribution.firstVisit !== 'yes' &&
                        cart.attribution.firstVisit !== 'no';
                      return (
                        <div key="first_visit" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontSize: '0.82rem', fontWeight: 700 }}>
                              {checkoutQuestions.firstVisitPrompt} <span style={{ color: '#b91c1c' }}>*</span>
                            </span>
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 6,
                              ...(isMissingFv
                                ? { outline: '1.5px solid #ef4444', borderRadius: 12, padding: 4 }
                                : {}),
                            }}
                          >
                            {(
                              [
                                ['yes', 'Yes, first visit'],
                                ['no', 'No, I’ve been here before'],
                              ] as const
                            ).map(([val, label]) => {
                              const active = cart.attribution.firstVisit === val;
                              return (
                                <button
                                  key={val}
                                  type="button"
                                  className="qr-choice-chip"
                                  aria-pressed={active}
                                  style={{ minHeight: 44 }}
                                  onClick={() => {
                                    setQuestionsMissingHighlight(false);
                                    setSubmitError(null);
                                    setCart((prev) => ({
                                      ...prev,
                                      attribution: {
                                        ...prev.attribution,
                                        firstVisit: val,
                                      },
                                    }));
                                  }}
                                >
                                  <span>{label}</span>
                                  <span>{active ? '✓' : ''}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    }
                    return null;
                  })}
                </section>
              )}
            </>
          )}
        </div>

        {cart.lines.length > 0 && (
          <div className="qr-sheet-footer">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: '0.8rem' }}>
              {targetAppendOrder ? (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--qr-ink-muted)' }}>
                    <span>{getFriendlyBillLabel(targetAppendOrder.orderId)} so far</span>
                    <span>{formatRupees(targetAppendOrder.payableTotalPaise)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--qr-cherry-deep)', fontWeight: 700 }}>
                    <span>New items ({totalItems})</span>
                    <span>+{formatRupees(payableTotalPaise)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '1rem', fontWeight: 900, marginTop: 2 }}>
                    <span>Updated Bill Total</span>
                    <span style={{ color: 'var(--qr-cherry)' }}>
                      {formatRupees(targetAppendOrder.payableTotalPaise + payableTotalPaise)}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--qr-ink-muted)' }}>
                    <span>Items ({totalItems})</span>
                    <span>{formatRupees(regularTotalPaise)}</span>
                  </div>
                  {totalSavingsPaise > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--qr-cherry)', fontWeight: 800 }}>
                      <span>Confirmed Savings</span>
                      <span>−{formatRupees(totalSavingsPaise)}</span>
                    </div>
                  )}
                  {promoDiscountPaise > 0 && cart.appliedPromo && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#047857', fontWeight: 800 }}>
                      <span>Promo ({cart.appliedPromo.code})</span>
                      <span>−{formatRupees(promoDiscountPaise)}</span>
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--qr-ink-muted)' }}>
                    <span>Takeaway packaging</span>
                    <span>{formatRupees(packagingChargePaise)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--qr-ink-muted)' }}>
                    <span>Taxes</span>
                    <span>
                      {checkoutQuestions.taxLabel ? `Included (${checkoutQuestions.taxLabel})` : '₹0 (Included)'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '1rem', fontWeight: 900, marginTop: 2 }}>
                    <span>Payable Total</span>
                    <span style={{ color: 'var(--qr-cherry)' }}>{formatRupees(finalPayablePaise)}</span>
                  </div>
                </>
              )}
            </div>

            {submitError && (
              <div
                role="alert"
                style={{
                  background: '#fef2f2',
                  border: '1.5px solid #ef4444',
                  color: '#991b1b',
                  borderRadius: 12,
                  padding: '8px 10px',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                }}
              >
                {submitError}
              </div>
            )}

            {isDemoPreviewMode && previewSubmitted ? (
              <div
                style={{
                  background: 'var(--qr-cherry)',
                  color: 'var(--qr-cream)',
                  borderRadius: 14,
                  padding: 12,
                  fontSize: '0.82rem',
                  lineHeight: 1.4,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div>
                  <strong>Admin Preview captured locally!</strong>{' '}
                  Demo preview never sends orders to Sales &amp; Counter.
                </div>
                <button
                  type="button"
                  className="qr-btn-secondary"
                  style={{ minHeight: 38, background: '#FFFAF0', color: 'var(--qr-cherry)' }}
                  onClick={handleStartNewOrder}
                >
                  Start new preview (clears cart &amp; answers)
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {!isDemoPreviewMode &&
                  (isQrCodeBlocked ||
                    (targetAppendOrder
                      ? !canAddToExistingOrder
                      : !canPlaceNewOrder)) && (
                    <div
                      role="alert"
                      style={{
                        background: '#fffbeb',
                        border: '1.5px solid #d97706',
                        color: '#92400e',
                        borderRadius: 12,
                        padding: '8px 10px',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                      }}
                    >
                      {isQrCodeBlocked
                        ? qrValidation?.reason
                        : orderingAvailability?.reason ||
                          'Ordering is currently paused or outside cafe hours.'}
                    </div>
                  )}
                <button
                  type="button"
                  className="qr-btn-primary"
                  disabled={
                    Boolean(tableSwitchNotice) ||
                    cartDriftIssues.length > 0 ||
                    submittingOrder ||
                    (!isDemoPreviewMode &&
                      (targetAppendOrder
                        ? !canAddToExistingOrder
                        : !canPlaceNewOrder))
                  }
                  onClick={() => void handleSubmitOrder()}
                >
                  {submittingOrder
                    ? 'Sending to counter…'
                    : cartDriftIssues.length > 0
                      ? 'Confirm menu changes above first'
                      : !isDemoPreviewMode && isQrCodeBlocked
                        ? 'QR Code Disabled / Invalid'
                        : !isDemoPreviewMode &&
                            (targetAppendOrder
                              ? !canAddToExistingOrder
                              : !canPlaceNewOrder)
                          ? 'Ordering Currently Closed / Paused'
                          : submitError
                            ? `Retry · ${targetAppendOrder ? formatRupees(payableTotalPaise) : formatRupees(finalPayablePaise)}`
                            : isDemoPreviewMode
                              ? `Preview order · ${formatRupees(finalPayablePaise)}`
                              : targetAppendOrder
                                ? `Add to bill · +${formatRupees(payableTotalPaise)}`
                                : openBills.length > 0
                                  ? `Place separate bill · ${formatRupees(finalPayablePaise)}`
                                  : `Place order · ${formatRupees(finalPayablePaise)}`}
                </button>
                {!isDemoPreviewMode && (
                  <span style={{ textAlign: 'center', fontSize: '0.74rem', color: 'var(--qr-ink-muted)', fontWeight: 700 }}>
                    Pay at the counter
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </dialog>

      {/* Private Guest Order Status Dialog */}
      <dialog
        ref={orderStatusDialogRef}
        className="qr-sheet-dialog"
        aria-label="Your Order Status"
        closedby="any"
        onClose={() => setOrderStatusOpen(false)}
        onClick={(e) => backdropLightDismiss(e, () => setOrderStatusOpen(false))}
      >
        <div className="qr-sheet-head">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <strong style={{ color: 'var(--qr-cherry)', fontSize: '1rem' }}>
              {activeOrder
                ? allKnownOrders.length > 1
                  ? `Your Bills (${allKnownOrders.length})`
                  : getFriendlyBillLabel(activeOrder.orderId)
                : 'Your Order'}
            </strong>
            {activeOrder && (
              <span style={{ fontSize: '0.74rem', color: 'var(--qr-ink-muted)' }}>
                {activeOrder.tableCode ? `Table ${activeOrder.tableCode}` : 'Takeaway / Walk-in'} ·{' '}
                {activeOrder.isPaid ? `Paid (${activeOrder.billNumber ?? ''})` : 'Pay at the counter'} ·{' '}
                #{activeOrder.orderNumber}
              </span>
            )}
          </div>
          <button
            type="button"
            className="qr-icon-btn"
            aria-label="Close order status"
            onClick={() => setOrderStatusOpen(false)}
          >
            ✕
          </button>
        </div>

        {activeOrder && (
          <div className="qr-sheet-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {allKnownOrders.length > 1 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {[...allKnownOrders].reverse().map((ord) => (
                  <button
                    key={ord.orderId}
                    type="button"
                    className="qr-pill-btn"
                    aria-pressed={activeOrder.orderId === ord.orderId}
                    style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.75rem' }}
                    onClick={() => setActiveOrder(ord)}
                  >
                    {getFriendlyBillLabel(ord.orderId)} · {formatRupees(ord.payableTotalPaise)}
                    {ord.isPaid ? ' (Paid)' : ''}
                  </button>
                ))}
              </div>
            )}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                background: kitchenStatusTone(activeOrder).bg,
                border: `1.5px solid ${kitchenStatusTone(activeOrder).border}`,
                borderRadius: 16,
                padding: 12,
              }}
            >
              <div className="qr-mascot-avatar" style={{ width: 44, height: 44, borderRadius: 12, flexShrink: 0 }}>
                <img src="/design/qr/04-Mascot.svg" alt="Fillings Cat" />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <strong style={{ fontSize: '0.9rem', color: kitchenStatusTone(activeOrder).color }}>
                  {activeOrder.isPaid
                    ? 'Paid & Closed — thank you for visiting Fillings!'
                    : activeOrder.kitchenStatus === 'cancelled'
                      ? 'Order cancelled at the counter'
                      : activeOrder.kitchenStatus === 'ready'
                        ? 'Your order is ready!'
                        : activeOrder.kitchenStatus === 'preparing'
                          ? 'Kitchen is preparing your order now'
                          : 'Order sent directly to the counter!'}
                </strong>
                {activeOrder.cancelReason && (
                  <span style={{ fontSize: '0.78rem', color: '#991b1b' }}>
                    Reason: {activeOrder.cancelReason}
                  </span>
                )}
              </div>
            </div>

            {lastAppendedNotice && (
              <div
                style={{
                  background: '#fffbeb',
                  border: '1px solid #f59e0b',
                  borderRadius: 12,
                  padding: '8px 10px',
                  fontSize: '0.78rem',
                  color: '#92400e',
                }}
              >
                {lastAppendedNotice}
              </div>
            )}

            <div
              style={{
                background: '#fff',
                border: '1.5px solid var(--qr-border)',
                borderRadius: 14,
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <strong style={{ fontSize: '0.84rem' }}>Items on your bill</strong>
              {activeOrder.items.map((item, idx) => (
                <div
                  key={`${item.itemId}-${idx}`}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 8,
                    borderBottom: idx === activeOrder.items.length - 1 ? 'none' : '1px dashed var(--qr-border)',
                    paddingBottom: idx === activeOrder.items.length - 1 ? 0 : 6,
                    fontSize: '0.82rem',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <strong>
                      {item.quantity} × {item.itemName}
                    </strong>
                    {item.summaryText && (
                      <div style={{ fontSize: '0.74rem', color: 'var(--qr-ink-muted)' }}>{item.summaryText}</div>
                    )}
                  </div>
                  <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <strong>{formatRupees(item.lineTotalPaise)}</strong>
                    {item.regularUnitPricePaise > item.unitPricePaise && (
                      <div style={{ fontSize: '0.72rem', textDecoration: 'line-through', color: 'var(--qr-ink-muted)' }}>
                        {formatRupees(item.regularUnitPricePaise * item.quantity)}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div
              style={{
                background: '#fff',
                border: '1.5px solid var(--qr-border)',
                borderRadius: 14,
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                fontSize: '0.82rem',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--qr-ink-muted)' }}>
                <span>Regular total</span>
                <span>{formatRupees(activeOrder.regularSubtotalPaise)}</span>
              </div>
              {activeOrder.menuSavingsPaise > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--qr-cherry)', fontWeight: 700 }}>
                  <span>Combo &amp; Offer Savings</span>
                  <span>−{formatRupees(activeOrder.menuSavingsPaise)}</span>
                </div>
              )}
              {activeOrder.packagingChargePaise > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--qr-ink-muted)' }}>
                  <span>Takeaway packaging</span>
                  <span>{formatRupees(activeOrder.packagingChargePaise)}</span>
                </div>
              )}
              {activeOrder.approvedDiscount && activeOrder.approvedDiscount.discountPaise > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#047857', fontWeight: 800 }}>
                  <span>
                    {activeOrder.approvedDiscount.promoCode
                      ? `${activeOrder.approvedDiscount.ruleName} (${activeOrder.approvedDiscount.promoCode})`
                      : activeOrder.approvedDiscount.ruleName}
                  </span>
                  <span>−{formatRupees(activeOrder.approvedDiscount.discountPaise)}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--qr-ink-muted)' }}>
                <span>Taxes</span>
                <span>{activeOrder.taxLabel ? `Included (${activeOrder.taxLabel})` : 'Included'}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '1.02rem', fontWeight: 900, marginTop: 4 }}>
                <span>{activeOrder.isPaid ? 'Total Paid' : 'Payable Total'}</span>
                <span style={{ color: 'var(--qr-cherry)' }}>{formatRupees(activeOrder.payableTotalPaise)}</span>
              </div>
            </div>
          </div>
        )}

        {activeOrder && (
          <div className="qr-sheet-footer" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {!activeOrder.isPaid && activeOrder.kitchenStatus !== 'cancelled' ? (
              <>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="qr-btn-primary"
                    style={{ flex: 1 }}
                    onClick={() => {
                      setAddingToOrderMode(true);
                      setOrderStatusOpen(false);
                    }}
                  >
                    + Add to this bill
                  </button>
                  <button
                    type="button"
                    className="qr-btn-secondary"
                    style={{ flex: 1 }}
                    onClick={() => {
                      setAddingToOrderMode(false);
                      setOrderStatusOpen(false);
                    }}
                  >
                    New separate bill
                  </button>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="qr-btn-ghost"
                    style={{ flex: 1, minHeight: 38 }}
                    onClick={() => void refreshActiveOrder(activeOrder.orderId)}
                  >
                    Refresh status
                  </button>
                  <button
                    type="button"
                    className="qr-btn-ghost"
                    style={{ minHeight: 38 }}
                    onClick={() => setOrderStatusOpen(false)}
                  >
                    Back to menu
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                className="qr-btn-primary"
                onClick={handleStartNewOrder}
              >
                Start a new order
              </button>
            )}
          </div>
        )}
      </dialog>

      {/* Printable Table Card (09-Arch) */}
      <dialog
        ref={qrCardDialogRef}
        className="qr-sheet-dialog"
        aria-label="Test QR Table Card"
        closedby="any"
        onClose={() => setQrCardOpen(false)}
        onClick={(e) => backdropLightDismiss(e, () => setQrCardOpen(false))}
      >
        <div className="qr-sheet-head">
          <strong style={{ color: 'var(--qr-cherry)' }}>TEST QR · TABLE CARD</strong>
          <button
            type="button"
            className="qr-icon-btn"
            aria-label="Close table card preview"
            onClick={() => setQrCardOpen(false)}
          >
            ✕
          </button>
        </div>
        <div className="qr-sheet-body">
          <div className="qr-arch-card">
            <span style={{ fontSize: '0.72rem', fontWeight: 900, letterSpacing: '0.08em', background: 'rgba(255,250,240,0.18)', padding: '3px 10px', borderRadius: 999 }}>
              TEST QR · STAGE 5 DEV DB
            </span>
            <img
              src="/design/qr/09-Arch.svg"
              alt="Fillings Cafe"
              style={{ width: 150, height: 'auto', display: 'block' }}
            />
            <strong style={{ fontSize: '1.08rem' }}>
              Scan to browse Table {cart.attribution.tableCode ?? '4'}
            </strong>
            <img
              src={testQrSvgDataUrl}
              alt={`Test QR code for ${testQrUrl}`}
              style={{ width: 170, height: 170, borderRadius: 14, padding: 6, background: '#FFFAF0' }}
            />
            <code style={{ fontSize: '0.74rem', wordBreak: 'break-all', opacity: 0.92 }}>
              {testQrUrl}
            </code>
          </div>
        </div>
      </dialog>
    </div>
  );
}
