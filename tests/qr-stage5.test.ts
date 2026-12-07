import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGuestInsightSnapshot } from '../backend/modules/qrCheckout/insights';
import type { PublicQrCatalog } from '../backend/modules/menu/types';
import {
  buildKotLineKey,
  computeKotDelta,
  evaluateEligibleQrDiscounts,
  reconcileApprovedCustomerDiscount,
  resolveGuestOrderLinesAgainstCatalog,
  type ApprovedCustomerDiscount,
  type KotLineSnapshot,
  type QrDiscountRule,
} from '../backend/modules/sales/qrIntegration';
import {
  buildUpdatedGuestCookieHeader,
  generateGuestOrderToken,
  GUEST_ORDERS_COOKIE_NAME,
  hashGuestToken,
  parseAuthorizedGuestOrders,
  verifyGuestTokenHash,
} from '../backend/modules/sales/guestSession';

if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
  process.env.SESSION_SECRET = 'test_stage5_session_secret_at_least_64_chars_0123456789abcdef0123';
}

const SAMPLE_RULES: QrDiscountRule[] = [
  {
    id: 'disc-first-visit',
    name: 'First Visit 10% OFF',
    triggerType: 'first_visit',
    triggerValue: 'yes',
    discountType: 'percent',
    discountValue: 10,
    minSpendPaise: 15000,
    maxSavingPaise: 10000,
    expiresDate: null,
    allowWithMenuDeals: true,
    maxRedemptionsPerCustomer: null,
    isActive: true,
    sortOrder: 1,
  },
  {
    id: 'disc-meta-ads',
    name: 'Instagram Ad ₹40 OFF',
    triggerType: 'discovery_source',
    triggerValue: 'src-meta-ad',
    discountType: 'flat',
    discountValue: 4000,
    minSpendPaise: 20000,
    maxSavingPaise: 4000,
    expiresDate: '2099-12-31',
    allowWithMenuDeals: false,
    maxRedemptionsPerCustomer: 1,
    isActive: true,
    sortOrder: 2,
  },
  {
    id: 'disc-campaign-summer',
    name: 'Verified QR Summer ₹60 OFF',
    triggerType: 'campaign',
    triggerValue: 'SUMMER60',
    discountType: 'flat',
    discountValue: 6000,
    minSpendPaise: 25000,
    maxSavingPaise: null,
    expiresDate: '2099-12-31',
    allowWithMenuDeals: true,
    maxRedemptionsPerCustomer: null,
    isActive: true,
    sortOrder: 3,
  },
];

test('evaluateEligibleQrDiscounts checks triggers, caps, menu-deal blocking, verified-identity cap & best saving', () => {
  const insight = buildGuestInsightSnapshot({
    qrEntryPoint: 'campaign',
    tableCode: '4',
    trackedCampaignCode: 'summer60',
    discoveryEnabled: true,
    firstVisitEnabled: true,
    discoveryState: 'answered',
    discoveryOptionId: 'src-meta-ad',
    discoveryLabelSnapshot: 'Instagram or Facebook ad',
    discoveryOtherText: null,
    firstVisitChoice: 'first_visit',
  });

  // Case 1: ₹300 order with NO menu deal savings -> all 3 match! Campaign ₹60 > Meta ₹40 > First Visit 10% (₹30)
  const res1 = evaluateEligibleQrDiscounts({
    rules: SAMPLE_RULES,
    insight,
    itemSubtotalPaise: 30000,
    menuSavingsPaise: 0,
    todayIst: '2026-12-06',
  });
  assert.equal(res1.length, 3);
  const firstVisitEval = res1.find((r) => r.rule.id === 'disc-first-visit')!;
  const metaEval = res1.find((r) => r.rule.id === 'disc-meta-ads')!;
  const campEval = res1.find((r) => r.rule.id === 'disc-campaign-summer')!;

  assert.equal(firstVisitEval.savingPaise, 3000);
  assert.equal(firstVisitEval.selfReported, true);
  assert.equal(metaEval.savingPaise, 4000);
  assert.equal(metaEval.selfReported, true);
  assert.ok(metaEval.identityVerificationNote);
  assert.equal(campEval.savingPaise, 6000);
  assert.equal(campEval.selfReported, false);
  assert.equal(campEval.isBestSaving, true);

  // Case 2: Menu combo deal savings present + verified customer reached limit -> Meta blocked for two reasons, percent cap enforced on ₹1500 -> ₹100
  const res2 = evaluateEligibleQrDiscounts({
    rules: [SAMPLE_RULES[0], SAMPLE_RULES[1]],
    insight,
    itemSubtotalPaise: 150000,
    menuSavingsPaise: 3500,
    todayIst: '2026-12-06',
    verifiedCustomerId: 'cust-1',
    verifiedCustomerRedemptionCounts: { 'disc-meta-ads': 1 },
  });
  assert.equal(res2[0].savingPaise, 10000); // 10% of 150000 = 15000 capped at 10000
  assert.equal(res2[0].isBestSaving, true);
  assert.equal(res2[1].eligible, false);
  assert.match(res2[1].reason ?? '', /combine/i);

  // Case 3: Verified customer already used 1/1 without combo deals -> blocked by redemption limit
  const res3 = evaluateEligibleQrDiscounts({
    rules: [SAMPLE_RULES[1]],
    insight,
    itemSubtotalPaise: 25000,
    menuSavingsPaise: 0,
    todayIst: '2026-12-06',
    verifiedCustomerId: 'cust-1',
    verifiedCustomerRedemptionCounts: { 'disc-meta-ads': 1 },
  });
  assert.equal(res3[0].eligible, false);
  assert.match(res3[0].reason ?? '', /limit/i);
});

