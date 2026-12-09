import { createHash, randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { checkDatabaseHealth, tableExists } from '../../database';
import { isDemoModeEnabled } from '../demo/service';
import { normalizeIndianMobile, normalizePhoneDigitsForSearch } from '../customers/service';
import {
  computePointsEarned,
  computeRedemptionDiscountPaise,
  getLoyaltySettings,
} from '../loyalty/service';
import { getMenuData } from '../menu/service';
import type { GuestInsightAttribution } from '../qrCheckout/types';
import type { MascotSuggestionMeta } from '../qrManagement/types';
import { getReceiptSettings } from '../receipt/service';
import { DEFAULT_RECEIPT_SETTINGS } from '../receipt/types';
import { listQrDiscountRules } from './qrDiscountService';
import {
  buildKotLineKey,
  evaluateEligibleQrDiscounts,
  reconcileApprovedCustomerDiscount,
  type ApprovedCustomerDiscount,
  type KitchenStatus,
  type KotLineSnapshot,
} from './qrIntegration';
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

async function hasStage5SalesColumns(pool: Pool): Promise<boolean> {
  try {
    const res = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'sales_bills' AND column_name = 'guest_token_hash'
       ) AS exists`,
    );
    return Boolean(res.rows[0]?.exists);
  } catch {
    return false;
  }
}

async function hasStage6SalesColumns(pool: Pool): Promise<boolean> {
  try {
    const res = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'sales_bills' AND column_name = 'telemetry_tracked'
       ) AS exists`,
    );
    return Boolean(res.rows[0]?.exists);
  } catch {
    return false;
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

export async function loadBillsByIds(pool: Pool, billIds: string[]): Promise<SalesBillView[]> {
  if (billIds.length === 0) return [];
  const isSingle = billIds.length === 1;
  const billWhere = isSingle ? 'WHERE b.id = $1' : 'WHERE b.id = ANY($1::text[])';
  const childWhere = isSingle ? 'WHERE bill_id = $1' : 'WHERE bill_id = ANY($1::text[])';
  const queryParam: unknown[] = isSingle ? [billIds[0]] : [billIds];

  const [hasLoyalty, hasV2, hasCustomers, hasStage5] = await Promise.all([
    tableExists(pool, 'loyalty_ledger'),
    tableExists(pool, 'sales_held_orders'),
    tableExists(pool, 'customers'),
    hasStage5SalesColumns(pool),
  ]);

  const [billsRes, itemsRes, refundsRes] = await Promise.all([
    pool.query<{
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
      order_source?: 'counter' | 'qr';
      regular_subtotal_paise?: string | null;
      guest_insight?: GuestInsightAttribution | null;
      approved_customer_discount?: ApprovedCustomerDiscount | null;
      total_paise: string;
      status: BillStatus;
      paid_at: string;
    }>(
      `SELECT b.id, b.bill_number, to_char(b.business_date, 'YYYY-MM-DD') AS business_date,
              b.channel, b.customer_id,
              ${hasCustomers ? 'c.name AS customer_name, c.phone_display AS customer_phone,' : 'NULL::text AS customer_name, NULL::text AS customer_phone,'}
              ${hasV2 ? 'b.order_type, b.subtotal_paise, b.discount_type, b.discount_input, b.discount_paise, b.packaging_charge_paise,' : ''}
              ${hasLoyalty ? 'b.loyalty_points_redeemed, b.loyalty_discount_paise,' : ''}
              ${hasStage5 ? 'b.order_source, b.regular_subtotal_paise, b.guest_insight, b.approved_customer_discount,' : ''}
              b.payment_tender, b.cash_received_paise, b.change_paise, b.total_paise, b.status, b.paid_at
       FROM sales_bills b
       ${hasCustomers ? 'LEFT JOIN customers c ON c.id = b.customer_id' : ''}
       ${billWhere}`,
      queryParam,
    ),
    pool.query<{
      id: string;
      bill_id: string;
      menu_item_id: string;
      size_id: string | null;
      item_name: string;
      size_label: string | null;
      addon_snapshot: SalesAddonSnapshot[];
      combo_snapshot: SalesComboSnapshot[];
      prep_note?: string;
      quantity: number;
      unit_price_paise: string;
      regular_unit_price_paise?: string | null;
      line_total_paise: string;
    }>(
      `SELECT id, bill_id, menu_item_id, size_id, item_name, size_label, addon_snapshot,
              combo_snapshot, ${hasV2 ? 'prep_note,' : ''} ${hasStage5 ? 'regular_unit_price_paise,' : ''} quantity, unit_price_paise, line_total_paise
       FROM sales_bill_items ${childWhere} ORDER BY id ASC`,
      queryParam,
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
       FROM sales_refunds ${childWhere}`,
      queryParam,
    ),
  ]);

  const itemsByBill = new Map<string, SalesBillItemView[]>();
  for (const row of itemsRes.rows) {
    const list = itemsByBill.get(row.bill_id) ?? [];
    list.push({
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
      regularUnitPricePaise:
        row.regular_unit_price_paise !== null && row.regular_unit_price_paise !== undefined
          ? Number(row.regular_unit_price_paise)
          : undefined,
      lineTotalPaise: Number(row.line_total_paise),
    });
    itemsByBill.set(row.bill_id, list);
  }

  const refundByBill = new Map<string, SalesRefundView>();
  for (const r of refundsRes.rows) {
    refundByBill.set(r.bill_id, {
      id: r.id,
      billId: r.bill_id,
      refundAmountPaise: Number(r.refund_amount_paise),
      refundTender: r.refund_tender,
      reason: r.reason,
      upiConfirmed: r.upi_confirmed,
      refundedAt: r.refunded_at,
    });
  }

  const billMap = new Map<string, SalesBillView>();
  for (const b of billsRes.rows) {
    const items = itemsByBill.get(b.id) ?? [];
    const itemsSum = items.reduce((s, i) => s + i.lineTotalPaise, 0);
    billMap.set(b.id, {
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
      orderSource: b.order_source ?? 'counter',
      regularSubtotalPaise:
        b.regular_subtotal_paise !== null && b.regular_subtotal_paise !== undefined
          ? Number(b.regular_subtotal_paise)
          : undefined,
      guestInsight: b.guest_insight ?? null,
      approvedCustomerDiscount: b.approved_customer_discount ?? null,
      totalPaise: Number(b.total_paise),
      status: b.status,
      paidAt: b.paid_at,
      items,
      refund: refundByBill.get(b.id) ?? null,
    });
  }

  return billIds.map((id) => billMap.get(id)).filter((b): b is SalesBillView => Boolean(b));
}

export async function loadBillById(pool: Pool, billId: string): Promise<SalesBillView | null> {
  const list = await loadBillsByIds(pool, [billId]);
  return list[0] ?? null;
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

  const [
    menu,
    customersAvailable,
    v2MigrationApplied,
    qrDiscountState,
    loyaltySettings,
    receiptState,
    statusRes,
    billsRes,
  ] = await Promise.all([
    getMenuData(pool),
    tableExists(pool, 'customers'),
    tableExists(pool, 'sales_held_orders'),
    listQrDiscountRules(pool),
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

  const stage5MigrationApplied = qrDiscountState.migrationApplied;
  const bills = await loadBillsByIds(
    pool,
    billsRes.rows.map((row) => row.id),
  );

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
      order_source?: 'counter' | 'qr';
      order_number?: string | null;
      kitchen_status?: KitchenStatus;
      cancel_reason?: string;
      guest_insight?: GuestInsightAttribution | null;
      approved_customer_discount?: ApprovedCustomerDiscount | null;
      kot_printed_lines?: KotLineSnapshot[];
      kot_print_count?: number;
      has_unprinted_changes?: boolean;
      last_guest_activity_at?: string | null;
      last_guest_note?: string;
      created_at: string;
      updated_at: string;
    }>(
      `SELECT id, ticket_label, to_char(business_date, 'YYYY-MM-DD') AS business_date,
              order_type, packaging_charge_paise, discount_type, discount_input,
              customer_id, customer_draft, items_json, estimated_total_paise,
              ${stage5MigrationApplied ? 'order_source, order_number, kitchen_status, cancel_reason, guest_insight, approved_customer_discount, kot_printed_lines, kot_print_count, has_unprinted_changes, last_guest_activity_at, last_guest_note,' : ''}
              created_at, updated_at
       FROM sales_held_orders
       ORDER BY updated_at DESC`,
    );
    const todayIst = getTodayIstDate();
    heldOrders = heldRes.rows.map((h) => {
      const itemsList = Array.isArray(h.items_json) ? h.items_json : [];
      const itemSubtotalPaise = itemsList.reduce(
        (sum, l) => sum + (l.agreedUnitPricePaise ?? l.expectedUnitPricePaise ?? 0) * l.quantity,
        0,
      );
      const regularSum = itemsList.reduce(
        (sum, l) =>
          sum +
          Math.max(
            l.agreedUnitPricePaise ?? l.expectedUnitPricePaise ?? 0,
            l.regularUnitPricePaise ?? l.expectedUnitPricePaise ?? 0,
          ) *
            l.quantity,
        0,
      );
      const eligibleDiscounts = stage5MigrationApplied
        ? evaluateEligibleQrDiscounts({
            rules: qrDiscountState.rules,
            insight: h.guest_insight ?? null,
            itemSubtotalPaise,
            menuSavingsPaise: Math.max(0, regularSum - itemSubtotalPaise),
            packagingChargePaise: h.order_type === 'takeaway' ? Number(h.packaging_charge_paise) : 0,
            todayIst,
            verifiedCustomerId: h.customer_id,
          })
        : [];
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
        items: itemsList,
        estimatedTotalPaise: Number(h.estimated_total_paise),
        orderSource: h.order_source ?? 'counter',
        orderNumber: h.order_number ?? null,
        kitchenStatus: h.kitchen_status ?? 'placed',
        cancelReason: h.cancel_reason ?? '',
        guestInsight: h.guest_insight ?? null,
        approvedCustomerDiscount: h.approved_customer_discount ?? null,
        kotPrintedLines: Array.isArray(h.kot_printed_lines) ? h.kot_printed_lines : [],
        kotPrintCount: Number(h.kot_print_count ?? 0),
        hasUnprintedChanges: Boolean(h.has_unprinted_changes),
        lastGuestActivityAt: h.last_guest_activity_at ?? null,
        lastGuestNote: h.last_guest_note ?? '',
        eligibleDiscounts,
        createdAt: h.created_at,
        updatedAt: new Date(h.updated_at).toISOString(),
      };
    });
  }

  return {
    databaseStatus: 'connected',
    migrationApplied: true,
    v2MigrationApplied,
    stage5MigrationApplied,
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
    qrDiscountRules: qrDiscountState.rules,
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
           LIMIT 200`
        : `SELECT id FROM sales_bills
           WHERE LOWER(bill_number) LIKE $1 OR LOWER(id) LIKE $1
           ORDER BY paid_at DESC
           LIMIT 200`,
      hasCustomers ? [`%${q.toLowerCase()}%`, digits, `%${digits}%`] : [`%${q.toLowerCase()}%`],
    );
  } else if (options.allDates) {
    idsRes = await pool.query<{id:string}>('SELECT id FROM sales_bills ORDER BY paid_at DESC LIMIT 500');
  } else {
    const dt = options.businessDate || getTodayIstDate();
    idsRes = await pool.query<{ id: string }>(
      `SELECT id FROM sales_bills WHERE business_date = $1 ORDER BY paid_at DESC LIMIT 100`,
      [dt],
    );
  }

  return loadBillsByIds(
    pool,
    idsRes.rows.map((r) => r.id),
  );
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

  const [hasLoyalty, hasV2, hasCustomers, hasStage5, hasStage6] = await Promise.all([
    tableExists(pool, 'loyalty_ledger'),
    tableExists(pool, 'sales_held_orders'),
    tableExists(pool, 'customers'),
    hasStage5SalesColumns(pool),
    hasStage6SalesColumns(pool),
  ]);

  const agreedLineByKey = new Map<string, CheckoutLineInput>();
  if (input.heldOrderId && hasV2) {
    const preHeld = await pool.query<{ items_json: CheckoutLineInput[] }>(
      'SELECT items_json FROM sales_held_orders WHERE id = $1',
      [input.heldOrderId],
    );
    for (const hLine of preHeld.rows[0]?.items_json ?? []) {
      if (typeof hLine.agreedUnitPricePaise === 'number') {
        agreedLineByKey.set(buildKotLineKey(hLine), hLine);
      }
    }
  }

  const itemById = new Map(menu.items.map((i) => [i.id, i]));
  const addonById = new Map(menu.addons.map((a) => [a.id, a]));
  const dailyPickById = new Map(menu.todayDailyPicks.map((dp) => [`daily-pick:${dp.id}`, dp]));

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
    regularUnitPricePaise: number;
    lineTotalPaise: number;
    offerId: string | null;
    offerHeadline: string | null;
    mascotMeta: MascotSuggestionMeta | null;
  }> = [];

  let itemSubtotalPaise = 0;
  let regularSubtotalPaise = 0;

  for (const line of input.items) {
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      throw new SalesError('Item quantity must be a positive integer.', 400);
    }

    const lineMatchKey = buildKotLineKey(line);
    const priorAgreed = agreedLineByKey.get(lineMatchKey);
    if (priorAgreed && typeof priorAgreed.agreedUnitPricePaise === 'number') {
      const unitPricePaise = priorAgreed.agreedUnitPricePaise;
      const regularUnitPricePaise = Math.max(
        unitPricePaise,
        priorAgreed.regularUnitPricePaise ?? unitPricePaise,
      );
      const lineTotalPaise = unitPricePaise * line.quantity;
      itemSubtotalPaise += lineTotalPaise;
      regularSubtotalPaise += regularUnitPricePaise * line.quantity;
      preparedLines.push({
        menuItemId: priorAgreed.itemId,
        sizeId: priorAgreed.sizeId ?? null,
        itemName: priorAgreed.itemName || 'Menu item',
        sizeLabel: priorAgreed.sizeLabel ?? null,
        addons: priorAgreed.addonsSnapshot ?? [],
        comboComponents: priorAgreed.comboComponentsSnapshot ?? [],
        prepNote: priorAgreed.prepNote?.trim() ?? '',
        quantity: line.quantity,
        unitPricePaise,
        regularUnitPricePaise,
        lineTotalPaise,
        offerId: priorAgreed.offerId ?? line.offerId ?? null,
        offerHeadline: priorAgreed.offerHeadline ?? line.offerHeadline ?? null,
        mascotMeta: priorAgreed.mascotMeta ?? line.mascotMeta ?? null,
      });
      continue;
    }

    const dailyPick = dailyPickById.get(line.itemId);
    if (dailyPick) {
      if (!dailyPick.isAvailable) {
        staleChanges.push(`${dailyPick.name} is unavailable (${dailyPick.unavailableReason || 'sold out'}).`);
        continue;
      }
      const unitPricePaise = dailyPick.sellingPricePaise;
      const regularUnitPricePaise = Math.max(unitPricePaise, dailyPick.regularPricePaise);
      if (
        typeof line.expectedUnitPricePaise === 'number' &&
        line.expectedUnitPricePaise !== unitPricePaise
      ) {
        staleChanges.push(
          `Price for ${dailyPick.name} changed from ₹${(line.expectedUnitPricePaise / 100).toFixed(2)} to ₹${(unitPricePaise / 100).toFixed(2)}.`,
        );
      }
      const lineTotalPaise = unitPricePaise * line.quantity;
      itemSubtotalPaise += lineTotalPaise;
      regularSubtotalPaise += regularUnitPricePaise * line.quantity;
      preparedLines.push({
        menuItemId: line.itemId,
        sizeId: null,
        itemName: dailyPick.name,
        sizeLabel: null,
        addons: [],
        comboComponents: dailyPick.components.map((c) => ({
          componentItemId: c.itemId,
          componentName: c.itemName,
          quantity: c.quantity,
        })),
        prepNote: line.prepNote?.trim() ?? '',
        quantity: line.quantity,
        unitPricePaise,
        regularUnitPricePaise,
        lineTotalPaise,
        offerId: line.offerId ?? null,
        offerHeadline: line.offerHeadline ?? null,
        mascotMeta: line.mascotMeta ?? null,
      });
      continue;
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
    let regularBasePaise = item.regularTotalPaise ?? item.walkInPricePaise;
    let sizeLabel: string | null = null;
    let resolvedSizeId: string | null = null;

    if (line.sizeId) {
      const size = item.sizes.find((s) => s.id === line.sizeId && !s.isArchived);
      if (!size) {
        staleChanges.push(`Selected size for ${item.name} is no longer available.`);
        continue;
      }
      basePaise = size.effectiveWalkInPaise;
      regularBasePaise = size.effectiveWalkInPaise;
      sizeLabel = size.label;
      resolvedSizeId = size.id;
    }

    let comboComponents: SalesComboSnapshot[] = item.comboComponents.map((c) => ({
      componentItemId: c.componentItemId,
      componentName: c.componentName,
      quantity: c.quantity,
    }));

    if (item.itemType === 'combo' && item.comboSlots.length > 0 && line.slotChoiceIds) {
      comboComponents = [];
      let chosenReg = 0;
      for (const slot of item.comboSlots) {
        const chosenId = line.slotChoiceIds[slot.id];
        const ch =
          (chosenId ? slot.choices.find((c) => c.itemId === chosenId) : undefined) ??
          slot.choices.find((c) => c.isDefault && c.isAvailable) ??
          slot.choices.find((c) => c.isAvailable);
        if (!ch || !ch.isAvailable) {
          staleChanges.push(`Selected option inside ${item.name} is unavailable.`);
          continue;
        }
        basePaise += ch.extraPaise;
        chosenReg += ch.regularPricePaise * slot.quantity;
        comboComponents.push({
          componentItemId: ch.itemId,
          componentName: ch.itemName,
          quantity: slot.quantity,
        });
      }
      if (chosenReg > 0) regularBasePaise = chosenReg;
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
    const regularUnitPricePaise = Math.max(unitPricePaise, regularBasePaise + addonsSumPaise);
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
    regularSubtotalPaise += regularUnitPricePaise * line.quantity;

    preparedLines.push({
      menuItemId: item.id,
      sizeId: resolvedSizeId,
      itemName: item.name,
      sizeLabel,
      addons: addonSnapshots,
      comboComponents,
      prepNote: line.prepNote?.trim() ?? '',
      quantity: line.quantity,
      unitPricePaise,
      regularUnitPricePaise,
      lineTotalPaise,
      offerId: line.offerId ?? null,
      offerHeadline: line.offerHeadline ?? null,
      mascotMeta: line.mascotMeta ?? null,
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
  const loyaltySettings = hasLoyalty ? await getLoyaltySettings(pool) : null;

  const demoActive = isDemoModeEnabled();
  const billId = input.heldOrderId || `${demoActive ? 'bill-demo-' : 'bill-'}${randomUUID()}`;
  const dateCompact = businessDate.replace(/-/g, '');

  let claimedOrderSource: 'counter' | 'qr' = 'counter';
  let claimedGuestInsight: GuestInsightAttribution | null = null;
  let claimedApprovedDiscount: ApprovedCustomerDiscount | null = null;
  let claimedGuestTokenHash: string | null = null;
  let claimedQrSessionId: string | null = null;

  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    if (input.heldOrderId) {
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [input.heldOrderId]);
      const claimed = await tx.query<{
        order_source?: 'counter' | 'qr';
        guest_insight?: GuestInsightAttribution | null;
        approved_customer_discount?: ApprovedCustomerDiscount | null;
        guest_token_hash?: string | null;
        qr_session_id?: string | null;
      }>(
        `DELETE FROM sales_held_orders WHERE id = $1
         AND date_trunc('milliseconds', updated_at) = $2::timestamptz
         RETURNING ${hasStage6 ? 'order_source, guest_insight, approved_customer_discount, guest_token_hash, qr_session_id' : hasStage5 ? 'order_source, guest_insight, approved_customer_discount, guest_token_hash' : 'id'}`,
        [input.heldOrderId, input.heldVersion],
      );
      if (!claimed.rowCount) {
        throw new SalesError(
          'Order was updated (for example, guest added items) or is no longer active. Reload before paying.',
          409,
        );
      }
      claimedOrderSource = claimed.rows[0]?.order_source ?? 'counter';
      claimedGuestInsight = claimed.rows[0]?.guest_insight ?? null;
      claimedApprovedDiscount = claimed.rows[0]?.approved_customer_discount ?? null;
      claimedGuestTokenHash = claimed.rows[0]?.guest_token_hash ?? null;
      claimedQrSessionId = claimed.rows[0]?.qr_session_id ?? null;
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
            `${demoActive ? 'cust-demo-' : 'cust-'}${randomUUID()}`,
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
    const billNumber = `${demoActive ? 'DEMO' : 'FC'}-${dateCompact}-${String(seq).padStart(4, '0')}`;

    await tx.query(
      hasStage6
        ? `INSERT INTO sales_bills (
             id, bill_number, idempotency_key, request_hash, business_date, channel,
             customer_id, order_type, subtotal_paise, discount_type, discount_input,
             discount_paise, packaging_charge_paise, payment_tender, cash_received_paise,
             change_paise, loyalty_points_redeemed, loyalty_discount_paise,
             order_source, regular_subtotal_paise, guest_insight, approved_customer_discount, guest_token_hash,
             qr_session_id, telemetry_tracked, total_paise, status
           ) VALUES ($1,$2,$3,$4,$5,'walk_in',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20::jsonb,$21::jsonb,$22,$23,$24,$25,'paid')`
        : hasStage5
          ? `INSERT INTO sales_bills (
               id, bill_number, idempotency_key, request_hash, business_date, channel,
               customer_id, order_type, subtotal_paise, discount_type, discount_input,
               discount_paise, packaging_charge_paise, payment_tender, cash_received_paise,
               change_paise, loyalty_points_redeemed, loyalty_discount_paise,
               order_source, regular_subtotal_paise, guest_insight, approved_customer_discount, guest_token_hash,
               total_paise, status
             ) VALUES ($1,$2,$3,$4,$5,'walk_in',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20::jsonb,$21::jsonb,$22,$23,'paid')`
          : hasV2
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
      hasStage6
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
            claimedOrderSource,
            regularSubtotalPaise,
            claimedGuestInsight ? JSON.stringify(claimedGuestInsight) : null,
            claimedApprovedDiscount ? JSON.stringify(claimedApprovedDiscount) : null,
            claimedGuestTokenHash,
            claimedQrSessionId,
            Boolean(claimedQrSessionId),
            payableTotalPaise,
          ]
        : hasStage5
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
              claimedOrderSource,
              regularSubtotalPaise,
              claimedGuestInsight ? JSON.stringify(claimedGuestInsight) : null,
              claimedApprovedDiscount ? JSON.stringify(claimedApprovedDiscount) : null,
              claimedGuestTokenHash,
              payableTotalPaise,
            ]
          : hasV2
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
        hasStage6
          ? `INSERT INTO sales_bill_items (
               id, bill_id, menu_item_id, size_id, item_name, size_label,
               addon_snapshot, combo_snapshot, prep_note, regular_unit_price_paise,
               offer_id, offer_headline, mascot_meta,
               quantity, unit_price_paise, line_total_paise
             ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11,$12,$13::jsonb,$14,$15,$16)`
          : hasStage5
            ? `INSERT INTO sales_bill_items (
                 id, bill_id, menu_item_id, size_id, item_name, size_label,
                 addon_snapshot, combo_snapshot, prep_note, regular_unit_price_paise,
                 quantity, unit_price_paise, line_total_paise
               ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11,$12,$13)`
            : hasV2
              ? `INSERT INTO sales_bill_items (
                   id, bill_id, menu_item_id, size_id, item_name, size_label,
                   addon_snapshot, combo_snapshot, prep_note, quantity, unit_price_paise, line_total_paise
                 ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11,$12)`
              : `INSERT INTO sales_bill_items (
                   id, bill_id, menu_item_id, size_id, item_name, size_label,
                   addon_snapshot, combo_snapshot, quantity, unit_price_paise, line_total_paise
                 ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11)`,
        hasStage6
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
              line.regularUnitPricePaise,
              line.offerId,
              line.offerHeadline,
              line.mascotMeta ? JSON.stringify(line.mascotMeta) : null,
              line.quantity,
              line.unitPricePaise,
              line.lineTotalPaise,
            ]
          : hasStage5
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
                line.regularUnitPricePaise,
                line.quantity,
                line.unitPricePaise,
                line.lineTotalPaise,
              ]
            : hasV2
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
  const demoActive = isDemoModeEnabled();
  const id = input.id?.trim() || `${demoActive ? 'hold-demo-' : 'hold-'}${draftId}`;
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

  const hasStage5 = await hasStage5SalesColumns(pool);
  const rulesState = hasStage5 ? await listQrDiscountRules(pool) : { rules: [] };
  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    // A retried first save can race with payment of the same order.
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [id]);

    let nextApprovedDiscount: ApprovedCustomerDiscount | null = null;
    let nextDiscountType: DiscountType = input.discountType === 'percent' ? 'percent' : 'flat';
    let nextDiscountInput = input.discountInput ?? 0;
    let nextEstimated = Math.max(0, Math.round(input.estimatedTotalPaise ?? 0));
    let markUnprinted = false;

    if (input.id && hasStage5) {
      const existingMeta = await tx.query<{
        kot_print_count: number;
        approved_customer_discount: ApprovedCustomerDiscount | null;
        guest_insight: GuestInsightAttribution | null;
        customer_draft: CustomerDraftInput;
      }>(
        `SELECT kot_print_count, approved_customer_discount, guest_insight, customer_draft
         FROM sales_held_orders WHERE id = $1`,
        [id],
      );
      const em = existingMeta.rows[0];
      if (em) {
        if ((Number(em.kot_print_count) || 0) > 0) {
          markUnprinted = true;
        }
        const sub = input.items.reduce(
          (s, l) => s + (l.agreedUnitPricePaise ?? l.expectedUnitPricePaise ?? 0) * l.quantity,
          0,
        );
        const regSub = input.items.reduce(
          (s, l) =>
            s +
            Math.max(
              l.agreedUnitPricePaise ?? l.expectedUnitPricePaise ?? 0,
              l.regularUnitPricePaise ?? l.expectedUnitPricePaise ?? 0,
            ) *
              l.quantity,
          0,
        );
        if (em.approved_customer_discount) {
          const rec = reconcileApprovedCustomerDiscount({
            currentApproved: em.approved_customer_discount,
            rules: rulesState.rules,
            insight: em.guest_insight,
            itemSubtotalPaise: sub,
            menuSavingsPaise: Math.max(0, regSub - sub),
            todayIst: businessDate,
          });
          nextApprovedDiscount = rec.approved;
          if (rec.approved) {
            nextDiscountType = 'flat';
            nextDiscountInput = Number((rec.approved.discountPaise / 100).toFixed(2));
            const totals = computeOrderTotals({
              itemSubtotalPaise: sub,
              orderType: input.orderType === 'takeaway' ? 'takeaway' : 'dine_in',
              packagingChargePaise: input.packagingChargePaise ?? 0,
              discountType: nextDiscountType,
              discountInput: nextDiscountInput,
            });
            nextEstimated = totals.beforeLoyaltyTotalPaise;
          }
        }
      }
    }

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
      order_source?: 'counter' | 'qr';
      order_number?: string | null;
      kitchen_status?: KitchenStatus;
      cancel_reason?: string;
      guest_insight?: GuestInsightAttribution | null;
      approved_customer_discount?: ApprovedCustomerDiscount | null;
      kot_printed_lines?: KotLineSnapshot[];
      kot_print_count?: number;
      has_unprinted_changes?: boolean;
      last_guest_activity_at?: string | null;
      last_guest_note?: string;
      created_at: string;
      updated_at: string;
    }>(
      (input.id
        ? `UPDATE sales_held_orders SET ticket_label=$2, business_date=$3, order_type=$4,
         packaging_charge_paise=$5, discount_type=$6, discount_input=$7, customer_id=$8,
         customer_draft=COALESCE(customer_draft, '{}'::jsonb) || $9::jsonb, items_json=$10::jsonb, estimated_total_paise=$11,
         ${hasStage5 ? 'approved_customer_discount=$13::jsonb, has_unprinted_changes = CASE WHEN $14 THEN TRUE ELSE has_unprinted_changes END,' : ''}
         updated_at=GREATEST(clock_timestamp(),updated_at+interval '1 millisecond')
         WHERE id=$1 AND date_trunc('milliseconds',updated_at)=$12::timestamptz`
        : `INSERT INTO sales_held_orders (
         id, ticket_label, business_date, order_type, packaging_charge_paise,
         discount_type, discount_input, customer_id, customer_draft, items_json,
         estimated_total_paise, updated_at
       ) SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,NOW()
         WHERE NOT EXISTS (SELECT 1 FROM sales_bills WHERE id=$1)
         ON CONFLICT(id) DO NOTHING`) +
        `
       RETURNING id, ticket_label, to_char(business_date, 'YYYY-MM-DD') AS business_date,
                 order_type, packaging_charge_paise, discount_type, discount_input,
                 customer_id, customer_draft, items_json, estimated_total_paise,
                 ${hasStage5 ? 'order_source, order_number, kitchen_status, cancel_reason, guest_insight, approved_customer_discount, kot_printed_lines, kot_print_count, has_unprinted_changes, last_guest_activity_at, last_guest_note,' : ''}
                 created_at, updated_at`,
      [
        id,
        label,
        businessDate,
        input.orderType === 'takeaway' ? 'takeaway' : 'dine_in',
        input.orderType === 'takeaway' ? Math.max(0, Math.round(input.packagingChargePaise ?? 0)) : 0,
        nextDiscountType,
        nextDiscountInput,
        input.customerId ?? null,
        JSON.stringify(input.customerDraft ?? {}),
        JSON.stringify(input.items),
        nextEstimated,
        ...(input.id
          ? hasStage5
            ? [
                input.heldVersion,
                nextApprovedDiscount ? JSON.stringify(nextApprovedDiscount) : null,
                markUnprinted,
              ]
            : [input.heldVersion]
          : []),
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
      orderSource: h.order_source ?? 'counter',
      orderNumber: h.order_number ?? null,
      kitchenStatus: h.kitchen_status ?? 'placed',
      cancelReason: h.cancel_reason ?? '',
      guestInsight: h.guest_insight ?? null,
      approvedCustomerDiscount: h.approved_customer_discount ?? null,
      kotPrintedLines: Array.isArray(h.kot_printed_lines) ? h.kot_printed_lines : [],
      kotPrintCount: Number(h.kot_print_count ?? 0),
      hasUnprintedChanges: Boolean(h.has_unprinted_changes),
      lastGuestActivityAt: h.last_guest_activity_at ?? null,
      lastGuestNote: h.last_guest_note ?? '',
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
  const hasStage5 = await hasStage5SalesColumns(pool);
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
    order_source?: 'counter' | 'qr';
    order_number?: string | null;
    kitchen_status?: KitchenStatus;
    cancel_reason?: string;
    guest_insight?: GuestInsightAttribution | null;
    approved_customer_discount?: ApprovedCustomerDiscount | null;
    kot_printed_lines?: KotLineSnapshot[];
    kot_print_count?: number;
    has_unprinted_changes?: boolean;
    last_guest_activity_at?: string | null;
    last_guest_note?: string;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT id, ticket_label, to_char(business_date, 'YYYY-MM-DD') AS business_date,
            order_type, packaging_charge_paise, discount_type, discount_input,
            customer_id, customer_draft, items_json, estimated_total_paise,
            ${hasStage5 ? 'order_source, order_number, kitchen_status, cancel_reason, guest_insight, approved_customer_discount, kot_printed_lines, kot_print_count, has_unprinted_changes, last_guest_activity_at, last_guest_note,' : ''}
            created_at, updated_at
     FROM sales_held_orders WHERE id = $1`,
    [heldId],
  );
  const h = res.rows[0];
  if (!h) throw new SalesError('Held order not found.', 404);

  const [menu, qrDiscountState] = await Promise.all([
    getMenuData(pool),
    hasStage5 ? listQrDiscountRules(pool) : Promise.resolve({ rules: [], migrationApplied: false }),
  ]);
  const itemById = new Map(menu.items.map((i) => [i.id, i]));
  const addonById = new Map(menu.addons.map((a) => [a.id, a]));
  const staleChanges: string[] = [];

  for (const line of h.items_json ?? []) {
    if (typeof line.agreedUnitPricePaise === 'number') continue;
    if (line.itemId.startsWith('daily-pick:')) continue;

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

  const itemsList = Array.isArray(h.items_json) ? h.items_json : [];
  const itemSubtotal = itemsList.reduce(
    (s, l) => s + (l.agreedUnitPricePaise ?? l.expectedUnitPricePaise ?? 0) * l.quantity,
    0,
  );
  const regSubtotal = itemsList.reduce(
    (s, l) =>
      s +
      Math.max(
        l.agreedUnitPricePaise ?? l.expectedUnitPricePaise ?? 0,
        l.regularUnitPricePaise ?? l.expectedUnitPricePaise ?? 0,
      ) *
        l.quantity,
    0,
  );
  const eligibleDiscounts = hasStage5
    ? evaluateEligibleQrDiscounts({
        rules: qrDiscountState.rules,
        insight: h.guest_insight ?? null,
        itemSubtotalPaise: itemSubtotal,
        menuSavingsPaise: Math.max(0, regSubtotal - itemSubtotal),
        packagingChargePaise: h.order_type === 'takeaway' ? Number(h.packaging_charge_paise) : 0,
        todayIst: getTodayIstDate(),
        verifiedCustomerId: h.customer_id,
      })
    : [];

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
      items: itemsList,
      estimatedTotalPaise: Number(h.estimated_total_paise),
      orderSource: h.order_source ?? 'counter',
      orderNumber: h.order_number ?? null,
      kitchenStatus: h.kitchen_status ?? 'placed',
      cancelReason: h.cancel_reason ?? '',
      guestInsight: h.guest_insight ?? null,
      approvedCustomerDiscount: h.approved_customer_discount ?? null,
      kotPrintedLines: Array.isArray(h.kot_printed_lines) ? h.kot_printed_lines : [],
      kotPrintCount: Number(h.kot_print_count ?? 0),
      hasUnprintedChanges: Boolean(h.has_unprinted_changes),
      lastGuestActivityAt: h.last_guest_activity_at ?? null,
      lastGuestNote: h.last_guest_note ?? '',
      eligibleDiscounts,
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
