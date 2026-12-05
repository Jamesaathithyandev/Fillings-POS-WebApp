import { createHash, randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { checkDatabaseHealth, tableExists } from '../../database';
import {
  computePointsEarned,
  computeRedemptionDiscountPaise,
  getLoyaltySettings,
} from '../loyalty/service';
import { getMenuData } from '../menu/service';
import type {
  BillStatus,
  CheckoutInput,
  PaymentTender,
  SalesAddonSnapshot,
  SalesBillItemView,
  SalesBillView,
  SalesComboSnapshot,
  SalesRefundView,
  SalesWorkspacePayload,
  WalkInDayStatus,
} from './types';

export class SalesError extends Error {
  statusCode: number;
  code?: string;
  changes?: string[];

  constructor(message: string, statusCode = 400, code?: string, changes?: string[]) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.changes = changes;
  }
}

export function getTodayIstDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function computeRequestHash(input: CheckoutInput, businessDate: string): string {
  const canonical = {
    businessDate,
    customerId: input.customerId ?? null,
    loyaltyPointsToRedeem: input.loyaltyPointsToRedeem ?? 0,
    paymentTender: input.paymentTender,
    cashReceivedPaise: input.cashReceivedPaise ?? null,
    items: input.items.map((line) => ({
      itemId: line.itemId,
      sizeId: line.sizeId ?? null,
      addonIds: [...(line.addonIds ?? [])].sort(),
      quantity: line.quantity,
    })),
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

async function loadBillById(pool: Pool, billId: string): Promise<SalesBillView | null> {
  const hasLoyalty = await tableExists(pool, 'loyalty_ledger');
  const billRes = await pool.query<{
    id: string;
    bill_number: string;
    business_date: string;
    channel: 'walk_in';
    customer_id: string | null;
    payment_tender: PaymentTender;
    cash_received_paise: string | null;
    change_paise: string | null;
    loyalty_points_redeemed?: number;
    loyalty_discount_paise?: string;
    total_paise: string;
    status: BillStatus;
    paid_at: string;
  }>(
    hasLoyalty
      ? `SELECT id, bill_number, to_char(business_date, 'YYYY-MM-DD') AS business_date,
                channel, customer_id, payment_tender, cash_received_paise, change_paise,
                loyalty_points_redeemed, loyalty_discount_paise, total_paise, status, paid_at
         FROM sales_bills WHERE id = $1`
      : `SELECT id, bill_number, to_char(business_date, 'YYYY-MM-DD') AS business_date,
                channel, customer_id, payment_tender, cash_received_paise, change_paise,
                total_paise, status, paid_at
         FROM sales_bills WHERE id = $1`,
    [billId],
  );
  const b = billRes.rows[0];
  if (!b) return null;

  const [itemsRes, refundRes] = await Promise.all([
    pool.query<{
      id: string;
      menu_item_id: string;
      size_id: string | null;
      item_name: string;
      size_label: string | null;
      addon_snapshot: SalesAddonSnapshot[];
      combo_snapshot: SalesComboSnapshot[];
      quantity: number;
      unit_price_paise: string;
      line_total_paise: string;
    }>(
      `SELECT id, menu_item_id, size_id, item_name, size_label, addon_snapshot,
              combo_snapshot, quantity, unit_price_paise, line_total_paise
       FROM sales_bill_items WHERE bill_id = $1 ORDER BY id ASC`,
      [billId],
    ),
    pool.query<{
      id: string;
      bill_id: string;
      refund_amount_paise: string;
      refund_tender: PaymentTender;
      reason: string;
      upi_confirmed: boolean;
      refunded_at: string;
    }>(
      `SELECT id, bill_id, refund_amount_paise, refund_tender, reason, upi_confirmed, refunded_at
       FROM sales_refunds WHERE bill_id = $1`,
      [billId],
    ),
  ]);

  const refundRow = refundRes.rows[0];
  const refund: SalesRefundView | null = refundRow
    ? {
        id: refundRow.id,
        billId: refundRow.bill_id,
        refundAmountPaise: Number(refundRow.refund_amount_paise),
        refundTender: refundRow.refund_tender,
        reason: refundRow.reason,
        upiConfirmed: refundRow.upi_confirmed,
        refundedAt: refundRow.refunded_at,
      }
    : null;

  const items: SalesBillItemView[] = itemsRes.rows.map((row) => ({
    id: row.id,
    menuItemId: row.menu_item_id,
    sizeId: row.size_id,
    itemName: row.item_name,
    sizeLabel: row.size_label,
    addons: Array.isArray(row.addon_snapshot) ? row.addon_snapshot : [],
    comboComponents: Array.isArray(row.combo_snapshot) ? row.combo_snapshot : [],
    quantity: row.quantity,
    unitPricePaise: Number(row.unit_price_paise),
    lineTotalPaise: Number(row.line_total_paise),
  }));

  return {
    id: b.id,
    billNumber: b.bill_number,
    businessDate: b.business_date,
    channel: 'walk_in',
    customerId: b.customer_id,
    paymentTender: b.payment_tender,
    cashReceivedPaise: b.cash_received_paise !== null ? Number(b.cash_received_paise) : null,
    changePaise: b.change_paise !== null ? Number(b.change_paise) : null,
    loyaltyPointsRedeemed: b.loyalty_points_redeemed ?? 0,
    loyaltyDiscountPaise: b.loyalty_discount_paise !== undefined ? Number(b.loyalty_discount_paise) : 0,
    totalPaise: Number(b.total_paise),
    status: b.status,
    paidAt: b.paid_at,
    items,
    refund,
  };
}

export async function getSalesWorkspace(
  pool: Pool | null,
  requestedDate?: string,
): Promise<SalesWorkspacePayload> {
  const businessDate = requestedDate || getTodayIstDate();
  const health = await checkDatabaseHealth(pool);
  const defaultLoyalty = await getLoyaltySettings(null);
  if (!health.connected || !pool) {
    return {
      databaseStatus: 'unavailable',
      migrationApplied: false,
      businessDate,
      dayStatus: 'open',
      customersAvailable: false,
      loyaltySettings: defaultLoyalty,
      categories: [],
      addons: [],
      menuItems: [],
      bills: [],
      note: health.reason || 'Postgres database is unavailable.',
    };
  }

  const hasSalesTables = await tableExists(pool, 'sales_bills');
  if (!hasSalesTables) {
    return {
      databaseStatus: 'connected',
      migrationApplied: false,
      businessDate,
      dayStatus: 'open',
      customersAvailable: false,
      loyaltySettings: defaultLoyalty,
      categories: [],
      addons: [],
      menuItems: [],
      bills: [],
      note: 'Counter Billing tables are not migrated yet. Run npm run migrate with DIRECT_URL.',
    };
  }

  const [menu, customersAvailable, loyaltySettings, statusRes, billsRes] = await Promise.all([
    getMenuData(pool),
    tableExists(pool, 'customers'),
    getLoyaltySettings(pool),
    pool.query<{ status: WalkInDayStatus }>(
      `SELECT status FROM sales_daily_status WHERE business_date = $1 AND channel = 'walk_in'`,
      [businessDate],
    ),
    pool.query<{ id: string }>(
      `SELECT id FROM sales_bills WHERE business_date = $1 ORDER BY paid_at DESC`,
      [businessDate],
    ),
  ]);

  const bills: SalesBillView[] = [];
  for (const row of billsRes.rows) {
    const loaded = await loadBillById(pool, row.id);
    if (loaded) bills.push(loaded);
  }

  return {
    databaseStatus: 'connected',
    migrationApplied: true,
    businessDate,
    dayStatus: statusRes.rows[0]?.status ?? 'open',
    customersAvailable,
    loyaltySettings,
    categories: menu.categories.filter((c) => !c.isArchived),
    addons: menu.addons.filter((a) => !a.isArchived),
    menuItems: menu.items.filter((i) => !i.isArchived),
    bills,
  };
}

export async function createPaidBill(
  pool: Pool,
  input: CheckoutInput,
): Promise<{ bill: SalesBillView; idempotentReplay: boolean }> {
  const idempotencyKey = input.idempotencyKey?.trim();
  if (!idempotencyKey) {
    throw new SalesError('Missing idempotency key.', 400);
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new SalesError('Add at least one item to the bill before paying.', 400);
  }
  if (input.paymentTender !== 'cash' && input.paymentTender !== 'upi') {
    throw new SalesError('Payment tender must be Cash or UPI.', 400);
  }
  if (input.paymentTender === 'upi' && !input.upiConfirmed) {
    throw new SalesError('Confirm that UPI payment was received before completing the bill.', 400);
  }

  const businessDate = input.businessDate || getTodayIstDate();
  const requestHash = computeRequestHash(input, businessDate);

  // Idempotency check before validating mutable menu state
  const existingRes = await pool.query<{ id: string; request_hash: string }>(
    'SELECT id, request_hash FROM sales_bills WHERE idempotency_key = $1',
    [idempotencyKey],
  );
  if (existingRes.rows[0]) {
    if (existingRes.rows[0].request_hash !== requestHash) {
      throw new SalesError(
        'This checkout attempt key was already used for a different bill. Start a fresh checkout.',
        409,
        'IDEMPOTENCY_CONFLICT',
      );
    }
    const saved = await loadBillById(pool, existingRes.rows[0].id);
    if (saved) return { bill: saved, idempotentReplay: true };
  }

  // Validate against current Menu availability & prices
  const menu = await getMenuData(pool);
  if (!menu.migrationApplied) {
    throw new SalesError('Menu tables are not available.', 503);
  }

  const itemById = new Map(menu.items.map((i) => [i.id, i]));
  const addonById = new Map(menu.addons.map((a) => [a.id, a]));

  const staleChanges: string[] = [];
  const preparedLines: Array<{
    menuItemId: string;
    sizeId: string | null;
    itemName: string;
    sizeLabel: string | null;
    addons: SalesAddonSnapshot[];
    comboComponents: SalesComboSnapshot[];
    quantity: number;
    unitPricePaise: number;
    lineTotalPaise: number;
  }> = [];

  let computedTotalPaise = 0;

  for (const line of input.items) {
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      throw new SalesError('Item quantity must be a positive integer.', 400);
    }
    const item = itemById.get(line.itemId);
    if (!item || item.isArchived) {
      staleChanges.push(`An item in your cart is no longer on the active menu.`);
      continue;
    }
    if (!item.isEffectivelyAvailable) {
      staleChanges.push(`${item.name} is now unavailable (${item.unavailableReason || 'sold out'}).`);
      continue;
    }

    let basePaise = item.walkInPricePaise;
    let sizeLabel: string | null = null;
    let resolvedSizeId: string | null = null;

    if (line.sizeId) {
      const size = item.sizes.find((s) => s.id === line.sizeId && !s.isArchived);
      if (!size) {
        staleChanges.push(`Selected size for ${item.name} is no longer available.`);
        continue;
      }
      basePaise = size.effectiveWalkInPaise;
      sizeLabel = size.label;
      resolvedSizeId = size.id;
    }

    const addonSnapshots: SalesAddonSnapshot[] = [];
    let addonsSumPaise = 0;
    for (const addonId of line.addonIds ?? []) {
      const addon = addonById.get(addonId);
      if (!addon || addon.isArchived || !addon.isAvailable) {
        staleChanges.push(`An add-on on ${item.name} is no longer available.`);
        continue;
      }
      addonSnapshots.push({ id: addon.id, name: addon.name, pricePaise: addon.pricePaise });
      addonsSumPaise += addon.pricePaise;
    }

    const unitPricePaise = basePaise + addonsSumPaise;
    if (
      typeof line.expectedUnitPricePaise === 'number' &&
      line.expectedUnitPricePaise !== unitPricePaise
    ) {
      staleChanges.push(
        `Price for ${item.name}${sizeLabel ? ` (${sizeLabel})` : ''} changed from ₹${(line.expectedUnitPricePaise / 100).toFixed(2)} to ₹${(unitPricePaise / 100).toFixed(2)}.`,
      );
    }

    const lineTotalPaise = unitPricePaise * line.quantity;
    computedTotalPaise += lineTotalPaise;

    preparedLines.push({
      menuItemId: item.id,
      sizeId: resolvedSizeId,
      itemName: item.name,
      sizeLabel,
      addons: addonSnapshots,
      comboComponents: item.comboComponents.map((c) => ({
        componentItemId: c.componentItemId,
        componentName: c.componentName,
        quantity: c.quantity,
      })),
      quantity: line.quantity,
      unitPricePaise,
      lineTotalPaise,
    });
  }

  if (
    staleChanges.length === 0 &&
    typeof input.expectedTotalPaise === 'number' &&
    input.expectedTotalPaise !== computedTotalPaise
  ) {
    staleChanges.push('Menu total changed while the cart was open.');
  }

  if (staleChanges.length > 0) {
    throw new SalesError(
      'Menu availability or prices changed while your cart was open. Please review the updated bill before paying.',
      409,
      'CART_STALE',
      staleChanges,
    );
  }

  const redeemPoints = input.loyaltyPointsToRedeem ?? 0;
  if (redeemPoints > 0 && !input.customerId) {
    throw new SalesError('Link a customer profile to redeem loyalty points.', 400);
  }

  const hasLoyalty = await tableExists(pool, 'loyalty_ledger');
  const loyaltySettings = hasLoyalty ? await getLoyaltySettings(pool) : null;

  const billId = `bill-${randomUUID()}`;
  const dateCompact = businessDate.replace(/-/g, '');

  await pool.query('BEGIN');
  try {
    let loyaltyDiscountPaise = 0;
    let earnedPoints = 0;

    if (input.customerId) {
      const custRes = await pool.query('SELECT id FROM customers WHERE id = $1 FOR UPDATE', [
        input.customerId,
      ]);
      if (custRes.rowCount === 0) {
        throw new SalesError('Selected customer profile was not found.', 400);
      }

      if (hasLoyalty && loyaltySettings) {
        const balRes = await pool.query<{ bal: string }>(
          'SELECT COALESCE(SUM(points_delta), 0)::bigint AS bal FROM loyalty_ledger WHERE customer_id = $1',
          [input.customerId],
        );
        const currentBalance = Number(balRes.rows[0]?.bal ?? 0);

        if (redeemPoints > 0) {
          const check = computeRedemptionDiscountPaise(
            redeemPoints,
            computedTotalPaise,
            currentBalance,
            loyaltySettings,
          );
          if (!check.valid) {
            throw new SalesError(check.error || 'Cannot redeem loyalty points.', 409);
          }
          loyaltyDiscountPaise = check.discountPaise;
        }
      } else if (redeemPoints > 0) {
        throw new SalesError('Loyalty module is not enabled yet.', 400);
      }
    }

    const payableTotalPaise = Math.max(0, computedTotalPaise - loyaltyDiscountPaise);

    let cashReceivedPaise: number | null = null;
    let changePaise: number | null = null;
    if (input.paymentTender === 'cash') {
      cashReceivedPaise =
        typeof input.cashReceivedPaise === 'number' ? input.cashReceivedPaise : payableTotalPaise;
      if (!Number.isInteger(cashReceivedPaise) || cashReceivedPaise < payableTotalPaise) {
        throw new SalesError('Cash received cannot be less than the payable bill total.', 400);
      }
      changePaise = cashReceivedPaise - payableTotalPaise;
    }

    if (input.customerId && hasLoyalty && loyaltySettings) {
      earnedPoints = computePointsEarned(payableTotalPaise, businessDate, loyaltySettings);
    }

    const countRes = await pool.query<{ cnt: string }>(
      'SELECT COUNT(*)::text AS cnt FROM sales_bills WHERE business_date = $1',
      [businessDate],
    );
    const seq = Number(countRes.rows[0]?.cnt ?? 0) + 1;
    const billNumber = `FC-${dateCompact}-${String(seq).padStart(4, '0')}`;

    await pool.query(
      hasLoyalty
        ? `INSERT INTO sales_bills (
             id, bill_number, idempotency_key, request_hash, business_date, channel,
             customer_id, payment_tender, cash_received_paise, change_paise,
             loyalty_points_redeemed, loyalty_discount_paise, total_paise, status
           ) VALUES ($1, $2, $3, $4, $5, 'walk_in', $6, $7, $8, $9, $10, $11, $12, 'paid')`
        : `INSERT INTO sales_bills (
             id, bill_number, idempotency_key, request_hash, business_date, channel,
             customer_id, payment_tender, cash_received_paise, change_paise, total_paise, status
           ) VALUES ($1, $2, $3, $4, $5, 'walk_in', $6, $7, $8, $9, $10, 'paid')`,
      hasLoyalty
        ? [
            billId,
            billNumber,
            idempotencyKey,
            requestHash,
            businessDate,
            input.customerId ?? null,
            input.paymentTender,
            cashReceivedPaise,
            changePaise,
            redeemPoints,
            loyaltyDiscountPaise,
            payableTotalPaise,
          ]
        : [
            billId,
            billNumber,
            idempotencyKey,
            requestHash,
            businessDate,
            input.customerId ?? null,
            input.paymentTender,
            cashReceivedPaise,
            changePaise,
            payableTotalPaise,
          ],
    );

    if (input.customerId && hasLoyalty) {
      if (redeemPoints > 0) {
        await pool.query(
          `INSERT INTO loyalty_ledger (id, customer_id, bill_id, entry_type, points_delta, paise_value, note)
           VALUES ($1, $2, $3, 'redeem', $4, $5, $6)`,
          [
            `loy-${randomUUID()}`,
            input.customerId,
            billId,
            -redeemPoints,
            loyaltyDiscountPaise,
            `Redeemed on ${billNumber}`,
          ],
        );
      }
      if (earnedPoints > 0) {
        await pool.query(
          `INSERT INTO loyalty_ledger (id, customer_id, bill_id, entry_type, points_delta, paise_value, note)
           VALUES ($1, $2, $3, 'earn', $4, $5, $6)`,
          [
            `loy-${randomUUID()}`,
            input.customerId,
            billId,
            earnedPoints,
            payableTotalPaise,
            `Earned on ${billNumber}`,
          ],
        );
      }
    }

    for (const line of preparedLines) {
      await pool.query(
        `INSERT INTO sales_bill_items (
           id, bill_id, menu_item_id, size_id, item_name, size_label,
           addon_snapshot, combo_snapshot, quantity, unit_price_paise, line_total_paise
         ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10, $11)`,
        [
          `sitem-${randomUUID()}`,
          billId,
          line.menuItemId,
          line.sizeId,
          line.itemName,
          line.sizeLabel,
          JSON.stringify(line.addons),
          JSON.stringify(line.comboComponents),
          line.quantity,
          line.unitPricePaise,
          line.lineTotalPaise,
        ],
      );
    }

    await pool.query(
      `INSERT INTO sales_daily_status (business_date, channel, status)
       VALUES ($1, 'walk_in', 'open')
       ON CONFLICT (business_date, channel) DO UPDATE SET
         status = CASE WHEN sales_daily_status.status = 'confirmed_zero' THEN 'open' ELSE sales_daily_status.status END`,
      [businessDate],
    );

    await pool.query('COMMIT');
  } catch (err) {
    await pool.query('ROLLBACK').catch(() => undefined);
    throw err;
  }

  const saved = await loadBillById(pool, billId);
  if (!saved) {
    throw new SalesError('Bill saved but could not be reloaded.', 500);
  }
  return { bill: saved, idempotentReplay: false };
}

export async function refundPaidBill(
  pool: Pool,
  billId: string,
  input: { reason: string; refundTender: PaymentTender; upiConfirmed?: boolean },
): Promise<SalesBillView> {
  const reason = input.reason?.trim();
  if (!reason) {
    throw new SalesError('A refund reason is required.', 400);
  }
  if (input.refundTender !== 'cash' && input.refundTender !== 'upi') {
    throw new SalesError('Refund tender must be Cash or UPI.', 400);
  }
  if (input.refundTender === 'upi' && !input.upiConfirmed) {
    throw new SalesError('Confirm that you sent the UPI refund manually before recording.', 400);
  }

  const hasLoyalty = await tableExists(pool, 'loyalty_ledger');

  await pool.query('BEGIN');
  try {
    const billRes = await pool.query<{
      id: string;
      bill_number: string;
      customer_id: string | null;
      total_paise: string;
      status: BillStatus;
    }>(
      'SELECT id, bill_number, customer_id, total_paise, status FROM sales_bills WHERE id = $1 FOR UPDATE',
      [billId],
    );
    const bill = billRes.rows[0];
    if (!bill) {
      throw new SalesError('Bill not found.', 404);
    }
    if (bill.status === 'refunded') {
      throw new SalesError('This bill has already been refunded.', 409);
    }

    await pool.query(
      `INSERT INTO sales_refunds (id, bill_id, refund_amount_paise, refund_tender, reason, upi_confirmed)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        `ref-${randomUUID()}`,
        billId,
        Number(bill.total_paise),
        input.refundTender,
        reason,
        input.refundTender === 'upi' ? Boolean(input.upiConfirmed) : false,
      ],
    );

    await pool.query(`UPDATE sales_bills SET status = 'refunded' WHERE id = $1`, [billId]);

    if (hasLoyalty && bill.customer_id) {
      const loyRes = await pool.query<{
        entry_type: 'earn' | 'redeem';
        points_delta: number;
        paise_value: string;
      }>(
        `SELECT entry_type, points_delta, paise_value FROM loyalty_ledger
         WHERE bill_id = $1 AND entry_type IN ('earn', 'redeem')`,
        [billId],
      );
      for (const row of loyRes.rows) {
        if (row.entry_type === 'earn' && row.points_delta > 0) {
          await pool.query(
            `INSERT INTO loyalty_ledger (id, customer_id, bill_id, entry_type, points_delta, paise_value, note)
             VALUES ($1, $2, $3, 'refund_reverse_earn', $4, $5, $6)
             ON CONFLICT (bill_id, entry_type) DO NOTHING`,
            [
              `loy-${randomUUID()}`,
              bill.customer_id,
              billId,
              -row.points_delta,
              Number(row.paise_value),
              `Reversed earned points on refund of ${bill.bill_number}`,
            ],
          );
        } else if (row.entry_type === 'redeem' && row.points_delta < 0) {
          await pool.query(
            `INSERT INTO loyalty_ledger (id, customer_id, bill_id, entry_type, points_delta, paise_value, note)
             VALUES ($1, $2, $3, 'refund_restore_redeem', $4, $5, $6)
             ON CONFLICT (bill_id, entry_type) DO NOTHING`,
            [
              `loy-${randomUUID()}`,
              bill.customer_id,
              billId,
              Math.abs(row.points_delta),
              Number(row.paise_value),
              `Restored redeemed points on refund of ${bill.bill_number}`,
            ],
          );
        }
      }
    }

    await pool.query('COMMIT');
  } catch (err) {
    await pool.query('ROLLBACK').catch(() => undefined);
    throw err;
  }

  const updated = await loadBillById(pool, billId);
  if (!updated) throw new SalesError('Refund recorded but bill could not be reloaded.', 500);
  return updated;
}

export async function setWalkInDayStatus(
  pool: Pool,
  businessDate: string,
  status: WalkInDayStatus,
): Promise<void> {
  if (status !== 'open' && status !== 'closed' && status !== 'confirmed_zero') {
    throw new SalesError('Invalid day status.', 400);
  }

  if (status === 'confirmed_zero') {
    const paidRes = await pool.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM sales_bills WHERE business_date = $1 AND status = 'paid'`,
      [businessDate],
    );
    if (Number(paidRes.rows[0]?.cnt ?? 0) > 0) {
      throw new SalesError('Cannot mark Confirmed Zero on a date with active paid bills.', 409);
    }
  }

  await pool.query(
    `INSERT INTO sales_daily_status (business_date, channel, status, closed_at)
     VALUES ($1, 'walk_in', $2, $3)
     ON CONFLICT (business_date, channel) DO UPDATE SET
       status = EXCLUDED.status,
       closed_at = EXCLUDED.closed_at`,
    [businessDate, status, status === 'closed' ? new Date().toISOString() : null],
  );
}
