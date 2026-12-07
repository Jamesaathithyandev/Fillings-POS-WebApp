import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDailyPickDraft,
  resolveDailyPickLive,
  resolveHighestPriorityFestival,
} from '../backend/modules/menu/dailyFestiveLogic';
import { buildPublicQrCatalog } from '../backend/modules/menu/qrCatalog';
import type {
  DailyPairingRule,
  FestiveEventView,
  MenuItemView,
  MenuPayload,
} from '../backend/modules/menu/types';
import {
  addOrMergeCartLine,
  findCartUpgradeOpportunity,
  recommendFromPreferences,
  verifyUpgradeBeforeAccept,
} from '../src/lib/qrCartLogic';
import type { DemoMenuItem } from '../src/lib/qrDemoMenu';

function makeStdItem(
  id: string,
  name: string,
  role: MenuItemView['pairRole'],
  price: number,
  opts: Partial<MenuItemView> = {},
): MenuItemView {
  return {
    id,
    categoryId: 'cat-1',
    categoryName: 'Menu',
    name,
    description: name,
    itemType: 'standard',
    walkInPricePaise: price,
    swiggyPricePaise: null,
    zomatoPricePaise: null,
    swiggyAlias: '',
    zomatoAlias: '',
    photoStorageId: null,
    photoUrl: '',
    dietary: 'veg',
    allergens: [],
    pairRole: role,
    showOnQr: true,
    isNew: false,
    isSpecial: false,
    isRecommended: false,
    isComboPaused: false,
    isComboPinned: false,
    sortOrder: 1,
    availabilityMode: 'in_stock',
    soldOutAt: null,
    soldOutUntil: null,
    isEffectivelyAvailable: true,
    unavailableReason: null,
    listedPartnerChannels: [],
    manualPartnerReminder: null,
    isArchived: false,
    archivedAt: null,
    sizes: [],
    addonIds: [],
    comboComponents: [],
    comboSlots: [],
    regularTotalPaise: null,
    ...opts,
  };
}

test('Guided recommendations respect budget and confirmed allergens and explain when nothing fits', () => {
  const items: DemoMenuItem[] = [
    { id: '1', kind: 'item', categoryId: 'c1', name: 'Paneer Melt', description: '', photo: '', dietary: 'veg', allergens: ['dairy'], pairRole: 'main', pricePaise: 22000, isAvailable: true, moodTags: ['meal'] },
    { id: '2', kind: 'item', categoryId: 'c1', name: 'Espresso Tonic', description: '', photo: '', dietary: 'veg', allergens: [], pairRole: 'drink', pricePaise: 15000, isAvailable: true, moodTags: ['light'] },
    { id: '3', kind: 'item', categoryId: 'c1', name: 'Secret Sold Out', description: '', photo: '', dietary: 'veg', allergens: [], pairRole: 'side', pricePaise: 11000, isAvailable: false, moodTags: ['light'] },
  ];

  // Budget under_180 excludes ₹220 item, and isAvailable excludes sold out item
  const ok = recommendFromPreferences(items, {
    appetite: 'quick_bite',
    dietary: 'veg',
    excludeAllergens: ['dairy'],
    budget: 'under_180',
  });
  assert.equal(ok.picks.length, 1);
  assert.equal(ok.picks[0].item.id, '2');

  // Strict combination returns helpful empty explanation + relax filters
  const empty = recommendFromPreferences(items, {
    appetite: 'full_meal',
    dietary: 'veg',
    excludeAllergens: ['dairy'],
    budget: 'under_180',
  });
  assert.equal(empty.picks.length, 0);
  assert.ok(empty.emptyExplanation);
  assert.ok(empty.relaxSuggestions.length >= 2);
});

test('Daily picks avoid recent repeats, keep manual edits untouched, and adjust or disable on sellout', () => {
  const sw1 = makeStdItem('sw1', 'Paneer Sandwich', 'main', 22000);
  const sw2 = makeStdItem('sw2', 'Cheese Toastie', 'main', 18000);
  const dr1 = makeStdItem('dr1', 'Cold Coffee', 'drink', 16000);
  const dr2 = makeStdItem('dr2', 'Berry Fizz', 'drink', 14000);

  const rule: DailyPairingRule = {
    id: 'r1',
    name: 'Sandwich + Drink',
    slotRoles: [
      { role: 'main', label: 'Sandwich', quantity: 1 },
      { role: 'drink', label: 'Drink', quantity: 1 },
    ],
    discountType: 'percent',
    discountValue: 10,
    autoPublish: false,
    excludedItemIds: [],
    isActive: true,
    sortOrder: 1,
  };

  // Avoids sw1 & dr1 if in recentItemIds!
  const draft = buildDailyPickDraft({
    rule,
    businessDate: '2026-12-07',
    items: [sw1, sw2, dr1, dr2],
    recentItemIds: new Set(['sw1', 'dr1']),
  });
  assert.ok(draft);
  assert.deepEqual(draft.components.map((c) => c.itemId), ['sw2', 'dr2']);
  assert.equal(draft.regularPricePaise, 32000);
  assert.equal(draft.sellingPricePaise, 28800); // 10% off 320 = 288
  assert.equal(draft.status, 'pending'); // starts manual approval unless autoPublish=true

  // If sw2 sells out & NOT manually edited -> adjusts automatically to available main (sw1)
  const mapAfterSellout = new Map([
    ['sw1', sw1],
    ['sw2', { ...sw2, isEffectivelyAvailable: false }],
    ['dr1', dr1],
    ['dr2', dr2],
  ]);
  const adjusted = resolveDailyPickLive(draft, mapAfterSellout, rule);
  assert.equal(adjusted.isAvailable, true);
  assert.equal(adjusted.components[0].itemId, 'sw1');

  // If manually edited -> never overwrites components; marks unavailable when sold out
  const manualAdjusted = resolveDailyPickLive({ ...draft, isManualEdited: true }, mapAfterSellout, rule);
  assert.equal(manualAdjusted.isAvailable, false);
  assert.equal(manualAdjusted.components[0].itemId, 'sw2');
});