test('reconcileApprovedCustomerDiscount recalculates on addition and removes ineligible deal with explanation', () => {
  const insight = buildGuestInsightSnapshot({
    qrEntryPoint: 'table',
    tableCode: '4',
    trackedCampaignCode: null,
    discoveryEnabled: true,
    firstVisitEnabled: true,
    discoveryState: 'answered',
    discoveryOptionId: 'src-meta-ad',
    discoveryLabelSnapshot: 'Instagram or Facebook ad',
    discoveryOtherText: null,
    firstVisitChoice: 'first_visit',
  });

  const approvedPercent: ApprovedCustomerDiscount = {
    ruleId: 'disc-first-visit',
    ruleName: 'First Visit 10% OFF',
    triggerType: 'first_visit',
    discountType: 'percent',
    discountValue: 10,
    discountPaise: 2000,
    approvedBy: 'Owner',
    approvedReason: 'Verified at table',
    approvedAt: '2026-12-06T10:00:00.000Z',
    selfReported: true,
  };

  // Guest adds Cold Coffee -> itemSubtotal grows from ₹200 to ₹350 -> 10% discount auto-updates to ₹35
  const grown = reconcileApprovedCustomerDiscount({
    currentApproved: approvedPercent,
    rules: SAMPLE_RULES,
    insight,
    itemSubtotalPaise: 35000,
    menuSavingsPaise: 0,
    todayIst: '2026-12-06',
  });
  assert.equal(grown.approved?.discountPaise, 3500);
  assert.equal(grown.notice, null);

  // If staff approved Meta ₹40 (allowWithMenuDeals=false) and guest adds a discounted combo -> automatically removed with explanation
  const approvedMeta: ApprovedCustomerDiscount = {
    ruleId: 'disc-meta-ads',
    ruleName: 'Instagram Ad ₹40 OFF',
    triggerType: 'discovery_source',
    discountType: 'flat',
    discountValue: 4000,
    discountPaise: 4000,
    approvedBy: 'Owner',
    approvedReason: 'Shown Instagram ad on phone',
    approvedAt: '2026-12-06T10:00:00.000Z',
    selfReported: true,
  };
  const conflict = reconcileApprovedCustomerDiscount({
    currentApproved: approvedMeta,
    rules: SAMPLE_RULES,
    insight,
    itemSubtotalPaise: 40000,
    menuSavingsPaise: 5000,
    todayIst: '2026-12-06',
  });
  assert.equal(conflict.approved, null);
  assert.match(conflict.notice ?? '', /removed/i);
});

