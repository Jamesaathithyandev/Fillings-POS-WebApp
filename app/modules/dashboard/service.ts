import type { Pool } from 'pg';
import {
  checkDatabaseHealth,
  getStorageUsage,
  tableExists,
  type StorageUsageSummary,
} from '../../database.js';
import { getPreviewDashboard } from './preview.js';
import type { AttentionItem, ChannelFilter, DashboardPayload, DataMode } from './types.js';

function getTodayIstDate(): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date());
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
      cashUpiSplit: {
        status: 'unavailable',
        cashPaise: null,
        upiPaise: null,
        note: 'Database unavailable.',
      },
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
            detail:
              health.reason ||
              'Set the pooled DATABASE_URL environment variable and run migrations with DIRECT_URL.',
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

  const attentionItems: AttentionItem[] = [
    ...buildStorageAttention(storage),
    {
      id: 'live-upstream-pending',
      severity: 'info',
      category: 'upstream_pending',
      title: 'Upstream data modules are queued',
      detail: `Live Postgres database is connected (${(storage.dbBytes / (1024 * 1024)).toFixed(1)} MB / 500 MB), but data-producing modules (${missingModules.join(', ')}) have not been built yet. Toggle Preview mode to inspect populated charts and rankings.`,
      owningModule: 'dashboard/',
      businessDate,
    },
  ];

  return {
    mode: 'live',
    businessDate,
    availableDates: [businessDate],
    channel,
    dayStatus: 'missing_report',
    databaseStatus: 'connected',
    storage,
    coverage: {
      status: 'unavailable',
      headline: 'No live cafe reports recorded yet for this date',
      missingChannels: ['Walk-in', 'Swiggy', 'Zomato'],
      channels: [
        { channel: 'walk_in', label: 'Walk-in', status: 'missing_report', missingDays: 1, netSalesPaise: null, orders: null },
        { channel: 'swiggy', label: 'Swiggy', status: 'missing_report', missingDays: 1, netSalesPaise: null, orders: null },
        { channel: 'zomato', label: 'Zomato', status: 'missing_report', missingDays: 1, netSalesPaise: null, orders: null },
      ],
    },
    kpis: emptyKpis('Requires walk-in bills or delivery uploads to compare same weekday.'),
    cashUpiSplit: {
      status: 'unavailable',
      cashPaise: null,
      upiPaise: null,
      note: 'Requires walk-in bill tender records (sales/ module).',
    },
    peakHours: {
      status: 'unavailable',
      buckets: [],
      note: 'Requires order timestamps from sales/ or delivery/ uploads.',
    },
    items: emptyItems('Requires itemised bills (sales/ or itemised delivery/ uploads) and recipe costs (inventory/).'),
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

function channelParamIsZomato(channel: ChannelFilter | undefined): boolean {
  return channel === 'zomato';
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
