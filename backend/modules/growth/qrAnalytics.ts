import type { Pool } from 'pg';
import { tableExists } from '../../database';
import { listDatesIst, addDaysIst, todayIstDate } from './roi';
import { getQrCheckoutSettings } from '../qrCheckout/service';
import type { DiscoverySourceOption, GuestInsightAttribution } from '../qrCheckout/types';
import { listQrCodes } from '../qrManagement/service';
import type { MascotSuggestionKind, MascotSuggestionMeta, QrCodeRecord } from '../qrManagement/types';
import type { ApprovedCustomerDiscount, KitchenStatus } from '../sales/qrIntegration';
import type { SalesBillItemView, SalesComboSnapshot } from '../sales/types';

export type QrDatePreset = 'today' | '7d' | 'month' | 'custom';

export interface QrDimensionRow {
  key: string;
  label: string;
  badge?: string;
  historicalLabels?: string[];
  isArchived?: boolean;
  paidOrders: number;
  firstVisitPaidOrders: number;
  unpaidOrders: number;
  cancelledOrders: number;
  refundedOrders: number;
  netSalesPaise: number;
  averageBillPaise: number;
  shareOfPaidPct: number;
  orderIds: string[];
}

export interface QrDealPerformanceRow {
  key: string;
  kind: 'offer' | 'combo';
  name: string;
  purchasesQty: number;
  paidBillsCount: number;
  netSalesPaise: number;
  menuDealSavingsPaise: number;
  orderIds: string[];
}

export interface QrMascotSuggestionRow {
  suggestionKind: MascotSuggestionKind | string;
  kindLabel: string;
  targetName: string;
  shown: number | null;
  accepted: number | null;
  dismissed: number | null;
  undone: number | null;
  retainedPaidQty: number;
  retainedPaidOrders: number;
  extraPaidPaise: number;
  itemSalesPaise: number;
  orderIds: string[];
}

export interface QrPromoPerformanceRow {
  key: string;
  promoCode: string;
  ruleName: string;
  attributionLabel: string;
  walkinOrders: number;
  paidOrders: number;
  unpaidOrders: number;
  firstVisitWalkins: number;
  discountGivenPaise: number;
  netSalesPaise: number;
  averageBillPaise: number;
  orderIds: string[];
}

export interface QrOrderInspectorRow {
  id: string;
  sourceTable: 'sales_bills' | 'sales_held_orders';
  referenceNumber: string;
  businessDate: string;
  status: 'paid' | 'unpaid' | 'cancelled' | 'refunded';
  statusNote: string | null;
  qrEntryPoint: 'general' | 'table' | 'campaign';
  entryLabel: string;
  tableCode: string | null;
  trackedCampaignCode: string | null;
  promoCode: string | null;
  promoRuleName: string | null;
  promoChannel: string | null;
  discoveryState: string;
  discoveryOptionId: string | null;
  discoveryLabel: string;
  firstVisitStatus: 'first_visit' | 'returning' | 'unknown';
  firstVisitResponseState: string;
  regularSubtotalPaise: number;
  subtotalPaise: number;
  menuDealSavingsPaise: number;
  staffDiscountPaise: number;
  staffDiscountName: string | null;
  otherDiscountPaise: number;
  packagingChargePaise: number;
  totalPaise: number;
  refundAmountPaise: number;
  items: Array<{
    itemName: string;
    quantity: number;
    unitPricePaise: number;
    lineTotalPaise: number;
    summaryText: string;
    offerHeadline: string | null;
    mascotLabel: string | null;
  }>;
}

