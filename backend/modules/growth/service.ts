import { blankStrategy, checkedStrategy, validMonth, type Strategy } from './strategy';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { checkDatabaseHealth, tableExists } from '../../database';

export type GrowthPlatform = 'swiggy' | 'zomato' | 'walk_in' | 'other';

export interface GrowthCampaignRow {
  strategy: Strategy;
  version: string;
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
  plannerEnabled?: boolean;
  expenses?: { id: string; date: string; vendor: string; amount: number; campaignId: string | null }[];
  roadmap?: { id: string; month: string; name: string; strategy: Strategy }[];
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
    requestedMonth && /^\d{4}-\d{2}$/.test(requestedMonth) ? requestedMonth : todayIst.slice(0, 7);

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
  const plannerEnabled = await tableExists(pool, 'growth_expense_links');
  const [campRes, adSpendRes] = await Promise.all([
    pool.query<{
      strategy?: Strategy;
      version: string;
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
      `SELECT id, month, platform, campaign_name, planned_budget_paise, updated_at::text AS version, ${plannerEnabled ? 'strategy,' : ''}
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
    strategy: { ...blankStrategy(), ...r.strategy },
    version: r.version,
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

  const [spendRows, roadmapRows] = await Promise.all([
    plannerEnabled && hasExpenses
      ? pool.query<NonNullable<GrowthWorkspacePayload['expenses']>[number]>(
          `SELECT e.id,to_char(e.business_date,'YYYY-MM-DD') AS date,
        COALESCE(NULLIF(e.vendor,''),NULLIF(e.notes,''),'Ad expense') AS vendor,e.amount_paise::float8 AS amount,l.campaign_id AS "campaignId"
        FROM expenses e LEFT JOIN growth_expense_links l ON l.expense_id=e.id
        WHERE to_char(e.business_date,'YYYY-MM')=$1 AND NOT e.is_voided AND e.category='ad_spend'
        ORDER BY e.business_date DESC,e.id`,
          [month],
        )
      : null,
    plannerEnabled
      ? pool.query<NonNullable<GrowthWorkspacePayload['roadmap']>[number]>(
          `SELECT id,month,campaign_name AS name,strategy FROM growth_campaigns
       WHERE month >= $1 OR COALESCE(strategy->>'stage','Idea') IN ('Scheduled','Running','Review')
       ORDER BY month, NULLIF(strategy->>'start','') NULLS LAST, campaign_name`,
          [month],
        )
      : null,
  ]);

  return {
    databaseStatus: 'connected',
    migrationApplied: true,
    month,
    totalPlannedBudgetPaise,
    actualAdSpendPaise,
    remainingBudgetPaise,
    campaigns,
    plannerEnabled,
    expenses: spendRows?.rows ?? [],
    roadmap: roadmapRows?.rows.map((r) => ({ ...r, strategy: { ...blankStrategy(), ...r.strategy } })) ?? [],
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
    createId?: string;
    month: string;
    platform: GrowthPlatform;
    campaignName: string;
    plannedBudgetPaise: number;
    strategy?: Strategy;
    expenseIds?: string[];
    version?: string;
    manualAttributedOrders?: number | null;
    manualAttributedSalesPaise?: number | null;
    attributionSource?: string;
    isVerified?: boolean;
    notes?: string;
  },
): Promise<string> {
  if (!validMonth(input.month || '')) throw new Error('Valid month (YYYY-MM) is required.');
  if (!input.campaignName?.trim()) throw new Error('Campaign name is required.');
  if (!Number.isSafeInteger(input.plannedBudgetPaise) || input.plannedBudgetPaise < 0) {
    throw new Error('Planned budget must be a non-negative integer in paise.');
  }

  if (!['swiggy', 'zomato', 'walk_in', 'other'].includes(input.platform))
    throw Error('Choose a valid platform.');
  for (const n of [input.manualAttributedOrders, input.manualAttributedSalesPaise]) {
    if (n != null && (!Number.isSafeInteger(n) || n < 0))
      throw Error('Attributed results must be non-negative.');
  }
  const advanced = input.strategy !== undefined;
  const strategy = advanced ? checkedStrategy(input.strategy!) : null;
  const ids = input.expenseIds ?? [];
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string') || new Set(ids).size !== ids.length)
    throw Error('Invalid expense selection.');
  if (advanced && !(await tableExists(pool, 'growth_expense_links')))
    throw Error('Apply migration 013 to save strategy plans.');
  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    if (input.id && advanced) {
      const current = await tx.query(
        'SELECT updated_at::text AS version,month FROM growth_campaigns WHERE id=$1 FOR UPDATE',
        [input.id],
      );
      if (!current.rows[0] || current.rows[0].version !== input.version)
        throw Error('Campaign changed. Reload before editing.');
      if (current.rows[0].month !== input.month)
        throw Error('Keep the campaign in its original reporting month.');
    }
    if (input.createId && !/^[a-z0-9-]{36}$/i.test(input.createId))
      throw Error('Invalid campaign identifier.');
    const id = input.id?.trim() || `grow-${input.createId || randomUUID()}`;
    const saved = await tx.query(
      `INSERT INTO growth_campaigns (
       id, month, platform, campaign_name, planned_budget_paise,
       manual_attributed_orders, manual_attributed_sales_paise,
       attribution_source, is_verified, notes, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
     ${
       !input.id
         ? 'ON CONFLICT (id) DO NOTHING'
         : `ON CONFLICT (id) DO UPDATE SET
       month = EXCLUDED.month,
       platform = EXCLUDED.platform,
       campaign_name = EXCLUDED.campaign_name,
       planned_budget_paise = EXCLUDED.planned_budget_paise,
       manual_attributed_orders = EXCLUDED.manual_attributed_orders,
       manual_attributed_sales_paise = EXCLUDED.manual_attributed_sales_paise,
       attribution_source = EXCLUDED.attribution_source,
       is_verified = EXCLUDED.is_verified,
       notes = EXCLUDED.notes,
       updated_at = NOW()`
     }`,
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
    if (!saved.rowCount) throw Error('This campaign was already saved. Reload its budget month to see it.');
    if (advanced) {
      await tx.query('UPDATE growth_campaigns SET strategy=$1::jsonb WHERE id=$2', [
        JSON.stringify(strategy),
        id,
      ]);
      await tx.query('DELETE FROM growth_expense_links WHERE campaign_id=$1', [id]);
      if (ids.length) {
        const eligible = await tx.query(
          `SELECT id FROM expenses WHERE id=ANY($1::text[]) AND NOT is_voided AND category='ad_spend'
          AND to_char(business_date,'YYYY-MM')=$2 ORDER BY id FOR UPDATE`,
          [ids, input.month],
        );
        if (eligible.rowCount !== ids.length)
          throw Error('An expense changed. Reload the campaign to review its spend.');
        const linked = await tx.query(
          `INSERT INTO growth_expense_links(expense_id,campaign_id)
          SELECT unnest($1::text[]),$2 ON CONFLICT (expense_id) DO NOTHING`,
          [ids, id],
        );
        if (linked.rowCount !== ids.length) throw Error('An expense is already linked to another campaign.');
      }
    }
    await tx.query('COMMIT');
    return id;
  } catch (e) {
    await tx.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    tx.release();
  }
}
