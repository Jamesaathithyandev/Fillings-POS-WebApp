import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { checkDatabaseHealth, tableExists } from '../../database';
import { getCustomerLoyalty } from '../loyalty/service';
import type {
  BillStatus,
  PaymentTender,
  SalesAddonSnapshot,
  SalesBillView,
  SalesComboSnapshot,
} from '../sales/types';
import type {
  CustomerDirectoryPayload,
  CustomerDirectoryRow,
  CustomerHistoryPayload,
  CustomerProfile,
} from './types';

export class CustomerError extends Error {
  statusCode: number;
  code?: string;
  existingCustomer?: CustomerProfile;

  constructor(
    message: string,
    statusCode = 400,
    code?: string,
    existingCustomer?: CustomerProfile,
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.existingCustomer = existingCustomer;
  }
}

export function normalizeIndianMobile(raw: string): { normalized: string; display: string } {
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  if (!/^[6-9]\d{9}$/.test(digits)) {
    throw new CustomerError('Enter a valid 10-digit Indian mobile number.');
  }
  return {
    normalized: digits,
    display: `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`,
  };
}

export function normalizePhoneDigitsForSearch(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length > 10 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits;
}

export async function lookupCustomers(pool: Pool, rawQuery: string): Promise<CustomerProfile[]> {
  const hasTable = await tableExists(pool, 'customers');
  if (!hasTable) return [];

  const hasLoyalty = await tableExists(pool, 'loyalty_ledger');
  const q = rawQuery.trim();
  if (!q) return [];

  const phoneDigits = normalizePhoneDigitsForSearch(q);
  const res = await pool.query<{
    id: string;
    name: string;
    phone_display: string;
    phone_normalized: string;
    notes: string;
    created_at: string;
    loyalty_balance: string;
    last_visit_date: string | null;
  }>(
    hasLoyalty
      ? `SELECT c.id, c.name, c.phone_display, c.phone_normalized, c.notes, c.created_at,
                COALESCE((SELECT SUM(l.points_delta) FROM loyalty_ledger l WHERE l.customer_id = c.id), 0)::bigint AS loyalty_balance,
                to_char((SELECT MAX(b.business_date) FROM sales_bills b WHERE b.customer_id = c.id AND b.status = 'paid'), 'YYYY-MM-DD') AS last_visit_date
         FROM customers c
         WHERE LOWER(c.name) LIKE $1
            OR ($2 <> '' AND c.phone_normalized LIKE $3)
         ORDER BY CASE WHEN c.phone_normalized = $2 THEN 0 ELSE 1 END, c.name ASC
         LIMIT 10`
      : `SELECT c.id, c.name, c.phone_display, c.phone_normalized, c.notes, c.created_at,
                0::bigint AS loyalty_balance,
                to_char((SELECT MAX(b.business_date) FROM sales_bills b WHERE b.customer_id = c.id AND b.status = 'paid'), 'YYYY-MM-DD') AS last_visit_date
         FROM customers c
         WHERE LOWER(c.name) LIKE $1
            OR ($2 <> '' AND c.phone_normalized LIKE $3)
         ORDER BY CASE WHEN c.phone_normalized = $2 THEN 0 ELSE 1 END, c.name ASC
         LIMIT 10`,
    [`%${q.toLowerCase()}%`, phoneDigits, `%${phoneDigits}%`],
  );

  return res.rows.map((r) => ({
    id: r.id,
    name: r.name,
    phoneDisplay: r.phone_display,
    phoneNormalized: r.phone_normalized,
    notes: r.notes,
    createdAt: r.created_at,
    loyaltyBalance: Number(r.loyalty_balance),
    lastVisitDate: r.last_visit_date,
  }));
}

