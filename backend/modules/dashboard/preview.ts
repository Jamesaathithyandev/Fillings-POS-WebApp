import type {
  AttentionItem,
  ChannelCoverageRow,
  ChannelFilter,
  CustomerRankingRow,
  DashboardPayload,
  DayStatus,
  ItemRankingRow,
  PeakHourBucket,
} from './types';

const PREVIEW_DATES = ['2026-12-04', '2026-12-03', '2026-12-02', '2026-12-01'];

interface PreviewDayRecord {
  dayStatus: DayStatus;
  channels: ChannelCoverageRow[];
  sameWeekdayDeltaPct: number | null;
  sameWeekdayNote: string;
  cashPaise: number | null;
  upiPaise: number | null;
  peakHours: PeakHourBucket[];
}

const PREVIEW_DAYS: Record<string, PreviewDayRecord> = {
  '2026-12-04': {
    dayStatus: 'open',
    channels: [
      { channel: 'walk_in', label: 'Walk-in', status: 'recorded', missingDays: 0, netSalesPaise: 1285000, orders: 34 },
      { channel: 'swiggy', label: 'Swiggy', status: 'missing_report', missingDays: 1, netSalesPaise: null, orders: null },
      { channel: 'zomato', label: 'Zomato', status: 'recorded', missingDays: 0, netSalesPaise: 560000, orders: 14 },
    ],
    sameWeekdayDeltaPct: 8.4,
    sameWeekdayNote: '+8.4% vs last Friday (recorded channels)',
    cashPaise: 465000,
    upiPaise: 820000,
    peakHours: [
      { hourLabel: '09:00', orders: 4, netSalesPaise: 142000 },
      { hourLabel: '11:00', orders: 7, netSalesPaise: 265000 },
      { hourLabel: '13:00', orders: 14, netSalesPaise: 548000 },
      { hourLabel: '16:00', orders: 9, netSalesPaise: 332000 },
      { hourLabel: '19:00', orders: 14, netSalesPaise: 558000 },
    ],
  },
  '2026-12-03': {
    dayStatus: 'closed',
    channels: [
      { channel: 'walk_in', label: 'Walk-in', status: 'recorded', missingDays: 0, netSalesPaise: 1420000, orders: 38 },
      { channel: 'swiggy', label: 'Swiggy', status: 'recorded', missingDays: 0, netSalesPaise: 640000, orders: 17 },
      { channel: 'zomato', label: 'Zomato', status: 'recorded', missingDays: 0, netSalesPaise: 510000, orders: 13 },
    ],
    sameWeekdayDeltaPct: 5.2,
    sameWeekdayNote: '+5.2% vs last Thursday (all channels complete)',
    cashPaise: 510000,
    upiPaise: 910000,
    peakHours: [
      { hourLabel: '09:00', orders: 6, netSalesPaise: 215000 },
      { hourLabel: '11:00', orders: 10, netSalesPaise: 378000 },
      { hourLabel: '13:00', orders: 19, netSalesPaise: 724000 },
      { hourLabel: '16:00', orders: 13, netSalesPaise: 488000 },
      { hourLabel: '19:00', orders: 20, netSalesPaise: 765000 },
    ],
  },
  '2026-12-02': {
    dayStatus: 'closed',
    channels: [
      { channel: 'walk_in', label: 'Walk-in', status: 'recorded', missingDays: 0, netSalesPaise: 1180000, orders: 31 },
      { channel: 'swiggy', label: 'Swiggy', status: 'recorded', missingDays: 0, netSalesPaise: 495000, orders: 14 },
      { channel: 'zomato', label: 'Zomato', status: 'confirmed_zero', missingDays: 0, netSalesPaise: 0, orders: 0 },
    ],
    sameWeekdayDeltaPct: -3.1,
    sameWeekdayNote: '-3.1% vs last Wednesday · Zomato confirmed ₹0',
    cashPaise: 420000,
    upiPaise: 760000,
    peakHours: [
      { hourLabel: '09:00', orders: 5, netSalesPaise: 185000 },
      { hourLabel: '11:00', orders: 8, netSalesPaise: 294000 },
      { hourLabel: '13:00', orders: 13, netSalesPaise: 492000 },
      { hourLabel: '16:00', orders: 9, netSalesPaise: 325000 },
      { hourLabel: '19:00', orders: 10, netSalesPaise: 379000 },
    ],
  },
  '2026-12-01': {
    dayStatus: 'closed',
    channels: [
      { channel: 'walk_in', label: 'Walk-in', status: 'closed', missingDays: 0, netSalesPaise: null, orders: null },
      { channel: 'swiggy', label: 'Swiggy', status: 'closed', missingDays: 0, netSalesPaise: null, orders: null },
      { channel: 'zomato', label: 'Zomato', status: 'closed', missingDays: 0, netSalesPaise: null, orders: null },
    ],
    sameWeekdayDeltaPct: null,
    sameWeekdayNote: 'Cafe closed on this business date (weekly off)',
    cashPaise: null,
    upiPaise: null,
    peakHours: [],
  },
};

