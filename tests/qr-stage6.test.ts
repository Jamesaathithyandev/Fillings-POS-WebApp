import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeQrAnalytics,
  resolveQrDateRange,
  type AnalyticsBillInput,
  type AnalyticsHeldInput,
  type AnalyticsTelemetryInput,
} from '../backend/modules/growth/qrAnalytics';
import {
  DEFAULT_QR_ORDERING_SETTINGS,
  checkOrderingAvailability,
  isLocalOrExampleHost,
  normalizePublicBaseUrl,
  resolveScannedQrCodeValidation,
} from '../backend/modules/qrManagement/logic';
import type { QrCodeRecord, QrOrderingSettings } from '../backend/modules/qrManagement/types';
import type { DiscoverySourceOption, GuestInsightAttribution } from '../backend/modules/qrCheckout/types';
import {
  buildGuestInsightSnapshot,
  DEFAULT_DISCOVERY_OPTIONS,
} from '../backend/modules/qrCheckout/insights';
import {
  evaluateEligibleQrDiscounts,
  type QrDiscountRule,
} from '../backend/modules/sales/qrIntegration';

function makeOption(id: string, label: string): DiscoverySourceOption {
  return {
    id,
    label,
    sortOrder: 1,
    isArchived: false,
    requiresOtherText: id === 'src-other',
  };
}

