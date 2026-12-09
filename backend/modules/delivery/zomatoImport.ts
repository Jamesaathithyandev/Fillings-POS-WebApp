import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { checkDatabaseHealth, tableExists } from '../../database';
import { DeliveryError, getTodayIstDate } from './service';
import type {
  DeliveryPlatformSetting,
  ZomatoImportReceipt,
  ZomatoOrderRecord,
  ZomatoWorkspacePayload,
} from './types';

function assertText(v: unknown, label: string, maxLen = 2000): string {
  if (typeof v !== 'string') throw new DeliveryError(`${label} must be text.`);
  const trimmed = v.trim();
  if (trimmed.length > maxLen) throw new DeliveryError(`${label} exceeds ${maxLen} characters.`);
  return trimmed;
}

function assertNonNegInt(v: unknown, label: string): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) {
    throw new DeliveryError(`${label} must be a non-negative integer in paise.`);
  }
  return v;
}

function assertNullableNonNegInt(v: unknown, label: string): number | null {
  if (v === null || v === undefined) return null;
  return assertNonNegInt(v, label);
}

function assertNullableNonNegNum(v: unknown, label: string): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
    throw new DeliveryError(`${label} must be a valid non-negative number.`);
  }
  return Math.round(v * 100) / 100;
}

function validateOrderRow(row: unknown, idx: number): ZomatoOrderRecord {
  if (!row || typeof row !== 'object') {
    throw new DeliveryError(`Invalid order payload at row ${idx + 1}.`);
  }
  const r = row as Record<string, unknown>;
  const orderId = assertText(r.orderId, `Row ${idx + 1} Order ID`, 100);
  if (!orderId) throw new DeliveryError(`Row ${idx + 1}: Order ID is required.`);

  const businessDate = assertText(r.businessDate, `Order ${orderId} Business Date`, 20);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(businessDate)) {
    throw new DeliveryError(`Order ${orderId}: Valid YYYY-MM-DD business date is required.`);
  }

  const orderPlacedAtRaw = assertText(r.orderPlacedAtRaw, `Order ${orderId} Order Placed At`, 120);
  const placedAtIso = assertText(r.placedAtIso, `Order ${orderId} placed timestamp`, 60);
  if (!orderPlacedAtRaw || !Number.isFinite(Date.parse(placedAtIso))) {
    throw new DeliveryError(`Order ${orderId}: Valid Order Placed At timestamp is required.`);
  }

  return {
    restaurantId: assertText(r.restaurantId ?? '', 'Restaurant ID', 64),
    restaurantName: assertText(r.restaurantName ?? '', 'Restaurant name', 200),
    subzone: assertText(r.subzone ?? '', 'Subzone', 160),
    city: assertText(r.city ?? '', 'City', 160),
    orderId,
    orderPlacedAtRaw,
    placedAtIso,
    businessDate,
    orderStatus: assertText(r.orderStatus ?? '', 'Order Status', 100),
    deliveryMode: assertText(r.deliveryMode ?? '', 'Delivery', 120),
    distance: assertText(r.distance ?? '', 'Distance', 60),
    itemsInOrder: assertText(r.itemsInOrder ?? '', 'Items in order', 4000),
    instructions: assertText(r.instructions ?? '', 'Instructions', 2000),
    discountConstruct: assertText(r.discountConstruct ?? '', 'Discount construct', 300),
    billSubtotalPaise: assertNonNegInt(r.billSubtotalPaise, `Order ${orderId} Bill subtotal`),
    packagingChargesPaise: assertNonNegInt(
      r.packagingChargesPaise,
      `Order ${orderId} Packaging charges`,
    ),
    restaurantDiscountPromoPaise: assertNonNegInt(
      r.restaurantDiscountPromoPaise,
      `Order ${orderId} Restaurant discount (Promo)`,
    ),
    restaurantDiscountFlatPaise: assertNonNegInt(
      r.restaurantDiscountFlatPaise,
      `Order ${orderId} Restaurant discount (Flat offs)`,
    ),
    goldDiscountPaise: assertNonNegInt(r.goldDiscountPaise, `Order ${orderId} Gold discount`),
    brandPackDiscountPaise: assertNonNegInt(
      r.brandPackDiscountPaise,
      `Order ${orderId} Brand pack discount`,
    ),
    totalPaise: assertNonNegInt(r.totalPaise, `Order ${orderId} Total`),
    rating: assertNullableNonNegNum(r.rating ?? null, `Order ${orderId} Rating`),
    review: assertText(r.review ?? '', 'Review', 4000),
    cancellationRejectionReason: assertText(
      r.cancellationRejectionReason ?? '',
      'Cancellation / Rejection reason',
      1000,
    ),
    restaurantCompensationPaise: assertNullableNonNegInt(
      r.restaurantCompensationPaise ?? null,
      `Order ${orderId} Restaurant compensation`,
    ),
    restaurantPenaltyPaise: assertNullableNonNegInt(
      r.restaurantPenaltyPaise ?? null,
      `Order ${orderId} Restaurant penalty`,
    ),
    kptDurationMinutes: assertNullableNonNegNum(
      r.kptDurationMinutes ?? null,
      `Order ${orderId} KPT duration`,
    ),
    riderWaitTimeMinutes: assertNullableNonNegNum(
      r.riderWaitTimeMinutes ?? null,
      `Order ${orderId} Rider wait time`,
    ),
    orderReadyMarked: assertText(r.orderReadyMarked ?? '', 'Order Ready Marked', 120),
    customerComplaintTag: assertText(
      r.customerComplaintTag ?? '',
      'Customer complaint tag',
      300,
    ),
    customerId: assertText(r.customerId ?? '', 'Customer ID', 200),
    customerPhone: assertText(r.customerPhone ?? '', 'Customer Phone', 80),
  };
}