const ALL_ITEMS: ItemRankingRow[] = [
  {
    itemId: 'itm-1',
    name: 'Paneer Tikka Sandwich',
    category: 'Sandwiches',
    units: 28,
    orders: 19,
    netSalesPaise: 784000,
    estimatedMarginPaise: 462000,
    estimatedMarginPct: 58.9,
    marginStatus: 'estimated',
    soldOutTime: null,
  },
  {
    itemId: 'itm-2',
    name: 'Iced Vietnamese Coffee',
    category: 'Cold Coffee',
    units: 24,
    orders: 21,
    netSalesPaise: 528000,
    estimatedMarginPaise: 384000,
    estimatedMarginPct: 72.7,
    marginStatus: 'estimated',
    soldOutTime: null,
  },
  {
    itemId: 'itm-3',
    name: 'Classic Cold Brew',
    category: 'Cold Coffee',
    units: 18,
    orders: 16,
    netSalesPaise: 378000,
    estimatedMarginPaise: 279000,
    estimatedMarginPct: 73.8,
    marginStatus: 'estimated',
    soldOutTime: '17:40 IST',
  },
  {
    itemId: 'itm-4',
    name: 'Peri-Peri Fries',
    category: 'Sides',
    units: 16,
    orders: 15,
    netSalesPaise: 288000,
    estimatedMarginPaise: 192000,
    estimatedMarginPct: 66.7,
    marginStatus: 'estimated',
    soldOutTime: null,
  },
  {
    itemId: 'itm-5',
    name: 'Filter Kaapi',
    category: 'Hot Coffee',
    units: 15,
    orders: 12,
    netSalesPaise: 195000,
    estimatedMarginPaise: null,
    estimatedMarginPct: null,
    marginStatus: 'cost_missing',
    soldOutTime: null,
  },
  {
    itemId: 'itm-6',
    name: 'Mushroom Melt Toastie',
    category: 'Sandwiches',
    units: 11,
    orders: 9,
    netSalesPaise: 319000,
    estimatedMarginPaise: 181000,
    estimatedMarginPct: 56.7,
    marginStatus: 'estimated',
    soldOutTime: '18:15 IST',
  },
];

const ALL_CUSTOMERS: CustomerRankingRow[] = [
  {
    customerId: 'cust-1',
    name: 'Ananya Rao',
    visitDays: 6,
    linkedBills: 9,
    totalSpendPaise: 486000,
    avgBillPaise: 54000,
    lastVisitDate: '2026-12-04',
    rewardProgressLabel: '6 / 8 stamps',
  },
  {
    customerId: 'cust-2',
    name: 'Rohan Kulkarni',
    visitDays: 5,
    linkedBills: 6,
    totalSpendPaise: 342000,
    avgBillPaise: 57000,
    lastVisitDate: '2026-12-04',
    rewardProgressLabel: '1 reward ready',
  },
  {
    customerId: 'cust-3',
    name: 'Meera Iyer',
    visitDays: 4,
    linkedBills: 5,
    totalSpendPaise: 275000,
    avgBillPaise: 55000,
    lastVisitDate: '2026-12-03',
    rewardProgressLabel: '5 / 8 stamps',
  },
  {
    customerId: 'cust-4',
    name: 'Karthik Nair',
    visitDays: 3,
    linkedBills: 4,
    totalSpendPaise: 198000,
    avgBillPaise: 49500,
    lastVisitDate: '2026-12-03',
    rewardProgressLabel: '4 / 8 stamps',
  },
  {
    customerId: 'cust-5',
    name: 'Siddharth Menon',
    visitDays: 3,
    linkedBills: 3,
    totalSpendPaise: 162000,
    avgBillPaise: 54000,
    lastVisitDate: '2026-12-02',
    rewardProgressLabel: '3 / 8 stamps',
  },
];