test('computeKotDelta prints full first KOT, delta-only additions, cancellation deltas, and deliberate full reprint', () => {
  const comboKey = buildKotLineKey({
    itemId: 'combo-cafe-lunch',
    comboComponents: [
      { componentItemId: 'item-paneer', componentName: 'Paneer Sandwich', quantity: 1 },
      { componentItemId: 'item-iced-tea', componentName: 'Peach Iced Tea', quantity: 1 },
    ],
    prepNote: 'Less ice',
  });
  const coffeeKey = buildKotLineKey({ itemId: 'item-cold-coffee' });

  const comboLine: KotLineSnapshot = {
    lineKey: comboKey,
    itemName: 'Cafe Lunch Combo',
    sizeLabel: null,
    addons: [],
    comboComponents: [
      { componentItemId: 'item-paneer', componentName: 'Paneer Sandwich', quantity: 1 },
      { componentItemId: 'item-iced-tea', componentName: 'Peach Iced Tea', quantity: 1 },
    ],
    prepNote: 'Less ice',
    quantity: 1,
  };
  const coffeeLine: KotLineSnapshot = {
    lineKey: coffeeKey,
    itemName: 'Cold Coffee',
    sizeLabel: 'Regular',
    addons: [],
    comboComponents: [],
    prepNote: '',
    quantity: 1,
  };

  // 1. First print
  const first = computeKotDelta({
    currentLines: [comboLine],
    printedLines: [],
    kotPrintCount: 0,
  });
  assert.equal(first.mode, 'initial');
  assert.equal(first.addedOrIncreasedLines.length, 1);
  assert.equal(first.addedOrIncreasedLines[0].comboComponents.length, 2);

  // 2. Guest adds 1 Cold Coffee -> second KOT shows ONLY Cold Coffee
  const second = computeKotDelta({
    currentLines: [comboLine, coffeeLine],
    printedLines: [comboLine],
    kotPrintCount: 1,
  });
  assert.equal(second.mode, 'delta');
  assert.equal(second.addedOrIncreasedLines.length, 1);
  assert.equal(second.addedOrIncreasedLines[0].itemName, 'Cold Coffee');
  assert.equal(second.cancelledOrReducedLines.length, 0);

  // 3. No changes -> mode 'none'
  const none = computeKotDelta({
    currentLines: [comboLine, coffeeLine],
    printedLines: [comboLine, coffeeLine],
    kotPrintCount: 2,
  });
  assert.equal(none.mode, 'none');

  // 4. Counter cancels Cold Coffee -> delta flags cancelled item
  const reduced = computeKotDelta({
    currentLines: [comboLine],
    printedLines: [comboLine, coffeeLine],
    kotPrintCount: 2,
  });
  assert.equal(reduced.mode, 'delta');
  assert.equal(reduced.cancelledOrReducedLines.length, 1);
  assert.equal(reduced.cancelledOrReducedLines[0].itemName, 'Cold Coffee');
  assert.equal(reduced.cancelledOrReducedLines[0].deltaQty, 1);

  // 5. Deliberate full reprint overrides delta
  const reprint = computeKotDelta({
    currentLines: [comboLine],
    printedLines: [comboLine],
    kotPrintCount: 3,
    forceFullReprint: true,
  });
  assert.equal(reprint.mode, 'reprint');
  assert.equal(reprint.addedOrIncreasedLines.length, 1);
});