export async function createCustomer(
  pool: Pool,
  input: { name: string; phone: string; notes?: string },
): Promise<CustomerProfile> {
  const name = input.name?.trim();
  if (!name) {
    throw new CustomerError('Customer name is required.');
  }
  const { normalized, display } = normalizeIndianMobile(input.phone || '');

  const existingRes = await pool.query<{
    id: string;
    name: string;
    phone_display: string;
    phone_normalized: string;
    notes: string;
    created_at: string;
  }>(
    `SELECT id, name, phone_display, phone_normalized, notes, created_at
     FROM customers WHERE phone_normalized = $1`,
    [normalized],
  );

  if (existingRes.rows[0]) {
    const e = existingRes.rows[0];
    throw new CustomerError(
      `Customer "${e.name}" already has this phone number.`,
      409,
      'DUPLICATE_PHONE',
      {
        id: e.id,
        name: e.name,
        phoneDisplay: e.phone_display,
        phoneNormalized: e.phone_normalized,
        notes: e.notes,
        createdAt: e.created_at,
      },
    );
  }

  const id = `cust-${randomUUID()}`;
  const res = await pool.query<{
    id: string;
    name: string;
    phone_display: string;
    phone_normalized: string;
    notes: string;
    created_at: string;
  }>(
    `INSERT INTO customers (id, name, phone_display, phone_normalized, notes)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, name, phone_display, phone_normalized, notes, created_at`,
    [id, name, display, normalized, input.notes?.trim() ?? ''],
  );

  const r = res.rows[0];
  return {
    id: r.id,
    name: r.name,
    phoneDisplay: r.phone_display,
    phoneNormalized: r.phone_normalized,
    notes: r.notes,
    createdAt: r.created_at,
  };
}

export async function getCustomerDirectory(
  pool: Pool | null,
  search?: string,
): Promise<CustomerDirectoryPayload> {
  const health = await checkDatabaseHealth(pool);
  if (!health.connected || !pool) {
    return {
      databaseStatus: 'unavailable',
      migrationApplied: false,
      customers: [],
      note: health.reason || 'Postgres database is unavailable.',
    };
  }

  const hasCustomers = await tableExists(pool, 'customers');
  if (!hasCustomers) {
    return {
      databaseStatus: 'connected',
      migrationApplied: false,
      customers: [],
      note: 'Customer tables are not migrated yet. Run npm run migrate with DIRECT_URL.',
    };
  }

  const q = search?.trim() ?? '';
  const phoneDigits = normalizePhoneDigitsForSearch(q);

  const res = await pool.query<{
    id: string;
    name: string;
    phone_display: string;
    phone_normalized: string;
    notes: string;
    created_at: string;
    visit_days: string;
    linked_bills: string;
    total_spend_paise: string;
    last_visit_date: string | null;
  }>(
    `SELECT
       c.id, c.name, c.phone_display, c.phone_normalized, c.notes, c.created_at,
       COUNT(DISTINCT CASE WHEN b.status = 'paid' THEN b.business_date END)::bigint AS visit_days,
       COUNT(CASE WHEN b.status = 'paid' THEN 1 END)::bigint AS linked_bills,
       COALESCE(SUM(CASE WHEN b.status = 'paid' THEN b.total_paise ELSE 0 END), 0)::bigint AS total_spend_paise,
       to_char(MAX(CASE WHEN b.status = 'paid' THEN b.business_date END), 'YYYY-MM-DD') AS last_visit_date
     FROM customers c
     LEFT JOIN sales_bills b ON b.customer_id = c.id
     WHERE ($1 = '' OR LOWER(c.name) LIKE $2 OR ($3 <> '' AND c.phone_normalized LIKE $4))
     GROUP BY c.id
     ORDER BY visit_days DESC, total_spend_paise DESC, c.name ASC`,
    [q, `%${q.toLowerCase()}%`, phoneDigits, `%${phoneDigits}%`],
  );

  const customers: CustomerDirectoryRow[] = res.rows.map((r) => {
    const linkedBills = Number(r.linked_bills);
    const totalSpendPaise = Number(r.total_spend_paise);
    return {
      id: r.id,
      name: r.name,
      phoneDisplay: r.phone_display,
      phoneNormalized: r.phone_normalized,
      notes: r.notes,
      createdAt: r.created_at,
      visitDays: Number(r.visit_days),
      linkedBills,
      totalSpendPaise,
      avgBillPaise: linkedBills > 0 ? Math.round(totalSpendPaise / linkedBills) : null,
      lastVisitDate: r.last_visit_date,
    };
  });

  return {
    databaseStatus: 'connected',
    migrationApplied: true,
    customers,
  };
}

