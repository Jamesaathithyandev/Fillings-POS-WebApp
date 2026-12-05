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
import { computeOrderTotals, createPaidBill, SalesError } from '../backend/modules/sales/service';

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

test('computeOrderTotals applies discount to item subtotal before takeaway packaging', () => {
  const flat = computeOrderTotals({
    itemSubtotalPaise: 25000,
    orderType: 'takeaway',
    packagingChargePaise: 2000,
    discountType: 'flat',
    discountInput: 30,
  });
  assert.deepEqual(flat, {
    subtotalPaise: 25000,
    discountPaise: 3000,
    packagingChargePaise: 2000,
    beforeLoyaltyTotalPaise: 24000,
  });

  const pct = computeOrderTotals({
    itemSubtotalPaise: 10000,
    orderType: 'dine_in',
    packagingChargePaise: 2000,
    discountType: 'percent',
    discountInput: 20,
  });
  assert.deepEqual(pct, {
    subtotalPaise: 10000,
    discountPaise: 2000,
    packagingChargePaise: 0,
    beforeLoyaltyTotalPaise: 8000,
  });

  assert.throws(
    () =>
      computeOrderTotals({
        itemSubtotalPaise: 10000,
        orderType: 'dine_in',
        packagingChargePaise: 0,
        discountType: 'percent',
        discountInput: 150,
      }),
    (err: unknown) => err instanceof SalesError && err.statusCode === 400,
  );
});

