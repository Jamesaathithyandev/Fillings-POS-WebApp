export type DataMode = 'live' | 'preview';
export type ChannelFilter = 'all' | 'walk_in' | 'swiggy' | 'zomato';
export type SalesChannel = 'walk_in' | 'swiggy' | 'zomato';
export type DayStatus = 'open' | 'closed' | 'confirmed_zero' | 'missing_report' | 'database_unavailable';
export type DataAvailability = 'available' | 'partial' | 'unavailable';

export interface ChannelCoverageRow {
  channel: SalesChannel;
  label: string;
  status: 'recorded' | 'confirmed_zero' | 'closed' | 'missing_report' | 'inactive' | 'before_start';
  missingDays: number;
  netSalesPaise: number | null;
  orders: number | null;
  sourceLabel?: string;
}

export interface ItemRankingRow {
  itemId: string;
  name: string;
  category: string;
  units: number;
  orders: number;
  netSalesPaise: number;
  estimatedMarginPaise: number | null;
  estimatedMarginPct: number | null;
  marginStatus: 'estimated' | 'cost_missing';
  soldOutTime: string | null;
}

export interface CustomerRankingRow {
  customerId: string;
  name: string;
  visitDays: number;
  linkedBills: number;
  totalSpendPaise: number;
  avgBillPaise: number | null;
  lastVisitDate: string;
  rewardProgressLabel: string;
}

export interface AttentionItem {
  id: string;
  severity: 'action' | 'warning' | 'info';
  category: 'missing_upload' | 'unclosed_day' | 'unresolved_expense' | 'payout_diff' | 'upstream_pending';
  title: string;
  detail: string;
  owningModule: string;
  businessDate: string | null;
}

export interface PeakHourBucket {
  hourLabel: string;
  orders: number;
  netSalesPaise: number;
}

export interface ItemPairRow {
  pairLabel: string;
  coOrders: number;
}

export interface DashboardLifetimeSummary {
  firstDate: string | null;
  lastDate: string | null;
  totalNetSalesPaise: number;
  totalOrders: number;
  avgBillPaise: number | null;
  walkInNetSalesPaise: number;
  walkInOrders: number;
  cashPaise: number;
  cashOrders: number;
  upiPaise: number;
  upiOrders: number;
  reportedDeliveryPaise: number;
  swiggyPaise: number;
  swiggyOrders: number | null;
  zomatoPaise: number;
  zomatoOrders: number | null;
  peakHours: PeakHourBucket[];
  items: ItemRankingRow[];
  itemPairs: ItemPairRow[];
}

export interface DashboardPayload {
  mode: DataMode;
  businessDate: string;
  availableDates: string[];
  channel: ChannelFilter;
  dayStatus: DayStatus;
  lifetime?: DashboardLifetimeSummary;
  coverage: {
    status: DataAvailability;
    headline: string;
    missingChannels: string[];
    channels: ChannelCoverageRow[];
  };
  kpis: {
    todayNetSalesPaise: number | null;
    todaySameWeekdayDeltaPct: number | null;
    todaySameWeekdayNote: string;
    mtdNetSalesPaise: number | null;
    mtdMomDeltaPct: number | null;
    mtdMomNote: string;
    todayOrders: number | null;
    mtdOrders: number | null;
    todayAvgBillPaise: number | null;
    mtdAvgBillPaise: number | null;
    ordersNote?: string;
    avgBillNote?: string;
  };
  cashUpiSplit: {
    status: DataAvailability;
    cashPaise: number | null;
    upiPaise: number | null;
    note: string;
  };
  peakHours: {
    status: DataAvailability;
    buckets: PeakHourBucket[];
    note: string;
  };
  items: {
    status: DataAvailability;
    rankingRuleNote: string;
    note: string;
    top: ItemRankingRow[];
    all: ItemRankingRow[];
    pairs: ItemPairRow[];
  };
  walkIns: {
    status: DataAvailability;
    rankingRuleNote: string;
    note: string;
    linkedBillCoveragePct: number | null;
    firstVisitCount: number | null;
    returningVisitCount: number | null;
    repeat30DayCohortPct: number | null;
    top: CustomerRankingRow[];
    all: CustomerRankingRow[];
  };
  monthlyPerformance: {
    status: DataAvailability;
    isEstimated: boolean;
    lastCompleteExpensePeriod: string | null;
    revenuePaise: number | null;
    cogsPaise: number | null;
    platformFeesPaise: number | null;
    adSpendPaise: number | null;
    overheadPaise: number | null;
    operatingProfitPaise: number | null;
    operatingMarginPct: number | null;
    momDrivers: string[];
    note: string;
  };
  growth: {
    status: DataAvailability;
    note: string;
    totalBudgetPaise: number | null;
    totalSpendPaise: number | null;
    platforms: Array<{
      platform: string;
      budgetPaise: number;
      spendPaise: number;
      attributedOrders: number;
      attributionSource: string;
      breakEvenStatus: string;
    }>;
  };
  attention: {
    count: number;
    items: AttentionItem[];
  };
  databaseStatus: 'connected' | 'unavailable';
  storage?: {
    dbBytes: number;
    dbQuotaBytes: number;
    dbPct: number;
    trackedFileBytes: number;
    fileQuotaBytes: number;
    filePct: number;
    fileBytesAreEstimate: boolean;
  };
}
