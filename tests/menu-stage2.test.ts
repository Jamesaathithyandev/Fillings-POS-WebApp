import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPublicQrCatalog,
  evaluateOfferAgainstMenu,
  isOfferScheduledActiveNow,
} from '../backend/modules/menu/qrCatalog';
import type { MenuPayload } from '../backend/modules/menu/types';
import {
  addOrMergeCartLine,
  applyCartDriftConfirmation,
  detectCartDrift,
} from '../src/lib/qrCartLogic';
import type { DemoMenuItem } from '../src/lib/qrDemoMenu';

function makeFixtureMenu(): MenuPayload {
  return {
    databaseStatus: 'connected',
    migrationApplied: true,
    stage2Applied: true,
    storageConfigured: true,
    categories: [
      { id: 'cat-1', name: 'Sandwiches', subtitle: '', sortOrder: 1, isPublished: true, isArchived: false },
      { id: 'cat-hidden', name: 'Staff Secret', subtitle: '', sortOrder: 2, isPublished: false, isArchived: false },
    ],
    addons: [
      { id: 'addon-1', name: 'Extra Cheese', pricePaise: 3500, isAvailable: true, isArchived: false },
    ],
    items: [
      {
        id: 'item-sw',
        categoryId: 'cat-1',
        categoryName: 'Sandwiches',
        name: 'Paneer Sandwich',
        description: 'Spiced paneer',
        itemType: 'standard',
        walkInPricePaise: 22000,
        swiggyPricePaise: 26000,
        zomatoPricePaise: 27000,
        swiggyAlias: 'SW-PAN',
        zomatoAlias: 'ZM-PAN',
        photoStorageId: null,
        photoUrl: '/design/paneer-tikka-sandwich.webp',
        dietary: 'veg',
        allergens: [],
        pairRole: 'main',
        showOnQr: true,
        isNew: true,
        isSpecial: false,
        isRecommended: true,
        isComboPaused: false,
        isComboPinned: false,
        sortOrder: 1,
        availabilityMode: 'in_stock',
        soldOutAt: null,
        soldOutUntil: null,
        isEffectivelyAvailable: true,
        unavailableReason: null,
        listedPartnerChannels: ['Swiggy', 'Zomato'],
        manualPartnerReminder: null,
        isArchived: false,
        archivedAt: null,
        sizes: [],
        addonIds: ['addon-1'],
        comboComponents: [],
        comboSlots: [],
        regularTotalPaise: null,
      },
      {
        id: 'item-toast',
        categoryId: 'cat-1',
        categoryName: 'Sandwiches',
        name: 'Cheese Toastie',
        description: 'Herb butter',
        itemType: 'standard',
        walkInPricePaise: 18000,
        swiggyPricePaise: null,
        zomatoPricePaise: null,
        swiggyAlias: '',
        zomatoAlias: '',
        photoStorageId: null,
        photoUrl: '',
        dietary: 'veg',
        allergens: [],
        pairRole: 'main',
        showOnQr: false, // Counter-only item!
        isNew: false,
        isSpecial: false,
        isRecommended: false,
        isComboPaused: false,
        isComboPinned: false,
        sortOrder: 2,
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
      },
      {
        id: 'combo-1',
        categoryId: 'cat-1',
        categoryName: 'Sandwiches',
        name: 'Duo Combo',
        description: 'Pick one sandwich',
        itemType: 'combo',
        walkInPricePaise: 17000,
        swiggyPricePaise: null,
        zomatoPricePaise: null,
        swiggyAlias: '',
        zomatoAlias: '',
        photoStorageId: null,
        photoUrl: '',
        dietary: 'veg',
        allergens: [],
        pairRole: 'main',
        showOnQr: true,
        isNew: false,
        isSpecial: true,
        isRecommended: false,
        isComboPaused: false,
        isComboPinned: true,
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
        comboSlots: [
          {
            id: 'slot-1',
            comboItemId: 'combo-1',
            title: 'Pick Sandwich',
            quantity: 1,
            sortOrder: 1,
            choices: [
              {
                id: 'c1',
                slotId: 'slot-1',
                itemId: 'item-sw',
                itemName: 'Paneer Sandwich',
                dietary: 'veg',
                regularPricePaise: 22000,
                extraPaise: 0,
                isDefault: true,
                sortOrder: 1,
                isAvailable: true,
              },
              {
                id: 'c2',
                slotId: 'slot-1',
                itemId: 'item-toast',
                itemName: 'Cheese Toastie',
                dietary: 'veg',
                regularPricePaise: 18000,
                extraPaise: 0,
                isDefault: false,
                sortOrder: 2,
                isAvailable: true,
              },
            ],
          },
        ],
        regularTotalPaise: 22000,
      },
    ],
    offers: [
      {
        id: 'off-1',
        headline: 'Afternoon Special',
        description: 'Save 20% in IST window',
        photoStorageId: null,
        photoUrl: '',
        discountType: 'percent',
        discountValue: 20,
        termsText: 'Valid 12-5 PM',
        targetItemIds: ['item-sw'],
        startDate: '2026-12-06',
        endDate: '2026-12-06',
        startTimeIst: '12:00:00',
        endTimeIst: '17:00:00',
        sortOrder: 1,
        isPinned: true,
        isPaused: false,
        isArchived: false,
        isScheduledActiveNow: true,
        effectiveDealAvailable: true,
        regularPricePaise: 22000,
        dealPricePaise: 17600,
        savingsPaise: 4400,
        primaryTargetItemId: 'item-sw',
      },
    ],
    dailyRules: [],
    todayDailyPicks: [],
    tomorrowDailyPicks: [],
    festiveEvents: [],
  };
}