export async function getZomatoWorkspace(
  pool: Pool | null,
  requestedMonth?: string,
): Promise<ZomatoWorkspacePayload> {
  const todayIst = getTodayIstDate();
  const month =
    requestedMonth === 'all'
      ? 'all'
      : requestedMonth && /^\d{4}-\d{2}$/.test(requestedMonth)
        ? requestedMonth
        : todayIst.slice(0, 7);

  const defaultSetting: DeliveryPlatformSetting = {
    platform: 'zomato',
    label: 'Zomato',
    isActive: true,
    startDate: todayIst,
  };

  const health = await checkDatabaseHealth(pool);
  if (!health.connected || !pool) {
    return {
      databaseStatus: 'unavailable',
      migrationApplied: false,
      todayIst,
      month,
      availableMonths: [],
      setting: defaultSetting,
      orders: [],
      imports: [],
      note: health.reason || 'Postgres database is unavailable.',
    };
  }

  const [hasZomato, hasDeliverySettings] = await Promise.all([
    tableExists(pool, 'zomato_orders'),
    tableExists(pool, 'delivery_platform_settings'),
  ]);

  let setting = defaultSetting;
  if (hasDeliverySettings) {
    const platRes = await pool.query<{ is_active: boolean; start_date: string }>(
      `SELECT is_active, to_char(start_date, 'YYYY-MM-DD') AS start_date
       FROM delivery_platform_settings WHERE platform = 'zomato'`,
    );
    if (platRes.rows[0]) {
      setting = {
        platform: 'zomato',
        label: 'Zomato',
        isActive: platRes.rows[0].is_active,
        startDate: platRes.rows[0].start_date,
      };
    }
  }

  if (!hasZomato) {
    return {
      databaseStatus: 'connected',
      migrationApplied: false,
      todayIst,
      month,
      availableMonths: [],
      setting,
      orders: [],
      imports: [],
      note: 'Zomato Order History tables are not migrated yet. Run npm run migrate with DIRECT_URL (migration 024).',
    };
  }

  const [monthsRes, importsRes, ordersRes] = await Promise.all([
    pool.query<{ month: string }>(
      `SELECT DISTINCT to_char(business_date, 'YYYY-MM') AS month
       FROM zomato_orders
       ORDER BY month DESC`,
    ),
    pool.query<{
      id: string;
      filename: string;
      sheet_name: string;
      row_count: number;
      inserted_count: number;
      updated_count: number;
      date_min: string | null;
      date_max: string | null;
      total_paise: string;
      created_at: string;
    }>(
      `SELECT id, filename, sheet_name, row_count, inserted_count, updated_count,
              to_char(date_min, 'YYYY-MM-DD') AS date_min,
              to_char(date_max, 'YYYY-MM-DD') AS date_max,
              total_paise, created_at
       FROM zomato_order_imports
       ORDER BY created_at DESC
       LIMIT 25`,
    ),
    pool.query<{
      restaurant_id: string;
      restaurant_name: string;
      subzone: string;
      city: string;
      order_id: string;
      order_placed_at_raw: string;
      placed_at_iso: string;
      business_date: string;
      order_status: string;
      delivery_mode: string;
      distance: string;
      items_in_order: string;
      instructions: string;
      discount_construct: string;
      bill_subtotal_paise: string;
      packaging_charges_paise: string;
      restaurant_discount_promo_paise: string;
      restaurant_discount_flat_paise: string;
      gold_discount_paise: string;
      brand_pack_discount_paise: string;
      total_paise: string;
      rating: string | null;
      review: string;
      cancellation_rejection_reason: string;
      restaurant_compensation_paise: string | null;
      restaurant_penalty_paise: string | null;
      kpt_duration_minutes: string | null;
      rider_wait_time_minutes: string | null;
      order_ready_marked: string;
      customer_complaint_tag: string;
      customer_id: string;
      customer_phone: string;
      updated_at: string;
    }>(
      `SELECT restaurant_id, restaurant_name, subzone, city, order_id, order_placed_at_raw,
              placed_at_ist::text AS placed_at_iso,
              to_char(business_date, 'YYYY-MM-DD') AS business_date,
              order_status, delivery_mode, distance, items_in_order, instructions,
              discount_construct, bill_subtotal_paise, packaging_charges_paise,
              restaurant_discount_promo_paise, restaurant_discount_flat_paise,
              gold_discount_paise, brand_pack_discount_paise, total_paise,
              rating::text, review, cancellation_rejection_reason,
              restaurant_compensation_paise, restaurant_penalty_paise,
              kpt_duration_minutes::text, rider_wait_time_minutes::text,
              order_ready_marked, customer_complaint_tag, customer_id, customer_phone,
              updated_at::text
       FROM zomato_orders
       WHERE ($1 = 'all' OR to_char(business_date, 'YYYY-MM') = $1)
       ORDER BY placed_at_ist DESC, order_id DESC
       LIMIT 3000`,
      [month],
    ),
  ]);

  const imports: ZomatoImportReceipt[] = importsRes.rows.map((r) => ({
    id: r.id,
    filename: r.filename,
    sheetName: r.sheet_name,
    rowCount: r.row_count,
    insertedCount: r.inserted_count,
    updatedCount: r.updated_count,
    dateMin: r.date_min,
    dateMax: r.date_max,
    totalPaise: Number(r.total_paise),
    createdAt: r.created_at,
  }));

  const orders: ZomatoOrderRecord[] = ordersRes.rows.map((r) => ({
    restaurantId: r.restaurant_id,
    restaurantName: r.restaurant_name,
    subzone: r.subzone,
    city: r.city,
    orderId: r.order_id,
    orderPlacedAtRaw: r.order_placed_at_raw,
    placedAtIso: r.placed_at_iso,
    businessDate: r.business_date,
    orderStatus: r.order_status,
    deliveryMode: r.delivery_mode,
    distance: r.distance,
    itemsInOrder: r.items_in_order,
    instructions: r.instructions,
    discountConstruct: r.discount_construct,
    billSubtotalPaise: Number(r.bill_subtotal_paise),
    packagingChargesPaise: Number(r.packaging_charges_paise),
    restaurantDiscountPromoPaise: Number(r.restaurant_discount_promo_paise),
    restaurantDiscountFlatPaise: Number(r.restaurant_discount_flat_paise),
    goldDiscountPaise: Number(r.gold_discount_paise),
    brandPackDiscountPaise: Number(r.brand_pack_discount_paise),
    totalPaise: Number(r.total_paise),
    rating: r.rating !== null ? Number(r.rating) : null,
    review: r.review,
    cancellationRejectionReason: r.cancellation_rejection_reason,
    restaurantCompensationPaise:
      r.restaurant_compensation_paise !== null ? Number(r.restaurant_compensation_paise) : null,
    restaurantPenaltyPaise:
      r.restaurant_penalty_paise !== null ? Number(r.restaurant_penalty_paise) : null,
    kptDurationMinutes: r.kpt_duration_minutes !== null ? Number(r.kpt_duration_minutes) : null,
    riderWaitTimeMinutes:
      r.rider_wait_time_minutes !== null ? Number(r.rider_wait_time_minutes) : null,
    orderReadyMarked: r.order_ready_marked,
    customerComplaintTag: r.customer_complaint_tag,
    customerId: r.customer_id,
    customerPhone: r.customer_phone,
    updatedAt: r.updated_at,
  }));

  return {
    databaseStatus: 'connected',
    migrationApplied: true,
    todayIst,
    month,
    availableMonths: monthsRes.rows.map((m) => m.month),
    setting,
    orders,
    imports,
  };
}