test('Festive calendar picks highest-priority active IST event and restores regular menu after end', () => {
  const events: FestiveEventView[] = [
    {
      id: 'f-low',
      title: 'Winter Warmers',
      bannerHeadline: 'Cozy Winter',
      bannerSubtitle: '',
      mascotGreeting: 'Happy Winter!',
      offerTerms: 'Dec 1-10',
      photoUrl: '',
      startDate: '2026-12-01',
      endDate: '2026-12-10',
      startTimeIst: null,
      endTimeIst: null,
      priority: 5,
      featuredItemIds: ['sw1'],
      discountType: 'none',
      discountValue: 0,
      isPaused: false,
      isActiveNow: false,
    },
    {
      id: 'f-high',
      title: 'Sunday Roast Fest',
      bannerHeadline: 'Sunday Special Fest!',
      bannerSubtitle: 'Today only 10 AM - 6 PM',
      mascotGreeting: 'Happy Sunday Fest! Want our special deal?',
      offerTerms: 'Today until 6 PM IST',
      photoUrl: '',
      startDate: '2026-12-06',
      endDate: '2026-12-06',
      startTimeIst: '10:00:00',
      endTimeIst: '18:00:00',
      priority: 20,
      featuredItemIds: ['sw1'],
      discountType: 'flat',
      discountValue: 4000,
      isPaused: false,
      isActiveNow: false,
    },
  ];

  // During festival window (2026-12-06 14:00 IST = 08:30Z) -> high-priority fest active
  const activeMidday = resolveHighestPriorityFestival(events, new Date('2026-12-06T08:30:00Z'));
  assert.equal(activeMidday?.id, 'f-high');

  // After 6 PM IST (19:00 IST = 13:30Z) -> f-high ended, falls back to f-low, and after Dec 10 -> null!
  const afterSixPm = resolveHighestPriorityFestival(events, new Date('2026-12-06T13:30:00Z'));
  assert.equal(afterSixPm?.id, 'f-low');
  const afterAll = resolveHighestPriorityFestival(events, new Date('2026-12-11T08:00:00Z'));
  assert.equal(afterAll, null);

  // Verify buildPublicQrCatalog injects activeFestival greeting and offer
  const menu: MenuPayload = {
    databaseStatus: 'connected',
    migrationApplied: true,
    stage2Applied: true,
    stage3Applied: true,
    storageConfigured: true,
    categories: [{ id: 'cat-1', name: 'Menu', subtitle: '', sortOrder: 1, isPublished: true, isArchived: false }],
    addons: [],
    items: [makeStdItem('sw1', 'Paneer Sandwich', 'main', 22000)],
    offers: [],
    dailyRules: [],
    todayDailyPicks: [],
    tomorrowDailyPicks: [],
    festiveEvents: events,
  };
  const pub = buildPublicQrCatalog(menu, new Date('2026-12-06T08:30:00Z'));
  assert.equal(pub.activeFestival?.mascotGreeting, 'Happy Sunday Fest! Want our special deal?');
  assert.equal(pub.offers[0].isFestive, true);
  assert.equal(pub.offers[0].dealPricePaise, 18000);
});

test('Pairing upgrade suggestion rejects safely when item sells out after being suggested', () => {
  const sw: DemoMenuItem = { id: 'sw1', kind: 'item', categoryId: 'c1', name: 'Sandwich', description: '', photo: '', dietary: 'veg', pairRole: 'main', pricePaise: 22000, isAvailable: true, moodTags: ['meal'] };
  const coffee: DemoMenuItem = { id: 'dr1', kind: 'item', categoryId: 'c1', name: 'Cold Coffee', description: '', photo: '', dietary: 'veg', pairRole: 'drink', pricePaise: 16000, isAvailable: true, moodTags: ['light'] };

  const cart = addOrMergeCartLine([], sw, { sizeId: null, slotChoiceIds: {}, addonIds: [], prepNote: '' }, 1);
  const opp = findCartUpgradeOpportunity(cart, [sw, coffee], []);
  assert.ok(opp);
  assert.equal(opp.mode, 'pairing_add');
  assert.equal(opp.targetItem.id, 'dr1');

  // Now coffee sells out before guest taps accept -> verifyUpgradeBeforeAccept refuses safely!
  const check = verifyUpgradeBeforeAccept(opp, [sw, { ...coffee, isAvailable: false }]);
  assert.equal(check.ok, false);
  if (!check.ok) {
    assert.match(check.reason, /sold out/i);
  }
});