function makeQr(
  overrides: Partial<QrCodeRecord> & {
    id: string;
    kind: QrCodeRecord['kind'];
    code: string;
    name: string;
  },
): QrCodeRecord {
  return {
    tableLabel: null,
    linkedCampaignId: null,
    linkedCampaignLabel: null,
    status: 'active',
    replacedById: null,
    notes: '',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeInsight(overrides: {
  qrEntryPoint?: GuestInsightAttribution['qrEntryPoint'];
  tableCode?: string | null;
  trackedCampaignCode?: string | null;
  discovery?: Partial<GuestInsightAttribution['discovery']>;
  firstVisit?: Partial<GuestInsightAttribution['firstVisit']>;
}): GuestInsightAttribution {
  return {
    qrEntryPoint: overrides.qrEntryPoint ?? 'general',
    tableCode: overrides.tableCode ?? null,
    trackedCampaignCode: overrides.trackedCampaignCode ?? null,
    discovery: {
      state: 'answered',
      optionId: 'src-google-maps',
      labelSnapshot: 'Google Maps',
      otherText: null,
      ...(overrides.discovery ?? {}),
    },
    firstVisit: {
      status: 'first_visit',
      responseState: 'answered',
      labelSnapshot: "Yes, it's my first visit",
      ...(overrides.firstVisit ?? {}),
    },
  };
}

test('resolveQrDateRange computes IST calendar presets accurately', () => {
  assert.deepEqual(
    resolveQrDateRange({ preset: 'today', todayIst: '2026-12-06' }),
    { preset: 'today', fromDate: '2026-12-06', toDate: '2026-12-06' },
  );
  assert.deepEqual(
    resolveQrDateRange({ preset: '7d', todayIst: '2026-12-06' }),
    { preset: '7d', fromDate: '2026-11-30', toDate: '2026-12-06' },
  );
  assert.deepEqual(
    resolveQrDateRange({ preset: 'month', todayIst: '2026-12-06' }),
    { preset: 'month', fromDate: '2026-12-01', toDate: '2026-12-06' },
  );
  assert.deepEqual(
    resolveQrDateRange({
      preset: 'custom',
      fromDate: '2026-12-10',
      toDate: '2026-12-02',
      todayIst: '2026-12-06',
    }),
    { preset: 'custom', fromDate: '2026-12-02', toDate: '2026-12-10' },
  );
});

test('computeQrAnalytics reconciles ₹500 net sales, attribution split, and mascot extra paid without double counting', () => {
  const options = [
    makeOption('src-google-maps', 'Google Maps'),
    makeOption('src-meta-ad', 'Instagram or Facebook ad'),
  ];
  const qrCodes: QrCodeRecord[] = [
    makeQr({
      id: 'qr-main',
      kind: 'general',
      code: 'main',
      name: 'Main Menu',
    }),
    makeQr({
      id: 'qr-t4',
      kind: 'table',
      code: '4',
      name: 'Table 4 Patio',
      tableLabel: 'Table 4',
    }),
    makeQr({
      id: 'qr-camp',
      kind: 'campaign',
      code: 'weekend-walkin',
      name: 'Meta Weekend Promo',
      linkedCampaignId: 'camp-meta-1',
      linkedCampaignLabel: 'Meta Weekend Promo',
    }),
  ];

  const paidBill1: AnalyticsBillInput = {
    id: 'bill-1',
    billNumber: 'FC-20261206-0001',
    businessDate: '2026-12-06',
    status: 'paid',
    subtotalPaise: 22000,
    regularSubtotalPaise: 22000,
    discountPaise: 2000,
    loyaltyDiscountPaise: 0,
    packagingChargePaise: 0,
    totalPaise: 20000,
    refundAmountPaise: 0,
    refundReason: null,
    telemetryTracked: true,
    guestInsight: makeInsight({
      qrEntryPoint: 'campaign',
      trackedCampaignCode: 'weekend-walkin',
      discovery: { state: 'answered', optionId: 'src-google-maps', labelSnapshot: 'Google Maps' },
      firstVisit: { status: 'first_visit', responseState: 'answered' },
    }),
    approvedCustomerDiscount: {
      ruleId: 'rule-staff',
      ruleName: 'First Visit Welcome ₹20 OFF',
      triggerType: 'first_visit',
      discountType: 'flat',
      discountValue: 2000,
      discountPaise: 2000,
      approvedBy: 'owner@fillingscafe.local',
      approvedReason: 'First visit welcome verified at counter',
      approvedAt: '2026-12-06T09:10:00.000Z',
      selfReported: true,
    },
    items: [
      {
        id: 'bi-1',
        menuItemId: 'item-paneer-sandwich',
        sizeId: null,
        itemName: 'Paneer Tikka Sandwich',
        sizeLabel: null,
        addons: [],
        comboComponents: [],
        prepNote: '',
        quantity: 1,
        unitPricePaise: 22000,
        regularUnitPricePaise: 22000,
        lineTotalPaise: 22000,
      },
    ],
  };

  const paidBill2: AnalyticsBillInput = {
    id: 'bill-2',
    billNumber: 'FC-20261206-0002',
    businessDate: '2026-12-06',
    status: 'paid',
    subtotalPaise: 30000,
    regularSubtotalPaise: 30000,
    discountPaise: 0,
    loyaltyDiscountPaise: 0,
    packagingChargePaise: 0,
    totalPaise: 30000,
    refundAmountPaise: 0,
    refundReason: null,
    telemetryTracked: true,
    guestInsight: makeInsight({
      qrEntryPoint: 'table',
      tableCode: '4',
      discovery: { state: 'skipped', optionId: null, labelSnapshot: null },
      firstVisit: { status: 'unknown', responseState: 'skipped', labelSnapshot: null },
    }),
    approvedCustomerDiscount: null,
    items: [
      {
        id: 'bi-2a',
        menuItemId: 'item-cheese-toastie',
        sizeId: null,
        itemName: 'Three-Cheese Herb Toastie',
        sizeLabel: null,
        addons: [],
        comboComponents: [],
        prepNote: '',
        quantity: 1,
        unitPricePaise: 18000,
        regularUnitPricePaise: 18000,
        lineTotalPaise: 18000,
      },
      {
        id: 'bi-2b',
        menuItemId: 'item-peri-fries',
        sizeId: null,
        itemName: 'Peri-Peri Crispy Fries',
        sizeLabel: null,
        addons: [],
        comboComponents: [],
        prepNote: '',
        quantity: 1,
        unitPricePaise: 12000,
        regularUnitPricePaise: 12000,
        lineTotalPaise: 12000,
        mascotMeta: {
          telemetryEventId: 'ev-pair-1',
          suggestionKind: 'pairing_add',
          suggestionKey: 'pairing_add:item-cheese-toastie:item-peri-fries',
          label: 'Pairs with Toastie',
          targetItemId: 'item-peri-fries',
          originalUnitPricePaise: 0,
          extraPaidPerUnitPaise: 12000,
        },
      },
    ],
  };

  const unpaidHeld: AnalyticsHeldInput = {
    id: 'held-unpaid',
    orderNumber: 'QR-0601',
    ticketLabel: 'QR Table 2',
    businessDate: '2026-12-06',
    kitchenStatus: 'preparing',
    cancelReason: '',
    packagingChargePaise: 0,
    estimatedTotalPaise: 14000,
    qrSessionId: 'sess-unpaid',
    guestInsight: makeInsight({
      qrEntryPoint: 'table',
      tableCode: '2',
      discovery: { state: 'unanswered', optionId: null, labelSnapshot: null },
      firstVisit: { status: 'unknown', responseState: 'unanswered', labelSnapshot: null },
    }),
    approvedCustomerDiscount: null,
    items: [
      {
        itemId: 'item-brownie',
        itemName: 'Belgian Chocolate Brownie',
        quantity: 1,
        unitPricePaise: 14000,
        regularUnitPricePaise: 14000,
      },
    ],
  };

  const cancelledHeld: AnalyticsHeldInput = {
    id: 'held-cancelled',
    orderNumber: 'QR-0602',
    ticketLabel: 'QR Main',
    businessDate: '2026-12-06',
    kitchenStatus: 'cancelled',
    cancelReason: 'Guest changed mind',
    packagingChargePaise: 0,
    estimatedTotalPaise: 16000,
    qrSessionId: 'sess-cancel',
    guestInsight: makeInsight({
      qrEntryPoint: 'general',
      discovery: { state: 'unanswered', optionId: null, labelSnapshot: null },
      firstVisit: { status: 'unknown', responseState: 'unanswered', labelSnapshot: null },
    }),
    approvedCustomerDiscount: null,
    items: [
      {
        itemId: 'item-vietnamese-coffee',
        itemName: 'Iced Vietnamese Coffee',
        quantity: 1,
        unitPricePaise: 16000,
        regularUnitPricePaise: 16000,
      },
    ],
  };

  const telemetry: AnalyticsTelemetryInput[] = [
    {
      sessionId: 'sess-1',
      eventType: 'menu_visit',
      dedupKey: 'visit:sess-1:2026-12-06',
      businessDate: '2026-12-06',
      suggestionKind: null,
      suggestionKey: null,
      targetItemId: null,
      targetItemName: null,
      extraPaidPerUnitPaise: 0,
    },
    {
      sessionId: 'sess-2',
      eventType: 'menu_visit',
      dedupKey: 'visit:sess-2:2026-12-06',
      businessDate: '2026-12-06',
      suggestionKind: null,
      suggestionKey: null,
      targetItemId: null,
      targetItemName: null,
      extraPaidPerUnitPaise: 0,
    },
    {
      sessionId: 'sess-1',
      eventType: 'suggestion_shown',
      dedupKey: 'shown:s1:combo',
      businessDate: '2026-12-06',
      suggestionKind: 'combo_upgrade',
      suggestionKey: 'combo_upgrade:combo-coffee-sandwich',
      targetItemId: 'combo-coffee-sandwich',
      targetItemName: 'Pick Your Sandwich & Brew Combo',
      extraPaidPerUnitPaise: 7900,
    },
    {
      sessionId: 'sess-1',
      eventType: 'suggestion_accepted',
      dedupKey: 'acc:s1:combo',
      businessDate: '2026-12-06',
      suggestionKind: 'combo_upgrade',
      suggestionKey: 'combo_upgrade:combo-coffee-sandwich',
      targetItemId: 'combo-coffee-sandwich',
      targetItemName: 'Pick Your Sandwich & Brew Combo',
      extraPaidPerUnitPaise: 7900,
    },
    {
      sessionId: 'sess-1',
      eventType: 'suggestion_undone',
      dedupKey: 'undo:s1:combo',
      businessDate: '2026-12-06',
      suggestionKind: 'combo_upgrade',
      suggestionKey: 'combo_upgrade:combo-coffee-sandwich',
      targetItemId: 'combo-coffee-sandwich',
      targetItemName: 'Pick Your Sandwich & Brew Combo',
      extraPaidPerUnitPaise: 7900,
    },
    {
      sessionId: 'sess-2',
      eventType: 'suggestion_shown',
      dedupKey: 'shown:s2:fries',
      businessDate: '2026-12-06',
      suggestionKind: 'pairing_add',
      suggestionKey: 'pairing_add:item-cheese-toastie:item-peri-fries',
      targetItemId: 'item-peri-fries',
      targetItemName: 'Peri-Peri Crispy Fries',
      extraPaidPerUnitPaise: 12000,
    },
    {
      sessionId: 'sess-2',
      eventType: 'suggestion_accepted',
      dedupKey: 'acc:s2:fries',
      businessDate: '2026-12-06',
      suggestionKind: 'pairing_add',
      suggestionKey: 'pairing_add:item-cheese-toastie:item-peri-fries',
      targetItemId: 'item-peri-fries',
      targetItemName: 'Peri-Peri Crispy Fries',
      extraPaidPerUnitPaise: 12000,
    },
  ];

  const report = computeQrAnalytics({
    range: { preset: 'today', fromDate: '2026-12-06', toDate: '2026-12-06' },
    bills: [paidBill1, paidBill2],
    heldOrders: [unpaidHeld, cancelledHeld],
    telemetry,
    discoveryOptions: options,
    qrCodes,
    trackingStartedAt: '2026-12-06T00:00:00.000Z',
  });

  // 1. Exact dashboard totals (single count)
  assert.equal(report.kpis.menuVisits, 2);
  assert.equal(report.kpis.ordersPlaced, 4);
  assert.equal(report.kpis.paidOrders, 2);
  assert.equal(report.kpis.unpaidOrders, 1);
  assert.equal(report.kpis.cancelledOrders, 1);
  assert.equal(report.kpis.netSalesPaise, 50000);
  assert.equal(report.kpis.averagePaidBillPaise, 25000);
  assert.equal(report.kpis.staffDiscountsGivenPaise, 2000);
  assert.equal(report.kpis.firstVisitPaidOrders, 1);
  assert.equal(report.kpis.firstVisitNetSalesPaise, 20000);

  // 2. Attribution kept separate across Campaign QR vs Reported Discovery
  const campRow = report.dimensions.campaigns.find((c) => c.key === 'camp:weekend-walkin');
  assert.ok(campRow);
  assert.equal(campRow.paidOrders, 1);
  assert.equal(campRow.netSalesPaise, 20000);

  const mapsRow = report.dimensions.discoverySources.find((d) => d.key === 'src-google-maps');
  assert.ok(mapsRow);
  assert.equal(mapsRow.paidOrders, 1);
  assert.equal(mapsRow.netSalesPaise, 20000);

  const skippedRow = report.dimensions.discoverySources.find((d) => d.key === '__skipped__');
  assert.ok(skippedRow);
  assert.equal(skippedRow.paidOrders, 1);
  assert.equal(skippedRow.netSalesPaise, 30000);

  // 3. Mascot tracking: undone combo = ₹0 kept, pairing add-on = ₹120 (not ₹300 bill!)
  const undoneCombo = report.mascotSuggestions.find((m) => m.suggestionKind === 'combo_upgrade');
  assert.ok(undoneCombo);
  assert.equal(undoneCombo.undone, 1);
  assert.equal(undoneCombo.retainedPaidOrders, 0);
  assert.equal(undoneCombo.extraPaidPaise, 0);

  const keptPairing = report.mascotSuggestions.find((m) => m.suggestionKind === 'pairing_add');
  assert.ok(keptPairing);
  assert.equal(keptPairing.shown, 1);
  assert.equal(keptPairing.accepted, 1);
  assert.equal(keptPairing.retainedPaidOrders, 1);
  assert.equal(keptPairing.extraPaidPaise, 12000);
});

test('computeQrAnalytics groups renamed discovery options by stable id, excludes disabled questions from rate, handles refunds & untracked history', () => {
  const renamedOptions = [makeOption('src-google-maps', 'Google Map Listing')];
  const bills: AnalyticsBillInput[] = [
    {
      id: 'b-old-label',
      billNumber: 'FC-01',
      businessDate: '2026-12-06',
      status: 'paid',
      subtotalPaise: 29900,
      regularSubtotalPaise: 38000,
      discountPaise: 0,
      loyaltyDiscountPaise: 0,
      packagingChargePaise: 1500,
      totalPaise: 31400,
      refundAmountPaise: 0,
      refundReason: null,
      telemetryTracked: false,
      guestInsight: makeInsight({
        discovery: { state: 'answered', optionId: 'src-google-maps', labelSnapshot: 'Google Maps Old Label' },
        firstVisit: { status: 'unknown', responseState: 'disabled', labelSnapshot: null },
      }),
      approvedCustomerDiscount: null,
      items: [
        {
          id: 'i-combo',
          menuItemId: 'combo-coffee-sandwich',
          itemType: 'combo',
          sizeId: null,
          itemName: 'Pick Your Sandwich & Brew Combo',
          sizeLabel: null,
          addons: [],
          comboComponents: [],
          prepNote: '',
          quantity: 1,
          unitPricePaise: 29900,
          regularUnitPricePaise: 38000,
          lineTotalPaise: 29900,
        },
      ],
    },
    {
      id: 'b-new-label',
      billNumber: 'FC-02',
      businessDate: '2026-12-06',
      status: 'paid',
      subtotalPaise: 20000,
      regularSubtotalPaise: 20000,
      discountPaise: 0,
      loyaltyDiscountPaise: 0,
      packagingChargePaise: 0,
      totalPaise: 20000,
      refundAmountPaise: 0,
      refundReason: null,
      telemetryTracked: false,
      guestInsight: makeInsight({
        discovery: { state: 'answered', optionId: 'src-google-maps', labelSnapshot: 'Google Map Listing' },
        firstVisit: { status: 'first_visit', responseState: 'answered' },
      }),
      approvedCustomerDiscount: null,
      items: [],
    },
    {
      id: 'b-refunded',
      billNumber: 'FC-03',
      businessDate: '2026-12-06',
      status: 'refunded',
      subtotalPaise: 18000,
      regularSubtotalPaise: 18000,
      discountPaise: 0,
      loyaltyDiscountPaise: 0,
      packagingChargePaise: 0,
      totalPaise: 18000,
      refundAmountPaise: 18000,
      refundReason: 'Wrong item prepared',
      telemetryTracked: false,
      guestInsight: makeInsight({
        discovery: { state: 'disabled', optionId: null, labelSnapshot: null },
        firstVisit: { status: 'unknown', responseState: 'disabled', labelSnapshot: null },
      }),
      approvedCustomerDiscount: null,
      items: [],
    },
  ];

  const report = computeQrAnalytics({
    range: { preset: 'today', fromDate: '2026-12-06', toDate: '2026-12-06' },
    bills,
    heldOrders: [],
    telemetry: [],
    discoveryOptions: renamedOptions,
    qrCodes: [],
    trackingStartedAt: null,
  });

  // Untracked menu visits -> null ("Not tracked")
  assert.equal(report.kpis.menuVisits, null);
  assert.equal(report.trackingStatus.menuVisitsTracked, false);

  // Full refund excluded from paid net sales and surfaced in refunded counters
  assert.equal(report.kpis.paidOrders, 2);
  assert.equal(report.kpis.refundedOrders, 1);
  assert.equal(report.kpis.refundedAmountPaise, 18000);
  assert.equal(report.kpis.netSalesPaise, 51400);
  assert.equal(report.kpis.packagingCollectedPaise, 1500);
  assert.equal(report.kpis.menuDealSavingsPaise, 8100);
  assert.equal(report.kpis.staffDiscountsGivenPaise, 0);

  // Renamed option grouped under one row with historical labels preserved
  const gmRow = report.dimensions.discoverySources.find((r) => r.key === 'src-google-maps');
  assert.ok(gmRow);
  assert.equal(gmRow.label, 'Google Map Listing');
  assert.equal(gmRow.paidOrders, 2);
  assert.ok(gmRow.historicalLabels?.includes('Google Maps Old Label'));

  // Disabled discovery question excluded from response rate denominator
  assert.equal(report.surveyRates.discovery.enabledOrders, 2);
  assert.equal(report.surveyRates.discovery.disabled, 1);
  assert.equal(report.surveyRates.discovery.responseRatePct, 100);
});

test('checkOrderingAvailability enforces pause, weekly hours, and special closures in IST', () => {
  const baseSettings: QrOrderingSettings = {
    ...DEFAULT_QR_ORDERING_SETTINGS,
    pauseNewOrders: false,
    allowAdditionsWhenPaused: true,
    specialClosures: [
      { id: 'c-full', date: '2026-12-25', label: 'Christmas Holiday', fullDay: true },
      {
        id: 'c-half',
        date: '2026-12-31',
        label: 'New Year Eve Early Close',
        fullDay: false,
        openTime: '10:00',
        closeTime: '18:00',
      },
    ],
  };

  const openStatus = checkOrderingAvailability(
    baseSettings,
    new Date('2026-12-07T06:30:00.000Z'), // 12:00 IST Monday
  );
  assert.equal(openStatus.isOpenForNewOrders, true);
  assert.equal(openStatus.mode, 'open');

  const earlyStatus = checkOrderingAvailability(
    baseSettings,
    new Date('2026-12-07T02:00:00.000Z'), // 07:30 IST Monday
  );
  assert.equal(earlyStatus.isOpenForNewOrders, false);
  assert.equal(earlyStatus.mode, 'outside_hours');
  assert.ok(earlyStatus.nextOpenLabel?.includes('8:30 AM'));

  const holidayStatus = checkOrderingAvailability(
    baseSettings,
    new Date('2026-12-25T07:00:00.000Z'), // 12:30 IST
  );
  assert.equal(holidayStatus.isOpenForNewOrders, false);
  assert.equal(holidayStatus.mode, 'special_closed');

  const pausedAddAllowed = checkOrderingAvailability(
    { ...baseSettings, pauseNewOrders: true, pauseReason: 'Rush pause' },
    new Date('2026-12-07T06:30:00.000Z'),
  );
  assert.equal(pausedAddAllowed.isOpenForNewOrders, false);
  assert.equal(pausedAddAllowed.isOpenForAdditions, true);
  assert.equal(pausedAddAllowed.mode, 'paused');

  const pausedAddBlocked = checkOrderingAvailability(
    { ...baseSettings, pauseNewOrders: true, allowAdditionsWhenPaused: false },
    new Date('2026-12-07T06:30:00.000Z'),
  );
  assert.equal(pausedAddBlocked.isOpenForAdditions, false);
});

test('resolveScannedQrCodeValidation & host safety guardrails enforce QR states cleanly', () => {
  const records: QrCodeRecord[] = [
    makeQr({ id: '1', kind: 'general', code: 'main', name: 'Counter Standee' }),
    makeQr({
      id: '2',
      kind: 'table',
      code: '4',
      name: 'Table 4 Renamed Window Booth',
      tableLabel: 'Window 4',
    }),
    makeQr({ id: '3', kind: 'table', code: '9', name: 'Table 9', status: 'disabled' }),
    makeQr({ id: '4', kind: 'table', code: '1', name: 'Table 1 Old', status: 'replaced', replacedById: '5' }),
  ];

  const renamedRes = resolveScannedQrCodeValidation({ entryType: 'table', code: '4', records });
  assert.equal(renamedRes.valid, true);
  assert.equal(renamedRes.record?.name, 'Table 4 Renamed Window Booth');

  const disabledRes = resolveScannedQrCodeValidation({ entryType: 'table', code: '9', records });
  assert.equal(disabledRes.valid, false);
  assert.equal(disabledRes.status, 'disabled');

  const replacedRes = resolveScannedQrCodeValidation({ entryType: 'table', code: '1', records });
  assert.equal(replacedRes.valid, false);
  assert.equal(replacedRes.status, 'replaced');

  const invalidRes = resolveScannedQrCodeValidation({ entryType: 'table', code: '99', records });
  assert.equal(invalidRes.valid, false);
  assert.equal(invalidRes.status, 'invalid');

  assert.equal(isLocalOrExampleHost('http://localhost:4177'), true);
  assert.equal(isLocalOrExampleHost('http://192.168.1.4:4177'), true);
  assert.equal(isLocalOrExampleHost('https://example.com'), true);
  assert.equal(isLocalOrExampleHost('https://menu.fillingscafe.in'), false);
  assert.equal(normalizePublicBaseUrl('https://menu.fillingscafe.in/'), 'https://menu.fillingscafe.in');
});

test('Meta promo codes auto-attribute to Ads online, evaluate promo discount math, and rank walk-in promos in Growth analytics', () => {
  // 1. Meta campaign promo automatically records discovery source as Ads online (`src-meta-ad`)
  const metaInsight = buildGuestInsightSnapshot({
    qrEntryPoint: 'table',
    tableCode: '4',
    trackedCampaignCode: null,
    promoCode: 'meta50',
    promoRuleId: 'rule-meta50',
    promoRuleName: 'Meta Reel ₹50 OFF',
    promoChannel: 'meta',
    promoLinkedCampaignId: 'camp-meta-1',
    discoveryEnabled: true,
    firstVisitEnabled: true,
    discoveryState: 'unanswered',
    discoveryOptionId: null,
    discoveryLabelSnapshot: null,
    discoveryOtherText: null,
    firstVisitChoice: 'first_visit',
    knownOptions: DEFAULT_DISCOVERY_OPTIONS,
  });
  assert.equal(metaInsight.discovery.state, 'answered');
  assert.equal(metaInsight.discovery.optionId, 'src-meta-ad');
  assert.equal(metaInsight.promoChannel, 'meta');

  // 2. Non-Meta promo (Google / local) preserves compulsory discovery selection (e.g., Google Maps)
  const googleInsight = buildGuestInsightSnapshot({
    qrEntryPoint: 'table',
    tableCode: '2',
    trackedCampaignCode: null,
    promoCode: 'MAPS20',
    promoRuleId: 'rule-maps20',
    promoRuleName: 'Google Maps ₹20 OFF',
    promoChannel: 'google',
    discoveryEnabled: true,
    firstVisitEnabled: true,
    discoveryState: 'answered',
    discoveryOptionId: 'src-google-maps',
    discoveryLabelSnapshot: 'Google Maps',
    discoveryOtherText: null,
    firstVisitChoice: 'first_visit',
    knownOptions: DEFAULT_DISCOVERY_OPTIONS,
  });
  assert.equal(googleInsight.discovery.optionId, 'src-google-maps');

  // 3. Promo code discount evaluation is case-insensitive and computes capped percent/flat math accurately
  const rules: QrDiscountRule[] = [
    {
      id: 'rule-meta50',
      name: 'Meta Reel ₹50 OFF',
      triggerType: 'promo_code',
      triggerValue: 'META50',
      attributionChannel: 'meta',
      linkedCampaignId: 'camp-meta-1',
      discountType: 'flat',
      discountValue: 5000,
      minSpendPaise: 20000,
      maxSavingPaise: 5000,
      expiresDate: null,
      allowWithMenuDeals: true,
      maxRedemptionsPerCustomer: null,
      isActive: true,
      sortOrder: 1,
    },
    {
      id: 'rule-insta15',
      name: 'Insta Story 15% OFF',
      triggerType: 'promo_code',
      triggerValue: 'INSTA15',
      attributionChannel: 'meta',
      linkedCampaignId: 'camp-meta-1',
      discountType: 'percent',
      discountValue: 15,
      minSpendPaise: 15000,
      maxSavingPaise: 4000,
      expiresDate: null,
      allowWithMenuDeals: true,
      maxRedemptionsPerCustomer: null,
      isActive: true,
      sortOrder: 2,
    },
  ];
  const evalMeta = evaluateEligibleQrDiscounts({
    rules,
    insight: metaInsight,
    enteredPromoCode: '  meta50 ',
    itemSubtotalPaise: 32000,
    menuSavingsPaise: 0,
    todayIst: '2026-12-07',
  });
  assert.equal(evalMeta.length, 1);
  assert.equal(evalMeta[0].eligible, true);
  assert.equal(evalMeta[0].savingPaise, 5000);
  assert.equal(evalMeta[0].selfReported, false);

  const evalInsta = evaluateEligibleQrDiscounts({
    rules,
    insight: null,
    enteredPromoCode: 'insta15',
    itemSubtotalPaise: 40000, // 15% = 6000, capped at 4000
    menuSavingsPaise: 0,
    todayIst: '2026-12-07',
  });
  assert.equal(evalInsta[0].eligible, true);
  assert.equal(evalInsta[0].savingPaise, 4000);

  // 4. Growth analytics ranks promo codes by total walk-ins brought in (paid + unpaid), then first-visits, then net sales
  const makePromoBill = (
    id: string,
    promoCode: string,
    ruleName: string,
    channel: 'meta' | 'google',
    totalPaise: number,
    discPaise: number,
    firstVisit: 'first_visit' | 'returning',
  ): AnalyticsBillInput => ({
    id,
    billNumber: `FC-${id}`,
    businessDate: '2026-12-07',
    status: 'paid',
    subtotalPaise: totalPaise + discPaise,
    regularSubtotalPaise: totalPaise + discPaise,
    discountPaise: discPaise,
    loyaltyDiscountPaise: 0,
    packagingChargePaise: 0,
    totalPaise,
    refundAmountPaise: 0,
    refundReason: null,
    telemetryTracked: true,
    guestInsight: {
      qrEntryPoint: 'table',
      tableCode: '4',
      trackedCampaignCode: null,
      promoCode,
      promoRuleName: ruleName,
      promoChannel: channel,
      discovery: {
        state: 'answered',
        optionId: channel === 'meta' ? 'src-meta-ad' : 'src-google-maps',
        labelSnapshot: channel === 'meta' ? 'Ads online (Meta)' : 'Google Maps',
        otherText: null,
      },
      firstVisit: {
        status: firstVisit,
        responseState: 'answered',
        labelSnapshot: firstVisit === 'first_visit' ? 'Yes' : 'No',
      },
    },
    approvedCustomerDiscount: {
      ruleId: `r-${promoCode}`,
      ruleName,
      triggerType: 'promo_code',
      promoCode,
      attributionChannel: channel,
      discountType: 'flat',
      discountValue: discPaise,
      discountPaise: discPaise,
      approvedBy: 'owner',
      approvedReason: `Promo ${promoCode}`,
      approvedAt: '2026-12-07T10:00:00Z',
      selfReported: false,
    },
    items: [],
  });

  const analytics = computeQrAnalytics({
    range: { preset: 'today', fromDate: '2026-12-07', toDate: '2026-12-07' },
    bills: [
      makePromoBill('1', 'META50', 'Meta Reel ₹50 OFF', 'meta', 25000, 5000, 'first_visit'),
      makePromoBill('2', 'META50', 'Meta Reel ₹50 OFF', 'meta', 30000, 5000, 'first_visit'),
      makePromoBill('3', 'MAPS20', 'Google Maps ₹20 OFF', 'google', 20000, 2000, 'returning'),
    ],
    heldOrders: [],
    telemetry: [],
    discoveryOptions: DEFAULT_DISCOVERY_OPTIONS,
    qrCodes: [],
    trackingStartedAt: null,
  });

  assert.equal(analytics.promoCodes.length, 2);
  assert.equal(analytics.promoCodes[0].promoCode, 'META50');
  assert.equal(analytics.promoCodes[0].walkinOrders, 2);
  assert.equal(analytics.promoCodes[0].firstVisitWalkins, 2);
  assert.equal(analytics.promoCodes[0].netSalesPaise, 55000);
  assert.equal(analytics.promoCodes[0].discountGivenPaise, 10000);
  assert.equal(analytics.promoCodes[1].promoCode, 'MAPS20');
  assert.equal(analytics.promoCodes[1].walkinOrders, 1);

  const adsOnlineRow = analytics.dimensions.discoverySources.find((d) => d.key === 'src-meta-ad');
  assert.ok(adsOnlineRow);
  assert.equal(adsOnlineRow.label, 'Ads online (Instagram / Facebook)');
  assert.equal(adsOnlineRow.paidOrders, 2);
});