const PREVIEW_ATTENTION: AttentionItem[] = [
  {
    id: 'att-1',
    severity: 'action',
    category: 'missing_upload',
    title: 'Swiggy daily report missing for 2026-12-04',
    detail: 'MTD and Today totals show recorded channels only until the Swiggy CSV/report is uploaded.',
    owningModule: 'delivery/',
    businessDate: '2026-12-04',
  },
  {
    id: 'att-2',
    severity: 'warning',
    category: 'unresolved_expense',
    title: '2 expense rows need category confirmation',
    detail: 'November PDF import has 2 vendor lines awaiting owner mapping before posting.',
    owningModule: 'expenses/',
    businessDate: '2026-11-30',
  },
  {
    id: 'att-3',
    severity: 'warning',
    category: 'payout_diff',
    title: 'Zomato settlement difference of ₹420',
    detail: 'Expected net payout ₹18,920 vs bank deposit ₹18,500 (commission/promo adjustment).',
    owningModule: 'delivery/',
    businessDate: '2026-12-02',
  },
  {
    id: 'att-4',
    severity: 'info',
    category: 'unclosed_day',
    title: '2026-12-04 walk-in register is still open',
    detail: 'Run daily close after counter hours to lock cash/UPI reconciliation.',
    owningModule: 'sales/',
    businessDate: '2026-12-04',
  },
];

