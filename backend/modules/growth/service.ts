import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { checkDatabaseHealth, tableExists } from '../../database';

export type GrowthPlatform = 'swiggy' | 'zomato' | 'walk_in' | 'other';

export interface GrowthCampaignRow {
  id: string;
  month: string;
  platform: GrowthPlatform;
  campaignName: string;
  plannedBudgetPaise: number;
  manualAttributedOrders: number | null;
  manualAttributedSalesPaise: number | null;
  attributionSource: string;
  isVerified: boolean;
  notes: string;
}

export interface GrowthWorkspacePayload {
  databaseStatus: 'connected' | 'unavailable';
  migrationApplied: boolean;
  month: string;
  totalPlannedBudgetPaise: number;
  actualAdSpendPaise: number | null;
  remainingBudgetPaise: number | null;
  campaigns: GrowthCampaignRow[];
  note?: string;
}

export async function getGrowthWorkspace(
  pool: Pool | null,
  requestedMonth?: string,
): Promise<GrowthWorkspacePayload> {
  const todayIst = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const month =
    requestedMonth && /^\d{4}-\d{2}$/.test(requestedMonth)
      ? requestedMonth
      : todayIst.slice(0, 7);

  const health = await checkDatabaseHealth(pool);
  if (!health.connected || !pool) {
    return {
      databaseStatus: 'unavailable',
      migrationApplied: false,
      month,
      totalPlannedBudgetPaise: 0,
      actualAdSpendPaise: null,
      remainingBudgetPaise: null,
      campaigns: [],
      note: health.reason || 'Postgres database is unavailable.',
    };
  }

  if (!(await tableExists(pool, 'growth_campaigns'))) {
    return {
      databaseStatus: 'connected',
      migrationApplied: false,
      month,
      totalPlannedBudgetPaise: 0,
      actualAdSpendPaise: null,
      remainingBudgetPaise: null,
      campaigns: [],
      note: 'Growth table is not migrated yet. Run npm run migrate with DIRECT_URL.',
    };
  }

  const hasExpenses = await tableExists(pool, 'expenses');
  const [campRes, adSpendRes] = await Promise.all([
    pool.query<{
      id: string;
      month: string;
      platform: GrowthPlatform;
      campaign_name: string;
      planned_budget_paise: string;
      manual_attributed_orders: number | null;
      manual_attributed_sales_paise: string | null;
      attribution_source: string;
      is_verified: boolean;
      notes: string;
    }>(
      `SELECT id, month, platform, campaign_name, planned_budget_paise,
              manual_attributed_orders, manual_attributed_sales_paise,
              attribution_source, is_verified, notes
       FROM growth_campaigns WHERE month = $1 ORDER BY created_at DESC`,
      [month],
    ),
    hasExpenses
      ? pool.query<{ ad_paise: string }>(
          `SELECT COALESCE(SUM(amount_paise), 0)::bigint AS ad_paise
           FROM expenses
           WHERE to_char(business_date, 'YYYY-MM') = $1
             AND category = 'ad_spend'
             AND is_voided = FALSE`,
          [month],
        )
      : Promise.resolve(null),
  ]);

  const campaigns: GrowthCampaignRow[] = campRes.rows.map((r) => ({
    id: r.id,
    month: r.month,
    platform: r.platform,
    campaignName: r.campaign_name,
    plannedBudgetPaise: Number(r.planned_budget_paise),
    manualAttributedOrders: r.manual_attributed_orders,
    manualAttributedSalesPaise:
      r.manual_attributed_sales_paise !== null ? Number(r.manual_attributed_sales_paise) : null,
    attributionSource: r.attribution_source,
    isVerified: r.is_verified,
    notes: r.notes,
  }));

  const totalPlannedBudgetPaise = campaigns.reduce((sum, c) => sum + c.plannedBudgetPaise, 0);
  const actualAdSpendPaise = adSpendRes ? Number(adSpendRes.rows[0]?.ad_paise ?? 0) : null;
  const remainingBudgetPaise =
    actualAdSpendPaise !== null ? totalPlannedBudgetPaise - actualAdSpendPaise : null;

  return {
    databaseStatus: 'connected',
    migrationApplied: true,
    month,
    totalPlannedBudgetPaise,
    actualAdSpendPaise,
    remainingBudgetPaise,
    campaigns,
    note:
      actualAdSpendPaise === null
        ? 'Actual ad spend unavailable until Expenses (007_expenses.sql) is applied.'
        : 'Actual ad spend is sourced directly from Expenses (category: ad_spend).',
  };
}

export async function upsertGrowthCampaign(
  pool: Pool,
  input: {
    id?: string;
    month: string;
    platform: GrowthPlatform;
    campaignName: string;
    plannedBudgetPaise: number;
    manualAttributedOrders?: number | null;
    manualAttributedSalesPaise?: number | null;
    attributionSource?: string;
    isVerified?: boolean;
    notes?: string;
  },
): Promise<string> {
  if (!/^\d{4}-\d{2}$/.test(input.month || '')) throw new Error('Valid month (YYYY-MM) is required.');
  if (!input.campaignName?.trim()) throw new Error('Campaign name is required.');
  if (!Number.isInteger(input.plannedBudgetPaise) || input.plannedBudgetPaise < 0) {
    throw new Error('Planned budget must be a non-negative integer in paise.');
  }

  const id = input.id?.trim() || `grow-${randomUUID()}`;
  await pool.query(
    `INSERT INTO growth_campaigns (
       id, month, platform, campaign_name, planned_budget_paise,
       manual_attributed_orders, manual_attributed_sales_paise,
       attribution_source, is_verified, notes, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
     ON CONFLICT (id) DO UPDATE SET
       month = EXCLUDED.month,
       platform = EXCLUDED.platform,
       campaign_name = EXCLUDED.campaign_name,
       planned_budget_paise = EXCLUDED.planned_budget_paise,
       manual_attributed_orders = EXCLUDED.manual_attributed_orders,
       manual_attributed_sales_paise = EXCLUDED.manual_attributed_sales_paise,
       attribution_source = EXCLUDED.attribution_source,
       is_verified = EXCLUDED.is_verified,
       notes = EXCLUDED.notes,
       updated_at = NOW()`,
    [
      id,
      input.month,
      input.platform,
      input.campaignName.trim(),
      input.plannedBudgetPaise,
      input.manualAttributedOrders ?? null,
      input.manualAttributedSalesPaise ?? null,
      input.attributionSource?.trim() || 'Manual owner entry',
      Boolean(input.isVerified),
      input.notes?.trim() ?? '',
    ],
  );
  return id;
}
