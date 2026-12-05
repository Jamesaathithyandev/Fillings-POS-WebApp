import type { Pool } from 'pg';
import { checkDatabaseHealth, tableExists } from '../../database';
import type { ChannelFilter } from '../dashboard/types';

export interface DailyReportRow {
  businessDate: string;
  walkInNetSalesPaise: number;
  walkInOrders: number;
  walkInRefundsPaise: number;
  zomatoReportedPaise: number;
  zomatoOrders: number | null;
  swiggyReportedPaise: number;
  swiggyOrders: number | null;
  totalRecordedPaise: number;
}

export interface OperatingProfitEstimate {
  isEstimated: boolean;
  month: string;
  walkInNetSalesPaise: number;
  reportedDeliverySalesPaise: number;
  totalRevenuePaise: number;
  cogsPaise: number;
  cogsBasis: string;
  adSpendPaise: number;
  otherOperatingExpensesPaise: number;
  estimatedOperatingProfitPaise: number;
  operatingMarginPct: number | null;
  included: string[];
  missing: string[];
}

export interface ReportsPayload {
  databaseStatus: 'connected' | 'unavailable';
  fromDate: string;
  toDate: string;
  channel: ChannelFilter;
  dailyRows: DailyReportRow[];
  profitEstimate: OperatingProfitEstimate;
  note?: string;
}

export function computeOperatingProfit(params: {
  month: string;
  walkInNetSalesPaise: number;
  reportedDeliverySalesPaise: number;
  recipeCogsPaise: number;
  ingredientPurchasesPaise: number;
  adSpendPaise: number;
  otherOperatingExpensesPaise: number;
  hasUncostedItems: boolean;
  hasDeliverySales: boolean;
}): OperatingProfitEstimate {
  const totalRevenuePaise = params.walkInNetSalesPaise + params.reportedDeliverySalesPaise;
  const useRecipeCogs = params.recipeCogsPaise > 0;
  const cogsPaise = useRecipeCogs ? params.recipeCogsPaise : params.ingredientPurchasesPaise;
  const cogsBasis = useRecipeCogs
    ? 'Estimated Walk-in recipe COGS (ingredient purchases excluded to prevent double-counting)'
    : params.ingredientPurchasesPaise > 0
      ? 'Ingredient purchases from Expenses (no recipe COGS recorded)'
      : 'No COGS or ingredient purchases recorded';

  const totalOpEx = params.adSpendPaise + params.otherOperatingExpensesPaise;
  const estimatedOperatingProfitPaise = totalRevenuePaise - cogsPaise - totalOpEx;
  const operatingMarginPct =
    totalRevenuePaise > 0
      ? Number(((estimatedOperatingProfitPaise / totalRevenuePaise) * 100).toFixed(1))
      : null;

  const included = ['Walk-in net sales (paid minus full refunds)', 'Expenses register (rent, utilities, wages, packaging, ad spend)'];
  if (params.reportedDeliverySalesPaise > 0) included.push('Reported delivery sales (not payout-reconciled)');
  if (cogsPaise > 0) included.push(cogsBasis);

  const missing: string[] = ['Delivery payout deductions & commissions (payout reconciliation queued)'];
  if (params.hasDeliverySales && useRecipeCogs) {
    missing.push('Delivery itemised COGS (Delivery Phase 1 has daily totals only)');
  }
  if (params.hasUncostedItems) {
    missing.push('Recipe costs for uncosted menu items');
  }

  return {
    isEstimated: true,
    month: params.month,
    walkInNetSalesPaise: params.walkInNetSalesPaise,
    reportedDeliverySalesPaise: params.reportedDeliverySalesPaise,
    totalRevenuePaise,
    cogsPaise,
    cogsBasis,
    adSpendPaise: params.adSpendPaise,
    otherOperatingExpensesPaise: params.otherOperatingExpensesPaise,
    estimatedOperatingProfitPaise,
    operatingMarginPct,
    included,
    missing,
  };
}