test('Public QR catalog strips partner prices, counter-only items, and hidden categories', () => {
  const menu = makeFixtureMenu();
  const ist1430 = new Date('2026-12-06T09:00:00Z'); // 14:30 IST
  const pub = buildPublicQrCatalog(menu, ist1430);

  assert.equal(pub.categories.length, 1);
  assert.equal(pub.categories[0].id, 'cat-1');
  assert.ok(!pub.items.some((i) => i.id === 'item-toast')); // showOnQr = false omitted
  const sw = pub.items.find((i) => i.id === 'item-sw') as unknown as Record<string, unknown>;
  assert.equal(sw.swiggyPricePaise, undefined);
  assert.equal(sw.swiggyAlias, undefined);
  assert.equal(pub.offers.length, 1);
  assert.equal(pub.offers[0].dealPricePaise, 17600);
  assert.equal(pub.offers[0].savingsPaise, 4400);
});

test('Selling out one choice in a combo keeps combo available and disables only that choice; all sold out disables combo and offer', () => {
  const menu = makeFixtureMenu();
  // Sell out item-sw, while item-toast in the same slot is still in stock
  menu.items[0].isEffectivelyAvailable = false;
  menu.items[2].comboSlots[0].choices[0].isAvailable = false;

  const ist1430 = new Date('2026-12-06T09:00:00Z');
  const pub1 = buildPublicQrCatalog(menu, ist1430);
  const combo1 = pub1.items.find((i) => i.id === 'combo-1');
  assert.equal(combo1?.isAvailable, true); // item-toast still available!
  assert.equal(combo1?.comboSlots?.[0].choices[0].isAvailable, false);
  assert.equal(combo1?.comboSlots?.[0].choices[1].isAvailable, true);
  // Offer linked only to item-sw becomes disabled
  assert.equal(pub1.offers[0].isAvailable, false);

  // Now sell out item-toast too -> entire combo becomes unavailable
  menu.items[2].comboSlots[0].choices[1].isAvailable = false;
  const pub2 = buildPublicQrCatalog(menu, ist1430);
  assert.equal(pub2.items.find((i) => i.id === 'combo-1')?.isAvailable, false);
});

test('IST offer scheduling honors date and Asia/Kolkata clock boundaries', () => {
  const offer = makeFixtureMenu().offers[0];
  assert.equal(isOfferScheduledActiveNow(offer, new Date('2026-12-06T09:00:00Z')), true); // 14:30 IST
  assert.equal(isOfferScheduledActiveNow(offer, new Date('2026-12-06T12:30:00Z')), false); // 18:00 IST (after 17:00)
  assert.equal(
    evaluateOfferAgainstMenu(offer, new Map(), new Date('2026-12-06T09:00:00Z')).dealPricePaise,
    null,
  );
});

test('Cart drift detects changed price & sold-out status and updates/removes on confirmation', () => {
  const baseSw: DemoMenuItem = {
    id: 'item-sw',
    kind: 'item',
    categoryId: 'cat-1',
    name: 'Paneer Sandwich',
    description: '',
    photo: '',
    dietary: 'veg',
    pricePaise: 22000,
    isAvailable: true,
    moodTags: ['meal'],
  };
  const lines = addOrMergeCartLine(
    [],
    baseSw,
    { sizeId: null, slotChoiceIds: {}, addonIds: [], prepNote: '' },
    2,
  );

  // Price rises to ₹240
  const updatedMenu: DemoMenuItem[] = [{ ...baseSw, pricePaise: 24000 }];
  const issues = detectCartDrift(lines, updatedMenu);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].kind, 'price_changed');
  assert.equal(issues[0].oldUnitPricePaise, 22000);
  assert.equal(issues[0].newUnitPricePaise, 24000);

  const confirmed = applyCartDriftConfirmation(lines, updatedMenu);
  assert.equal(confirmed[0].unitPricePaise, 24000);

  // Sold out removes line on confirmation
  const soldOutMenu: DemoMenuItem[] = [{ ...baseSw, isAvailable: false }];
  assert.equal(detectCartDrift(confirmed, soldOutMenu)[0].kind, 'unavailable');
  assert.equal(applyCartDriftConfirmation(confirmed, soldOutMenu).length, 0);
});