test('resolveGuestOrderLinesAgainstCatalog resolves custom combos, catches price drift & sold-out slots', () => {
  const catalog: PublicQrCatalog = {
    source: 'database',
    generatedAt: '2026-12-06T12:00:00+05:30',
    previewAsOfIst: null,
    activeFestival: null,
    checkoutQuestions: {
      introCopy: 'Test',
      discoveryEnabled: true,
      firstVisitEnabled: true,
      questionsOrder: ['discovery', 'first_visit'],
      discoveryPrompt: 'How did you hear?',
      firstVisitPrompt: 'First visit?',
      discoveryOptions: [],
      takeawayOptions: [],
      taxLabel: 'Inclusive of all taxes',
    },
    categories: [{ id: 'cat-1', name: 'Combos', subtitle: 'Value', sortOrder: 1 }],
    offers: [],
    items: [
      {
        id: 'combo-lunch',
        kind: 'combo',
        categoryId: 'cat-1',
        name: 'Cafe Lunch Combo',
        description: 'Sandwich + Beverage',
        photo: '/design/qr/cat-sandwiches.png',
        dietary: 'veg',
        allergens: ['dairy'],
        pairRole: 'main',
        badge: undefined,
        isNew: false,
        isSpecial: false,
        isRecommended: true,
        isPinned: false,
        pricePaise: 24900,
        regularPricePaise: 29800,
        isAvailable: true,
        unavailableReason: null,
        sizes: [],
        addons: [{ id: 'add-cheese', name: 'Extra Cheese', pricePaise: 3000 }],
        comboSlots: [
          {
            id: 'slot-sand',
            title: 'Pick a Sandwich',
            quantity: 1,
            choices: [
              {
                itemId: 'item-paneer',
                name: 'Paneer Sandwich',
                regularPricePaise: 17900,
                deltaPaise: 0,
                isDefault: true,
                isAvailable: true,
                dietary: 'veg',
              },
              {
                itemId: 'item-avo',
                name: 'Avocado Toast',
                regularPricePaise: 22900,
                deltaPaise: 3000,
                isDefault: false,
                isAvailable: false,
                dietary: 'veg',
              },
            ],
          },
          {
            id: 'slot-drink',
            title: 'Pick a Drink',
            quantity: 1,
            choices: [
              {
                itemId: 'item-coffee',
                name: 'Cold Coffee',
                regularPricePaise: 13900,
                deltaPaise: 2000,
                isDefault: true,
                isAvailable: true,
                dietary: 'veg',
              },
            ],
          },
        ],
      },
    ],
  };

  // Valid custom combo with upgrade delta + extra cheese: 24900 + 2000 + 3000 = 29900
  const okRes = resolveGuestOrderLinesAgainstCatalog({
    catalog,
    rawLines: [
      {
        itemId: 'combo-lunch',
        slotChoiceIds: { 'slot-sand': 'item-paneer', 'slot-drink': 'item-coffee' },
        addonIds: ['add-cheese'],
        quantity: 2,
        prepNote: 'Serve hot',
        expectedUnitPricePaise: 29900,
      },
    ],
  });
  assert.equal(okRes.staleReasons.length, 0);
  assert.equal(okRes.resolvedLines.length, 1);
  assert.equal(okRes.resolvedLines[0].expectedUnitPricePaise, 29900);
  assert.equal(okRes.resolvedLines[0].comboComponentsSnapshot?.length, 2);
  assert.equal(okRes.resolvedLines[0].addonsSnapshot?.[0].name, 'Extra Cheese');

  // Price drift rejected cleanly
  const driftRes = resolveGuestOrderLinesAgainstCatalog({
    catalog,
    rawLines: [
      {
        itemId: 'combo-lunch',
        slotChoiceIds: { 'slot-sand': 'item-paneer', 'slot-drink': 'item-coffee' },
        addonIds: ['add-cheese'],
        quantity: 1,
        expectedUnitPricePaise: 24900,
      },
    ],
  });
  assert.equal(driftRes.staleReasons.length, 1);
  assert.match(driftRes.staleReasons[0], /Price for Cafe Lunch Combo updated/i);

  // Sold-out slot choice rejected cleanly
  const soldOutRes = resolveGuestOrderLinesAgainstCatalog({
    catalog,
    rawLines: [
      {
        itemId: 'combo-lunch',
        slotChoiceIds: { 'slot-sand': 'item-avo', 'slot-drink': 'item-coffee' },
        quantity: 1,
      },
    ],
  });
  assert.equal(soldOutRes.staleReasons.length, 1);
  assert.match(soldOutRes.staleReasons[0], /sold out/i);
});

test('Guest httpOnly cookie isolates two guests at the same table and rejects tampered payloads', () => {
  const tokenA = generateGuestOrderToken();
  const tokenB = generateGuestOrderToken();
  const hashA = hashGuestToken(tokenA);

  assert.equal(verifyGuestTokenHash(tokenA, hashA), true);
  assert.equal(verifyGuestTokenHash(tokenB, hashA), false);

  const setCookie = buildUpdatedGuestCookieHeader([], { orderId: 'order-table4-a', token: tokenA });
  assert.match(setCookie, new RegExp(`^${GUEST_ORDERS_COOKIE_NAME}=`));
  assert.match(setCookie, /HttpOnly/);

  const rawCookiePair = setCookie.split(';')[0];
  const parsed = parseAuthorizedGuestOrders(rawCookiePair);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].orderId, 'order-table4-a');
  assert.equal(parsed[0].token, tokenA);

  // Tamper signature -> rejected completely
  const tampered = `${rawCookiePair.slice(0, -4)}AAAA`;
  assert.deepEqual(parseAuthorizedGuestOrders(tampered), []);
});
