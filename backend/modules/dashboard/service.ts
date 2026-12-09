import type { Pool } from 'pg';
import {
  checkDatabaseHealth,
  getStorageUsage,
  tableExists,
  type StorageUsageSummary,
} from '../../database';
import { resolveDeliveryCellStatus } from '../delivery/service';
import { getGrowthWorkspace } from '../growth/service';
import { getReportsData } from '../reports/service';
import type {
  AttentionItem,
  ChannelCoverageRow,
  ChannelFilter,
  DashboardPayload,
  DataMode,
  DayStatus,
  ItemPairRow,
  ItemRankingRow,
  PeakHourBucket,
} from './types';

function getTodayIstDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDays(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function formatInrShort(paise: number): string {
  return `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;
}

function buildStorageAttention(storage: StorageUsageSummary): AttentionItem[] {
  const alerts: AttentionItem[] = [];

  if (storage.dbPct >= 90) {
    alerts.push({
      id: 'storage-db-90',
      severity: 'action',
      category: 'upstream_pending',
      title: `Postgres usage at ${storage.dbPct}% of 500 MB free-tier quota`,
      detail: 'Database is approaching the 500 MB limit (95% disk triggers read-only mode). Review retention or upgrade before bulk imports.',
      owningModule: 'settings/',
      businessDate: null,
    });
  } else if (storage.dbPct >= 75) {
    alerts.push({
      id: 'storage-db-75',
      severity: 'warning',
      category: 'upstream_pending',
      title: `Postgres usage at ${storage.dbPct}% of 500 MB free-tier quota`,
      detail: 'Monitor database growth; keep raw PDFs and photos in private object storage.',
      owningModule: 'settings/',
      businessDate: null,
    });
  }

  if (storage.filePct >= 90) {
    alerts.push({
      id: 'storage-file-90',
      severity: 'action',
      category: 'upstream_pending',
      title: `Tracked file storage at ${storage.filePct}% of 1 GB quota (estimate)`,
      detail: 'Tracked file bytes are an estimate and may not include every bucket object. Owner decision required before archiving or deleting original uploads.',
      owningModule: 'settings/',
      businessDate: null,
    });
  } else if (storage.filePct >= 75) {
    alerts.push({
      id: 'storage-file-75',
      severity: 'warning',
      category: 'upstream_pending',
      title: `Tracked file storage at ${storage.filePct}% of 1 GB quota (estimate)`,
      detail: 'Tracked file bytes are an estimate. Plan a local export before pruning older PDFs or photos.',
      owningModule: 'settings/',
      businessDate: null,
    });
  }

  return alerts;
}

export async function getDashboardData(
  pool: Pool | null,
  options: {
    mode?: DataMode;
    businessDate?: string;
    channel?: ChannelFilter;
  },
): Promise<DashboardPayload> {
  const channel: ChannelFilter =
    options.channel === 'walk_in' || options.channel === 'swiggy' || options.channel === 'zomato'
      ? options.channel
      : 'all';

  const todayIst = getTodayIstDate();
  const businessDate = options.businessDate || todayIst;
  const health = await checkDatabaseHealth(pool);

  if (!health.connected || !pool) {
    return {
      mode: 'live',
      businessDate,
      availableDates: [businessDate],
      channel,
      dayStatus: 'database_unavailable',
      databaseStatus: 'unavailable',
      coverage: {
        status: 'unavailable',
        headline: 'Live Postgres database is unavailable',
        missingChannels: ['Walk-in', 'Swiggy', 'Zomato'],
        channels: [
          { channel: 'walk_in', label: 'Walk-in', status: 'missing_report', missingDays: 1, netSalesPaise: null, orders: null },
          { channel: 'swiggy', label: 'Swiggy', status: 'missing_report', missingDays: 1, netSalesPaise: null, orders: null },
          { channel: 'zomato', label: 'Zomato', status: 'missing_report', missingDays: 1, netSalesPaise: null, orders: null },
        ],
      },
      kpis: emptyKpis('Database unavailable — configure pooled DATABASE_URL to read live records.'),
      cashUpiSplit: { status: 'unavailable', cashPaise: null, upiPaise: null, note: 'Database unavailable.' },
      peakHours: { status: 'unavailable', buckets: [], note: 'Database unavailable.' },
      items: emptyItems('Database unavailable.'),
      walkIns: emptyWalkIns('Database unavailable.'),
      monthlyPerformance: emptyMonthly('Database unavailable.'),
      growth: {
        status: 'unavailable',
        note: 'Database unavailable.',
        totalBudgetPaise: null,
        totalSpendPaise: null,
        platforms: [],
      },
      attention: {
        count: 1,
        items: [
          {
            id: 'live-db-unavailable',
            severity: 'action',
            category: 'upstream_pending',
            title: 'Live Postgres database is unavailable',
            detail: health.reason || 'Set the pooled DATABASE_URL environment variable.',
            owningModule: 'settings/',
            businessDate,
          },
        ],
      },
    };
  }

  const [hasSales, hasDelivery, hasCustomers, hasExpenses, hasGrowth, storage] = await Promise.all([
    tableExists(pool, 'sales_bills'),
    tableExists(pool, 'delivery_daily_reports'),
    tableExists(pool, 'customers'),
    tableExists(pool, 'expenses'),
    tableExists(pool, 'growth_campaigns'),
    getStorageUsage(pool),
  ]);

  const missingModules: string[] = [];
  if (!hasSales) missingModules.push('sales/');
  if (!hasDelivery) missingModules.push('delivery/');
  if (!hasCustomers) missingModules.push('customers/');
  if (!hasExpenses) missingModules.push('expenses/');
  if (!hasGrowth) missingModules.push('growth/');

  const monthStart = `${businessDate.slice(0, 7)}-01`;
  const sameWeekdayDate = addDays(businessDate, -7);

  // 1. Walk-in sales (sales_bills + sales_refunds + sales_daily_status)
  let walkInDayNetPaise: number | null = null;
  let walkInDayOrders: number | null = null;
  let walkInDayRefundsCount = 0;
  let walkInDayRefundPaise = 0;
  let walkInMtdNetPaise = 0;
  let walkInMtdOrders = 0;
  let walkInHasMtd = false;
  let walkInCashPaise: number | null = null;
  let walkInUpiPaise: number | null = null;
  let walkInStatusRow: 'open' | 'closed' | 'confirmed_zero' | null = null;
  let walkInSameWeekdayPaise: number | null = null;
  let peakBuckets: PeakHourBucket[] = [];
  let rankedItems: ItemRankingRow[] = [];
  let itemPairs: ItemPairRow[] = [];
  let availableDateRows: string[] = [businessDate];
  let ltFirst: string | null = null;
  let ltLast: string | null = null;
  let ltWalkInNetPaise = 0;
  let ltWalkInOrders = 0;
  let ltCashPaise = 0;
  let ltCashOrders = 0;
  let ltUpiPaise = 0;
  let ltUpiOrders = 0;
  let ltPeakBuckets: PeakHourBucket[] = [];
  let ltRankedItems: ItemRankingRow[] = [];
  let ltItemPairs: ItemPairRow[] = [];

  if (hasSales) {
    const [dayAgg, mtdAgg, prevAgg, statusRes, peakRes, itemRes, pairRes, ltAggRes, ltDatesRes, ltPeakRes, ltItemRes, ltPairRes] = await Promise.all([
      pool.query<{
        net_paise: string;
        orders: string;
        cash_paise: string;
        upi_paise: string;
        refund_count: string;
        refund_paise: string;
      }>(
        `SELECT
           COALESCE(SUM(CASE WHEN b.status = 'paid' THEN b.total_paise ELSE 0 END), 0)::bigint AS net_paise,
           COUNT(*) FILTER (WHERE b.status = 'paid')::bigint AS orders,
           COALESCE(SUM(CASE WHEN b.status = 'paid' AND b.payment_tender = 'cash' THEN b.total_paise ELSE 0 END), 0)::bigint AS cash_paise,
           COALESCE(SUM(CASE WHEN b.status = 'paid' AND b.payment_tender = 'upi' THEN b.total_paise ELSE 0 END), 0)::bigint AS upi_paise,
           COUNT(r.id)::bigint AS refund_count,
           COALESCE(SUM(r.refund_amount_paise), 0)::bigint AS refund_paise
         FROM sales_bills b
         LEFT JOIN sales_refunds r ON r.bill_id = b.id
         WHERE b.business_date = $1`,
        [businessDate],
      ),
      pool.query<{ net_paise: string; orders: string }>(
        `SELECT
           COALESCE(SUM(CASE WHEN status = 'paid' THEN total_paise ELSE 0 END), 0)::bigint AS net_paise,
           COUNT(*) FILTER (WHERE status = 'paid')::bigint AS orders
         FROM sales_bills
         WHERE business_date >= $1 AND business_date <= $2`,
        [monthStart, businessDate],
      ),
      pool.query<{ net_paise: string; total_rows: string }>(
        `SELECT
           COALESCE(SUM(CASE WHEN status = 'paid' THEN total_paise ELSE 0 END), 0)::bigint AS net_paise,
           COUNT(*)::bigint AS total_rows
         FROM sales_bills
         WHERE business_date = $1`,
        [sameWeekdayDate],
      ),
      pool.query<{ status: 'open' | 'closed' | 'confirmed_zero' }>(
        `SELECT status FROM sales_daily_status WHERE business_date = $1 AND channel = 'walk_in'`,
        [businessDate],
      ),
      pool.query<{ hr: number; orders: string; net_paise: string }>(
        `SELECT
           EXTRACT(HOUR FROM paid_at AT TIME ZONE 'Asia/Kolkata')::int AS hr,
           COUNT(*)::bigint AS orders,
           COALESCE(SUM(total_paise), 0)::bigint AS net_paise
         FROM sales_bills
         WHERE business_date = $1 AND status = 'paid'
         GROUP BY hr
         ORDER BY hr ASC`,
        [businessDate],
      ),
      pool.query<{
        menu_item_id: string;
        item_name: string;
        units: string;
        orders: string;
        net_paise: string;
      }>(
        `SELECT
           i.menu_item_id,
           MAX(i.item_name) AS item_name,
           SUM(i.quantity)::bigint AS units,
           COUNT(DISTINCT b.id)::bigint AS orders,
           SUM(i.line_total_paise)::bigint AS net_paise
         FROM sales_bill_items i
         JOIN sales_bills b ON b.id = i.bill_id
         WHERE b.business_date = $1 AND b.status = 'paid'
         GROUP BY i.menu_item_id
         ORDER BY units DESC, orders DESC, item_name ASC`,
        [businessDate],
      ),
      pool.query<{ a_name: string; b_name: string; co_orders: string }>(
        `SELECT
           LEAST(a.item_name, b.item_name) AS a_name,
           GREATEST(a.item_name, b.item_name) AS b_name,
           COUNT(DISTINCT a.bill_id)::bigint AS co_orders
         FROM sales_bill_items a
         JOIN sales_bill_items b ON a.bill_id = b.bill_id AND a.menu_item_id < b.menu_item_id
         JOIN sales_bills sb ON sb.id = a.bill_id
         WHERE sb.business_date = $1 AND sb.status = 'paid'
         GROUP BY a_name, b_name
         ORDER BY co_orders DESC
         LIMIT 5`,
        [businessDate],
      ),
      pool.query<{
        min_dt: string | null;
        max_dt: string | null;
        net_paise: string;
        orders: string;
        cash_paise: string;
        cash_orders: string;
        upi_paise: string;
        upi_orders: string;
      }>(
        `SELECT
           to_char(MIN(business_date), 'YYYY-MM-DD') AS min_dt,
           to_char(MAX(business_date), 'YYYY-MM-DD') AS max_dt,
           COALESCE(SUM(total_paise), 0)::bigint AS net_paise,
           COUNT(*)::bigint AS orders,
           COALESCE(SUM(CASE WHEN payment_tender = 'cash' THEN total_paise ELSE 0 END), 0)::bigint AS cash_paise,
           COUNT(*) FILTER (WHERE payment_tender = 'cash')::bigint AS cash_orders,
           COALESCE(SUM(CASE WHEN payment_tender = 'upi' THEN total_paise ELSE 0 END), 0)::bigint AS upi_paise,
           COUNT(*) FILTER (WHERE payment_tender = 'upi')::bigint AS upi_orders
         FROM sales_bills
         WHERE status = 'paid'`,
      ),
      pool.query<{ dt: string }>(
        `SELECT DISTINCT to_char(business_date, 'YYYY-MM-DD') AS dt
         FROM sales_bills
         ORDER BY dt DESC
         LIMIT 90`,
      ),
      pool.query<{ hr: number; orders: string; net_paise: string }>(
        `SELECT
           EXTRACT(HOUR FROM paid_at AT TIME ZONE 'Asia/Kolkata')::int AS hr,
           COUNT(*)::bigint AS orders,
           COALESCE(SUM(total_paise), 0)::bigint AS net_paise
         FROM sales_bills
         WHERE status = 'paid'
         GROUP BY hr
         ORDER BY hr ASC`,
      ),
      pool.query<{
        menu_item_id: string;
        item_name: string;
        units: string;
        orders: string;
        net_paise: string;
      }>(
        `SELECT
           i.menu_item_id,
           MAX(i.item_name) AS item_name,
           SUM(i.quantity)::bigint AS units,
           COUNT(DISTINCT b.id)::bigint AS orders,
           SUM(i.line_total_paise)::bigint AS net_paise
         FROM sales_bill_items i
         JOIN sales_bills b ON b.id = i.bill_id
         WHERE b.status = 'paid'
         GROUP BY i.menu_item_id
         ORDER BY units DESC, orders DESC, item_name ASC
         LIMIT 60`,
      ),
      pool.query<{ a_name: string; b_name: string; co_orders: string }>(
        `SELECT
           LEAST(a.item_name, b.item_name) AS a_name,
           GREATEST(a.item_name, b.item_name) AS b_name,
           COUNT(DISTINCT a.bill_id)::bigint AS co_orders
         FROM sales_bill_items a
         JOIN sales_bill_items b ON a.bill_id = b.bill_id AND a.menu_item_id < b.menu_item_id
         JOIN sales_bills sb ON sb.id = a.bill_id
         WHERE sb.status = 'paid'
         GROUP BY a_name, b_name
         ORDER BY co_orders DESC
         LIMIT 5`,
      ),
    ]);

    walkInStatusRow = statusRes.rows[0]?.status ?? null;
    const dayRow = dayAgg.rows[0];
    const mtdRow = mtdAgg.rows[0];

    const dayOrders = Number(dayRow?.orders ?? 0);
    const dayNet = Number(dayRow?.net_paise ?? 0);
    walkInDayRefundsCount = Number(dayRow?.refund_count ?? 0);
    walkInDayRefundPaise = Number(dayRow?.refund_paise ?? 0);

    walkInMtdOrders = Number(mtdRow?.orders ?? 0);
    walkInMtdNetPaise = Number(mtdRow?.net_paise ?? 0);
    walkInHasMtd = walkInMtdOrders > 0;

    if (dayOrders > 0 || walkInStatusRow === 'open' || walkInStatusRow === 'confirmed_zero') {
      walkInDayNetPaise = dayNet;
      walkInDayOrders = dayOrders;
      walkInCashPaise = Number(dayRow?.cash_paise ?? 0);
      walkInUpiPaise = Number(dayRow?.upi_paise ?? 0);
    } else if (walkInStatusRow === 'closed' && dayOrders === 0) {
      walkInDayNetPaise = 0;
      walkInDayOrders = 0;
      walkInCashPaise = 0;
      walkInUpiPaise = 0;
    }

    if (Number(prevAgg.rows[0]?.total_rows ?? 0) > 0) {
      walkInSameWeekdayPaise = Number(prevAgg.rows[0]?.net_paise ?? 0);
    }

    peakBuckets = peakRes.rows.map((r) => ({
      hourLabel: `${String(r.hr).padStart(2, '0')}:00`,
      orders: Number(r.orders),
      netSalesPaise: Number(r.net_paise),
    }));

    rankedItems = itemRes.rows.map((r) => ({
      itemId: r.menu_item_id,
      name: r.item_name,
      category: 'Walk-in',
      units: Number(r.units),
      orders: Number(r.orders),
      netSalesPaise: Number(r.net_paise),
      estimatedMarginPaise: null,
      estimatedMarginPct: null,
      marginStatus: 'cost_missing',
      soldOutTime: null,
    }));

    itemPairs = pairRes.rows.map((r) => ({
      pairLabel: `${r.a_name} + ${r.b_name}`,
      coOrders: Number(r.co_orders),
    }));

    const ltRow = ltAggRes.rows[0];
    if (ltRow) {
      ltFirst = ltRow.min_dt;
      ltLast = ltRow.max_dt;
      ltWalkInNetPaise = Number(ltRow.net_paise);
      ltWalkInOrders = Number(ltRow.orders);
      ltCashPaise = Number(ltRow.cash_paise);
      ltCashOrders = Number(ltRow.cash_orders);
      ltUpiPaise = Number(ltRow.upi_paise);
      ltUpiOrders = Number(ltRow.upi_orders);
    }
    const setDates = new Set<string>([businessDate, ...ltDatesRes.rows.map((d) => d.dt)]);
    availableDateRows = Array.from(setDates).sort((a, b) => (a < b ? 1 : -1));
    ltPeakBuckets = ltPeakRes.rows.map((r) => ({
      hourLabel: `${String(r.hr).padStart(2, '0')}:00`,
      orders: Number(r.orders),
      netSalesPaise: Number(r.net_paise),
    }));
    ltRankedItems = ltItemRes.rows.map((r) => ({
      itemId: r.menu_item_id,
      name: r.item_name,
      category: 'Walk-in',
      units: Number(r.units),
      orders: Number(r.orders),
      netSalesPaise: Number(r.net_paise),
      estimatedMarginPaise: null,
      estimatedMarginPct: null,
      marginStatus: 'cost_missing',
      soldOutTime: null,
    }));
    ltItemPairs = ltPairRes.rows.map((r) => ({
      pairLabel: `${r.a_name} + ${r.b_name}`,
      coOrders: Number(r.co_orders),
    }));
  }

  // 2. Delivery manual daily reports (Zomato enabled by default, Swiggy inactive by default)
  const platformSettings = new Map<'zomato' | 'swiggy', { isActive: boolean; startDate: string }>([
    ['zomato', { isActive: true, startDate: todayIst }],
    ['swiggy', { isActive: false, startDate: todayIst }],
  ]);

  const deliveryDayRows = new Map<
    'zomato' | 'swiggy',
    { status: 'recorded' | 'confirmed_zero' | 'closed'; salesPaise: number | null; orders: number | null; sourceLabel: string }
  >();
  const deliveryMtd = new Map<
    'zomato' | 'swiggy',
    { salesPaise: number; orders: number; hasRecorded: boolean; missingOrderCount: boolean }
  >([
    ['zomato', { salesPaise: 0, orders: 0, hasRecorded: false, missingOrderCount: false }],
    ['swiggy', { salesPaise: 0, orders: 0, hasRecorded: false, missingOrderCount: false }],
  ]);
  const deliveryMissingAttention: AttentionItem[] = [];

  const deliveryLifetime = new Map<'zomato' | 'swiggy', { salesPaise: number; orders: number }>([
    ['zomato', { salesPaise: 0, orders: 0 }],
    ['swiggy', { salesPaise: 0, orders: 0 }],
  ]);
  let ltDelMinDate: string | null = null;
  let ltDelMaxDate: string | null = null;

  if (hasDelivery) {
    const [platRes, dayDelRes, mtdDelRes, ltDelRes] = await Promise.all([
      pool.query<{ platform: 'zomato' | 'swiggy'; is_active: boolean; start_date: string }>(
        `SELECT platform, is_active, to_char(start_date, 'YYYY-MM-DD') AS start_date FROM delivery_platform_settings`,
      ),
      pool.query<{
        platform: 'zomato' | 'swiggy';
        status: 'recorded' | 'confirmed_zero' | 'closed';
        reported_sales_paise: string | null;
        order_count: number | null;
        source_label: string;
      }>(
        `SELECT platform, status, reported_sales_paise, order_count, source_label
         FROM delivery_daily_reports WHERE business_date = $1`,
        [businessDate],
      ),
      pool.query<{
        platform: 'zomato' | 'swiggy';
        status: 'recorded' | 'confirmed_zero' | 'closed';
        reported_sales_paise: string | null;
        order_count: number | null;
      }>(
        `SELECT platform, status, reported_sales_paise, order_count
         FROM delivery_daily_reports WHERE business_date >= $1 AND business_date <= $2`,
        [monthStart, businessDate],
      ),
      pool.query<{
        platform: 'zomato' | 'swiggy';
        sales_paise: string;
        orders: string;
        min_dt: string | null;
        max_dt: string | null;
      }>(
        `SELECT platform,
                COALESCE(SUM(reported_sales_paise), 0)::bigint AS sales_paise,
                COALESCE(SUM(order_count), 0)::bigint AS orders,
                to_char(MIN(business_date), 'YYYY-MM-DD') AS min_dt,
                to_char(MAX(business_date), 'YYYY-MM-DD') AS max_dt
         FROM delivery_daily_reports
         WHERE status = 'recorded'
         GROUP BY platform`,
      ),
    ]);

    for (const row of ltDelRes.rows) {
      deliveryLifetime.set(row.platform, {
        salesPaise: Number(row.sales_paise),
        orders: Number(row.orders),
      });
      if (row.min_dt && (!ltDelMinDate || row.min_dt < ltDelMinDate)) ltDelMinDate = row.min_dt;
      if (row.max_dt && (!ltDelMaxDate || row.max_dt > ltDelMaxDate)) ltDelMaxDate = row.max_dt;
    }

    for (const p of platRes.rows) {
      platformSettings.set(p.platform, { isActive: p.is_active, startDate: p.start_date });
    }
    for (const r of dayDelRes.rows) {
      deliveryDayRows.set(r.platform, {
        status: r.status,
        salesPaise: r.reported_sales_paise !== null ? Number(r.reported_sales_paise) : null,
        orders: r.order_count,
        sourceLabel: r.source_label,
      });
    }
    for (const r of mtdDelRes.rows) {
      const acc = deliveryMtd.get(r.platform)!;
      if (r.status === 'recorded' && r.reported_sales_paise !== null) {
        acc.salesPaise += Number(r.reported_sales_paise);
        acc.hasRecorded = true;
        if (r.order_count !== null) acc.orders += r.order_count;
        else acc.missingOrderCount = true;
      } else if (r.status === 'confirmed_zero') {
        acc.hasRecorded = true;
      }
    }

    // Check missing active-platform dates up to todayIst (never future dates, never inactive, never before start_date)
    for (const plat of ['zomato', 'swiggy'] as const) {
      const cfg = platformSettings.get(plat)!;
      if (!cfg.isActive || cfg.startDate > todayIst) continue;
      const missingRes = await pool.query<{ dt: string }>(
        `SELECT to_char(d::date, 'YYYY-MM-DD') AS dt
         FROM generate_series($1::date, $2::date, '1 day'::interval) d
         LEFT JOIN delivery_daily_reports r
           ON r.business_date = d::date AND r.platform = $3
         WHERE r.id IS NULL
         ORDER BY d DESC
         LIMIT 5`,
        [cfg.startDate, todayIst, plat],
      );
      if (missingRes.rows.length > 0) {
        const label = plat === 'zomato' ? 'Zomato' : 'Swiggy';
        deliveryMissingAttention.push({
          id: `missing-delivery-${plat}`,
          severity: 'warning',
          category: 'missing_upload',
          title: `${label} daily entry missing for ${missingRes.rows.length} day(s)`,
          detail: `Latest missing: ${missingRes.rows.map((x) => x.dt).join(', ')}. Record sales, Confirmed ₹0, or Closed on /delivery.`,
          owningModule: 'delivery/',
          businessDate: missingRes.rows[0].dt,
        });
      }
    }
  }

  function buildDeliveryChannelRow(plat: 'swiggy' | 'zomato'): ChannelCoverageRow {
    const label = plat === 'zomato' ? 'Zomato' : 'Swiggy';
    if (!hasDelivery) {
      // Until 004_delivery.sql is applied: Zomato active (missing_report if <= todayIst), Swiggy inactive
      const isFuture = businessDate > todayIst;
      if (plat === 'swiggy') {
        return { channel: plat, label, status: 'inactive', missingDays: 0, netSalesPaise: null, orders: null };
      }
      return {
        channel: plat,
        label,
        status: isFuture ? 'closed' : 'missing_report',
        missingDays: isFuture ? 0 : 1,
        netSalesPaise: null,
        orders: null,
      };
    }

    const cfg = platformSettings.get(plat)!;
    const row = deliveryDayRows.get(plat);
    const cellStatus = resolveDeliveryCellStatus(businessDate, todayIst, cfg, row?.status ?? null);
    const mappedStatus: ChannelCoverageRow['status'] =
      cellStatus === 'missing' ? 'missing_report' : cellStatus;

    return {
      channel: plat,
      label,
      status: mappedStatus,
      missingDays: mappedStatus === 'missing_report' ? 1 : 0,
      netSalesPaise: row?.salesPaise ?? null,
      orders: row?.orders ?? null,
      sourceLabel: row?.sourceLabel || undefined,
    };
  }

  const walkInChannelStatus: ChannelCoverageRow['status'] =
    walkInStatusRow === 'confirmed_zero' && (walkInDayOrders ?? 0) === 0
      ? 'confirmed_zero'
      : walkInDayOrders !== null && walkInDayOrders > 0
        ? 'recorded'
        : walkInStatusRow === 'closed'
          ? 'closed'
          : walkInStatusRow === 'open'
            ? 'recorded'
            : businessDate > todayIst
              ? 'closed'
              : 'missing_report';

  const channels: ChannelCoverageRow[] = [
    {
      channel: 'walk_in',
      label: 'Walk-in',
      status: walkInChannelStatus,
      missingDays: walkInChannelStatus === 'missing_report' ? 1 : 0,
      netSalesPaise: walkInDayNetPaise,
      orders: walkInDayOrders,
    },
    buildDeliveryChannelRow('swiggy'),
    buildDeliveryChannelRow('zomato'),
  ];

  const scopedChannels = channel === 'all' ? channels : channels.filter((c) => c.channel === channel);
  const missingChannels = scopedChannels.filter((c) => c.status === 'missing_report').map((c) => c.label);
  const recordedScoped = scopedChannels.filter((c) => c.status === 'recorded');

  // Aggregate Today Sales & Orders across scoped channels
  const hasAnyRecordedOrZero = scopedChannels.some(
    (c) => c.status === 'recorded' || c.status === 'confirmed_zero',
  );
  const todayNetSalesPaise = hasAnyRecordedOrZero
    ? scopedChannels.reduce((sum, c) => sum + (c.netSalesPaise ?? 0), 0)
    : null;

  const missingOrderChannels = recordedScoped.filter((c) => c.orders === null).map((c) => c.label);
  const channelsWithOrders = scopedChannels.filter(
    (c) => (c.status === 'recorded' || c.status === 'confirmed_zero') && c.orders !== null,
  );

  let todayOrders: number | null = null;
  let todayAvgBillPaise: number | null = null;
  let ordersNote: string | undefined;
  let avgBillNote: string | undefined;

  if (channelsWithOrders.length > 0) {
    todayOrders = channelsWithOrders.reduce((sum, c) => sum + (c.orders ?? 0), 0);
    if (missingOrderChannels.length > 0) {
      ordersNote = `Partial (${missingOrderChannels.join(', ')} order count not entered)`;
      avgBillNote = `Unavailable (${missingOrderChannels.join(', ')} order count missing)`;
    } else if (todayOrders > 0 && todayNetSalesPaise !== null) {
      todayAvgBillPaise = Math.round(todayNetSalesPaise / todayOrders);
    }
  } else if (missingOrderChannels.length > 0) {
    ordersNote = `Unavailable (order count not entered for ${missingOrderChannels.join(', ')})`;
    avgBillNote = `Unavailable (missing order count)`;
  }

  // Aggregate MTD Sales & Orders across scoped channels
  let mtdSalesSum = 0;
  let mtdHasData = false;
  let mtdOrdersSum = 0;
  let mtdMissingOrderCount = false;

  if (channel === 'all' || channel === 'walk_in') {
    if (walkInHasMtd) {
      mtdSalesSum += walkInMtdNetPaise;
      mtdOrdersSum += walkInMtdOrders;
      mtdHasData = true;
    }
  }
  for (const plat of ['zomato', 'swiggy'] as const) {
    if (channel === 'all' || channel === plat) {
      const m = deliveryMtd.get(plat)!;
      if (m.hasRecorded) {
        mtdSalesSum += m.salesPaise;
        mtdOrdersSum += m.orders;
        mtdHasData = true;
        if (m.missingOrderCount) mtdMissingOrderCount = true;
      }
    }
  }

  const mtdNetSalesPaise = mtdHasData ? mtdSalesSum : null;
  const mtdOrders = mtdHasData && (mtdOrdersSum > 0 || !mtdMissingOrderCount) ? mtdOrdersSum : null;
  const mtdAvgBillPaise =
    mtdNetSalesPaise !== null && mtdOrders !== null && mtdOrders > 0 && !mtdMissingOrderCount
      ? Math.round(mtdNetSalesPaise / mtdOrders)
      : null;

  let dayStatus: DayStatus = 'missing_report';
  if (scopedChannels.every((c) => c.status === 'inactive' || c.status === 'closed' || c.status === 'before_start')) {
    dayStatus = 'closed';
  } else if (scopedChannels.every((c) => c.status === 'confirmed_zero' || c.status === 'inactive' || c.status === 'before_start')) {
    dayStatus = 'confirmed_zero';
  } else if (recordedScoped.length > 0) {
    dayStatus = 'open';
  }

  const deliveryReportedNote = recordedScoped.some((c) => c.channel !== 'walk_in')
    ? ' · Includes reported delivery sales'
    : '';

  let coverageStatus: 'available' | 'partial' | 'unavailable' = 'unavailable';
  let coverageHeadline = 'No live cafe reports recorded yet for this date';
  if (dayStatus === 'confirmed_zero') {
    coverageStatus = 'available';
    coverageHeadline = 'Confirmed zero-sales day';
  } else if (recordedScoped.length > 0 && missingChannels.length > 0 && todayNetSalesPaise !== null) {
    coverageStatus = 'partial';
    coverageHeadline = `${formatInrShort(todayNetSalesPaise)} recorded · Partial coverage (${missingChannels.join(', ')} missing)${deliveryReportedNote}`;
  } else if (recordedScoped.length > 0 && missingChannels.length === 0 && todayNetSalesPaise !== null) {
    coverageStatus = 'available';
    coverageHeadline = `${formatInrShort(todayNetSalesPaise)} recorded${deliveryReportedNote}`;
  } else if (dayStatus === 'closed') {
    coverageStatus = 'unavailable';
    coverageHeadline = 'Closed / inactive for selected channels';
  }

  let sameWeekdayDeltaPct: number | null = null;
  let sameWeekdayNote = 'Requires walk-in bills or delivery entries 7 days ago to compare same weekday.';
  if (
    (channel === 'all' || channel === 'walk_in') &&
    walkInDayNetPaise !== null &&
    walkInSameWeekdayPaise !== null &&
    walkInSameWeekdayPaise > 0
  ) {
    sameWeekdayDeltaPct = Number(
      (((walkInDayNetPaise - walkInSameWeekdayPaise) / walkInSameWeekdayPaise) * 100).toFixed(1),
    );
    const sign = sameWeekdayDeltaPct >= 0 ? '+' : '';
    sameWeekdayNote = `${sign}${sameWeekdayDeltaPct}% walk-in vs same weekday last week`;
  } else if (walkInDayRefundsCount > 0) {
    sameWeekdayNote = `Includes ${walkInDayRefundsCount} full refund(s) (-${formatInrShort(walkInDayRefundPaise)})`;
  }

  const attentionItems: AttentionItem[] = [...buildStorageAttention(storage), ...deliveryMissingAttention];
  if (missingModules.length > 0) {
    attentionItems.push({
      id: 'live-upstream-pending',
      severity: 'info',
      category: 'upstream_pending',
      title: 'Remaining upstream modules are queued',
      detail: `Live Postgres connected (${(storage.dbBytes / (1024 * 1024)).toFixed(1)} MB / 500 MB). Queued modules: ${missingModules.join(', ')}.`,
      owningModule: 'dashboard/',
      businessDate,
    });
  }

  let walkInsData: DashboardPayload['walkIns'] = emptyWalkIns(
    hasCustomers
      ? 'No linked walk-in customer bills recorded yet.'
      : 'Requires walk-in bills linked to customer profiles (customers/ and loyalty/).',
  );

  if (hasCustomers && hasSales && channel !== 'swiggy' && channel !== 'zomato') {
    const [custRankRes, dayCovRes, cohortRes] = await Promise.all([
      pool.query<{
        id: string;
        name: string;
        visit_days: string;
        linked_bills: string;
        total_spend_paise: string;
        last_visit_date: string;
      }>(
        `SELECT
           c.id, c.name,
           COUNT(DISTINCT b.business_date)::bigint AS visit_days,
           COUNT(DISTINCT b.id)::bigint AS linked_bills,
           COALESCE(SUM(b.total_paise), 0)::bigint AS total_spend_paise,
           to_char(MAX(b.business_date), 'YYYY-MM-DD') AS last_visit_date
         FROM customers c
         JOIN sales_bills b ON b.customer_id = c.id
         WHERE b.status = 'paid'
         GROUP BY c.id
         ORDER BY visit_days DESC, total_spend_paise DESC, linked_bills DESC, c.name ASC`,
      ),
      pool.query<{
        total_bills: string;
        linked_bills: string;
        first_visits: string;
        returning_visits: string;
      }>(
        `WITH day_bills AS (
           SELECT id, customer_id FROM sales_bills
           WHERE business_date = $1 AND status = 'paid'
         ),
         first_visits AS (
           SELECT customer_id, MIN(business_date) AS first_date
           FROM sales_bills
           WHERE status = 'paid' AND customer_id IS NOT NULL
           GROUP BY customer_id
         ),
         day_customers AS (
           SELECT DISTINCT db.customer_id, fv.first_date
           FROM day_bills db
           JOIN first_visits fv ON fv.customer_id = db.customer_id
           WHERE db.customer_id IS NOT NULL
         )
         SELECT
           (SELECT COUNT(*) FROM day_bills)::bigint AS total_bills,
           (SELECT COUNT(*) FROM day_bills WHERE customer_id IS NOT NULL)::bigint AS linked_bills,
           (SELECT COUNT(*) FROM day_customers WHERE first_date = $1::date)::bigint AS first_visits,
           (SELECT COUNT(*) FROM day_customers WHERE first_date < $1::date)::bigint AS returning_visits`,
        [businessDate],
      ),
      pool.query<{ mature_count: string; returned_count: string }>(
        `WITH first_visits AS (
           SELECT customer_id, MIN(business_date) AS first_date
           FROM sales_bills
           WHERE status = 'paid' AND customer_id IS NOT NULL
           GROUP BY customer_id
         ),
         mature AS (
           SELECT customer_id, first_date
           FROM first_visits
           WHERE first_date <= ($1::date - INTERVAL '30 days')
         ),
         returned AS (
           SELECT DISTINCT m.customer_id
           FROM mature m
           JOIN sales_bills b ON b.customer_id = m.customer_id
           WHERE b.status = 'paid'
             AND b.business_date > m.first_date
             AND b.business_date <= (m.first_date + INTERVAL '30 days')
         )
         SELECT
           (SELECT COUNT(*) FROM mature)::bigint AS mature_count,
           (SELECT COUNT(*) FROM returned)::bigint AS returned_count`,
        [businessDate],
      ),
    ]);

    const rankedCustomers = custRankRes.rows.map((r) => {
      const bills = Number(r.linked_bills);
      const spend = Number(r.total_spend_paise);
      return {
        customerId: r.id,
        name: r.name,
        visitDays: Number(r.visit_days),
        linkedBills: bills,
        totalSpendPaise: spend,
        avgBillPaise: bills > 0 ? Math.round(spend / bills) : null,
        lastVisitDate: r.last_visit_date,
        rewardProgressLabel: 'Loyalty queued',
      };
    });

    const covRow = dayCovRes.rows[0];
    const totalDayBills = Number(covRow?.total_bills ?? 0);
    const linkedDayBills = Number(covRow?.linked_bills ?? 0);
    const linkedBillCoveragePct =
      totalDayBills > 0 ? Number(((linkedDayBills / totalDayBills) * 100).toFixed(1)) : null;

    const cohortRow = cohortRes.rows[0];
    const matureCount = Number(cohortRow?.mature_count ?? 0);
    const returnedCount = Number(cohortRow?.returned_count ?? 0);
    const repeat30DayCohortPct =
      matureCount > 0 ? Number(((returnedCount / matureCount) * 100).toFixed(1)) : null;

    if (rankedCustomers.length > 0 || totalDayBills > 0) {
      walkInsData = {
        status: rankedCustomers.length > 0 ? 'available' : 'unavailable',
        rankingRuleNote: '2 linked bills from 1 customer on 1 cafe business day = 2 bills and 1 visit day.',
        note: 'Loyalty points and rewards remain queued until loyalty/ is built.',
        linkedBillCoveragePct,
        firstVisitCount: Number(covRow?.first_visits ?? 0),
        returningVisitCount: Number(covRow?.returning_visits ?? 0),
        repeat30DayCohortPct,
        top: rankedCustomers.slice(0, 5),
        all: rankedCustomers,
      };
    }
  }

  const [reportsLive, growthLive] = await Promise.all([
    hasExpenses || hasSales || hasDelivery
      ? getReportsData(pool, { fromDate: monthStart, toDate: businessDate, channel: 'all' })
      : Promise.resolve(null),
    hasGrowth ? getGrowthWorkspace(pool) : Promise.resolve(null),
  ]);

  const monthlyPerformanceData: DashboardPayload['monthlyPerformance'] =
    reportsLive &&
    (reportsLive.profitEstimate.totalRevenuePaise > 0 ||
      reportsLive.profitEstimate.cogsPaise > 0 ||
      reportsLive.profitEstimate.adSpendPaise > 0 ||
      reportsLive.profitEstimate.otherOperatingExpensesPaise > 0)
      ? {
          status: 'available',
          isEstimated: true,
          lastCompleteExpensePeriod: reportsLive.profitEstimate.month,
          revenuePaise: reportsLive.profitEstimate.totalRevenuePaise,
          cogsPaise: reportsLive.profitEstimate.cogsPaise,
          platformFeesPaise: null,
          adSpendPaise: reportsLive.profitEstimate.adSpendPaise,
          overheadPaise: reportsLive.profitEstimate.otherOperatingExpensesPaise,
          operatingProfitPaise: reportsLive.profitEstimate.estimatedOperatingProfitPaise,
          operatingMarginPct: reportsLive.profitEstimate.operatingMarginPct,
          momDrivers: [
            `COGS basis: ${reportsLive.profitEstimate.cogsBasis}`,
            `Missing: ${reportsLive.profitEstimate.missing.join('; ')}`,
          ],
          note: `Estimated monthly operating profit (${reportsLive.profitEstimate.month}). ${reportsLive.profitEstimate.cogsBasis}. Missing: ${reportsLive.profitEstimate.missing.join(', ')}.`,
        }
      : emptyMonthly(
          'Requires confirmed sales, delivery reports, or posted expenses (expenses/) and recipe costs (inventory/).',
        );

  const totalAdSpendPaise =
    growthLive?.campaigns.reduce((sum, c) => sum + c.spendPaise, 0) ?? 0;

  const growthData: DashboardPayload['growth'] =
    growthLive && growthLive.migrationApplied && growthLive.campaigns.length > 0
      ? {
          status: 'available',
          note: growthLive.note || 'Estimated from same-weekday baselines.',
          totalBudgetPaise: totalAdSpendPaise,
          totalSpendPaise: totalAdSpendPaise,
          platforms: growthLive.campaigns.map((c) => ({
            platform: `${c.channel.toUpperCase()}: ${c.startDate} → ${c.endDate}`,
            budgetPaise: c.spendPaise,
            spendPaise: c.spendPaise,
            attributedOrders: Math.max(0, Math.round(c.orderLift)),
            attributionSource: `${c.confidence} confidence · ${c.signal}`,
            breakEvenStatus: c.recommendation,
          })),
        }
      : {
          status: 'unavailable',
          note: 'Requires campaign budgets (growth/) and ad spend rows in expenses/.',
          totalBudgetPaise: null,
          totalSpendPaise: null,
          platforms: [],
        };

  const ltZomato = channel === 'all' || channel === 'zomato' ? deliveryLifetime.get('zomato')! : { salesPaise: 0, orders: 0 };
  const ltSwiggy = channel === 'all' || channel === 'swiggy' ? deliveryLifetime.get('swiggy')! : { salesPaise: 0, orders: 0 };
  const ltScopedWalkInNet = channel === 'all' || channel === 'walk_in' ? ltWalkInNetPaise : 0;
  const ltScopedWalkInOrders = channel === 'all' || channel === 'walk_in' ? ltWalkInOrders : 0;
  const ltScopedTotalNet = ltScopedWalkInNet + ltZomato.salesPaise + ltSwiggy.salesPaise;
  const ltScopedOrders = ltScopedWalkInOrders + ltZomato.orders + ltSwiggy.orders;
  const ltScopedFirst = [ltFirst, ltDelMinDate].filter((x): x is string => Boolean(x)).sort()[0] ?? null;
  const ltScopedLast = [ltLast, ltDelMaxDate].filter((x): x is string => Boolean(x)).sort().reverse()[0] ?? null;

  return {
    mode: 'live',
    businessDate,
    availableDates: availableDateRows,
    channel,
    dayStatus,
    databaseStatus: 'connected',
    storage,
    lifetime: {
      firstDate: ltScopedFirst,
      lastDate: ltScopedLast,
      totalNetSalesPaise: ltScopedTotalNet,
      totalOrders: ltScopedOrders,
      avgBillPaise: ltScopedOrders > 0 ? Math.round(ltScopedTotalNet / ltScopedOrders) : null,
      walkInNetSalesPaise: ltScopedWalkInNet,
      walkInOrders: ltScopedWalkInOrders,
      cashPaise: channel === 'all' || channel === 'walk_in' ? ltCashPaise : 0,
      cashOrders: channel === 'all' || channel === 'walk_in' ? ltCashOrders : 0,
      upiPaise: channel === 'all' || channel === 'walk_in' ? ltUpiPaise : 0,
      upiOrders: channel === 'all' || channel === 'walk_in' ? ltUpiOrders : 0,
      reportedDeliveryPaise: ltZomato.salesPaise + ltSwiggy.salesPaise,
      swiggyPaise: ltSwiggy.salesPaise,
      swiggyOrders: ltSwiggy.orders,
      zomatoPaise: ltZomato.salesPaise,
      zomatoOrders: ltZomato.orders,
      peakHours: channel === 'all' || channel === 'walk_in' ? ltPeakBuckets : [],
      items: channel === 'all' || channel === 'walk_in' ? ltRankedItems : [],
      itemPairs: channel === 'all' || channel === 'walk_in' ? ltItemPairs : [],
    },
    coverage: {
      status: coverageStatus,
      headline: coverageHeadline,
      missingChannels,
      channels,
    },
    kpis: {
      todayNetSalesPaise,
      todaySameWeekdayDeltaPct: sameWeekdayDeltaPct,
      todaySameWeekdayNote: sameWeekdayNote,
      mtdNetSalesPaise,
      mtdMomDeltaPct: null,
      mtdMomNote:
        mtdNetSalesPaise !== null
          ? mtdMissingOrderCount
            ? 'MTD sales include reported delivery amounts (some delivery order counts missing).'
            : 'Recorded MTD sales across active channels.'
          : 'Requires confirmed daily sales records for current and prior month.',
      todayOrders,
      mtdOrders,
      todayAvgBillPaise,
      mtdAvgBillPaise,
      ordersNote,
      avgBillNote,
    },
    cashUpiSplit:
      channel === 'swiggy' || channel === 'zomato' || walkInCashPaise === null || walkInUpiPaise === null
        ? {
            status: 'unavailable',
            cashPaise: null,
            upiPaise: null,
            note: 'Cash/UPI tender split applies to recorded walk-in bills.',
          }
        : {
            status: 'available',
            cashPaise: walkInCashPaise,
            upiPaise: walkInUpiPaise,
            note: 'Net walk-in Cash vs UPI after full refunds.',
          },
    peakHours:
      channel === 'swiggy' || channel === 'zomato' || peakBuckets.length === 0
        ? {
            status: 'unavailable',
            buckets: [],
            note: 'Peak hours require timestamped orders (Walk-in). Daily delivery summaries have no hourly timestamps.',
          }
        : {
            status: missingChannels.length > 0 ? 'partial' : 'available',
            buckets: peakBuckets,
            note: 'Grouped by paid walk-in order timestamp in IST.',
          },
    items:
      channel === 'swiggy' || channel === 'zomato' || rankedItems.length === 0
        ? emptyItems(
            channel === 'swiggy' || channel === 'zomato'
              ? 'Delivery Phase 1 uses daily totals only; Most Ordered Items requires itemised exports.'
              : 'No paid itemised walk-in bills recorded for this date.',
          )
        : {
            status: 'available',
            rankingRuleNote: '4 identical items on 1 bill = 4 units and 1 order. Daily delivery totals excluded.',
            note: 'Item rankings use itemised walk-in bills; margins show Cost missing until inventory/ is built.',
            top: rankedItems.slice(0, 5),
            all: rankedItems,
            pairs: itemPairs,
          },
    walkIns: walkInsData,
    monthlyPerformance: monthlyPerformanceData,
    growth: growthData,
    attention: {
      count: attentionItems.length,
      items: attentionItems,
    },
  };
}

function emptyKpis(note: string) {
  return {
    todayNetSalesPaise: null,
    todaySameWeekdayDeltaPct: null,
    todaySameWeekdayNote: note,
    mtdNetSalesPaise: null,
    mtdMomDeltaPct: null,
    mtdMomNote: 'Requires confirmed daily sales records for current and prior month.',
    todayOrders: null,
    mtdOrders: null,
    todayAvgBillPaise: null,
    mtdAvgBillPaise: null,
  };
}

function emptyItems(note: string) {
  return {
    status: 'unavailable' as const,
    rankingRuleNote: '4 identical items on 1 bill = 4 units and 1 order.',
    note,
    top: [],
    all: [],
    pairs: [],
  };
}

function emptyWalkIns(note: string) {
  return {
    status: 'unavailable' as const,
    rankingRuleNote: '2 linked bills from 1 customer on 1 cafe business day = 2 bills and 1 visit day.',
    note,
    linkedBillCoveragePct: null,
    firstVisitCount: null,
    returningVisitCount: null,
    repeat30DayCohortPct: null,
    top: [],
    all: [],
  };
}

function emptyMonthly(note: string) {
  return {
    status: 'unavailable' as const,
    isEstimated: true,
    lastCompleteExpensePeriod: null,
    revenuePaise: null,
    cogsPaise: null,
    platformFeesPaise: null,
    adSpendPaise: null,
    overheadPaise: null,
    operatingProfitPaise: null,
    operatingMarginPct: null,
    momDrivers: [],
    note,
  };
}