export async function getCustomerHistory(
  pool: Pool,
  customerId: string,
): Promise<CustomerHistoryPayload | null> {
  const dir = await getCustomerDirectory(pool);
  const customer = dir.customers.find((c) => c.id === customerId);
  if (!customer) return null;

  const billsRes = await pool.query<{
    id: string;
    bill_number: string;
    business_date: string;
    channel: 'walk_in';
    customer_id: string | null;
    payment_tender: PaymentTender;
    cash_received_paise: string | null;
    change_paise: string | null;
    total_paise: string;
    status: BillStatus;
    paid_at: string;
    ref_id: string | null;
    ref_amount_paise: string | null;
    ref_tender: PaymentTender | null;
    ref_reason: string | null;
    ref_upi_confirmed: boolean | null;
    ref_at: string | null;
  }>(
    `SELECT
       b.id, b.bill_number, to_char(b.business_date, 'YYYY-MM-DD') AS business_date,
       b.channel, b.customer_id, b.payment_tender, b.cash_received_paise, b.change_paise,
       b.total_paise, b.status, b.paid_at,
       r.id AS ref_id, r.refund_amount_paise AS ref_amount_paise,
       r.refund_tender AS ref_tender, r.reason AS ref_reason,
       r.upi_confirmed AS ref_upi_confirmed, r.refunded_at AS ref_at
     FROM sales_bills b
     LEFT JOIN sales_refunds r ON r.bill_id = b.id
     WHERE b.customer_id = $1
     ORDER BY b.paid_at DESC`,
    [customerId],
  );

  const billIds = billsRes.rows.map((b) => b.id);
  const itemsByBill = new Map<string, SalesBillView['items']>();

  if (billIds.length > 0) {
    const itemsRes = await pool.query<{
      id: string;
      bill_id: string;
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
      `SELECT id, bill_id, menu_item_id, size_id, item_name, size_label,
              addon_snapshot, combo_snapshot, quantity, unit_price_paise, line_total_paise
       FROM sales_bill_items
       WHERE bill_id = ANY($1::text[])
       ORDER BY id ASC`,
      [billIds],
    );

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
        prepNote: '',
        quantity: row.quantity,
        unitPricePaise: Number(row.unit_price_paise),
        lineTotalPaise: Number(row.line_total_paise),
      });
      itemsByBill.set(row.bill_id, list);
    }
  }

  const bills: SalesBillView[] = billsRes.rows.map((b) => ({
    id: b.id,
    billNumber: b.bill_number,
    businessDate: b.business_date,
    channel: 'walk_in',
    customerId: b.customer_id,
    customerName: customer.name,
    customerPhone: customer.phoneDisplay,
    orderType: 'dine_in',
    subtotalPaise: Number(b.total_paise),
    discountType: 'flat',
    discountInput: 0,
    discountPaise: 0,
    packagingChargePaise: 0,
    paymentTender: b.payment_tender,
    cashReceivedPaise: b.cash_received_paise !== null ? Number(b.cash_received_paise) : null,
    changePaise: b.change_paise !== null ? Number(b.change_paise) : null,
    loyaltyPointsRedeemed: 0,
    loyaltyDiscountPaise: 0,
    totalPaise: Number(b.total_paise),
    status: b.status,
    paidAt: b.paid_at,
    items: itemsByBill.get(b.id) ?? [],
    refund: b.ref_id
      ? {
          id: b.ref_id,
          billId: b.id,
          refundAmountPaise: Number(b.ref_amount_paise ?? 0),
          refundTender: b.ref_tender ?? 'cash',
          reason: b.ref_reason ?? '',
          upiConfirmed: Boolean(b.ref_upi_confirmed),
          refundedAt: b.ref_at ?? '',
        }
      : null,
  }));

  const loyalty = await getCustomerLoyalty(pool, customerId);
  return { customer: { ...customer, loyaltyBalance: loyalty.pointsBalance }, bills, loyalty };
}