export async function getReportsData(
  pool: Pool | null,
  options: { fromDate?: string; toDate?: string; channel?: ChannelFilter },
): Promise<ReportsPayload> {
  const todayIst = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const fromDate =
    options.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(options.fromDate)
      ? options.fromDate
      : `${todayIst.slice(0, 7)}-01`;
  const toDate =
    options.toDate && /^\d{4}-\d{2}-\d{2}$/.test(options.toDate) ? options.toDate : todayIst;
  const channel: ChannelFilter =
    options.channel === 'walk_in' || options.channel === 'zomato' || options.channel === 'swiggy'
      ? options.channel
      : 'all';
  const month = toDate.slice(0, 7);

  const health = await checkDatabaseHealth(pool);
  if (!health.connected || !pool) {
    return {
      databaseStatus: 'unavailable',
      fromDate,
      toDate,
      channel,
      dailyRows: [],
      profitEstimate: computeOperatingProfit({
        month,
        walkInNetSalesPaise: 0,
        reportedDeliverySalesPaise: 0,
        recipeCogsPaise: 0,
        ingredientPurchasesPaise: 0,
        adSpendPaise: 0,
        otherOperatingExpensesPaise: 0,
        hasUncostedItems: false,
        hasDeliverySales: false,
      }),
      note: health.reason || 'Postgres database is unavailable.',
    };
  }

  const [hasSales, hasDelivery, hasExpenses, hasInventory] = await Promise.all([
    tableExists(pool, 'sales_bills'),
    tableExists(pool, 'delivery_daily_reports'),
    tableExists(pool, 'expenses'),
    tableExists(pool, 'menu_item_recipes'),
  ]);

  const dailyMap = new Map<string, DailyReportRow>();
  const ensureDay = (dt: string): DailyReportRow => {
    let row = dailyMap.get(dt);
    if (!row) {
      row = {
        businessDate: dt,
        walkInNetSalesPaise: 0,
        walkInOrders: 0,
        walkInRefundsPaise: 0,
        zomatoReportedPaise: 0,
        zomatoOrders: null,
        swiggyReportedPaise: 0,
        swiggyOrders: null,
        totalRecordedPaise: 0,
      };
      dailyMap.set(dt, row);
    }
    return row;
  };

  if (hasSales && (channel === 'all' || channel === 'walk_in')) {
    const sRes = await pool.query<{
      dt: string;
      net_paise: string;
      orders: string;
      refund_paise: string;
    }>(
      `SELECT
         to_char(b.business_date, 'YYYY-MM-DD') AS dt,
         COALESCE(SUM(CASE WHEN b.status = 'paid' THEN b.total_paise ELSE 0 END), 0)::bigint AS net_paise,
         COUNT(*) FILTER (WHERE b.status = 'paid')::bigint AS orders,
         COALESCE(SUM(r.refund_amount_paise), 0)::bigint AS refund_paise
       FROM sales_bills b
       LEFT JOIN sales_refunds r ON r.bill_id = b.id
       WHERE b.business_date >= $1 AND b.business_date <= $2
       GROUP BY b.business_date`,
      [fromDate, toDate],
    );
    for (const r of sRes.rows) {
      const day = ensureDay(r.dt);
      day.walkInNetSalesPaise = Number(r.net_paise);
      day.walkInOrders = Number(r.orders);
      day.walkInRefundsPaise = Number(r.refund_paise);
    }
  }

  if (hasDelivery && (channel === 'all' || channel === 'zomato' || channel === 'swiggy')) {
    const dRes = await pool.query<{
      dt: string;
      platform: 'zomato' | 'swiggy';
      reported_sales_paise: string | null;
      order_count: number | null;
    }>(
      `SELECT to_char(business_date, 'YYYY-MM-DD') AS dt, platform, reported_sales_paise, order_count
       FROM delivery_daily_reports
       WHERE business_date >= $1 AND business_date <= $2 AND status = 'recorded'`,
      [fromDate, toDate],
    );
    for (const r of dRes.rows) {
      if (channel !== 'all' && channel !== r.platform) continue;
      const day = ensureDay(r.dt);
      if (r.platform === 'zomato') {
        day.zomatoReportedPaise = Number(r.reported_sales_paise ?? 0);
        day.zomatoOrders = r.order_count;
      } else {
        day.swiggyReportedPaise = Number(r.reported_sales_paise ?? 0);
        day.swiggyOrders = r.order_count;
      }
    }
  }

  const dailyRows = Array.from(dailyMap.values())
    .map((r) => ({
      ...r,
      totalRecordedPaise: r.walkInNetSalesPaise + r.zomatoReportedPaise + r.swiggyReportedPaise,
    }))
    .sort((a, b) => (a.businessDate < b.businessDate ? 1 : -1));

  // Monthly operating profit estimate for the selected `month`
  let walkInMonthPaise = 0;
  let deliveryMonthPaise = 0;
  let recipeCogsPaise = 0;
  let hasUncostedItems = false;
  let ingredientPurchasesPaise = 0;
  let adSpendPaise = 0;
  let otherOpExPaise = 0;

  if (hasSales) {
    const mSales = await pool.query<{ net_paise: string }>(
      `SELECT COALESCE(SUM(total_paise), 0)::bigint AS net_paise
       FROM sales_bills
       WHERE to_char(business_date, 'YYYY-MM') = $1 AND status = 'paid'`,
      [month],
    );
    walkInMonthPaise = Number(mSales.rows[0]?.net_paise ?? 0);
  }

  if (hasDelivery) {
    const mDel = await pool.query<{ net_paise: string }>(
      `SELECT COALESCE(SUM(reported_sales_paise), 0)::bigint AS net_paise
       FROM delivery_daily_reports
       WHERE to_char(business_date, 'YYYY-MM') = $1 AND status = 'recorded'`,
      [month],
    );
    deliveryMonthPaise = Number(mDel.rows[0]?.net_paise ?? 0);
  }

  if (hasSales && hasInventory) {
    const cogsRes = await pool.query<{ recipe_cogs: string; uncosted_lines: string }>(
      `WITH item_recipe_cost AS (
         SELECT r.menu_item_id, SUM(r.quantity_per_serving * i.cost_per_stock_unit_paise) AS unit_cost
         FROM menu_item_recipes r
         JOIN inventory_ingredients i ON i.id = r.ingredient_id
         GROUP BY r.menu_item_id
       )
       SELECT
         COALESCE(SUM(bi.quantity * COALESCE(irc.unit_cost, 0)), 0)::bigint AS recipe_cogs,
         COUNT(*) FILTER (WHERE irc.unit_cost IS NULL)::bigint AS uncosted_lines
       FROM sales_bill_items bi
       JOIN sales_bills b ON b.id = bi.bill_id
       LEFT JOIN item_recipe_cost irc ON irc.menu_item_id = bi.menu_item_id
       WHERE to_char(b.business_date, 'YYYY-MM') = $1 AND b.status = 'paid'`,
      [month],
    );
    recipeCogsPaise = Number(cogsRes.rows[0]?.recipe_cogs ?? 0);
    hasUncostedItems = Number(cogsRes.rows[0]?.uncosted_lines ?? 0) > 0;
  }

  if (hasExpenses) {
    const expRes = await pool.query<{ category: string; amt: string }>(
      `SELECT category, COALESCE(SUM(amount_paise), 0)::bigint AS amt
       FROM expenses
       WHERE to_char(business_date, 'YYYY-MM') = $1 AND is_voided = FALSE
       GROUP BY category`,
      [month],
    );
    for (const r of expRes.rows) {
      const amt = Number(r.amt);
      if (r.category === 'ingredients') ingredientPurchasesPaise += amt;
      else if (r.category === 'ad_spend') adSpendPaise += amt;
      else otherOpExPaise += amt;
    }
  }

  const profitEstimate = computeOperatingProfit({
    month,
    walkInNetSalesPaise: walkInMonthPaise,
    reportedDeliverySalesPaise: deliveryMonthPaise,
    recipeCogsPaise,
    ingredientPurchasesPaise,
    adSpendPaise,
    otherOperatingExpensesPaise: otherOpExPaise,
    hasUncostedItems,
    hasDeliverySales: deliveryMonthPaise > 0,
  });

  return {
    databaseStatus: 'connected',
    fromDate,
    toDate,
    channel,
    dailyRows,
    profitEstimate,
  };
}

export function buildReportsCsv(payload: ReportsPayload): string {
  const header = [
    'Business Date (IST)',
    'Walk-in Net Sales (INR)',
    'Walk-in Orders',
    'Walk-in Refunds (INR)',
    'Zomato Reported Sales (INR)',
    'Zomato Orders',
    'Swiggy Reported Sales (INR)',
    'Swiggy Orders',
    'Total Recorded Sales (INR)',
  ];
  const lines = [header.join(',')];
  for (const r of payload.dailyRows) {
    lines.push(
      [
        r.businessDate,
        (r.walkInNetSalesPaise / 100).toFixed(2),
        r.walkInOrders,
        (r.walkInRefundsPaise / 100).toFixed(2),
        (r.zomatoReportedPaise / 100).toFixed(2),
        r.zomatoOrders ?? '',
        (r.swiggyReportedPaise / 100).toFixed(2),
        r.swiggyOrders ?? '',
        (r.totalRecordedPaise / 100).toFixed(2),
      ].join(','),
    );
  }
  return lines.join('\n');
}
