import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { checkDatabaseHealth, tableExists } from '../../database';
import {
  addDaysIst,
  evaluateCampaignsRoi,
  listDatesIst,
  todayIstDate,
  type AdCampaignInput,
  type CampaignRoiResult,
  type ChannelSummaryResult,
  type DailyMetricPoint,
} from './roi';
import {
  AD_CHANNELS,
  CARRYOVER_DAYS,
  DEFAULT_GROSS_MARGIN_PCT,
  type AdChannel,
} from './roiConfig';

export interface AdRoiSettings {
  grossMarginPct: number;
  carryoverDays: number;
}

export interface GrowthWorkspacePayload {
  databaseStatus: 'connected' | 'unavailable';
  migrationApplied: boolean;
  settings: AdRoiSettings;
  campaigns: CampaignRoiResult[];
  channelSummaries: ChannelSummaryResult[];
  note?: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDateStr(v: unknown): v is string {
  if (typeof v !== 'string' || !DATE_RE.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export async function getGrowthWorkspace(pool: Pool | null): Promise<GrowthWorkspacePayload> {
  const defaultSettings: AdRoiSettings = {
    grossMarginPct: DEFAULT_GROSS_MARGIN_PCT,
    carryoverDays: CARRYOVER_DAYS,
  };

  const health = await checkDatabaseHealth(pool);
  if (!health.connected || !pool) {
    const empty = evaluateCampaignsRoi({ campaigns: [], metricsByChannel: {} });
    return {
      databaseStatus: 'unavailable',
      migrationApplied: false,
      settings: defaultSettings,
      campaigns: empty.results,
      channelSummaries: empty.channelSummaries,
      note: health.reason || 'Postgres database is unavailable.',
    };
  }

  if (!(await tableExists(pool, 'ad_campaigns'))) {
    const empty = evaluateCampaignsRoi({ campaigns: [], metricsByChannel: {} });
    return {
      databaseStatus: 'connected',
      migrationApplied: false,
      settings: defaultSettings,
      campaigns: empty.results,
      channelSummaries: empty.channelSummaries,
      note: 'Ad ROI tables are not migrated yet. Run npm run migrate with DIRECT_URL.',
    };
  }

  const hasSettings = await tableExists(pool, 'ad_roi_settings');
  const [campRes, settingsRes] = await Promise.all([
    pool.query<{
      id: string;
      channel: AdChannel;
      start_date: string;
      end_date: string;
      spend_paise: string;
      notes: string;
      created_at: string;
    }>(
      `SELECT id, channel, start_date::text AS start_date, end_date::text AS end_date,
              spend_paise::text AS spend_paise, notes, created_at::text AS created_at
       FROM ad_campaigns
       ORDER BY start_date DESC, created_at DESC`,
    ),
    hasSettings
      ? pool.query<{ gross_margin_pct: string; carryover_days: number }>(
          `SELECT gross_margin_pct::text AS gross_margin_pct, carryover_days
           FROM ad_roi_settings WHERE id = 1`,
        )
      : Promise.resolve(null),
  ]);

  const settings: AdRoiSettings = settingsRes?.rows[0]
    ? {
        grossMarginPct: Number(settingsRes.rows[0].gross_margin_pct),
        carryoverDays: Number(settingsRes.rows[0].carryover_days),
      }
    : defaultSettings;

  const campaigns: AdCampaignInput[] = campRes.rows.map((r) => ({
    id: r.id,
    channel: r.channel,
    startDate: r.start_date,
    endDate: r.end_date,
    spendPaise: Number(r.spend_paise),
    notes: r.notes,
    createdAt: r.created_at,
  }));

  if (campaigns.length === 0) {
    const empty = evaluateCampaignsRoi({
      campaigns: [],
      metricsByChannel: {},
      grossMarginPct: settings.grossMarginPct,
      carryoverDays: settings.carryoverDays,
    });
    return {
      databaseStatus: 'connected',
      migrationApplied: true,
      settings,
      campaigns: empty.results,
      channelSummaries: empty.channelSummaries,
    };
  }

  // Compute full date span needed for baselines (28 days before earliest start) + carryover
  let minStart = campaigns[0].startDate;
  let maxEnd = campaigns[0].endDate;
  for (const c of campaigns) {
    if (c.startDate < minStart) minStart = c.startDate;
    if (c.endDate > maxEnd) maxEnd = c.endDate;
  }
  const queryStart = addDaysIst(minStart, -28);
  const queryEnd = addDaysIst(maxEnd, settings.carryoverDays);
  const today = todayIstDate();

  const [hasSales, hasCustomers, hasDelivery] = await Promise.all([
    tableExists(pool, 'sales_bills'),
    tableExists(pool, 'customers'),
    tableExists(pool, 'delivery_daily_reports'),
  ]);

  const walkInMap = new Map<string, { revenuePaise: number; orders: number; newCustomers: number | null }>();
  if (hasSales) {
    const [salesRes, newCustRes] = await Promise.all([
      pool.query<{ date: string; revenue_paise: string; orders: number }>(
        `SELECT business_date::text AS date,
                COALESCE(SUM(total_paise), 0)::text AS revenue_paise,
                COUNT(*)::int AS orders
         FROM sales_bills
         WHERE status = 'paid'
           AND business_date BETWEEN $1::date AND $2::date
         GROUP BY business_date`,
        [queryStart, queryEnd],
      ),
      hasCustomers
        ? pool.query<{ date: string; new_customers: number }>(
            `WITH first_visits AS (
               SELECT customer_id, MIN(business_date) AS first_date
               FROM sales_bills
               WHERE status = 'paid' AND customer_id IS NOT NULL
               GROUP BY customer_id
             )
             SELECT first_date::text AS date, COUNT(*)::int AS new_customers
             FROM first_visits
             WHERE first_date BETWEEN $1::date AND $2::date
             GROUP BY first_date`,
            [queryStart, queryEnd],
          )
        : Promise.resolve(null),
    ]);

    const newCustMap = new Map<string, number>();
    for (const r of newCustRes?.rows ?? []) {
      newCustMap.set(r.date, r.new_customers);
    }

    for (const r of salesRes.rows) {
      walkInMap.set(r.date, {
        revenuePaise: Number(r.revenue_paise),
        orders: Number(r.orders),
        newCustomers: hasCustomers ? (newCustMap.get(r.date) ?? 0) : null,
      });
    }
  }

  // Zero-fill past walk-in dates so zero-order days are included in baselines and windows
  const walkInFillEnd = queryEnd <= today ? queryEnd : today;
  const walkInPoints: DailyMetricPoint[] = listDatesIst(queryStart, walkInFillEnd).map((date) => {
    const found = walkInMap.get(date);
    return {
      date,
      revenuePaise: found?.revenuePaise ?? 0,
      orders: found?.orders ?? 0,
      newCustomers: hasCustomers ? (found?.newCustomers ?? 0) : null,
    };
  });

  const swiggyPoints: DailyMetricPoint[] = [];
  const zomatoPoints: DailyMetricPoint[] = [];
  if (hasDelivery) {
    const delivRes = await pool.query<{
      date: string;
      platform: 'swiggy' | 'zomato';
      status: 'recorded' | 'confirmed_zero' | 'closed';
      reported_sales_paise: string | null;
      order_count: number | null;
    }>(
      `SELECT business_date::text AS date, platform, status,
              reported_sales_paise::text AS reported_sales_paise, order_count
       FROM delivery_daily_reports
       WHERE business_date BETWEEN $1::date AND $2::date
         AND status IN ('recorded', 'confirmed_zero')`,
      [queryStart, queryEnd],
    );
    for (const r of delivRes.rows) {
      const pt: DailyMetricPoint = {
        date: r.date,
        revenuePaise: r.status === 'confirmed_zero' ? 0 : Number(r.reported_sales_paise ?? 0),
        orders: r.status === 'confirmed_zero' ? 0 : Number(r.order_count ?? 0),
        newCustomers: null,
      };
      if (r.platform === 'swiggy') swiggyPoints.push(pt);
      else zomatoPoints.push(pt);
    }
  }

  const { results, channelSummaries } = evaluateCampaignsRoi({
    campaigns,
    metricsByChannel: {
      meta: walkInPoints,
      google: walkInPoints,
      swiggy: swiggyPoints,
      zomato: zomatoPoints,
    },
    grossMarginPct: settings.grossMarginPct,
    carryoverDays: settings.carryoverDays,
  });

  return {
    databaseStatus: 'connected',
    migrationApplied: true,
    settings,
    campaigns: results,
    channelSummaries,
  };
}

export async function createAdCampaign(
  pool: Pool,
  body: Record<string, unknown>,
): Promise<string> {
  const channel = body.channel as AdChannel;
  if (!AD_CHANNELS.includes(channel)) {
    throw new Error('Choose a valid channel (meta, google, swiggy, or zomato).');
  }
  const startDate = body.startDate;
  const endDate = body.endDate;
  if (!isValidDateStr(startDate) || !isValidDateStr(endDate)) {
    throw new Error('Enter valid start and end dates (YYYY-MM-DD).');
  }
  if (endDate < startDate) {
    throw new Error('End date must be on or after the start date.');
  }
  const spendPaise = Math.round(Number(body.spendPaise));
  if (!Number.isFinite(spendPaise) || spendPaise <= 0) {
    throw new Error('Ad spend must be greater than ₹0.');
  }
  const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 300) : '';
  const id = randomUUID();

  await pool.query(
    `INSERT INTO ad_campaigns (id, channel, start_date, end_date, spend_paise, notes)
     VALUES ($1, $2, $3::date, $4::date, $5, $6)`,
    [id, channel, startDate, endDate, spendPaise, notes],
  );
  return id;
}

export async function deleteAdCampaign(pool: Pool, id: string): Promise<void> {
  if (!id || typeof id !== 'string') throw new Error('Missing campaign id.');
  await pool.query(`DELETE FROM ad_campaigns WHERE id = $1`, [id]);
}

export async function updateAdRoiSettings(
  pool: Pool,
  body: Record<string, unknown>,
): Promise<AdRoiSettings> {
  const grossMarginPct = Number(body.grossMarginPct);
  if (!Number.isFinite(grossMarginPct) || grossMarginPct <= 0 || grossMarginPct > 100) {
    throw new Error('Gross margin % must be between 1 and 100.');
  }
  const carryoverDays =
    body.carryoverDays === undefined ? CARRYOVER_DAYS : Math.round(Number(body.carryoverDays));
  if (!Number.isFinite(carryoverDays) || carryoverDays < 0 || carryoverDays > 14) {
    throw new Error('Carryover days must be between 0 and 14.');
  }

  await pool.query(
    `INSERT INTO ad_roi_settings (id, gross_margin_pct, carryover_days, updated_at)
     VALUES (1, $1, $2, NOW())
     ON CONFLICT (id) DO UPDATE SET
       gross_margin_pct = EXCLUDED.gross_margin_pct,
       carryover_days = EXCLUDED.carryover_days,
       updated_at = NOW()`,
    [grossMarginPct, carryoverDays],
  );
  return { grossMarginPct, carryoverDays };
}
