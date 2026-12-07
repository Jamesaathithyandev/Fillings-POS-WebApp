import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addOrMergeCartLine,
  applyCartUpgrade,
  computeItemPricing,
  findCartUpgradeOpportunity,
  recommendFromPreferences,
  undoCartUpgrade,
  type CartSelection,
} from '../src/lib/qrCartLogic';
import { DEMO_MENU_ITEMS } from '../src/lib/qrDemoMenu';
import { encodeQrMatrix } from '../src/lib/qrSvg';

test('Customisable combo recalculates regular total, promo price, and exact savings dynamically', () => {
  const combo = DEMO_MENU_ITEMS.find((i) => i.id === 'combo-coffee-sandwich');
  assert.ok(combo);

  // Default: Paneer Tikka Sandwich (220) + Iced Vietnamese Coffee (160) = 380 separate, 299 combo -> Save 81
  const defPricing = computeItemPricing(combo, {
    sizeId: null,
    slotChoiceIds: { 'slot-main': 'item-paneer-sandwich', 'slot-drink': 'item-vietnamese-coffee' },
    addonIds: [],
    prepNote: '',
  });
  assert.equal(defPricing.regularUnitPricePaise, 38_000);
  assert.equal(defPricing.unitPricePaise, 29_900);
  assert.equal(defPricing.savingsPerUnitPaise, 8_100);

  // Upgraded choices: Margherita Pizza (260, +30) + Strawberry Shake (180, +15) = 440 separate, 344 combo -> Save 96
  const upPricing = computeItemPricing(combo, {
    sizeId: null,
    slotChoiceIds: { 'slot-main': 'item-margherita-pizza', 'slot-drink': 'item-strawberry-shake' },
    addonIds: ['extra-cheese'], // +35 to both
    prepNote: 'Crispy crust',
  });
  assert.equal(upPricing.regularUnitPricePaise, 47_500);
  assert.equal(upPricing.unitPricePaise, 37_900);
  assert.equal(upPricing.savingsPerUnitPaise, 9_600);
});

test('Upgrading an item already in cart replaces it into a combo without duplicating it, and supports Undo', () => {
  const sandwich = DEMO_MENU_ITEMS.find((i) => i.id === 'item-paneer-sandwich');
  assert.ok(sandwich);

  const selection: CartSelection = {
    sizeId: 'regular',
    slotChoiceIds: {},
    addonIds: ['extra-cheese'],
    prepNote: 'Less spicy',
  };

  const initialCart = addOrMergeCartLine([], sandwich, selection, 1);
  assert.equal(initialCart.length, 1);

    const opp = findCartUpgradeOpportunity(initialCart, DEMO_MENU_ITEMS, []);
  assert.ok(opp);
  assert.equal(opp.targetItem.id, 'combo-coffee-sandwich');
  assert.equal(opp.extraCostPaise, 7_900); // Combo 299 + 35 addon - Sandwich (220 + 35) = 79

  const { lines: upgradedCart, upgradedLineKey } = applyCartUpgrade(initialCart, opp);
  assert.equal(upgradedCart.length, 1);
  assert.equal(upgradedCart[0].kind, 'combo');
  assert.equal(upgradedCart[0].itemId, 'combo-coffee-sandwich');
  assert.deepEqual(upgradedCart[0].selection.addonIds, ['extra-cheese']);
  assert.equal(upgradedCart[0].selection.prepNote, 'Less spicy');

  // Undo brings back exact original sandwich line without duplication
  const undone = undoCartUpgrade(upgradedCart, upgradedLineKey);
  assert.equal(undone.length, 1);
  assert.equal(undone[0].itemId, 'item-paneer-sandwich');
  assert.equal(undone[0].quantity, 1);
});

test('Guided Help me choose returns up to 3 available items respecting veg filter and budget', () => {
  const res = recommendFromPreferences(DEMO_MENU_ITEMS, {
    appetite: 'skip',
    dietary: 'veg',
    excludeAllergens: [],
    budget: 'under_180',
  });
  assert.ok(res.picks.length >= 2 && res.picks.length <= 3);
  for (const p of res.picks) {
    assert.equal(p.item.dietary, 'veg');
    assert.ok(p.item.pricePaise <= 18_000);
  }
});

test('QR generator produces valid Version 2/3 square matrix with finder patterns for LAN URL', () => {
  const grid = encodeQrMatrix('http://192.168.1.4:4177/order/t/4');
  assert.equal(grid.length, 29); // Version 3 (31 UTF-8 bytes fits Version 3 M max 42 bytes)
  assert.equal(grid[0].length, 29);
  // Check top-left 7x7 finder corners
  assert.equal(grid[0][0], true);
  assert.equal(grid[0][6], true);
  assert.equal(grid[6][0], true);
  assert.equal(grid[3][3], true);
  assert.equal(grid[1][1], false);
});