test('createPaidBill handles idempotent retry, 409 hash conflict, and concurrent new-phone race', async () => {
  const customersByPhone = new Map<string, { id: string; name: string; phone_display: string; phone_normalized: string }>();
  const customersById = new Map<string, { id: string; name: string; phone_display: string; phone_normalized: string }>();
  const billsById = new Map<string, Record<string, unknown>>();
  const billsByKey = new Map<string, { id: string; request_hash: string }>();
  const billItemsByBillId = new Map<string, Array<Record<string, unknown>>>();

  let customerInsertCalls = 0;

  const mockPool = {
    async connect() { return this; },
    release() {},
    async query(sql: string, params: unknown[] = []) {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q === 'BEGIN' || q === 'COMMIT' || q === 'ROLLBACK') {
        return { rows: [], rowCount: 0 };
      }
      if (q.includes('information_schema.tables')) {
        const table = String(params[0] ?? '');
        const exists = table !== 'loyalty_ledger' && table !== 'sales_held_orders' ? true : table === 'sales_held_orders';
        return { rows: [{ exists }], rowCount: 1 };
      }
      if (q.startsWith('SELECT id, request_hash FROM sales_bills WHERE idempotency_key = $1')) {
        const hit = billsByKey.get(String(params[0]));
        return { rows: hit ? [hit] : [], rowCount: hit ? 1 : 0 };
      }
      if (q.includes('FROM menu_categories')) {
        return {
          rows: [{ id: 'cat-1', name: 'Cold Coffee', sort_order: 1, is_archived: false }],
          rowCount: 1,
        };
      }
      if (q.includes('FROM menu_items')) {
        return {
          rows: [
            {
              id: 'item-1',
              category_id: 'cat-1',
              name: 'Classic Cold Coffee',
              description: '',
              item_type: 'standard',
              walk_in_price_paise: '15000',
              is_available: true,
              is_archived: false,
              sort_order: 1,
            },
          ],
          rowCount: 1,
        };
      }
      if (q.includes('FROM menu_item_sizes') || q.includes('FROM menu_addons') || q.includes('FROM menu_item_combos')) {
        return { rows: [], rowCount: 0 };
      }
      if (q.startsWith('INSERT INTO customers')) {
        customerInsertCalls += 1;
        const [id, name, phone_display, phone_normalized] = params as [string, string, string, string];
        if (customersByPhone.has(phone_normalized)) {
          // Simulate ON CONFLICT (phone_normalized) DO NOTHING returning 0 rows
          return { rows: [], rowCount: 0 };
        }
        const row = { id, name, phone_display, phone_normalized };
        customersByPhone.set(phone_normalized, row);
        customersById.set(id, row);
        return { rows: [{ id }], rowCount: 1 };
      }
      if (q.startsWith('SELECT id, name, phone_display, phone_normalized FROM customers WHERE phone_normalized = $1')) {
        const hit = customersByPhone.get(String(params[0]));
        return { rows: hit ? [hit] : [], rowCount: hit ? 1 : 0 };
      }
      if (q.startsWith('SELECT id FROM customers WHERE id = $1')) {
        const hit = customersById.get(String(params[0]));
        return { rows: hit ? [{ id: hit.id }] : [], rowCount: hit ? 1 : 0 };
      }
      if (q.includes('MAX(CAST(RIGHT(bill_number, 4) AS INTEGER))')) {
        return { rows: [{ max_seq: billsById.size }], rowCount: 1 };
      }
      if (q.startsWith('INSERT INTO sales_bills')) {
        const [
          id,
          bill_number,
          idempotency_key,
          request_hash,
          business_date,
          customer_id,
          order_type,
          subtotal_paise,
          discount_type,
          discount_input,
          discount_paise,
          packaging_charge_paise,
          payment_tender,
          cash_received_paise,
          change_paise,
          _loyalty_points_redeemed,
          _loyalty_discount_paise,
          total_paise,
        ] = params;
        const row = {
          id,
          bill_number,
          idempotency_key,
          request_hash,
          business_date,
          channel: 'walk_in',
          customer_id,
          order_type,
          subtotal_paise: String(subtotal_paise),
          discount_type,
          discount_input: String(discount_input),
          discount_paise: String(discount_paise),
          packaging_charge_paise: String(packaging_charge_paise),
          payment_tender,
          cash_received_paise: cash_received_paise === null ? null : String(cash_received_paise),
          change_paise: change_paise === null ? null : String(change_paise),
          total_paise: String(total_paise),
          status: 'paid',
          paid_at: '2026-12-05T10:00:00.000Z',
        };
        billsById.set(String(id), row);
        billsByKey.set(String(idempotency_key), { id: String(id), request_hash: String(request_hash) });
        return { rows: [], rowCount: 1 };
      }
      if (q.startsWith('INSERT INTO sales_bill_items')) {
        const [
          id,
          sales_bill_id,
          menu_item_id,
          size_id,
          item_name,
          size_label,
          addon_snapshot,
          combo_snapshot,
          prep_note,
          quantity,
          unit_price_paise,
          line_total_paise,
        ] = params;
        const list = billItemsByBillId.get(String(sales_bill_id)) ?? [];
        list.push({
          id,
          sales_bill_id,
          menu_item_id,
          size_id,
          item_name,
          size_label,
          addon_snapshot: JSON.parse(String(addon_snapshot)),
          combo_snapshot: JSON.parse(String(combo_snapshot)),
          prep_note,
          quantity,
          unit_price_paise: String(unit_price_paise),
          line_total_paise: String(line_total_paise),
        });
        billItemsByBillId.set(String(sales_bill_id), list);
        return { rows: [], rowCount: 1 };
      }
      if (q.includes('FROM sales_bills b') && q.includes('WHERE b.id = $1')) {
        const b = billsById.get(String(params[0]));
        if (!b) return { rows: [], rowCount: 0 };
        const cust = b.customer_id ? customersById.get(String(b.customer_id)) : undefined;
        return {
          rows: [
            {
              ...b,
              customer_name: cust?.name ?? null,
              customer_phone: cust?.phone_display ?? null,
            },
          ],
          rowCount: 1,
        };
      }
      if (q.includes('FROM sales_bill_items WHERE sales_bill_id = $1')) {
        const rows = billItemsByBillId.get(String(params[0])) ?? [];
        return { rows, rowCount: rows.length };
      }
      if (q.includes('FROM sales_refunds WHERE sales_bill_id = $1')) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const basePayload = {
    businessDate: '2026-12-05',
    orderType: 'takeaway' as const,
    packagingChargePaise: 1500,
    discountType: 'flat' as const,
    discountInput: 10,
    paymentTender: 'upi' as const,
    upiConfirmed: true,
    items: [{ itemId: 'item-1', sizeId: null, addonIds: [], quantity: 1 }],
  };

  const first = await createPaidBill(mockPool as never, {
    ...basePayload,
    idempotencyKey: 'idem-1',
    customerDraft: { name: 'Asha', phone: '9876543210' },
  });
  assert.equal(first.idempotentReplay, false);
  assert.equal(first.bill.totalPaise, 15500);

  const replay = await createPaidBill(mockPool as never, {
    ...basePayload,
    idempotencyKey: 'idem-1',
    customerDraft: { name: 'Asha', phone: '9876543210' },
  });
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.bill.id, first.bill.id);

  await assert.rejects(
    () =>
      createPaidBill(mockPool as never, {
        ...basePayload,
        idempotencyKey: 'idem-1',
        items: [{ itemId: 'item-1', sizeId: null, addonIds: [], quantity: 2 }],
      }),
    (err: unknown) => err instanceof SalesError && err.statusCode === 409 && err.code === 'IDEMPOTENCY_CONFLICT',
  );

  // Second checkout with same new phone in +91 format hits ON CONFLICT DO NOTHING and links existing customer
  const second = await createPaidBill(mockPool as never, {
    ...basePayload,
    idempotencyKey: 'idem-2',
    customerDraft: { name: 'Asha', phone: '+91 98765 43210' },
  });
  assert.equal(customerInsertCalls, 2);
  assert.equal(customersById.size, 1);
  assert.equal(second.bill.customerId, first.bill.customerId);
});
