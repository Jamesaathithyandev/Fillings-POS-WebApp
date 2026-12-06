import {
  BASELINE_WEEKS,
  CARRYOVER_DAYS,
  DEFAULT_GROSS_MARGIN_PCT,
  MIN_BASELINE_DAYS_HIGH,
  MIN_BASELINE_DAYS_MEDIUM,
  MIN_CAMPAIGN_DAYS_FOR_CONFIDENCE,
  NOISE_Z_HIGH,
  NOISE_Z_MEDIUM,
  RECOMMENDATION_COPY,
  ROI_THRESHOLDS,
  type AdChannel,
} from './roiConfig';

export type ConfidenceLevel = 'low' | 'medium' | 'high';
export type SignalLabel = 'Likely worked' | 'Unclear' | "Likely didn't";

export interface AdCampaignInput {
  id: string;
  channel: AdChannel;
  startDate: string; // YYYY-MM-DD (Asia/Kolkata)
  endDate: string; // YYYY-MM-DD (Asia/Kolkata)
  spendPaise: number;
  notes: string;
  createdAt?: string;
}

export interface DailyMetricPoint {
  date: string; // YYYY-MM-DD (Asia/Kolkata)
  revenuePaise: number;
  orders: number;
  newCustomers: number | null;
}

export interface DailyComparisonPoint {
  date: string;
  actualRevenuePaise: number;
  baselineRevenuePaise: number;
  actualOrders: number;
  baselineOrders: number;
}

export interface CampaignRoiResult {
  id: string;
  channel: AdChannel;
  startDate: string;
  endDate: string;
  windowEndDate: string;
  campaignDays: number;
  windowDays: number;
  spendPaise: number;
  notes: string;
  actualRevenuePaise: number;
  baselineRevenuePaise: number;
  incrementalRevenuePaise: number;
  incrementalGrossProfitPaise: number;
  actualOrders: number;
  baselineOrders: number;
  orderLift: number;
  roi: number | null;
  revenuePerRupee: number | null;
  newCustomersCount: number | null;
  baselineDaysMatched: number;
  isOverlapping: boolean;
  overlapNote: string | null;
  confidence: ConfidenceLevel;
  confidenceReasons: string[];
  signal: SignalLabel;
  recommendation: string;
  dailySeries: DailyComparisonPoint[];
}

export interface ChannelSummaryResult {
  channel: AdChannel;
  campaignCount: number;
  totalSpendPaise: number;
  averageRoi: number | null;
  latestSignal: SignalLabel | null;
  latestRecommendation: string | null;
}

