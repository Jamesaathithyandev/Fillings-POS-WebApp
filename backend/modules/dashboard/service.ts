import type { Pool } from 'pg';
import {
  checkDatabaseHealth,
  getStorageUsage,
  tableExists,
  type StorageUsageSummary,
} from '../../database';
import { getPreviewDashboard } from './preview';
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
  const mode: DataMode = options.mode === 'preview' ? 'preview' : 'live';
  const channel: ChannelFilter =
    options.channel === 'walk_in' || options.channel === 'swiggy' || options.channel === 'zomato'
      ? options.channel
      : 'all';

  if (mode === 'preview') {
    return getPreviewDashboard(options.businessDate || '2026-12-04', channel);
  }

  const businessDate = options.businessDate || getTodayIstDate();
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
    tableExists(pool, 'daily_channel_status'),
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

  // Read real Walk-in sales from sales_bills + sales_refunds + sales_daily_status when migrated
  let walkInDayNetPaise: number | null = null;
  let walkInDayOrders: number | null = null;
  let walkInDayRefundsCount = 0;
  let walkInDayRefundPaise = 0;
  let walkInMtdNetPaise: number | null = null;
  let walkInMtdOrders: number | null = null;
  let walkInCashPaise: number | null = null;
  let walkInUpiPaise: number | null = null;
  let walkInStatusRow: 'open' | 'closed' | 'confirmed_zero' | null = null;
  let sameWeekdayNetPaise: number | null = null;
  let peakBuckets: PeakHourBucket[] = [];
  let rankedItems: ItemRankingRow[] = [];
  let itemPairs: ItemPairRow[] = [];

  if (hasSales) {
    const monthStart = `${businessDate.slice(0, 7)}-01`;
    const sameWeekdayDate = addDays(businessDate, -7);

    const [dayAgg, mtdAgg, prevAgg, statusRes, peakRes, itemRes, pairRes] = await Promise.all([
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
    ]);

    walkInStatusRow = statusRes.rows[0]?.status ?? null;
    const dayRow = dayAgg.rows[0];
    const mtdRow = mtdAgg.rows[0];

    const dayOrders = Number(dayRow?.orders ?? 0);
    const dayNet = Number(dayRow?.net_paise ?? 0);
    walkInDayRefundsCount = Number(dayRow?.refund_count ?? 0);
    walkInDayRefundPaise = Number(dayRow?.refund_paise ?? 0);

    const mtdOrders = Number(mtdRow?.orders ?? 0);
    const mtdNet = Number(mtdRow?.net_paise ?? 0);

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

    if (mtdOrders > 0) {
      walkInMtdNetPaise = mtdNet;
      walkInMtdOrders = mtdOrders;
    }

    if (Number(prevAgg.rows[0]?.total_rows ?? 0) > 0) {
      sameWeekdayNetPaise = Number(prevAgg.rows[0]?.net_paise ?? 0);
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
    { channel: 'swiggy', label: 'Swiggy', status: 'missing_report', missingDays: 1, netSalesPaise: null, orders: null },
    { channel: 'zomato', label: 'Zomato', status: 'missing_report', missingDays: 1, netSalesPaise: null, orders: null },
  ];

  const scopedChannels = channel === 'all' ? channels : channels.filter((c) => c.channel === channel);
  const missingChannels = scopedChannels.filter((c) => c.status === 'missing_report').map((c) => c.label);
  const recordedScoped = scopedChannels.filter((c) => c.status === 'recorded');

  const todayNetSalesPaise =
    channel === 'swiggy' || channel === 'zomato'
      ? null
      : walkInDayNetPaise;
  const todayOrders =
    channel === 'swiggy' || channel === 'zomato'
      ? null
      : walkInDayOrders;
  const todayAvgBillPaise =
    todayNetSalesPaise !== null && todayOrders !== null && todayOrders > 0
      ? Math.round(todayNetSalesPaise / todayOrders)
      : null;

  const mtdNetSalesPaise = channel === 'swiggy' || channel === 'zomato' ? null : walkInMtdNetPaise;
  const mtdOrders = channel === 'swiggy' || channel === 'zomato' ? null : walkInMtdOrders;
  const mtdAvgBillPaise =
    mtdNetSalesPaise !== null && mtdOrders !== null && mtdOrders > 0
      ? Math.round(mtdNetSalesPaise / mtdOrders)
      : null;

  let dayStatus: DayStatus = 'missing_report';
  if (channel === 'swiggy' || channel === 'zomato') {
    dayStatus = 'missing_report';
  } else if (walkInStatusRow === 'closed') {
    dayStatus = 'closed';
  } else if (walkInStatusRow === 'confirmed_zero' && (walkInDayOrders ?? 0) === 0) {
    dayStatus = 'confirmed_zero';
  } else if (walkInStatusRow === 'open' || (walkInDayOrders ?? 0) > 0) {
    dayStatus = 'open';
  }

  let coverageStatus: 'available' | 'partial' | 'unavailable' = 'unavailable';
  let coverageHeadline = 'No live cafe reports recorded yet for this date';
  if (dayStatus === 'confirmed_zero' && channel === 'walk_in') {
    coverageStatus = 'available';
    coverageHeadline = 'Confirmed zero-sales day (Walk-in)';
  } else if (recordedScoped.length > 0 && missingChannels.length > 0 && todayNetSalesPaise !== null) {
    coverageStatus = 'partial';
    coverageHeadline = `${formatInrShort(todayNetSalesPaise)} recorded · Partial coverage (${missingChannels.join(', ')} missing)`;
  } else if (recordedScoped.length > 0 && missingChannels.length === 0 && todayNetSalesPaise !== null) {
    coverageStatus = 'available';
    coverageHeadline = `${formatInrShort(todayNetSalesPaise)} recorded (Walk-in)`;
  } else if (dayStatus === 'closed') {
    coverageStatus = 'partial';
    coverageHeadline =
      todayNetSalesPaise !== null && todayNetSalesPaise > 0
        ? `${formatInrShort(todayNetSalesPaise)} recorded · Walk-in closed${missingChannels.length ? ` (${missingChannels.join(', ')} missing)` : ''}`
        : 'Walk-in closed for this date';
  }

  let sameWeekdayDeltaPct: number | null = null;
  let sameWeekdayNote = 'Requires walk-in bills or delivery uploads 7 days ago to compare same weekday.';
  if (todayNetSalesPaise !== null && sameWeekdayNetPaise !== null && sameWeekdayNetPaise > 0) {
    sameWeekdayDeltaPct = Number(
      (((todayNetSalesPaise - sameWeekdayNetPaise) / sameWeekdayNetPaise) * 100).toFixed(1),
    );
    const sign = sameWeekdayDeltaPct >= 0 ? '+' : '';
    sameWeekdayNote = `${sign}${sameWeekdayDeltaPct}% vs same weekday last week`;
  } else if (walkInDayRefundsCount > 0) {
    sameWeekdayNote = `Includes ${walkInDayRefundsCount} full refund(s) (-${formatInrShort(walkInDayRefundPaise)})`;
  }

  const attentionItems: AttentionItem[] = [...buildStorageAttention(storage)];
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

  return {
    mode: 'live',
    businessDate,
    availableDates: [businessDate],
    channel,
    dayStatus,
    databaseStatus: 'connected',
    storage,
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
          ? 'Walk-in MTD recorded (prior month comparison requires prior month bills).'
          : 'Requires confirmed daily sales records for current and prior month.',
      todayOrders,
      mtdOrders,
      todayAvgBillPaise,
      mtdAvgBillPaise,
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
            note: 'No paid orders recorded for this date/channel yet.',
          }
        : {
            status: missingChannels.length > 0 ? 'partial' : 'available',
            buckets: peakBuckets,
            note: 'Grouped by paid order timestamp in IST.',
          },
    items:
      channel === 'swiggy' || channel === 'zomato' || rankedItems.length === 0
        ? emptyItems(
            hasSales
              ? 'No paid itemised walk-in bills recorded for this date/channel.'
              : 'Requires itemised bills (sales/ or itemised delivery/ uploads).',
          )
        : {
            status: 'available',
            rankingRuleNote: '4 identical items on 1 bill = 4 units and 1 order. Refunded bills excluded.',
            note: 'Item rankings work without recipe costs; margins show Cost missing until inventory/ is built.',
            top: rankedItems.slice(0, 5),
            all: rankedItems,
            pairs: itemPairs,
          },
    walkIns: emptyWalkIns('Requires walk-in bills linked to customer profiles (customers/ and loyalty/).'),
    monthlyPerformance: emptyMonthly(
      'Requires confirmed sales, delivery settlements, posted expenses (expenses/), and recipe costs (inventory/).',
    ),
    growth: {
      status: 'unavailable',
      note: 'Requires campaign budgets (growth/) and matched ad expenses (expenses/).',
      totalBudgetPaise: null,
      totalSpendPaise: null,
      platforms: [],
    },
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
