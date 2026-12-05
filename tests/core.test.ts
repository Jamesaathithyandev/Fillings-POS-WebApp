import assert from 'node:assert/strict';
import test from 'node:test';
import { createSessionToken, verifySessionToken } from '../backend/auth/session';
import { requireOwner } from '../backend/auth/routes';
import { normalizeIndianMobile } from '../backend/modules/customers/service';
import { resolveDeliveryCellStatus } from '../backend/modules/delivery/service';
import { computeRecipeCostPaise } from '../backend/modules/inventory/service';
import {
  computePointsEarned,
  computeRedemptionDiscountPaise,
} from '../backend/modules/loyalty/service';
import { computeOperatingProfit } from '../backend/modules/reports/service';

test('Loyalty earn respects enabled flag, launch date, and min spend', () => {
  const base = {
    isEnabled: false,
    pointsPer100Rupees: 5,
    minEligibleSpendPaise: 10000,
    redeemPaisePerPoint: 100,
    minRedeemPoints: 10,
    launchDate: '2026-12-05',
  };
  assert.equal(computePointsEarned(50000, '2026-12-05', base), 0);
  assert.equal(computePointsEarned(50000, '2026-12-04', { ...base, isEnabled: true }), 0);
  assert.equal(computePointsEarned(9900, '2026-12-05', { ...base, isEnabled: true }), 0);
  assert.equal(computePointsEarned(25000, '2026-12-05', { ...base, isEnabled: true }), 12);
});

test('Loyalty redemption prevents overspending balance and caps at subtotal', () => {
  const settings = {
    isEnabled: true,
    pointsPer100Rupees: 5,
    minEligibleSpendPaise: 10000,
    redeemPaisePerPoint: 100,
    minRedeemPoints: 10,
    launchDate: '2026-12-05',
  };
  const over = computeRedemptionDiscountPaise(25, 50000, 20, settings);
  assert.equal(over.valid, false);
  const ok = computeRedemptionDiscountPaise(20, 1500, 20, settings);
  assert.equal(ok.valid, true);
  assert.equal(ok.discountPaise, 1500);
});

test('Operating profit avoids double-counting recipe COGS and ingredient purchases', () => {
  const withRecipe = computeOperatingProfit({
    month: '2026-12',
    walkInNetSalesPaise: 100000,
    reportedDeliverySalesPaise: 50000,
    recipeCogsPaise: 30000,
    ingredientPurchasesPaise: 45000,
    adSpendPaise: 10000,
    otherOperatingExpensesPaise: 20000,
    hasUncostedItems: false,
    hasDeliverySales: true,
  });
  assert.equal(withRecipe.cogsPaise, 30000);
  assert.equal(withRecipe.estimatedOperatingProfitPaise, 90000);

  const withoutRecipe = computeOperatingProfit({
    month: '2026-12',
    walkInNetSalesPaise: 100000,
    reportedDeliverySalesPaise: 0,
    recipeCogsPaise: 0,
    ingredientPurchasesPaise: 45000,
    adSpendPaise: 10000,
    otherOperatingExpensesPaise: 20000,
    hasUncostedItems: false,
    hasDeliverySales: false,
  });
  assert.equal(withoutRecipe.cogsPaise, 45000);
  assert.equal(withoutRecipe.estimatedOperatingProfitPaise, 25000);
});

test('Recipe cost per serving computes integer paise accurately', () => {
  const cost = computeRecipeCostPaise([
    { quantityPerServing: 18, costPerStockUnitPaise: 120 },
    { quantityPerServing: 150, costPerStockUnitPaise: 7 },
  ]);
  assert.equal(cost, 3210);
});

test('Phone normalization collapses +91, 0, and spaces to canonical 10 digits', () => {
  assert.equal(normalizeIndianMobile('+91 98765-43210').normalized, '9876543210');
  assert.equal(normalizeIndianMobile('09876543210').normalized, '9876543210');
  assert.throws(() => normalizeIndianMobile('12345'));
});

test('Delivery cell status handles start date, before_start, confirmed_zero, and inactive', () => {
  const zomato = { isActive: true, startDate: '2026-12-05' };
  const swiggy = { isActive: false, startDate: '2026-12-05' };
  assert.equal(resolveDeliveryCellStatus('2026-12-05', '2026-12-05', zomato, null), 'missing');
  assert.equal(resolveDeliveryCellStatus('2026-12-04', '2026-12-05', zomato, null), 'before_start');
  assert.equal(resolveDeliveryCellStatus('2026-12-05', '2026-12-05', zomato, 'confirmed_zero'), 'confirmed_zero');
  assert.equal(resolveDeliveryCellStatus('2026-12-05', '2026-12-05', swiggy, null), 'inactive');
});

test('Owner session token verification and requireOwner guard reject unauthorized requests', async () => {
  process.env.SESSION_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const token = await createSessionToken('owner@fillingscafe.local');
  const verified = await verifySessionToken(token);
  assert.equal(verified?.email, 'owner@fillingscafe.local');
  assert.equal(await verifySessionToken(`${token}tampered`), null);

  let status = 200;
  let body: unknown = null;
  let nextCalled = false;
  await requireOwner(
    { headers: {} } as never,
    {
      status(code: number) {
        status = code;
        return this;
      },
      json(payload: unknown) {
        body = payload;
        return this;
      },
    } as never,
    () => {
      nextCalled = true;
    },
  );
  assert.equal(status, 401);
  assert.equal(nextCalled, false);
  assert.deepEqual(body, { error: 'Owner authentication required.' });
});