export async function importZomatoOrders(
  pool: Pool,
  input: { filename?: unknown; sheetName?: unknown; rows?: unknown },
): Promise<{
  importId: string;
  totalProcessed: number;
  insertedCount: number;
  updatedCount: number;
  syncedDates: string[];
  totalPaise: number;
}> {
  if (!(await tableExists(pool, 'zomato_orders'))) {
    throw new DeliveryError('Apply migration 024 to enable Zomato order history imports.', 400);
  }

  const filename = assertText(input.filename ?? '', 'Filename', 255);
  if (!filename) throw new DeliveryError('Workbook filename is required.');
  const sheetName = assertText(input.sheetName ?? '', 'Sheet name', 120);

  if (!Array.isArray(input.rows) || input.rows.length === 0 || input.rows.length > 5000) {
    throw new DeliveryError('Upload a sheet with 1 to 5,000 Zomato order rows.');
  }

  const parsedRows = input.rows.map((row, idx) => validateOrderRow(row, idx));
  // Deduplicate within the same file by orderId (later row wins)
  const dedupedMap = new Map<string, ZomatoOrderRecord>();
  for (const row of parsedRows) {
    dedupedMap.set(row.orderId, row);
  }
  const orders = Array.from(dedupedMap.values());

  let totalPaise = 0;
  let dateMin = orders[0].businessDate;
  let dateMax = orders[0].businessDate;
  const touchedDatesSet = new Set<string>();
  for (const o of orders) {
    totalPaise += o.totalPaise;
    if (o.businessDate < dateMin) dateMin = o.businessDate;
    if (o.businessDate > dateMax) dateMax = o.businessDate;
    touchedDatesSet.add(o.businessDate);
  }

  const todayIst = getTodayIstDate();
  const touchedDates = Array.from(touchedDatesSet).sort();
  const hasDailyReports = await tableExists(pool, 'delivery_daily_reports');
  const importId = `zimp-${randomUUID()}`;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const orderIds = orders.map((o) => o.orderId);
    const existingRes = await client.query<{ order_id: string }>(
      `SELECT order_id FROM zomato_orders WHERE order_id = ANY($1::text[])`,
      [orderIds],
    );
    const existingSet = new Set(existingRes.rows.map((r) => r.order_id));
    const updatedCount = existingSet.size;
    const insertedCount = orders.length - updatedCount;

    await client.query(
      `INSERT INTO zomato_order_imports (
         id, filename, sheet_name, row_count, inserted_count, updated_count,
         date_min, date_max, total_paise
       ) VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8::date, $9)`,
      [
        importId,
        filename,
        sheetName,
        orders.length,
        insertedCount,
        updatedCount,
        dateMin,
        dateMax,
        totalPaise,
      ],
    );

    const payloadJson = JSON.stringify(
      orders.map((o) => ({
        order_id: o.orderId,
        restaurant_id: o.restaurantId,
        restaurant_name: o.restaurantName,
        subzone: o.subzone,
        city: o.city,
        order_placed_at_raw: o.orderPlacedAtRaw,
        placed_at_ist: o.placedAtIso,
        business_date: o.businessDate,
        order_status: o.orderStatus,
        delivery_mode: o.deliveryMode,
        distance: o.distance,
        items_in_order: o.itemsInOrder,
        instructions: o.instructions,
        discount_construct: o.discountConstruct,
        bill_subtotal_paise: o.billSubtotalPaise,
        packaging_charges_paise: o.packagingChargesPaise,
        restaurant_discount_promo_paise: o.restaurantDiscountPromoPaise,
        restaurant_discount_flat_paise: o.restaurantDiscountFlatPaise,
        gold_discount_paise: o.goldDiscountPaise,
        brand_pack_discount_paise: o.brandPackDiscountPaise,
        total_paise: o.totalPaise,
        rating: o.rating,
        review: o.review,
        cancellation_rejection_reason: o.cancellationRejectionReason,
        restaurant_compensation_paise: o.restaurantCompensationPaise,
        restaurant_penalty_paise: o.restaurantPenaltyPaise,
        kpt_duration_minutes: o.kptDurationMinutes,
        rider_wait_time_minutes: o.riderWaitTimeMinutes,
        order_ready_marked: o.orderReadyMarked,
        customer_complaint_tag: o.customerComplaintTag,
        customer_id: o.customerId,
        customer_phone: o.customerPhone,
        import_id: importId,
      })),
    );

    await client.query(
      `INSERT INTO zomato_orders (
         order_id, restaurant_id, restaurant_name, subzone, city,
         order_placed_at_raw, placed_at_ist, business_date, order_status, delivery_mode,
         distance, items_in_order, instructions, discount_construct,
         bill_subtotal_paise, packaging_charges_paise, restaurant_discount_promo_paise,
         restaurant_discount_flat_paise, gold_discount_paise, brand_pack_discount_paise,
         total_paise, rating, review, cancellation_rejection_reason,
         restaurant_compensation_paise, restaurant_penalty_paise, kpt_duration_minutes,
         rider_wait_time_minutes, order_ready_marked, customer_complaint_tag,
         customer_id, customer_phone, import_id, updated_at
       )
       SELECT
         order_id, restaurant_id, restaurant_name, subzone, city,
         order_placed_at_raw, placed_at_ist, business_date, order_status, delivery_mode,
         distance, items_in_order, instructions, discount_construct,
         bill_subtotal_paise, packaging_charges_paise, restaurant_discount_promo_paise,
         restaurant_discount_flat_paise, gold_discount_paise, brand_pack_discount_paise,
         total_paise, rating, review, cancellation_rejection_reason,
         restaurant_compensation_paise, restaurant_penalty_paise, kpt_duration_minutes,
         rider_wait_time_minutes, order_ready_marked, customer_complaint_tag,
         customer_id, customer_phone, import_id, NOW()
       FROM jsonb_to_recordset($1::jsonb) AS r(
         order_id text,
         restaurant_id text,
         restaurant_name text,
         subzone text,
         city text,
         order_placed_at_raw text,
         placed_at_ist timestamptz,
         business_date date,
         order_status text,
         delivery_mode text,
         distance text,
         items_in_order text,
         instructions text,
         discount_construct text,
         bill_subtotal_paise bigint,
         packaging_charges_paise bigint,
         restaurant_discount_promo_paise bigint,
         restaurant_discount_flat_paise bigint,
         gold_discount_paise bigint,
         brand_pack_discount_paise bigint,
         total_paise bigint,
         rating numeric(3, 2),
         review text,
         cancellation_rejection_reason text,
         restaurant_compensation_paise bigint,
         restaurant_penalty_paise bigint,
         kpt_duration_minutes numeric(8, 2),
         rider_wait_time_minutes numeric(8, 2),
         order_ready_marked text,
         customer_complaint_tag text,
         customer_id text,
         customer_phone text,
         import_id text
       )
       ON CONFLICT (order_id) DO UPDATE SET
         restaurant_id = EXCLUDED.restaurant_id,
         restaurant_name = EXCLUDED.restaurant_name,
         subzone = EXCLUDED.subzone,
         city = EXCLUDED.city,
         order_placed_at_raw = EXCLUDED.order_placed_at_raw,
         placed_at_ist = EXCLUDED.placed_at_ist,
         business_date = EXCLUDED.business_date,
         order_status = EXCLUDED.order_status,
         delivery_mode = EXCLUDED.delivery_mode,
         distance = EXCLUDED.distance,
         items_in_order = EXCLUDED.items_in_order,
         instructions = EXCLUDED.instructions,
         discount_construct = EXCLUDED.discount_construct,
         bill_subtotal_paise = EXCLUDED.bill_subtotal_paise,
         packaging_charges_paise = EXCLUDED.packaging_charges_paise,
         restaurant_discount_promo_paise = EXCLUDED.restaurant_discount_promo_paise,
         restaurant_discount_flat_paise = EXCLUDED.restaurant_discount_flat_paise,
         gold_discount_paise = EXCLUDED.gold_discount_paise,
         brand_pack_discount_paise = EXCLUDED.brand_pack_discount_paise,
         total_paise = EXCLUDED.total_paise,
         rating = EXCLUDED.rating,
         review = EXCLUDED.review,
         cancellation_rejection_reason = EXCLUDED.cancellation_rejection_reason,
         restaurant_compensation_paise = EXCLUDED.restaurant_compensation_paise,
         restaurant_penalty_paise = EXCLUDED.restaurant_penalty_paise,
         kpt_duration_minutes = EXCLUDED.kpt_duration_minutes,
         rider_wait_time_minutes = EXCLUDED.rider_wait_time_minutes,
         order_ready_marked = EXCLUDED.order_ready_marked,
         customer_complaint_tag = EXCLUDED.customer_complaint_tag,
         customer_id = EXCLUDED.customer_id,
         customer_phone = EXCLUDED.customer_phone,
         import_id = EXCLUDED.import_id,
         updated_at = NOW()`,
      [payloadJson],
    );

    const syncedDates: string[] = [];
    if (hasDailyReports) {
      const syncDates = touchedDates.filter((d) => d <= todayIst);
      if (syncDates.length > 0) {
        const aggRes = await client.query<{
          business_date: string;
          sales_paise: string;
          order_count: string;
        }>(
          `SELECT to_char(business_date, 'YYYY-MM-DD') AS business_date,
                  COALESCE(SUM(total_paise) FILTER (
                    WHERE LOWER(order_status) NOT LIKE '%cancel%'
                      AND LOWER(order_status) NOT LIKE '%reject%'
                  ), 0)::bigint AS sales_paise,
                  COUNT(*) FILTER (
                    WHERE LOWER(order_status) NOT LIKE '%cancel%'
                      AND LOWER(order_status) NOT LIKE '%reject%'
                  )::bigint AS order_count
           FROM zomato_orders
           WHERE business_date = ANY($1::date[])
           GROUP BY business_date`,
          [syncDates],
        );

        for (const agg of aggRes.rows) {
          const sales = Number(agg.sales_paise);
          const count = Number(agg.order_count);
          const status = count === 0 && sales === 0 ? 'confirmed_zero' : 'recorded';
          await client.query(
            `INSERT INTO delivery_daily_reports (
               id, business_date, platform, status, reported_sales_paise, order_count,
               source_label, notes, updated_at
             ) VALUES ($1, $2::date, 'zomato', $3, $4, $5, $6, $7, NOW())
             ON CONFLICT (business_date, platform) DO UPDATE SET
               status = EXCLUDED.status,
               reported_sales_paise = EXCLUDED.reported_sales_paise,
               order_count = EXCLUDED.order_count,
               source_label = EXCLUDED.source_label,
               notes = EXCLUDED.notes,
               updated_at = NOW()`,
            [
              `del-${randomUUID()}`,
              agg.business_date,
              status,
              sales,
              count,
              'Zomato Order History Upload',
              `Synced from Zomato upload (${filename})`,
            ],
          );
          syncedDates.push(agg.business_date);
        }
      }
    }

    await client.query('COMMIT');
    return {
      importId,
      totalProcessed: orders.length,
      insertedCount,
      updatedCount,
      syncedDates,
      totalPaise,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