export interface QrGrowthAnalyticsPayload {
  databaseStatus: 'connected' | 'unavailable';
  migrationApplied: boolean;
  range: {
    preset: QrDatePreset;
    fromDate: string;
    toDate: string;
  };
  trackingStatus: {
    menuVisitsTracked: boolean;
    mascotTelemetryTracked: boolean;
    trackingStartedAt: string | null;
    note: string | null;
    refundSupportNote: string;
    taxAndPackagingNote: string;
  };
  kpis: {
    menuVisits: number | null;
    ordersPlaced: number;
    paidOrders: number;
    unpaidOrders: number;
    cancelledOrders: number;
    refundedOrders: number;
    refundedAmountPaise: number;
    netSalesPaise: number;
    averagePaidBillPaise: number;
    itemNetRevenuePaise: number;
    packagingCollectedPaise: number;
    menuDealSavingsPaise: number;
    staffDiscountsGivenPaise: number;
    otherDiscountsPaise: number;
    firstVisitPaidOrders: number;
    firstVisitNetSalesPaise: number;
  };
  funnel: {
    visits: { count: number | null; label: string; definition: string };
    placed: {
      count: number;
      conversionFromVisitsPct: number | null;
      label: string;
      definition: string;
    };
    paid: {
      count: number;
      conversionFromPlacedPct: number | null;
      conversionFromVisitsPct: number | null;
      label: string;
      definition: string;
    };
  };
  dailyTrend: Array<{
    date: string;
    paidOrders: number;
    netSalesPaise: number;
    ordersPlaced: number;
    visits: number | null;
  }>;
  surveyRates: {
    discovery: {
      enabledOrders: number;
      answered: number;
      skipped: number;
      unanswered: number;
      disabled: number;
      responseRatePct: number | null;
    };
    firstVisit: {
      enabledOrders: number;
      answeredFirstVisit: number;
      answeredReturning: number;
      skipped: number;
      unanswered: number;
      disabled: number;
      responseRatePct: number | null;
    };
  };
  dimensions: {
    discoverySources: QrDimensionRow[];
    campaigns: QrDimensionRow[];
    entryPoints: QrDimensionRow[];
    visitHistory: QrDimensionRow[];
  };
  promoCodes: QrPromoPerformanceRow[];
  dealsAndCombos: {
    offers: QrDealPerformanceRow[];
    combos: QrDealPerformanceRow[];
  };
  mascotSuggestions: QrMascotSuggestionRow[];
  orders: QrOrderInspectorRow[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function resolveQrDateRange(params: {
  preset?: string;
  fromDate?: string;
  toDate?: string;
  todayIst?: string;
}): { preset: QrDatePreset; fromDate: string; toDate: string } {
  const today = params.todayIst && DATE_RE.test(params.todayIst) ? params.todayIst : todayIstDate();
  const preset: QrDatePreset =
    params.preset === 'today' || params.preset === '7d' || params.preset === 'month' || params.preset === 'custom'
      ? params.preset
      : 'today';

  if (preset === 'today') {
    return { preset, fromDate: today, toDate: today };
  }
  if (preset === '7d') {
    return { preset, fromDate: addDaysIst(today, -6), toDate: today };
  }
  if (preset === 'month') {
    return { preset, fromDate: `${today.slice(0, 7)}-01`, toDate: today };
  }
  const f = params.fromDate && DATE_RE.test(params.fromDate) ? params.fromDate : today;
  const t = params.toDate && DATE_RE.test(params.toDate) ? params.toDate : today;
  return f <= t ? { preset: 'custom', fromDate: f, toDate: t } : { preset: 'custom', fromDate: t, toDate: f };
}

export interface AnalyticsBillInput {
  id: string;
  billNumber: string;
  businessDate: string;
  status: 'paid' | 'refunded';
  subtotalPaise: number;
  regularSubtotalPaise: number | null;
  discountPaise: number;
  loyaltyDiscountPaise: number;
  packagingChargePaise: number;
  totalPaise: number;
  refundAmountPaise: number;
  refundReason: string | null;
  guestInsight: GuestInsightAttribution | null;
  approvedCustomerDiscount: ApprovedCustomerDiscount | null;
  telemetryTracked: boolean;
  items: Array<
    SalesBillItemView & {
      offerId?: string | null;
      offerHeadline?: string | null;
      mascotMeta?: MascotSuggestionMeta | null;
      itemType?: 'standard' | 'combo';
    }
  >;
}

export interface AnalyticsHeldInput {
  id: string;
  orderNumber: string | null;
  ticketLabel: string;
  businessDate: string;
  kitchenStatus: KitchenStatus;
  cancelReason: string;
  packagingChargePaise: number;
  estimatedTotalPaise: number;
  guestInsight: GuestInsightAttribution | null;
  approvedCustomerDiscount: ApprovedCustomerDiscount | null;
  qrSessionId: string | null;
  items: Array<{
    itemId: string;
    itemName?: string;
    quantity: number;
    unitPricePaise: number;
    regularUnitPricePaise: number;
    summaryText?: string;
    offerId?: string | null;
    offerHeadline?: string | null;
    mascotMeta?: MascotSuggestionMeta | null;
  }>;
}

export interface AnalyticsTelemetryInput {
  sessionId: string;
  eventType:
    | 'menu_visit'
    | 'suggestion_shown'
    | 'suggestion_accepted'
    | 'suggestion_dismissed'
    | 'suggestion_undone';
  dedupKey: string;
  businessDate: string;
  suggestionKind: string | null;
  suggestionKey: string | null;
  targetItemId: string | null;
  targetItemName: string | null;
  extraPaidPerUnitPaise: number;
}

function mascotKindDisplayLabel(kind: string): string {
  switch (kind) {
    case 'combo_upgrade':
      return 'Combo Upgrade';
    case 'pairing_add':
      return 'Pairing Add-on';
    case 'cat_guide':
      return 'Ask the Cat Pick';
    case 'cat_whats_new':
      return "What's New Pick";
    case 'cat_offer':
      return "Cat Today's Offer";
    default:
      return kind;
  }
}

export function computeQrAnalytics(params: {
  range: { preset: QrDatePreset; fromDate: string; toDate: string };
  bills: AnalyticsBillInput[];
  heldOrders: AnalyticsHeldInput[];
  telemetry: AnalyticsTelemetryInput[];
  discoveryOptions: DiscoverySourceOption[];
  qrCodes: QrCodeRecord[];
  trackingStartedAt: string | null;
}): QrGrowthAnalyticsPayload {
  const { range, bills, heldOrders, telemetry, discoveryOptions, qrCodes, trackingStartedAt } = params;
  const optionById = new Map(discoveryOptions.map((o) => [o.id, o]));
  const campaignQrByCode = new Map(
    qrCodes
      .filter((q) => q.kind === 'campaign')
      .map((q) => [q.code.toLowerCase(), q]),
  );
  const tableQrByCode = new Map(
    qrCodes
      .filter((q) => q.kind === 'table')
      .map((q) => [q.code.toLowerCase(), q]),
  );

  // Determine whether visit & mascot telemetry was active for this range
  const visitEvents = telemetry.filter((e) => e.eventType === 'menu_visit');
  const suggestionEvents = telemetry.filter((e) => e.eventType !== 'menu_visit');
  const anyTrackedOrders =
    bills.some((b) => b.telemetryTracked) || heldOrders.some((h) => Boolean(h.qrSessionId));
  const allDatesInRange = listDatesIst(range.fromDate, range.toDate);
  const trackingDateIst = trackingStartedAt
    ? new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(trackingStartedAt))
    : null;
  const hasTelemetryForRange =
    telemetry.length > 0 ||
    anyTrackedOrders ||
    (trackingDateIst !== null && range.toDate >= trackingDateIst && bills.length === 0 && heldOrders.length === 0);

  const menuVisitsCount = hasTelemetryForRange
    ? new Set(visitEvents.map((v) => v.dedupKey)).size
    : null;

  // Normalize bills + held orders into unified QrOrderInspectorRow list for uniform aggregation
  const inspectorOrders: QrOrderInspectorRow[] = [];

  for (const b of bills) {
    const insight = b.guestInsight;
    const entryPoint = insight?.qrEntryPoint ?? 'general';
    const tblCode = insight?.tableCode ?? null;
    const campCode = insight?.trackedCampaignCode ?? null;
    const tblRec = tblCode ? tableQrByCode.get(tblCode.toLowerCase()) : undefined;
    const campRec = campCode ? campaignQrByCode.get(campCode.toLowerCase()) : undefined;

    const entryLabel =
      entryPoint === 'campaign'
        ? campRec
          ? `Campaign QR · ${campRec.name}`
          : `Campaign QR · ${campCode ?? 'Unknown'}`
        : entryPoint === 'table'
          ? tblRec?.tableLabel || (tblCode ? `Table ${tblCode}` : 'Table QR')
          : 'General Menu QR';

    const discState = insight?.discovery.state ?? 'unanswered';
    const discOptId = insight?.discovery.optionId ?? null;
    const discOpt = discOptId ? optionById.get(discOptId) : undefined;
    const discoveryLabel =
      discState === 'answered'
        ? discOpt?.label || insight?.discovery.labelSnapshot || discOptId || 'Other'
        : discState === 'skipped'
          ? 'Prefer to skip'
          : discState === 'disabled'
            ? 'Question disabled'
            : 'Unanswered';

    const regSub =
      b.regularSubtotalPaise !== null && b.regularSubtotalPaise >= b.subtotalPaise
        ? b.regularSubtotalPaise
        : b.items.reduce(
            (s, it) => s + Math.max(it.unitPricePaise, it.regularUnitPricePaise ?? it.unitPricePaise) * it.quantity,
            0,
          );
    const menuDealSavingsPaise = Math.max(0, regSub - b.subtotalPaise);
    const staffDiscountPaise = b.approvedCustomerDiscount ? b.discountPaise : 0;
    const otherDiscountPaise = b.approvedCustomerDiscount ? 0 : b.discountPaise;

    inspectorOrders.push({
      id: b.id,
      sourceTable: 'sales_bills',
      referenceNumber: b.billNumber,
      businessDate: b.businessDate,
      status: b.status,
      statusNote: b.status === 'refunded' ? b.refundReason || 'Full refund recorded' : null,
      qrEntryPoint: entryPoint,
      entryLabel,
      tableCode: tblCode,
      trackedCampaignCode: campCode,
      promoCode: b.approvedCustomerDiscount?.promoCode ?? insight?.promoCode ?? null,
      promoRuleName: b.approvedCustomerDiscount?.ruleName ?? insight?.promoRuleName ?? null,
      promoChannel: b.approvedCustomerDiscount?.attributionChannel ?? insight?.promoChannel ?? null,
      discoveryState: discState,
      discoveryOptionId: discOptId,
      discoveryLabel,
      firstVisitStatus: insight?.firstVisit.status ?? 'unknown',
      firstVisitResponseState: insight?.firstVisit.responseState ?? 'unanswered',
      regularSubtotalPaise: regSub,
      subtotalPaise: b.subtotalPaise,
      menuDealSavingsPaise,
      staffDiscountPaise,
      staffDiscountName: b.approvedCustomerDiscount?.ruleName ?? null,
      otherDiscountPaise,
      packagingChargePaise: b.packagingChargePaise,
      totalPaise: b.totalPaise,
      refundAmountPaise: b.refundAmountPaise,
      items: b.items.map((it) => ({
        itemName: it.itemName,
        quantity: it.quantity,
        unitPricePaise: it.unitPricePaise,
        lineTotalPaise: it.lineTotalPaise,
        summaryText: [
          it.sizeLabel,
          it.comboComponents?.length
            ? it.comboComponents.map((c: SalesComboSnapshot) => `${c.quantity}× ${c.componentName}`).join(' + ')
            : '',
          it.addons?.length ? `+ ${it.addons.map((a) => a.name).join(', ')}` : '',
          it.prepNote ? `Note: ${it.prepNote}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        offerHeadline: it.offerHeadline ?? null,
        mascotLabel: it.mascotMeta ? mascotKindDisplayLabel(it.mascotMeta.suggestionKind) : null,
      })),
    });
  }

  for (const h of heldOrders) {
    const insight = h.guestInsight;
    const entryPoint = insight?.qrEntryPoint ?? 'general';
    const tblCode = insight?.tableCode ?? null;
    const campCode = insight?.trackedCampaignCode ?? null;
    const tblRec = tblCode ? tableQrByCode.get(tblCode.toLowerCase()) : undefined;
    const campRec = campCode ? campaignQrByCode.get(campCode.toLowerCase()) : undefined;
    const entryLabel =
      entryPoint === 'campaign'
        ? campRec
          ? `Campaign QR · ${campRec.name}`
          : `Campaign QR · ${campCode ?? 'Unknown'}`
        : entryPoint === 'table'
          ? tblRec?.tableLabel || h.ticketLabel || (tblCode ? `Table ${tblCode}` : 'Table QR')
          : 'General Menu QR';

    const discState = insight?.discovery.state ?? 'unanswered';
    const discOptId = insight?.discovery.optionId ?? null;
    const discOpt = discOptId ? optionById.get(discOptId) : undefined;
    const discoveryLabel =
      discState === 'answered'
        ? discOpt?.label || insight?.discovery.labelSnapshot || discOptId || 'Other'
        : discState === 'skipped'
          ? 'Prefer to skip'
          : discState === 'disabled'
            ? 'Question disabled'
            : 'Unanswered';

    const sub = h.items.reduce((s, it) => s + it.unitPricePaise * it.quantity, 0);
    const regSub = h.items.reduce(
      (s, it) => s + Math.max(it.unitPricePaise, it.regularUnitPricePaise) * it.quantity,
      0,
    );
    inspectorOrders.push({
      id: h.id,
      sourceTable: 'sales_held_orders',
      referenceNumber: h.orderNumber || `#${h.id.slice(-6).toUpperCase()}`,
      businessDate: h.businessDate,
      status: h.kitchenStatus === 'cancelled' ? 'cancelled' : 'unpaid',
      statusNote:
        h.kitchenStatus === 'cancelled'
          ? h.cancelReason || 'Cancelled at counter'
          : `Kitchen: ${h.kitchenStatus}`,
      qrEntryPoint: entryPoint,
      entryLabel,
      tableCode: tblCode,
      trackedCampaignCode: campCode,
      promoCode: h.approvedCustomerDiscount?.promoCode ?? insight?.promoCode ?? null,
      promoRuleName: h.approvedCustomerDiscount?.ruleName ?? insight?.promoRuleName ?? null,
      promoChannel: h.approvedCustomerDiscount?.attributionChannel ?? insight?.promoChannel ?? null,
      discoveryState: discState,
      discoveryOptionId: discOptId,
      discoveryLabel,
      firstVisitStatus: insight?.firstVisit.status ?? 'unknown',
      firstVisitResponseState: insight?.firstVisit.responseState ?? 'unanswered',
      regularSubtotalPaise: regSub,
      subtotalPaise: sub,
      menuDealSavingsPaise: Math.max(0, regSub - sub),
      staffDiscountPaise: h.approvedCustomerDiscount?.discountPaise ?? 0,
      staffDiscountName: h.approvedCustomerDiscount?.ruleName ?? null,
      otherDiscountPaise: 0,
      packagingChargePaise: h.packagingChargePaise,
      totalPaise: h.estimatedTotalPaise,
      refundAmountPaise: 0,
      items: h.items.map((it) => ({
        itemName: it.itemName || it.itemId,
        quantity: it.quantity,
        unitPricePaise: it.unitPricePaise,
        lineTotalPaise: it.unitPricePaise * it.quantity,
        summaryText: it.summaryText ?? '',
        offerHeadline: it.offerHeadline ?? null,
        mascotLabel: it.mascotMeta ? mascotKindDisplayLabel(it.mascotMeta.suggestionKind) : null,
      })),
    });
  }

  // Core KPI totals across paid orders (and counts for unpaid/cancelled/refunded)
  const paidBills = bills.filter((b) => b.status === 'paid');
  const refundedBills = bills.filter((b) => b.status === 'refunded');
  const unpaidHeld = heldOrders.filter((h) => h.kitchenStatus !== 'cancelled');
  const cancelledHeld = heldOrders.filter((h) => h.kitchenStatus === 'cancelled');

  const paidOrders = paidBills.length;
  const netSalesPaise = paidBills.reduce((s, b) => s + b.totalPaise, 0);
  const averagePaidBillPaise = paidOrders > 0 ? Math.round(netSalesPaise / paidOrders) : 0;
  const refundedAmountPaise = refundedBills.reduce((s, b) => s + b.refundAmountPaise, 0);

  let packagingCollectedPaise = 0;
  let itemNetRevenuePaise = 0;
  let menuDealSavingsPaise = 0;
  let staffDiscountsGivenPaise = 0;
  let otherDiscountsPaise = 0;
  let firstVisitPaidOrders = 0;
  let firstVisitNetSalesPaise = 0;

  for (const row of inspectorOrders) {
    if (row.status !== 'paid') continue;
    packagingCollectedPaise += row.packagingChargePaise;
    itemNetRevenuePaise += row.totalPaise - row.packagingChargePaise;
    menuDealSavingsPaise += row.menuDealSavingsPaise;
    staffDiscountsGivenPaise += row.staffDiscountPaise;
    otherDiscountsPaise += row.otherDiscountPaise;
    if (row.firstVisitStatus === 'first_visit') {
      firstVisitPaidOrders += 1;
      firstVisitNetSalesPaise += row.totalPaise;
    }
  }

  const ordersPlaced = inspectorOrders.length;

  // Daily trend
  const dailyTrend = allDatesInRange.map((dt) => {
    const dayPaid = paidBills.filter((b) => b.businessDate === dt);
    const dayPlaced = inspectorOrders.filter((o) => o.businessDate === dt);
    const dayVisits = hasTelemetryForRange
      ? new Set(visitEvents.filter((v) => v.businessDate === dt).map((v) => v.dedupKey)).size
      : null;
    return {
      date: dt,
      paidOrders: dayPaid.length,
      netSalesPaise: dayPaid.reduce((s, b) => s + b.totalPaise, 0),
      ordersPlaced: dayPlaced.length,
      visits: dayVisits,
    };
  });

  // Response rates (excluding orders where the question was disabled)
  const discEnabled = inspectorOrders.filter((o) => o.discoveryState !== 'disabled');
  const discAnswered = discEnabled.filter((o) => o.discoveryState === 'answered').length;
  const discSkipped = discEnabled.filter((o) => o.discoveryState === 'skipped').length;
  const discUnanswered = discEnabled.filter((o) => o.discoveryState === 'unanswered').length;

  const fvEnabled = inspectorOrders.filter((o) => o.firstVisitResponseState !== 'disabled');
  const fvYes = fvEnabled.filter((o) => o.firstVisitStatus === 'first_visit').length;
  const fvNo = fvEnabled.filter((o) => o.firstVisitStatus === 'returning').length;
  const fvSkipped = fvEnabled.filter((o) => o.firstVisitResponseState === 'skipped').length;
  const fvUnanswered = fvEnabled.filter((o) => o.firstVisitResponseState === 'unanswered').length;

  // Dimension aggregator helper
  const aggregateDimension = (
    keyFn: (o: QrOrderInspectorRow) => {
      key: string;
      label: string;
      badge?: string;
      historicalLabel?: string | null;
      isArchived?: boolean;
    },
  ): QrDimensionRow[] => {
    const map = new Map<
      string,
      QrDimensionRow & { histSet: Set<string> }
    >();
    for (const o of inspectorOrders) {
      const meta = keyFn(o);
      let cur = map.get(meta.key);
      if (!cur) {
        cur = {
          key: meta.key,
          label: meta.label,
          badge: meta.badge,
          isArchived: meta.isArchived,
          historicalLabels: [],
          paidOrders: 0,
          firstVisitPaidOrders: 0,
          unpaidOrders: 0,
          cancelledOrders: 0,
          refundedOrders: 0,
          netSalesPaise: 0,
          averageBillPaise: 0,
          shareOfPaidPct: 0,
          orderIds: [],
          histSet: new Set(),
        };
        map.set(meta.key, cur);
      }
      cur.orderIds.push(o.id);
      if (meta.historicalLabel && meta.historicalLabel !== cur.label) {
        cur.histSet.add(meta.historicalLabel);
      }
      if (o.status === 'paid') {
        cur.paidOrders += 1;
        cur.netSalesPaise += o.totalPaise;
        if (o.firstVisitStatus === 'first_visit') cur.firstVisitPaidOrders += 1;
      } else if (o.status === 'unpaid') {
        cur.unpaidOrders += 1;
      } else if (o.status === 'cancelled') {
        cur.cancelledOrders += 1;
      } else if (o.status === 'refunded') {
        cur.refundedOrders += 1;
      }
    }
    return Array.from(map.values())
      .map(({ histSet, ...row }) => ({
        ...row,
        historicalLabels: Array.from(histSet),
        averageBillPaise: row.paidOrders > 0 ? Math.round(row.netSalesPaise / row.paidOrders) : 0,
        shareOfPaidPct:
          paidOrders > 0 ? Math.round((row.paidOrders / paidOrders) * 100) : 0,
      }))
      .sort((a, b) => b.netSalesPaise - a.netSalesPaise || b.paidOrders - a.paidOrders);
  };

  const rawById = new Map<string, string | null>();
  for (const b of bills) rawById.set(b.id, b.guestInsight?.discovery.labelSnapshot ?? null);
  for (const h of heldOrders) rawById.set(h.id, h.guestInsight?.discovery.labelSnapshot ?? null);

  const discoverySources = aggregateDimension((o) => {
    const resolvedOptId =
      o.promoChannel === 'meta' && !o.discoveryOptionId ? 'src-meta-ad' : o.discoveryOptionId;
    if ((o.discoveryState === 'answered' || o.promoChannel === 'meta') && resolvedOptId) {
      const opt = optionById.get(resolvedOptId);
      const snapLabel = rawById.get(o.id) ?? null;
      const baseLabel = opt?.label || snapLabel || resolvedOptId;
      const displayLabel =
        resolvedOptId === 'src-meta-ad' && baseLabel === 'Instagram or Facebook ad'
          ? 'Ads online (Instagram / Facebook)'
          : baseLabel;
      return {
        key: resolvedOptId,
        label: displayLabel,
        historicalLabel: snapLabel,
        isArchived: opt?.isArchived ?? false,
        badge: opt?.isArchived
          ? 'Archived'
          : resolvedOptId === 'src-meta-ad'
            ? 'Ads online'
            : 'Self-reported',
      };
    }
    if (o.discoveryState === 'skipped') {
      return { key: '__skipped__', label: 'Skipped question', badge: 'Skipped' };
    }
    if (o.discoveryState === 'disabled') {
      return { key: '__disabled__', label: 'Survey disabled at checkout', badge: 'Disabled' };
    }
    return { key: '__unanswered__', label: 'Unanswered', badge: 'No answer' };
  });

  // Promo Code Walk-in & Revenue Performance (ranked by most walk-ins brought in)
  const promoMap = new Map<string, QrPromoPerformanceRow & { orderSet: Set<string> }>();
  for (const o of inspectorOrders) {
    const rawPromo = o.promoCode?.trim().toUpperCase();
    if (!rawPromo) continue;
    let cur = promoMap.get(rawPromo);
    if (!cur) {
      const ch = (o.promoChannel ?? '').toLowerCase();
      const attributionLabel =
        ch === 'meta'
          ? 'Ads online (Meta Campaign)'
          : ch === 'google'
            ? 'Google Campaign'
            : ch === 'local'
              ? 'Local Promo'
              : 'Promo Code';
      cur = {
        key: rawPromo,
        promoCode: rawPromo,
        ruleName: o.promoRuleName || rawPromo,
        attributionLabel,
        walkinOrders: 0,
        paidOrders: 0,
        unpaidOrders: 0,
        firstVisitWalkins: 0,
        discountGivenPaise: 0,
        netSalesPaise: 0,
        averageBillPaise: 0,
        orderIds: [],
        orderSet: new Set(),
      };
      promoMap.set(rawPromo, cur);
    }
    if (!cur.orderSet.has(o.id)) {
      cur.orderSet.add(o.id);
      cur.orderIds.push(o.id);
    }
    if (o.status === 'paid') {
      cur.paidOrders += 1;
      cur.walkinOrders += 1;
      cur.netSalesPaise += o.totalPaise;
      cur.discountGivenPaise += o.staffDiscountPaise + o.otherDiscountPaise;
      if (o.firstVisitStatus === 'first_visit') cur.firstVisitWalkins += 1;
    } else if (o.status === 'unpaid') {
      cur.unpaidOrders += 1;
      cur.walkinOrders += 1;
      if (o.firstVisitStatus === 'first_visit') cur.firstVisitWalkins += 1;
    }
  }
  const promoCodes: QrPromoPerformanceRow[] = Array.from(promoMap.values())
    .map(({ orderSet: _drop, ...row }) => ({
      ...row,
      averageBillPaise: row.paidOrders > 0 ? Math.round(row.netSalesPaise / row.paidOrders) : 0,
    }))
    .sort(
      (a, b) =>
        b.walkinOrders - a.walkinOrders ||
        b.firstVisitWalkins - a.firstVisitWalkins ||
        b.netSalesPaise - a.netSalesPaise ||
        a.promoCode.localeCompare(b.promoCode),
    );

  const campaigns = aggregateDimension((o) => {
    if (o.trackedCampaignCode) {
      const rec = campaignQrByCode.get(o.trackedCampaignCode.toLowerCase());
      return {
        key: `camp:${o.trackedCampaignCode.toLowerCase()}`,
        label: rec ? `${rec.name} (${rec.code})` : o.trackedCampaignCode,
        badge: rec?.linkedCampaignLabel || 'Tracked campaign link',
      };
    }
    return { key: '__no_campaign__', label: 'No tracked campaign link', badge: 'Direct / Table QR' };
  });

  const entryPoints = aggregateDimension((o) => {
    if (o.qrEntryPoint === 'table') {
      const codeKey = (o.tableCode || 'table').toLowerCase();
      return {
        key: `table:${codeKey}`,
        label: o.entryLabel,
        badge: 'Table QR',
      };
    }
    if (o.qrEntryPoint === 'campaign') {
      const codeKey = (o.trackedCampaignCode || 'campaign').toLowerCase();
      return {
        key: `campaign:${codeKey}`,
        label: o.entryLabel,
        badge: 'Campaign QR',
      };
    }
    return { key: 'general:main', label: 'General Menu QR', badge: 'General QR' };
  });

  const visitHistory = aggregateDimension((o) => {
    if (o.firstVisitStatus === 'first_visit') {
      return {
        key: 'first_visit',
        label: 'First visit (self-reported)',
        badge: 'Guest reported',
      };
    }
    if (o.firstVisitStatus === 'returning') {
      return {
        key: 'returning',
        label: 'Returning visitor (self-reported)',
        badge: 'Guest reported',
      };
    }
    if (o.firstVisitResponseState === 'skipped') {
      return { key: 'skipped', label: 'Skipped question', badge: 'Unknown' };
    }
    return { key: 'unknown', label: 'Unanswered / Unknown', badge: 'Unknown' };
  });

  // Offers & Combos performance across PAID bills only
  const offerPerfMap = new Map<string, QrDealPerformanceRow & { billsSet: Set<string> }>();
  const comboPerfMap = new Map<string, QrDealPerformanceRow & { billsSet: Set<string> }>();

  // Mascot suggestion aggregation (telemetry + paid bill retention)
  const mascotPaidMap = new Map<
    string,
    {
      kind: MascotSuggestionKind | string;
      targetName: string;
      retainedQty: number;
      billsSet: Set<string>;
      extraPaidPaise: number;
      itemSalesPaise: number;
    }
  >();

  for (const b of paidBills) {
    for (const it of b.items) {
      const regUnit = Math.max(it.unitPricePaise, it.regularUnitPricePaise ?? it.unitPricePaise);
      const itemMenuSavings = Math.max(0, (regUnit - it.unitPricePaise) * it.quantity);

      if (it.offerId) {
        const key = it.offerId;
        let cur = offerPerfMap.get(key);
        if (!cur) {
          cur = {
            key,
            kind: 'offer',
            name: it.offerHeadline || `Offer (${it.itemName})`,
            purchasesQty: 0,
            paidBillsCount: 0,
            netSalesPaise: 0,
            menuDealSavingsPaise: 0,
            orderIds: [],
            billsSet: new Set(),
          };
          offerPerfMap.set(key, cur);
        }
        cur.purchasesQty += it.quantity;
        cur.netSalesPaise += it.lineTotalPaise;
        cur.menuDealSavingsPaise += itemMenuSavings;
        if (!cur.billsSet.has(b.id)) {
          cur.billsSet.add(b.id);
          cur.orderIds.push(b.id);
        }
      }

      if (it.comboComponents && it.comboComponents.length > 0) {
        const key = it.menuItemId;
        let cur = comboPerfMap.get(key);
        if (!cur) {
          cur = {
            key,
            kind: 'combo',
            name: it.itemName,
            purchasesQty: 0,
            paidBillsCount: 0,
            netSalesPaise: 0,
            menuDealSavingsPaise: 0,
            orderIds: [],
            billsSet: new Set(),
          };
          comboPerfMap.set(key, cur);
        }
        cur.purchasesQty += it.quantity;
        cur.netSalesPaise += it.lineTotalPaise;
        cur.menuDealSavingsPaise += itemMenuSavings;
        if (!cur.billsSet.has(b.id)) {
          cur.billsSet.add(b.id);
          cur.orderIds.push(b.id);
        }
      }

      if (it.mascotMeta) {
        const rawKey = (it.mascotMeta.suggestionKey || it.mascotMeta.targetItemId || 'unknown').trim();
        const prefix = `${it.mascotMeta.suggestionKind}:`;
        const normalizedKey = rawKey.startsWith(prefix) ? rawKey.slice(prefix.length) : rawKey;
        const mKey = `${it.mascotMeta.suggestionKind}:${normalizedKey}`;
        let cur = mascotPaidMap.get(mKey);
        if (!cur) {
          cur = {
            kind: it.mascotMeta.suggestionKind,
            targetName: it.mascotMeta.label || it.itemName,
            retainedQty: 0,
            billsSet: new Set(),
            extraPaidPaise: 0,
            itemSalesPaise: 0,
          };
          mascotPaidMap.set(mKey, cur);
        }
        cur.retainedQty += it.quantity;
        cur.itemSalesPaise += it.lineTotalPaise;
        // For combo_upgrade: count strictly the EXTRA paid above guest's original single item!
        // For pairing/cat picks: item itself was newly added, so extraPaid equals its lineTotalPaise.
        const extraPerUnit =
          it.mascotMeta.suggestionKind === 'combo_upgrade'
            ? it.mascotMeta.extraPaidPerUnitPaise
            : it.unitPricePaise;
        cur.extraPaidPaise += extraPerUnit * it.quantity;
        cur.billsSet.add(b.id);
      }
    }
  }

  // Group telemetry suggestion events + join with paid retention
  const telGroupMap = new Map<
    string,
    {
      kind: string;
      targetName: string;
      shownSet: Set<string>;
      acceptedSet: Set<string>;
      dismissedSet: Set<string>;
      undoneSet: Set<string>;
    }
  >();

  for (const ev of suggestionEvents) {
    const kind = ev.suggestionKind || 'combo_upgrade';
    const rawKey = (ev.suggestionKey || ev.targetItemId || 'unknown').trim();
    const prefix = `${kind}:`;
    const key = rawKey.startsWith(prefix) ? rawKey.slice(prefix.length) : rawKey;
    const mKey = `${kind}:${key}`;
    let cur = telGroupMap.get(mKey);
    if (!cur) {
      cur = {
        kind,
        targetName: ev.targetItemName || key,
        shownSet: new Set(),
        acceptedSet: new Set(),
        dismissedSet: new Set(),
        undoneSet: new Set(),
      };
      telGroupMap.set(mKey, cur);
    }
    if (ev.eventType === 'suggestion_shown') cur.shownSet.add(ev.dedupKey);
    else if (ev.eventType === 'suggestion_accepted') cur.acceptedSet.add(ev.dedupKey);
    else if (ev.eventType === 'suggestion_dismissed') cur.dismissedSet.add(ev.dedupKey);
    else if (ev.eventType === 'suggestion_undone') cur.undoneSet.add(ev.dedupKey);
  }

  const allMascotKeys = new Set([...telGroupMap.keys(), ...mascotPaidMap.keys()]);
  const mascotSuggestions: QrMascotSuggestionRow[] = Array.from(allMascotKeys).map((mKey) => {
    const t = telGroupMap.get(mKey);
    const p = mascotPaidMap.get(mKey);
    const kind = p?.kind || t?.kind || 'combo_upgrade';
    return {
      suggestionKind: kind,
      kindLabel: mascotKindDisplayLabel(kind),
      targetName: p?.targetName || t?.targetName || mKey,
      shown: hasTelemetryForRange ? t?.shownSet.size ?? 0 : null,
      accepted: hasTelemetryForRange ? t?.acceptedSet.size ?? 0 : null,
      dismissed: hasTelemetryForRange ? t?.dismissedSet.size ?? 0 : null,
      undone: hasTelemetryForRange ? t?.undoneSet.size ?? 0 : null,
      retainedPaidQty: p?.retainedQty ?? 0,
      retainedPaidOrders: p?.billsSet.size ?? 0,
      extraPaidPaise: p?.extraPaidPaise ?? 0,
      itemSalesPaise: p?.itemSalesPaise ?? 0,
      orderIds: p ? Array.from(p.billsSet) : [],
    };
  });

  return {
    databaseStatus: 'connected',
    migrationApplied: true,
    range,
    trackingStatus: {
      menuVisitsTracked: hasTelemetryForRange,
      mascotTelemetryTracked: hasTelemetryForRange,
      trackingStartedAt,
      note: !hasTelemetryForRange
        ? 'Menu visit sessions and mascot suggestion telemetry started in Stage 6. Earlier orders show "Not tracked" rather than fake zeroes.'
        : null,
      refundSupportNote:
        'POS records full refunds per bill via sales_refunds. Refunded bills are excluded from Paid Orders and Net Sales, matching POS Reports.',
      taxAndPackagingNote:
        'Menu prices in Fillings POS are tax-inclusive (₹0 extra tax added). Net Sales = Paid Item Revenue − Staff/Manual/Loyalty Discounts + Takeaway Packaging (excludes refunded bills). Menu-deal savings are tracked before bill discounts so they are never double-counted.',
    },
    kpis: {
      menuVisits: menuVisitsCount,
      ordersPlaced,
      paidOrders,
      unpaidOrders: unpaidHeld.length,
      cancelledOrders: cancelledHeld.length,
      refundedOrders: refundedBills.length,
      refundedAmountPaise,
      netSalesPaise,
      averagePaidBillPaise,
      itemNetRevenuePaise,
      packagingCollectedPaise,
      menuDealSavingsPaise,
      staffDiscountsGivenPaise,
      otherDiscountsPaise,
      firstVisitPaidOrders,
      firstVisitNetSalesPaise,
    },
    funnel: {
      visits: {
        count: menuVisitsCount,
        label: 'Menu Visits (Sessions)',
        definition:
          'Unique browser visit sessions to any live QR menu link (excludes admin/festival previews and page reloads). Not labelled as unique customers.',
      },
      placed: {
        count: ordersPlaced,
        conversionFromVisitsPct:
          menuVisitsCount !== null && menuVisitsCount > 0
            ? Math.round((ordersPlaced / menuVisitsCount) * 100)
            : null,
        label: 'Orders Placed',
        definition:
          'Guest orders created in Sales & Counter (includes paid, active unpaid, cancelled, and refunded). Retries create no duplicates.',
      },
      paid: {
        count: paidOrders,
        conversionFromPlacedPct:
          ordersPlaced > 0 ? Math.round((paidOrders / ordersPlaced) * 100) : null,
        conversionFromVisitsPct:
          menuVisitsCount !== null && menuVisitsCount > 0
            ? Math.round((paidOrders / menuVisitsCount) * 100)
            : null,
        label: 'Orders Paid',
        definition:
          'Paid bills closed at the counter (excludes active unpaid, cancelled, and full-refunded bills).',
      },
    },
    dailyTrend,
    surveyRates: {
      discovery: {
        enabledOrders: discEnabled.length,
        answered: discAnswered,
        skipped: discSkipped,
        unanswered: discUnanswered,
        disabled: inspectorOrders.length - discEnabled.length,
        responseRatePct:
          discEnabled.length > 0 ? Math.round((discAnswered / discEnabled.length) * 100) : null,
      },
      firstVisit: {
        enabledOrders: fvEnabled.length,
        answeredFirstVisit: fvYes,
        answeredReturning: fvNo,
        skipped: fvSkipped,
        unanswered: fvUnanswered,
        disabled: inspectorOrders.length - fvEnabled.length,
        responseRatePct:
          fvEnabled.length > 0 ? Math.round(((fvYes + fvNo) / fvEnabled.length) * 100) : null,
      },
    },
    dimensions: {
      discoverySources,
      campaigns,
      entryPoints,
      visitHistory,
    },
    promoCodes,
    dealsAndCombos: {
      offers: Array.from(offerPerfMap.values())
        .map(({ billsSet, ...row }) => ({ ...row, paidBillsCount: billsSet.size }))
        .sort((a, b) => b.netSalesPaise - a.netSalesPaise),
      combos: Array.from(comboPerfMap.values())
        .map(({ billsSet, ...row }) => ({ ...row, paidBillsCount: billsSet.size }))
        .sort((a, b) => b.netSalesPaise - a.netSalesPaise),
    },
    mascotSuggestions: mascotSuggestions.sort(
      (a, b) => b.extraPaidPaise - a.extraPaidPaise || b.retainedPaidQty - a.retainedPaidQty,
    ),
    orders: inspectorOrders.sort((a, b) => b.businessDate.localeCompare(a.businessDate)),
  };
}

export async function getQrGrowthAnalytics(
  pool: Pool | null,
  query: { preset?: string; fromDate?: string; toDate?: string },
): Promise<QrGrowthAnalyticsPayload> {
  const range = resolveQrDateRange(query);

  if (!pool) {
    return {
      databaseStatus: 'unavailable',
      migrationApplied: false,
      range,
      trackingStatus: {
        menuVisitsTracked: false,
        mascotTelemetryTracked: false,
        trackingStartedAt: null,
        note: 'Database is unavailable.',
        refundSupportNote: '',
        taxAndPackagingNote: '',
      },
      kpis: {
        menuVisits: null,
        ordersPlaced: 0,
        paidOrders: 0,
        unpaidOrders: 0,
        cancelledOrders: 0,
        refundedOrders: 0,
        refundedAmountPaise: 0,
        netSalesPaise: 0,
        averagePaidBillPaise: 0,
        itemNetRevenuePaise: 0,
        packagingCollectedPaise: 0,
        menuDealSavingsPaise: 0,
        staffDiscountsGivenPaise: 0,
        otherDiscountsPaise: 0,
        firstVisitPaidOrders: 0,
        firstVisitNetSalesPaise: 0,
      },
      funnel: {
        visits: { count: null, label: 'Menu Visits (Sessions)', definition: '' },
        placed: { count: 0, conversionFromVisitsPct: null, label: 'Orders Placed', definition: '' },
        paid: {
          count: 0,
          conversionFromPlacedPct: null,
          conversionFromVisitsPct: null,
          label: 'Orders Paid',
          definition: '',
        },
      },
      dailyTrend: [],
      surveyRates: {
        discovery: { enabledOrders: 0, answered: 0, skipped: 0, unanswered: 0, disabled: 0, responseRatePct: null },
        firstVisit: { enabledOrders: 0, answeredFirstVisit: 0, answeredReturning: 0, skipped: 0, unanswered: 0, disabled: 0, responseRatePct: null },
      },
      dimensions: { discoverySources: [], campaigns: [], entryPoints: [], visitHistory: [] },
      promoCodes: [],
      dealsAndCombos: { offers: [], combos: [] },
      mascotSuggestions: [],
      orders: [],
    };
  }

  const [hasSales, hasHeld, hasStage6Telemetry, hasOrderingSettings, checkoutState, codesState] =
    await Promise.all([
      tableExists(pool, 'sales_bills'),
      tableExists(pool, 'sales_held_orders'),
      tableExists(pool, 'qr_telemetry_events'),
      tableExists(pool, 'qr_ordering_settings'),
      getQrCheckoutSettings(pool),
      listQrCodes(pool),
    ]);

  let trackingStartedAt: string | null = null;
  if (hasOrderingSettings) {
    const tr = await pool.query<{ tracking_started_at: string }>(
      'SELECT tracking_started_at FROM qr_ordering_settings WHERE id = 1',
    );
    trackingStartedAt = tr.rows[0]?.tracking_started_at
      ? new Date(tr.rows[0].tracking_started_at).toISOString()
      : null;
  }

  let bills: AnalyticsBillInput[] = [];
  if (hasSales) {
    const hasStage6Col = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'sales_bills' AND column_name = 'telemetry_tracked'
       ) AS exists`,
    );
    const hasS6 = Boolean(hasStage6Col.rows[0]?.exists);

    const billsRes = await pool.query<{
      id: string;
      bill_number: string;
      business_date: string;
      status: 'paid' | 'refunded';
      subtotal_paise: string;
      regular_subtotal_paise: string | null;
      discount_paise: string;
      loyalty_discount_paise: string;
      packaging_charge_paise: string;
      total_paise: string;
      guest_insight: GuestInsightAttribution | null;
      approved_customer_discount: ApprovedCustomerDiscount | null;
      telemetry_tracked?: boolean;
      refund_amount_paise: string | null;
      refund_reason: string | null;
    }>(
      `SELECT b.id, b.bill_number, to_char(b.business_date, 'YYYY-MM-DD') AS business_date,
              b.status, b.subtotal_paise, b.regular_subtotal_paise, b.discount_paise,
              b.loyalty_discount_paise, b.packaging_charge_paise, b.total_paise,
              b.guest_insight, b.approved_customer_discount,
              ${hasS6 ? 'b.telemetry_tracked,' : 'FALSE AS telemetry_tracked,'}
              r.refund_amount_paise, r.reason AS refund_reason
       FROM sales_bills b
       LEFT JOIN sales_refunds r ON r.bill_id = b.id
       WHERE b.order_source = 'qr'
         AND b.business_date >= $1::date
         AND b.business_date <= $2::date
       ORDER BY b.paid_at DESC`,
      [range.fromDate, range.toDate],
    );

    const billIds = billsRes.rows.map((r) => r.id);
    const itemsByBill = new Map<string, AnalyticsBillInput['items']>();
    if (billIds.length > 0) {
      const itemsRes = await pool.query<{
        id: string;
        bill_id: string;
        menu_item_id: string;
        size_id: string | null;
        item_name: string;
        size_label: string | null;
        addon_snapshot: SalesBillItemView['addons'];
        combo_snapshot: SalesComboSnapshot[];
        prep_note: string;
        quantity: number;
        unit_price_paise: string;
        regular_unit_price_paise: string | null;
        line_total_paise: string;
        offer_id?: string | null;
        offer_headline?: string | null;
        mascot_meta?: MascotSuggestionMeta | null;
      }>(
        `SELECT id, bill_id, menu_item_id, size_id, item_name, size_label,
                addon_snapshot, combo_snapshot, prep_note, quantity,
                unit_price_paise, regular_unit_price_paise, line_total_paise
                ${hasS6 ? ', offer_id, offer_headline, mascot_meta' : ''}
         FROM sales_bill_items
         WHERE bill_id = ANY($1::text[])
         ORDER BY id ASC`,
        [billIds],
      );
      for (const r of itemsRes.rows) {
        const list = itemsByBill.get(r.bill_id) ?? [];
        list.push({
          id: r.id,
          menuItemId: r.menu_item_id,
          sizeId: r.size_id,
          itemName: r.item_name,
          sizeLabel: r.size_label,
          addons: Array.isArray(r.addon_snapshot) ? r.addon_snapshot : [],
          comboComponents: Array.isArray(r.combo_snapshot) ? r.combo_snapshot : [],
          prepNote: r.prep_note ?? '',
          quantity: r.quantity,
          unitPricePaise: Number(r.unit_price_paise),
          regularUnitPricePaise:
            r.regular_unit_price_paise !== null ? Number(r.regular_unit_price_paise) : undefined,
          lineTotalPaise: Number(r.line_total_paise),
          offerId: r.offer_id ?? null,
          offerHeadline: r.offer_headline ?? null,
          mascotMeta: r.mascot_meta ?? null,
        });
        itemsByBill.set(r.bill_id, list);
      }
    }

    bills = billsRes.rows.map((r) => ({
      id: r.id,
      billNumber: r.bill_number,
      businessDate: r.business_date,
      status: r.status,
      subtotalPaise: Number(r.subtotal_paise),
      regularSubtotalPaise:
        r.regular_subtotal_paise !== null ? Number(r.regular_subtotal_paise) : null,
      discountPaise: Number(r.discount_paise),
      loyaltyDiscountPaise: Number(r.loyalty_discount_paise),
      packagingChargePaise: Number(r.packaging_charge_paise),
      totalPaise: Number(r.total_paise),
      refundAmountPaise: r.refund_amount_paise !== null ? Number(r.refund_amount_paise) : 0,
      refundReason: r.refund_reason,
      guestInsight: r.guest_insight,
      approvedCustomerDiscount: r.approved_customer_discount,
      telemetryTracked: Boolean(r.telemetry_tracked),
      items: itemsByBill.get(r.id) ?? [],
    }));
  }

  let heldOrders: AnalyticsHeldInput[] = [];
  if (hasHeld) {
    const heldRes = await pool.query<{
      id: string;
      order_number: string | null;
      ticket_label: string;
      business_date: string;
      kitchen_status: KitchenStatus;
      cancel_reason: string;
      packaging_charge_paise: string;
      estimated_total_paise: string;
      guest_insight: GuestInsightAttribution | null;
      approved_customer_discount: ApprovedCustomerDiscount | null;
      qr_session_id?: string | null;
      items_json: AnalyticsHeldInput['items'];
    }>(
      `SELECT id, order_number, ticket_label, to_char(business_date, 'YYYY-MM-DD') AS business_date,
              kitchen_status, cancel_reason, packaging_charge_paise, estimated_total_paise,
              guest_insight, approved_customer_discount,
              ${hasStage6Telemetry ? 'qr_session_id,' : 'NULL::text AS qr_session_id,'}
              items_json
       FROM sales_held_orders
       WHERE order_source = 'qr'
         AND business_date >= $1::date
         AND business_date <= $2::date
       ORDER BY created_at DESC`,
      [range.fromDate, range.toDate],
    );
    heldOrders = heldRes.rows.map((r) => ({
      id: r.id,
      orderNumber: r.order_number,
      ticketLabel: r.ticket_label,
      businessDate: r.business_date,
      kitchenStatus: r.kitchen_status,
      cancelReason: r.cancel_reason ?? '',
      packagingChargePaise: Number(r.packaging_charge_paise),
      estimatedTotalPaise: Number(r.estimated_total_paise),
      guestInsight: r.guest_insight,
      approvedCustomerDiscount: r.approved_customer_discount,
      qrSessionId: r.qr_session_id ?? null,
      items: Array.isArray(r.items_json)
        ? r.items_json.map((l) => ({
            itemId: l.itemId,
            itemName: l.itemName,
            quantity: l.quantity,
            unitPricePaise: (l as unknown as { agreedUnitPricePaise?: number }).agreedUnitPricePaise ?? l.unitPricePaise ?? 0,
            regularUnitPricePaise: l.regularUnitPricePaise ?? l.unitPricePaise ?? 0,
            summaryText: l.summaryText,
            offerId: l.offerId ?? null,
            offerHeadline: l.offerHeadline ?? null,
            mascotMeta: l.mascotMeta ?? null,
          }))
        : [],
    }));
  }

  let telemetry: AnalyticsTelemetryInput[] = [];
  if (hasStage6Telemetry) {
    const telRes = await pool.query<{
      session_id: string;
      event_type: AnalyticsTelemetryInput['eventType'];
      dedup_key: string;
      business_date: string;
      suggestion_kind: string | null;
      suggestion_key: string | null;
      target_item_id: string | null;
      target_item_name: string | null;
      extra_paid_per_unit_paise: number;
    }>(
      `SELECT session_id, event_type, dedup_key,
              to_char(business_date, 'YYYY-MM-DD') AS business_date,
              suggestion_kind, suggestion_key, target_item_id, target_item_name,
              extra_paid_per_unit_paise
       FROM qr_telemetry_events
       WHERE business_date >= $1::date AND business_date <= $2::date`,
      [range.fromDate, range.toDate],
    );
    telemetry = telRes.rows.map((r) => ({
      sessionId: r.session_id,
      eventType: r.event_type,
      dedupKey: r.dedup_key,
      businessDate: r.business_date,
      suggestionKind: r.suggestion_kind,
      suggestionKey: r.suggestion_key,
      targetItemId: r.target_item_id,
      targetItemName: r.target_item_name,
      extraPaidPerUnitPaise: Number(r.extra_paid_per_unit_paise ?? 0),
    }));
  }

  return computeQrAnalytics({
    range,
    bills,
    heldOrders,
    telemetry,
    discoveryOptions: checkoutState.settings.discoveryOptions,
    qrCodes: codesState.codes,
    trackingStartedAt,
  });
}