export function todayIstDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function addDaysIst(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utcMs = Date.UTC(y, m - 1, d + days);
  const dt = new Date(utcMs);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function diffDaysIst(startDate: string, endDate: string): number {
  const [y1, m1, d1] = startDate.split('-').map(Number);
  const [y2, m2, d2] = endDate.split('-').map(Number);
  const ms1 = Date.UTC(y1, m1 - 1, d1);
  const ms2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((ms2 - ms1) / 86_400_000);
}

export function listDatesIst(startDate: string, endDate: string): string[] {
  const count = diffDaysIst(startDate, endDate) + 1;
  if (count <= 0) return [];
  const dates: string[] = [];
  for (let i = 0; i < count; i++) {
    dates.push(addDaysIst(startDate, i));
  }
  return dates;
}

function stdDev(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function downgradeConfidence(c: ConfidenceLevel): ConfidenceLevel {
  if (c === 'high') return 'medium';
  return 'low';
}

export function evaluateCampaignsRoi(params: {
  campaigns: AdCampaignInput[];
  metricsByChannel: Partial<Record<AdChannel, DailyMetricPoint[]>>;
  grossMarginPct?: number;
  carryoverDays?: number;
}): {
  results: CampaignRoiResult[];
  channelSummaries: ChannelSummaryResult[];
} {
  const grossMarginPct = params.grossMarginPct ?? DEFAULT_GROSS_MARGIN_PCT;
  const carryoverDays = params.carryoverDays ?? CARRYOVER_DAYS;

  // Index daily metrics by channel -> date
  const metricIndex = new Map<AdChannel, Map<string, DailyMetricPoint>>();
  for (const [ch, list] of Object.entries(params.metricsByChannel) as [AdChannel, DailyMetricPoint[]][]) {
    const m = new Map<string, DailyMetricPoint>();
    for (const pt of list ?? []) m.set(pt.date, pt);
    metricIndex.set(ch, m);
  }

  // Precompute all campaign ad windows to exclude from baselines and detect overlaps
  const windows = params.campaigns.map((c) => ({
    id: c.id,
    channel: c.channel,
    startDate: c.startDate,
    endDate: c.endDate,
    windowEndDate: addDaysIst(c.endDate, carryoverDays),
  }));

  const results: CampaignRoiResult[] = params.campaigns.map((campaign) => {
    const windowEndDate = addDaysIst(campaign.endDate, carryoverDays);
    const campaignDays = diffDaysIst(campaign.startDate, campaign.endDate) + 1;
    const windowDates = listDatesIst(campaign.startDate, windowEndDate);
    const windowDays = windowDates.length;
    const channelMetrics = metricIndex.get(campaign.channel) ?? new Map<string, DailyMetricPoint>();

    // Check overlap with any other campaign's ad window
    const isOverlapping = windows.some(
      (other) =>
        other.id !== campaign.id &&
        other.startDate <= windowEndDate &&
        other.windowEndDate >= campaign.startDate,
    );

    let actualRevenuePaise = 0;
    let baselineRevenuePaise = 0;
    let actualOrders = 0;
    let baselineOrders = 0;
    let newCustomersTotal = 0;
    let hasCustomerData = false;

    const baselineRevenuesForNoise: number[] = [];
    const matchedCountsPerDay: number[] = [];
    const dailySeries: DailyComparisonPoint[] = [];

    for (const date of windowDates) {
      const actual = channelMetrics.get(date);
      const dayActualRev = actual?.revenuePaise ?? 0;
      const dayActualOrders = actual?.orders ?? 0;
      if (actual && actual.newCustomers !== null) {
        hasCustomerData = true;
        newCustomersTotal += actual.newCustomers;
      }

      // Same-weekday baseline over previous BASELINE_WEEKS weeks, excluding any campaign window
      const dayBaselineRevs: number[] = [];
      const dayBaselineOrders: number[] = [];
      for (let w = 1; w <= BASELINE_WEEKS; w++) {
        const candidateDate = addDaysIst(date, -7 * w);
        const insideAnyCampaign = windows.some(
          (win) => candidateDate >= win.startDate && candidateDate <= win.windowEndDate,
        );
        if (insideAnyCampaign) continue;
        const pt = channelMetrics.get(candidateDate);
        if (!pt) continue;
        dayBaselineRevs.push(pt.revenuePaise);
        dayBaselineOrders.push(pt.orders);
        baselineRevenuesForNoise.push(pt.revenuePaise);
      }

      matchedCountsPerDay.push(dayBaselineRevs.length);
      const dayBaseRev =
        dayBaselineRevs.length > 0
          ? Math.round(dayBaselineRevs.reduce((a, b) => a + b, 0) / dayBaselineRevs.length)
          : 0;
      const dayBaseOrders =
        dayBaselineOrders.length > 0
          ? dayBaselineOrders.reduce((a, b) => a + b, 0) / dayBaselineOrders.length
          : 0;

      actualRevenuePaise += dayActualRev;
      baselineRevenuePaise += dayBaseRev;
      actualOrders += dayActualOrders;
      baselineOrders += dayBaseOrders;

      dailySeries.push({
        date,
        actualRevenuePaise: dayActualRev,
        baselineRevenuePaise: dayBaseRev,
        actualOrders: dayActualOrders,
        baselineOrders: Number(dayBaseOrders.toFixed(1)),
      });
    }

    const baselineDaysMatched =
      matchedCountsPerDay.length > 0 ? Math.min(...matchedCountsPerDay) : 0;

    const incrementalRevenuePaise = actualRevenuePaise - baselineRevenuePaise;
    const incrementalGrossProfitPaise = Math.round(
      incrementalRevenuePaise * (grossMarginPct / 100),
    );
    const orderLift = Number((actualOrders - baselineOrders).toFixed(1));
    const roi =
      campaign.spendPaise > 0
        ? Number((incrementalGrossProfitPaise / campaign.spendPaise).toFixed(2))
        : null;
    const revenuePerRupee =
      campaign.spendPaise > 0
        ? Number((incrementalRevenuePaise / campaign.spendPaise).toFixed(2))
        : null;

    // Confidence scoring
    const confidenceReasons: string[] = [];
    let confidence: ConfidenceLevel;
    if (baselineDaysMatched >= MIN_BASELINE_DAYS_HIGH) {
      confidence = 'high';
    } else if (baselineDaysMatched >= MIN_BASELINE_DAYS_MEDIUM) {
      confidence = 'medium';
      confidenceReasons.push(`Only ${baselineDaysMatched} matching baseline weekdays available`);
    } else {
      confidence = 'low';
      confidenceReasons.push(
        `Insufficient baseline (${baselineDaysMatched}/${MIN_BASELINE_DAYS_MEDIUM} matching weekdays)`,
      );
    }

    if (campaignDays < MIN_CAMPAIGN_DAYS_FOR_CONFIDENCE) {
      confidence = 'low';
      confidenceReasons.push(`Short campaign (${campaignDays} day${campaignDays === 1 ? '' : 's'})`);
    }

    const dailyAvgLift = windowDays > 0 ? incrementalRevenuePaise / windowDays : 0;
    const baselineNoise = stdDev(baselineRevenuesForNoise);
    if (baselineRevenuesForNoise.length >= 2 && baselineNoise > 0) {
      const z = Math.abs(dailyAvgLift) / baselineNoise;
      if (z <= NOISE_Z_MEDIUM) {
        confidence = 'low';
        confidenceReasons.push('Lift is within normal day-to-day variation');
      } else if (confidence === 'high' && z < NOISE_Z_HIGH) {
        confidence = 'medium';
        confidenceReasons.push('Lift is modest compared to baseline variation');
      }
    } else if (baselineRevenuesForNoise.length >= 2 && incrementalRevenuePaise === 0) {
      confidence = 'low';
      confidenceReasons.push('No measurable lift over baseline');
    }

    if (isOverlapping) {
      confidence = downgradeConfidence(confidence);
      confidenceReasons.push('Overlapping campaign window — results blended');
    }

    // Recommendation rules
    let signal: SignalLabel;
    let recommendation: string;
    if (confidence === 'low' || roi === null) {
      signal = RECOMMENDATION_COPY.inconclusive.signal;
      recommendation = RECOMMENDATION_COPY.inconclusive.action;
    } else if (roi > ROI_THRESHOLDS.increaseAbove) {
      signal = RECOMMENDATION_COPY.increase.signal;
      recommendation = RECOMMENDATION_COPY.increase.action;
    } else if (roi >= ROI_THRESHOLDS.keepMin) {
      signal = RECOMMENDATION_COPY.keep.signal;
      recommendation = RECOMMENDATION_COPY.keep.action;
    } else {
      signal = RECOMMENDATION_COPY.lower.signal;
      recommendation = RECOMMENDATION_COPY.lower.action;
    }

    return {
      id: campaign.id,
      channel: campaign.channel,
      startDate: campaign.startDate,
      endDate: campaign.endDate,
      windowEndDate,
      campaignDays,
      windowDays,
      spendPaise: campaign.spendPaise,
      notes: campaign.notes,
      actualRevenuePaise,
      baselineRevenuePaise,
      incrementalRevenuePaise,
      incrementalGrossProfitPaise,
      actualOrders,
      baselineOrders: Number(baselineOrders.toFixed(1)),
      orderLift,
      roi,
      revenuePerRupee,
      newCustomersCount: hasCustomerData ? newCustomersTotal : null,
      baselineDaysMatched,
      isOverlapping,
      overlapNote: isOverlapping ? 'overlapping, results blended' : null,
      confidence,
      confidenceReasons,
      signal,
      recommendation,
      dailySeries,
    };
  });

  // Channel summaries
  const channels: AdChannel[] = ['meta', 'google', 'swiggy', 'zomato'];
  const channelSummaries: ChannelSummaryResult[] = channels.map((ch) => {
    const chResults = results.filter((r) => r.channel === ch);
    const totalSpendPaise = chResults.reduce((s, r) => s + r.spendPaise, 0);
    const totalProfit = chResults.reduce((s, r) => s + r.incrementalGrossProfitPaise, 0);
    const averageRoi =
      chResults.length > 0 && totalSpendPaise > 0
        ? Number((totalProfit / totalSpendPaise).toFixed(2))
        : null;
    const latest = chResults[0] ?? null;
    return {
      channel: ch,
      campaignCount: chResults.length,
      totalSpendPaise,
      averageRoi,
      latestSignal: latest ? latest.signal : null,
      latestRecommendation: latest ? latest.recommendation : null,
    };
  });

  return { results, channelSummaries };
}