function formatInrShort(paise: number): string {
  return `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;
}

export function getPreviewDashboard(businessDate: string, channel: ChannelFilter): DashboardPayload {
  const safeDate = PREVIEW_DAYS[businessDate] ? businessDate : PREVIEW_DATES[0];
  const day = PREVIEW_DAYS[safeDate];

  const filteredChannels =
    channel === 'all' ? day.channels : day.channels.filter((entry) => entry.channel === channel);

  const missingChannels = filteredChannels
    .filter((entry) => entry.status === 'missing_report')
    .map((entry) => entry.label);

  const allClosed = filteredChannels.every((entry) => entry.status === 'closed');
  const allConfirmedZero = filteredChannels.every((entry) => entry.status === 'confirmed_zero');
  const allMissing = filteredChannels.every((entry) => entry.status === 'missing_report');

  const recordedChannels = filteredChannels.filter((entry) => entry.status === 'recorded');
  const todayNetSalesPaise = allClosed || allMissing
    ? null
    : allConfirmedZero
      ? 0
      : recordedChannels.reduce((sum, entry) => sum + (entry.netSalesPaise ?? 0), 0);

  const todayOrders = allClosed || allMissing
    ? null
    : allConfirmedZero
      ? 0
      : recordedChannels.reduce((sum, entry) => sum + (entry.orders ?? 0), 0);

  const todayAvgBillPaise =
    todayNetSalesPaise !== null && todayOrders !== null && todayOrders > 0
      ? Math.round(todayNetSalesPaise / todayOrders)
      : null;

  const effectiveDayStatus: DayStatus = allClosed
    ? 'closed'
    : allConfirmedZero
      ? 'confirmed_zero'
      : allMissing
        ? 'missing_report'
        : day.dayStatus;

  const monthRows = PREVIEW_DATES
    .filter(date => date <= safeDate && date.slice(0, 7) === safeDate.slice(0, 7))
    .flatMap(date => PREVIEW_DAYS[date].channels)
    .filter(row => channel === 'all' || row.channel === channel);
  const mtdBasePaise = monthRows.reduce((sum, row) => sum + (row.netSalesPaise ?? 0), 0);
  const mtdOrders = monthRows.reduce((sum, row) => sum + (row.orders ?? 0), 0);
  const partialMonth = monthRows.some(row => row.status === 'missing_report');

  let coverageHeadline = 'All selected channels reported';
  let coverageStatus: 'available' | 'partial' | 'unavailable' = 'available';
  if (allClosed) {
    coverageStatus = 'unavailable';
    coverageHeadline = 'Cafe closed on this date';
  } else if (allMissing) {
    coverageStatus = 'unavailable';
    coverageHeadline = `${missingChannels.join(', ')} report missing`;
  } else if (missingChannels.length > 0 && todayNetSalesPaise !== null) {
    coverageStatus = 'partial';
    coverageHeadline = `${formatInrShort(todayNetSalesPaise)} recorded · Partial coverage (${missingChannels.join(', ')} missing)`;
  } else if (allConfirmedZero) {
    coverageStatus = 'available';
    coverageHeadline = 'Confirmed zero-sales day';
  }

  return {
    mode: 'preview',
    businessDate: safeDate,
    availableDates: PREVIEW_DATES,
    channel,
    dayStatus: effectiveDayStatus,
    coverage: {
      status: coverageStatus,
      headline: coverageHeadline,
      missingChannels,
      channels: day.channels,
    },
    kpis: {
      todayNetSalesPaise,
      todaySameWeekdayDeltaPct: allClosed || allMissing ? null : day.sameWeekdayDeltaPct,
      todaySameWeekdayNote: allMissing ? 'Missing report for selected channel' : day.sameWeekdayNote,
      mtdNetSalesPaise: mtdBasePaise,
      mtdMomDeltaPct: null,
      mtdMomNote: partialMonth ? 'Partial · missing delivery reports' : 'Recorded through the selected date',
      todayOrders,
      mtdOrders,
      todayAvgBillPaise,
      mtdAvgBillPaise: mtdOrders > 0 ? Math.round(mtdBasePaise / mtdOrders) : null,
    },
    cashUpiSplit:
      channel === 'swiggy' || channel === 'zomato'
        ? {
            status: 'unavailable',
            cashPaise: null,
            upiPaise: null,
            note: 'Cash/UPI tender split applies to walk-in bills only.',
          }
        : day.cashPaise === null || day.upiPaise === null
          ? {
              status: 'unavailable',
              cashPaise: null,
              upiPaise: null,
              note: 'No walk-in tender records on a closed day.',
            }
          : {
              status: 'available',
              cashPaise: day.cashPaise,
              upiPaise: day.upiPaise,
              note: 'Walk-in bills reconciled by payment tender.',
            },
    peakHours:
      day.peakHours.length === 0
        ? { status: 'unavailable', buckets: [], note: 'No orders on closed day.' }
        : {
            status: missingChannels.length > 0 ? 'partial' : 'available',
            buckets: day.peakHours,
            note: 'Grouped by order timestamp in IST.',
          },
    items: {
      status: allClosed || allMissing || allConfirmedZero ? 'unavailable' : 'available',
      rankingRuleNote: '4 identical items on 1 bill = 4 units and 1 order.',
      note: 'Margins marked Estimated use recipe costs until monthly stock count closes.',
      top: ALL_ITEMS.slice(0, 5),
      all: ALL_ITEMS,
      pairs: [
        { pairLabel: 'Paneer Tikka Sandwich + Iced Vietnamese Coffee', coOrders: 7 },
        { pairLabel: 'Peri-Peri Fries + Classic Cold Brew', coOrders: 5 },
      ],
    },
    walkIns: {
      status: 'available',
      rankingRuleNote: '2 linked bills from 1 customer on 1 cafe business day = 2 bills and 1 visit day.',
      note: 'Named walk-in regulars ranked by distinct cafe business dates.',
      linkedBillCoveragePct: 64.5,
      firstVisitCount: 11,
      returningVisitCount: 23,
      repeat30DayCohortPct: 42.0,
      top: ALL_CUSTOMERS.slice(0, 5),
      all: ALL_CUSTOMERS,
    },
    monthlyPerformance: {
      status: 'available',
      isEstimated: true,
      lastCompleteExpensePeriod: 'November 2026',
      revenuePaise: 41200000,
      cogsPaise: 14830000,
      platformFeesPaise: 4940000,
      adSpendPaise: 1850000,
      overheadPaise: 11200000,
      operatingProfitPaise: 8380000,
      operatingMarginPct: 20.3,
      momDrivers: [
        'Walk-in cold coffee volume up +14% MoM',
        'Swiggy ad spend reduced by ₹3,200 with steady order share',
      ],
      note: 'Estimated operating profit using recipe COGS and last complete expense period (November 2026).',
    },
    growth: {
      status: 'available',
      note: 'Ad budget vs actual spend from local campaign and expense records.',
      totalBudgetPaise: 2500000,
      totalSpendPaise: 1850000,
      platforms: [
        {
          platform: 'Swiggy Ads',
          budgetPaise: 1500000,
          spendPaise: 1120000,
          attributedOrders: 48,
          attributionSource: 'Swiggy campaign export',
          breakEvenStatus: 'Above break-even (1.8x contribution)',
        },
        {
          platform: 'Zomato Ads',
          budgetPaise: 1000000,
          spendPaise: 730000,
          attributedOrders: 29,
          attributionSource: 'Zomato promo report',
          breakEvenStatus: 'Near break-even (1.1x contribution)',
        },
      ],
    },
    attention: {
      count: PREVIEW_ATTENTION.length,
      items: PREVIEW_ATTENTION,
    },
    databaseStatus: 'connected',
  };
}
