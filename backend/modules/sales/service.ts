import { createHash, randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { checkDatabaseHealth, tableExists } from '../../database';
import { normalizeIndianMobile, normalizePhoneDigitsForSearch } from '../customers/service';
import {
  computePointsEarned,
  computeRedemptionDiscountPaise,
  getLoyaltySettings,
} from '../loyalty/service';
import { getMenuData } from '../menu/service';
import { getReceiptSettings } from '../receipt/service';
import { DEFAULT_RECEIPT_SETTINGS } from '../receipt/types';
import type {
  BillStatus,
  CheckoutInput,
  CheckoutLineInput,
  CustomerDraftInput,
  DiscountType,
  HeldOrderView,
  OrderType,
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
  existingCustomer?: { id: string; name: string; phoneDisplay: string; phoneNormalized: string };

  constructor(
    message: string,
    statusCode = 400,
    code?: string,
    changes?: string[],
    existingCustomer?: { id: string; name: string; phoneDisplay: string; phoneNormalized: string },
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.changes = changes;
    this.existingCustomer = existingCustomer;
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

export function computeOrderTotals(params: {
  itemSubtotalPaise: number;
  orderType: OrderType;
  packagingChargePaise: number;
  discountType: DiscountType;
  discountInput: number;
}): {
  subtotalPaise: number;
  discountPaise: number;
  packagingChargePaise: number;
  beforeLoyaltyTotalPaise: number;
} {
  const subtotalPaise = Math.max(0, Math.round(params.itemSubtotalPaise));
  const rawInput = Number.isFinite(params.discountInput) ? Math.max(0, params.discountInput) : 0;

  let discountPaise = 0;
  if (params.discountType === 'percent') {
    if (rawInput > 100) {
      throw new SalesError('Percentage discount cannot exceed 100%.', 400);
    }
    discountPaise = Math.min(subtotalPaise, Math.round((subtotalPaise * rawInput) / 100));
  } else {
    discountPaise = Math.min(subtotalPaise, Math.round(rawInput * 100));
  }

  const packagingChargePaise =
    params.orderType === 'takeaway'
      ? Math.max(0, Math.round(Number.isFinite(params.packagingChargePaise) ? params.packagingChargePaise : 0))
      : 0;

  const beforeLoyaltyTotalPaise = Math.max(0, subtotalPaise - discountPaise + packagingChargePaise);
  return { subtotalPaise, discountPaise, packagingChargePaise, beforeLoyaltyTotalPaise };
}

function computeRequestHash(input: CheckoutInput, businessDate: string): string {
  let normalizedPhone: string | null = null;
  if (input.customerDraft?.phone?.trim()) {
    try {
      normalizedPhone = normalizeIndianMobile(input.customerDraft.phone).normalized;
    } catch {
      normalizedPhone = input.customerDraft.phone.trim();
    }
  }
  const canonical = {
    businessDate,
    heldOrderId: input.heldOrderId ?? null,
    customerId: input.customerId ?? null,
    customerDraftPhone: normalizedPhone,
    customerDraftName: input.customerDraft?.name?.trim().toLowerCase() ?? '',
    orderType: input.orderType ?? 'dine_in',
    packagingChargePaise: input.orderType === 'takeaway' ? (input.packagingChargePaise ?? 0) : 0,
    discountType: input.discountType ?? 'flat',
    discountInput: input.discountInput ?? 0,
    loyaltyPointsToRedeem: input.loyaltyPointsToRedeem ?? 0,
    paymentTender: input.paymentTender,
    cashReceivedPaise: input.cashReceivedPaise ?? null,
    items: input.items.map((line) => ({
      itemId: line.itemId,
      sizeId: line.sizeId ?? null,
      addonIds: [...(line.addonIds ?? [])].sort(),
      quantity: line.quantity,
      prepNote: line.prepNote?.trim() ?? '',
    })),
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

async function loadBillById(pool: Pool, billId: string): Promise<SalesBillView | null> {
  const [hasLoyalty, hasV2, hasCustomers] = await Promise.all([
    tableExists(pool, 'loyalty_ledger'),
    tableExists(pool, 'sales_held_orders'),
    tableExists(pool, 'customers'),
  ]);

  const billRes = await pool.query<{
    id: string;
    bill_number: string;
    business_date: string;
    channel: 'walk_in';
    customer_id: string | null;
    customer_name: string | null;
    customer_phone: string | null;
    order_type?: OrderType;
    subtotal_paise?: string | null;
    discount_type?: DiscountType;
    discount_input?: string;
    discount_paise?: string;
    packaging_charge_paise?: string;
    payment_tender: PaymentTender;
    cash_received_paise: string | null;
    change_paise: string | null;
    loyalty_points_redeemed?: number;
    loyalty_discount_paise?: string;
    total_paise: string;
    status: BillStatus;
    paid_at: string;
  }>(
    `SELECT b.id, b.bill_number, to_char(b.business_date, 'YYYY-MM-DD') AS business_date,
            b.channel, b.customer_id,
            ${hasCustomers ? 'c.name AS customer_name, c.phone_display AS customer_phone,' : 'NULL::text AS customer_name, NULL::text AS customer_phone,'}
            ${hasV2 ? 'b.order_type, b.subtotal_paise, b.discount_type, b.discount_input, b.discount_paise, b.packaging_charge_paise,' : ''}
            ${hasLoyalty ? 'b.loyalty_points_redeemed, b.loyalty_discount_paise,' : ''}
            b.payment_tender, b.cash_received_paise, b.change_paise, b.total_paise, b.status, b.paid_at
     FROM sales_bills b
     ${hasCustomers ? 'LEFT JOIN customers c ON c.id = b.customer_id' : ''}
     WHERE b.id = $1`,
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
      prep_note?: string;
      quantity: number;
      unit_price_paise: string;
      line_total_paise: string;
    }>(
      `SELECT id, menu_item_id, size_id, item_name, size_label, addon_snapshot,
              combo_snapshot, ${hasV2 ? 'prep_note,' : ''} quantity, unit_price_paise, line_total_paise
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
    prepNote: row.prep_note ?? '',
    quantity: row.quantity,
    unitPricePaise: Number(row.unit_price_paise),
    lineTotalPaise: Number(row.line_total_paise),
  }));

  const itemsSum = items.reduce((s, i) => s + i.lineTotalPaise, 0);

  return {
    id: b.id,
    billNumber: b.bill_number,
    businessDate: b.business_date,
    channel: 'walk_in',
    customerId: b.customer_id,
    customerName: b.customer_name,
    customerPhone: b.customer_phone,
    orderType: b.order_type ?? 'dine_in',
    subtotalPaise: b.subtotal_paise !== null && b.subtotal_paise !== undefined ? Number(b.subtotal_paise) : itemsSum,
    discountType: b.discount_type ?? 'flat',
    discountInput: b.discount_input !== undefined ? Number(b.discount_input) : 0,
    discountPaise: b.discount_paise !== undefined ? Number(b.discount_paise) : 0,
    packagingChargePaise: b.packaging_charge_paise !== undefined ? Number(b.packaging_charge_paise) : 0,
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
      v2MigrationApplied: false,
      businessDate,
      dayStatus: 'open',
      customersAvailable: false,
      loyaltySettings: defaultLoyalty,
      receiptSettings: { ...DEFAULT_RECEIPT_SETTINGS },
      categories: [],
      addons: [],
      menuItems: [],
      bills: [],
      heldOrders: [],
      note: health.reason || 'Postgres database is unavailable.',
    };
  }

  const hasSalesTables = await tableExists(pool, 'sales_bills');
  if (!hasSalesTables) {
    return {
      databaseStatus: 'connected',
      migrationApplied: false,
      v2MigrationApplied: false,
      businessDate,
      dayStatus: 'open',
      customersAvailable: false,
      loyaltySettings: defaultLoyalty,
      receiptSettings: { ...DEFAULT_RECEIPT_SETTINGS },
      categories: [],
      addons: [],
      menuItems: [],
      bills: [],
      heldOrders: [],
      note: 'Counter Billing tables are not migrated yet. Run npm run migrate with DIRECT_URL.',
    };
  }

  const [menu, customersAvailable, v2MigrationApplied, loyaltySettings, receiptState, statusRes, billsRes] =
    await Promise.all([
      getMenuData(pool),
      tableExists(pool, 'customers'),
      tableExists(pool, 'sales_held_orders'),
      getLoyaltySettings(pool),
      getReceiptSettings(pool),
      pool.query<{ status: WalkInDayStatus }>(
        `SELECT status FROM sales_daily_status WHERE business_date = $1 AND channel = 'walk_in'`,
        [businessDate],
      ),
      pool.query<{ id: string }>(
        `SELECT id FROM sales_bills WHERE business_date = $1 ORDER BY paid_at DESC LIMIT 50`,
        [businessDate],
      ),
    ]);

  const bills: SalesBillView[] = [];
  for (const row of billsRes.rows) {
    const loaded = await loadBillById(pool, row.id);
    if (loaded) bills.push(loaded);
  }

  let heldOrders: HeldOrderView[] = [];
  if (v2MigrationApplied) {
    const heldRes = await pool.query<{
      id: string;
      ticket_label: string;
      business_date: string;
      order_type: OrderType;
      packaging_charge_paise: string;
      discount_type: DiscountType;
      discount_input: string;
      customer_id: string | null;
      customer_draft: CustomerDraftInput;
      items_json: CheckoutLineInput[];
      estimated_total_paise: string;
      created_at: string;
      updated_at: string;
    }>(
      `SELECT id, ticket_label, to_char(business_date, 'YYYY-MM-DD') AS business_date,
              order_type, packaging_charge_paise, discount_type, discount_input,
              customer_id, customer_draft, items_json, estimated_total_paise, created_at, updated_at
       FROM sales_held_orders
       ORDER BY updated_at DESC`,
    );
    heldOrders = heldRes.rows.map((h) => ({
      id: h.id,
      ticketLabel: h.ticket_label,
      businessDate: h.business_date,
      orderType: h.order_type,
      packagingChargePaise: Number(h.packaging_charge_paise),
      discountType: h.discount_type,
      discountInput: Number(h.discount_input),
      customerId: h.customer_id,
      customerDraft: h.customer_draft ?? {},
      items: Array.isArray(h.items_json) ? h.items_json : [],
      estimatedTotalPaise: Number(h.estimated_total_paise),
      createdAt: h.created_at,
      updatedAt: new Date(h.updated_at).toISOString(),
    }));
  }

  return {
    databaseStatus: 'connected',
    migrationApplied: true,
    v2MigrationApplied,
    businessDate,
    dayStatus: statusRes.rows[0]?.status ?? 'open',
    customersAvailable,
    loyaltySettings,
    receiptSettings: receiptState.settings,
    categories: menu.categories.filter((c) => !c.isArchived),
    addons: menu.addons.filter((a) => !a.isArchived),
    menuItems: menu.items.filter((i) => !i.isArchived),
    bills,
    heldOrders,
  };
}

export async function searchBillHistory(
  pool: Pool,
  options: { query?: string; businessDate?: string; allDates?: boolean },
): Promise<SalesBillView[]> {
  const hasCustomers = await tableExists(pool, 'customers');
  const q = options.query?.trim() ?? '';
  const digits = normalizePhoneDigitsForSearch(q);

  let idsRes: { rows: Array<{ id: string }> };
  if (q) {
    idsRes = await pool.query<{ id: string }>(
      hasCustomers
        ? `SELECT b.id
           FROM sales_bills b
           LEFT JOIN customers c ON c.id = b.customer_id
           WHERE LOWER(b.bill_number) LIKE $1 OR LOWER(b.id) LIKE $1
              OR (c.id IS NOT NULL AND (LOWER(c.name) LIKE $1 OR ($2 <> '' AND c.phone_normalized LIKE $3)))
           ORDER BY b.paid_at DESC
           LIMIT 50`
        : `SELECT id FROM sales_bills
           WHERE LOWER(bill_number) LIKE $1 OR LOWER(id) LIKE $1
           ORDER BY paid_at DESC
           LIMIT 50`,
      hasCustomers ? [`%${q.toLowerCase()}%`, digits, `%${digits}%`] : [`%${q.toLowerCase()}%`],
    );
  } else if (options.allDates) {
    idsRes = await pool.query<{id:string}>('SELECT id FROM sales_bills ORDER BY paid_at DESC LIMIT 50');
  } else {
    const dt = options.businessDate || getTodayIstDate();
    idsRes = await pool.query<{ id: string }>(
      `SELECT id FROM sales_bills WHERE business_date = $1 ORDER BY paid_at DESC LIMIT 50`,
      [dt],
    );
  }

  const out: SalesBillView[] = [];
  for (const r of idsRes.rows) {
    const loaded = await loadBillById(pool, r.id);
    if (loaded) out.push(loaded);
  }
  return out;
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
    prepNote: string;
    quantity: number;
    unitPricePaise: number;
    lineTotalPaise: number;
  }> = [];

  let itemSubtotalPaise = 0;

  for (const line of input.items) {
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      throw new SalesError('Item quantity must be a positive integer.', 400);
    }
    const item = itemById.get(line.itemId);
    if (!item || item.isArchived) {
      staleChanges.push('An item in your cart is no longer on the active menu.');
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
    itemSubtotalPaise += lineTotalPaise;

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
      prepNote: line.prepNote?.trim() ?? '',
      quantity: line.quantity,
      unitPricePaise,
      lineTotalPaise,
    });
  }

  if (staleChanges.length > 0) {
    throw new SalesError(
      'Menu availability or prices changed while your cart was open. Please review the updated bill before paying.',
      409,
      'CART_STALE',
      staleChanges,
    );
  }

  const orderType: OrderType = input.orderType === 'takeaway' ? 'takeaway' : 'dine_in';
  const discountType: DiscountType = input.discountType === 'percent' ? 'percent' : 'flat';
  const discountInput = typeof input.discountInput === 'number' ? input.discountInput : 0;

  const totals = computeOrderTotals({
    itemSubtotalPaise,
    orderType,
    packagingChargePaise: input.packagingChargePaise ?? 0,
    discountType,
    discountInput,
  });

  const redeemPoints = input.loyaltyPointsToRedeem ?? 0;
  const [hasLoyalty, hasV2, hasCustomers] = await Promise.all([
    tableExists(pool, 'loyalty_ledger'),
    tableExists(pool, 'sales_held_orders'),
    tableExists(pool, 'customers'),
  ]);
  const loyaltySettings = hasLoyalty ? await getLoyaltySettings(pool) : null;

  const billId = input.heldOrderId || `bill-${randomUUID()}`;
  const dateCompact = businessDate.replace(/-/g, '');

  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    if (input.heldOrderId) {
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [input.heldOrderId]);
      const claimed = await tx.query(
        `DELETE FROM sales_held_orders WHERE id = $1
         AND date_trunc('milliseconds', updated_at) = $2::timestamptz`,
        [input.heldOrderId, input.heldVersion],
      );
      if (!claimed.rowCount) throw new SalesError('Order changed or is no longer active. Reopen it from Orders.', 409);
    }
    let resolvedCustomerId: string | null = input.customerId ?? null;
    const draftPhoneRaw = input.customerDraft?.phone?.trim() ?? '';
    const draftNameRaw = input.customerDraft?.name?.trim() ?? '';

    if (!resolvedCustomerId && (draftPhoneRaw || draftNameRaw)) {
      if (!hasCustomers) {
        throw new SalesError('Customer directory is not migrated yet.', 400);
      }
      if (!draftPhoneRaw) {
        throw new SalesError(
          'Enter a 10-digit mobile number to save a customer, or clear Name for Guest checkout.',
          400,
        );
      }
      let norm: { normalized: string; display: string };
      try {
        norm = normalizeIndianMobile(draftPhoneRaw);
      } catch (e) {
        throw new SalesError(e instanceof Error ? e.message : 'Invalid mobile number.', 400);
      }

      if (draftNameRaw) {
        const insCust = await tx.query<{ id: string }>(
          `INSERT INTO customers (id, name, phone_display, phone_normalized, address, notes)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (phone_normalized) DO NOTHING
           RETURNING id`,
          [
            `cust-${randomUUID()}`,
            draftNameRaw,
            norm.display,
            norm.normalized,
            input.customerDraft?.address?.trim() ?? '',
            input.customerDraft?.notes?.trim() ?? '',
          ],
        );
        if (insCust.rows[0]) {
          resolvedCustomerId = insCust.rows[0].id;
        }
      }

      if (!resolvedCustomerId) {
        const existCust = await tx.query<{
          id: string;
          name: string;
          phone_display: string;
          phone_normalized: string;
        }>(
          'SELECT id, name, phone_display, phone_normalized FROM customers WHERE phone_normalized = $1 FOR UPDATE',
          [norm.normalized],
        );
        const existing = existCust.rows[0];
        if (!existing) {
          throw new SalesError('Enter customer name for this new mobile number.', 400);
        }
        if (draftNameRaw && existing.name.trim().toLowerCase() !== draftNameRaw.toLowerCase()) {
          throw new SalesError(
            `Phone ${existing.phone_display} belongs to "${existing.name}". Use the existing profile or edit the number.`,
            409,
            'CUSTOMER_PHONE_CONFLICT',
            undefined,
            {
              id: existing.id,
              name: existing.name,
              phoneDisplay: existing.phone_display,
              phoneNormalized: existing.phone_normalized,
            },
          );
        }
        resolvedCustomerId = existing.id;
      }
    }

    if (redeemPoints > 0 && !resolvedCustomerId) {
      throw new SalesError('Link a customer profile to redeem loyalty points.', 400);
    }

    let loyaltyDiscountPaise = 0;
    let earnedPoints = 0;

    if (resolvedCustomerId) {
      const custRes = await tx.query('SELECT id FROM customers WHERE id = $1 FOR UPDATE', [
        resolvedCustomerId,
      ]);
      if (custRes.rowCount === 0) {
        throw new SalesError('Selected customer profile was not found.', 400);
      }

      if (hasLoyalty && loyaltySettings) {
        const balRes = await tx.query<{ bal: string }>(
          'SELECT COALESCE(SUM(points_delta), 0)::bigint AS bal FROM loyalty_ledger WHERE customer_id = $1',
          [resolvedCustomerId],
        );
        const currentBalance = Number(balRes.rows[0]?.bal ?? 0);

        if (redeemPoints > 0) {
          const check = computeRedemptionDiscountPaise(
            redeemPoints,
            totals.beforeLoyaltyTotalPaise,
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

    const payableTotalPaise = Math.max(0, totals.beforeLoyaltyTotalPaise - loyaltyDiscountPaise);

    if (typeof input.expectedTotalPaise === 'number' && input.expectedTotalPaise !== payableTotalPaise) {
      throw new SalesError(
        'Order total changed while your cart was open. Please review the updated total before paying.',
        409,
        'CART_STALE',
        [`Payable total updated to ₹${(payableTotalPaise / 100).toFixed(2)}.`],
      );
    }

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

    if (resolvedCustomerId && hasLoyalty && loyaltySettings) {
      earnedPoints = computePointsEarned(payableTotalPaise, businessDate, loyaltySettings);
    }

    const maxSeqRes = await tx.query<{ max_seq: number }>(
      `SELECT COALESCE(MAX(CAST(RIGHT(bill_number, 4) AS INTEGER)), 0) AS max_seq
       FROM sales_bills WHERE business_date = $1`,
      [businessDate],
    );
    const seq = Number(maxSeqRes.rows[0]?.max_seq ?? 0) + 1;
    const billNumber = `FC-${dateCompact}-${String(seq).padStart(4, '0')}`;

    await tx.query(
      hasV2
        ? `INSERT INTO sales_bills (
             id, bill_number, idempotency_key, request_hash, business_date, channel,
             customer_id, order_type, subtotal_paise, discount_type, discount_input,
             discount_paise, packaging_charge_paise, payment_tender, cash_received_paise,
             change_paise, loyalty_points_redeemed, loyalty_discount_paise, total_paise, status
           ) VALUES ($1,$2,$3,$4,$5,'walk_in',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,'paid')`
        : hasLoyalty
          ? `INSERT INTO sales_bills (
               id, bill_number, idempotency_key, request_hash, business_date, channel,
               customer_id, payment_tender, cash_received_paise, change_paise,
               loyalty_points_redeemed, loyalty_discount_paise, total_paise, status
             ) VALUES ($1,$2,$3,$4,$5,'walk_in',$6,$7,$8,$9,$10,$11,$12,'paid')`
          : `INSERT INTO sales_bills (
               id, bill_number, idempotency_key, request_hash, business_date, channel,
               customer_id, payment_tender, cash_received_paise, change_paise, total_paise, status
             ) VALUES ($1,$2,$3,$4,$5,'walk_in',$6,$7,$8,$9,$10,'paid')`,
      hasV2
        ? [
            billId,
            billNumber,
            idempotencyKey,
            requestHash,
            businessDate,
            resolvedCustomerId,
            orderType,
            totals.subtotalPaise,
            discountType,
            discountInput,
            totals.discountPaise,
            totals.packagingChargePaise,
            input.paymentTender,
            cashReceivedPaise,
            changePaise,
            redeemPoints,
            loyaltyDiscountPaise,
            payableTotalPaise,
          ]
        : hasLoyalty
          ? [
              billId,
              billNumber,
              idempotencyKey,
              requestHash,
              businessDate,
              resolvedCustomerId,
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
              resolvedCustomerId,
              input.paymentTender,
              cashReceivedPaise,
              changePaise,
              payableTotalPaise,
            ],
    );

    for (const line of preparedLines) {
      await tx.query(
        hasV2
          ? `INSERT INTO sales_bill_items (
               id, bill_id, menu_item_id, size_id, item_name, size_label,
               addon_snapshot, combo_snapshot, prep_note, quantity, unit_price_paise, line_total_paise
             ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11,$12)`
          : `INSERT INTO sales_bill_items (
               id, bill_id, menu_item_id, size_id, item_name, size_label,
               addon_snapshot, combo_snapshot, quantity, unit_price_paise, line_total_paise
             ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11)`,
        hasV2
          ? [
              `sitem-${randomUUID()}`,
              billId,
              line.menuItemId,
              line.sizeId,
              line.itemName,
              line.sizeLabel,
              JSON.stringify(line.addons),
              JSON.stringify(line.comboComponents),
              line.prepNote,
              line.quantity,
              line.unitPricePaise,
              line.lineTotalPaise,
            ]
          : [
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

    if (resolvedCustomerId && hasLoyalty) {
      if (redeemPoints > 0) {
        await tx.query(
          `INSERT INTO loyalty_ledger (id, customer_id, bill_id, entry_type, points_delta, paise_value, note)
           VALUES ($1, $2, $3, 'redeem', $4, $5, $6)`,
          [
            `loy-${randomUUID()}`,
            resolvedCustomerId,
            billId,
            -redeemPoints,
            loyaltyDiscountPaise,
            `Redeemed on ${billNumber}`,
          ],
        );
      }
      if (earnedPoints > 0) {
        await tx.query(
          `INSERT INTO loyalty_ledger (id, customer_id, bill_id, entry_type, points_delta, paise_value, note)
           VALUES ($1, $2, $3, 'earn', $4, $5, $6)`,
          [
            `loy-${randomUUID()}`,
            resolvedCustomerId,
            billId,
            earnedPoints,
            payableTotalPaise,
            `Earned on ${billNumber}`,
          ],
        );
      }
    }


    await tx.query(
      `INSERT INTO sales_daily_status (business_date, channel, status)
       VALUES ($1, 'walk_in', 'open')
       ON CONFLICT (business_date, channel) DO UPDATE SET
         status = CASE WHEN sales_daily_status.status = 'confirmed_zero' THEN 'open' ELSE sales_daily_status.status END`,
      [businessDate],
    );

    await tx.query('COMMIT');
  } catch (err) {
    await tx.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    tx.release();
  }

  const saved = await loadBillById(pool, billId);
  if (!saved) {
    throw new SalesError('Bill saved but could not be reloaded.', 500);
  }
  return { bill: saved, idempotentReplay: false };
}

export async function saveHeldOrder(
  pool: Pool,
  input: {
    id?: string;
    heldVersion?: string;
    draftId?: string;
    ticketLabel?: string;
    businessDate?: string;
    orderType?: OrderType;
    packagingChargePaise?: number;
    discountType?: DiscountType;
    discountInput?: number;
    customerId?: string | null;
    customerDraft?: CustomerDraftInput;
    items: CheckoutLineInput[];
    estimatedTotalPaise?: number;
  },
): Promise<HeldOrderView> {
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new SalesError('Add at least one item before holding an order.', 400);
  }
  if(input.items.some(line=>!line.itemId || !Array.isArray(line.addonIds) ||
      !Number.isSafeInteger(line.quantity) || line.quantity<1) ||
      (input.discountInput!=null && (!Number.isFinite(input.discountInput) || input.discountInput<0 ||
       (input.discountType==='percent' && input.discountInput>100)))) {
    throw new SalesError('Check quantities and discount before saving the order.',400);
  }
  const businessDate = input.businessDate || getTodayIstDate();
  const draftId = input.draftId || randomUUID();
  if (!/^[a-z0-9-]{36}$/i.test(draftId)) throw new SalesError('Invalid draft identifier.',400);
  const id = input.id?.trim() || `hold-${draftId}`;
  const label =
    input.ticketLabel?.trim() ||
    input.customerDraft?.name?.trim() ||
    input.customerDraft?.phone?.trim() ||
    `Walk-in (${new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date())})`;

  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    // A retried first save can race with payment of the same order.
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [id]);
    const res = await tx.query<{
      id: string;
      ticket_label: string;
      business_date: string;
      order_type: OrderType;
      packaging_charge_paise: string;
      discount_type: DiscountType;
      discount_input: string;
      customer_id: string | null;
      customer_draft: CustomerDraftInput;
      items_json: CheckoutLineInput[];
      estimated_total_paise: string;
      created_at: string;
      updated_at: string;
    }>(
      (input.id ? `UPDATE sales_held_orders SET ticket_label=$2, business_date=$3, order_type=$4,
         packaging_charge_paise=$5, discount_type=$6, discount_input=$7, customer_id=$8,
         customer_draft=$9::jsonb, items_json=$10::jsonb, estimated_total_paise=$11,
         updated_at=GREATEST(clock_timestamp(),updated_at+interval '1 millisecond')
         WHERE id=$1 AND date_trunc('milliseconds',updated_at)=$12::timestamptz`
         : `INSERT INTO sales_held_orders (
         id, ticket_label, business_date, order_type, packaging_charge_paise,
         discount_type, discount_input, customer_id, customer_draft, items_json,
         estimated_total_paise, updated_at
       ) SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,NOW()
         WHERE NOT EXISTS (SELECT 1 FROM sales_bills WHERE id=$1)
         ON CONFLICT(id) DO NOTHING`) + `
       RETURNING id, ticket_label, to_char(business_date, 'YYYY-MM-DD') AS business_date,
                 order_type, packaging_charge_paise, discount_type, discount_input,
                 customer_id, customer_draft, items_json, estimated_total_paise, created_at, updated_at`,
      [
        id,
        label,
        businessDate,
        input.orderType === 'takeaway' ? 'takeaway' : 'dine_in',
        input.orderType === 'takeaway' ? Math.max(0, Math.round(input.packagingChargePaise ?? 0)) : 0,
        input.discountType === 'percent' ? 'percent' : 'flat',
        input.discountInput ?? 0,
        input.customerId ?? null,
        JSON.stringify(input.customerDraft ?? {}),
        JSON.stringify(input.items),
        Math.max(0, Math.round(input.estimatedTotalPaise ?? 0)),
        ...(input.id ? [input.heldVersion] : []),
      ],
    );

    if (!res.rows.length) throw new SalesError('Order changed or is no longer active. Reopen it from Orders.', 409);
    const h = res.rows[0];
    await tx.query('COMMIT');
    return {
      id: h.id,
      ticketLabel: h.ticket_label,
      businessDate: h.business_date,
      orderType: h.order_type,
      packagingChargePaise: Number(h.packaging_charge_paise),
      discountType: h.discount_type,
      discountInput: Number(h.discount_input),
      customerId: h.customer_id,
      customerDraft: h.customer_draft ?? {},
      items: Array.isArray(h.items_json) ? h.items_json : [],
      estimatedTotalPaise: Number(h.estimated_total_paise),
      createdAt: h.created_at,
      updatedAt: new Date(h.updated_at).toISOString(),
    };
  } catch (err) {
    await tx.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    tx.release();
  }
}

export async function resumeHeldOrder(
  pool: Pool,
  heldId: string,
): Promise<{ heldOrder: HeldOrderView; staleChanges: string[] }> {
  const res = await pool.query<{
    id: string;
    ticket_label: string;
    business_date: string;
    order_type: OrderType;
    packaging_charge_paise: string;
    discount_type: DiscountType;
    discount_input: string;
    customer_id: string | null;
    customer_draft: CustomerDraftInput;
    items_json: CheckoutLineInput[];
    estimated_total_paise: string;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT id, ticket_label, to_char(business_date, 'YYYY-MM-DD') AS business_date,
            order_type, packaging_charge_paise, discount_type, discount_input,
            customer_id, customer_draft, items_json, estimated_total_paise, created_at, updated_at
     FROM sales_held_orders WHERE id = $1`,
    [heldId],
  );
  const h = res.rows[0];
  if (!h) throw new SalesError('Held order not found.', 404);

  const menu = await getMenuData(pool);
  const itemById = new Map(menu.items.map((i) => [i.id, i]));
  const addonById = new Map(menu.addons.map((a) => [a.id, a]));
  const staleChanges: string[] = [];

  for (const line of h.items_json ?? []) {
    const item = itemById.get(line.itemId);
    if (!item || item.isArchived) {
      staleChanges.push(`An item in this held order was archived.`);
      continue;
    }
    if (!item.isEffectivelyAvailable) {
      staleChanges.push(`${item.name} is now unavailable (${item.unavailableReason || 'sold out'}).`);
      continue;
    }
    let basePaise = item.walkInPricePaise;
    if (line.sizeId) {
      const sz = item.sizes.find((s) => s.id === line.sizeId && !s.isArchived);
      if (!sz) {
        staleChanges.push(`Selected size for ${item.name} is no longer available.`);
        continue;
      }
      basePaise = sz.effectiveWalkInPaise;
    }
    let addonSum = 0;
    for (const aId of line.addonIds ?? []) {
      const a = addonById.get(aId);
      if (!a || a.isArchived || !a.isAvailable) {
        staleChanges.push(`An add-on on ${item.name} is no longer available.`);
      } else {
        addonSum += a.pricePaise;
      }
    }
    const currUnit = basePaise + addonSum;
    if (typeof line.expectedUnitPricePaise === 'number' && line.expectedUnitPricePaise !== currUnit) {
      staleChanges.push(
        `${item.name} price changed from ₹${(line.expectedUnitPricePaise / 100).toFixed(2)} to ₹${(currUnit / 100).toFixed(2)}.`,
      );
    }
  }

  return {
    heldOrder: {
      id: h.id,
      ticketLabel: h.ticket_label,
      businessDate: h.business_date,
      orderType: h.order_type,
      packagingChargePaise: Number(h.packaging_charge_paise),
      discountType: h.discount_type,
      discountInput: Number(h.discount_input),
      customerId: h.customer_id,
      customerDraft: h.customer_draft ?? {},
      items: Array.isArray(h.items_json) ? h.items_json : [],
      estimatedTotalPaise: Number(h.estimated_total_paise),
      createdAt: h.created_at,
      updatedAt: new Date(h.updated_at).toISOString(),
    },
    staleChanges,
  };
}

export async function deleteHeldOrder(pool: Pool, heldId: string, version: string): Promise<boolean> {
  const result = await pool.query("DELETE FROM sales_held_orders WHERE id=$1 AND date_trunc('milliseconds',updated_at)=$2::timestamptz", [heldId, version]);
  return result.rowCount === 1;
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
    if (!bill) throw new SalesError('Bill not found.', 404);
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
