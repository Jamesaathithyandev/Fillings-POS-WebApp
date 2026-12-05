import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { checkDatabaseHealth, tableExists } from '../../database';
import type {
  DeliveryCellStatus,
  DeliveryDailyRecord,
  DeliveryDayMatrixRow,
  DeliveryEntryStatus,
  DeliveryPlatform,
  DeliveryPlatformSetting,
  DeliveryWorkspacePayload,
} from './types';

export class DeliveryError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function getTodayIstDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function defaultSourceLabel(platform: DeliveryPlatform): string {
  return platform === 'zomato'
    ? 'Zomato Business Reports · Total sales'
    : 'Swiggy Partner · Total sales';
}

function listMonthDatesUpToToday(month: string, todayIst: string): string[] {
  const [yStr, mStr] = month.split('-');
  const year = Number(yStr);
  const mon = Number(mStr);
  if (!year || !mon || mon < 1 || mon > 12) return [];

  const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const dates: string[] = [];
  for (let d = daysInMonth; d >= 1; d -= 1) {
    const iso = `${yStr}-${mStr.padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (iso <= todayIst) {
      dates.push(iso);
    }
  }
  return dates;
}

export function resolveDeliveryCellStatus(
  date: string,
  todayIst: string,
  setting: { isActive: boolean; startDate: string },
  existingStatus: DeliveryEntryStatus | null,
): DeliveryCellStatus {
  if (existingStatus) {
    return existingStatus;
  }
  if (!setting.isActive) {
    return 'inactive';
  }
  if (date < setting.startDate) {
    return 'before_start';
  }
  if (date > todayIst) {
    return 'closed';
  }
  return 'missing';
}

export async function getDeliveryWorkspace(
  pool: Pool | null,
  requestedMonth?: string,
): Promise<DeliveryWorkspacePayload> {
  const todayIst = getTodayIstDate();
  const month =
    requestedMonth && /^\d{4}-\d{2}$/.test(requestedMonth)
      ? requestedMonth
      : todayIst.slice(0, 7);

  const health = await checkDatabaseHealth(pool);
  if (!health.connected || !pool) {
    return {
      databaseStatus: 'unavailable',
      migrationApplied: false,
      todayIst,
      month,
      platforms: [
        { platform: 'zomato', label: 'Zomato', isActive: true, startDate: todayIst },
        { platform: 'swiggy', label: 'Swiggy', isActive: false, startDate: todayIst },
      ],
      matrix: [],
      missingCount: 0,
      note: health.reason || 'Postgres database is unavailable.',
    };
  }

  const hasTables = await tableExists(pool, 'delivery_daily_reports');
  if (!hasTables) {
    return {
      databaseStatus: 'connected',
      migrationApplied: false,
      todayIst,
      month,
      platforms: [
        { platform: 'zomato', label: 'Zomato', isActive: true, startDate: todayIst },
        { platform: 'swiggy', label: 'Swiggy', isActive: false, startDate: todayIst },
      ],
      matrix: [],
      missingCount: 0,
      note: 'Delivery tables are not migrated yet. Run npm run migrate with DIRECT_URL.',
    };
  }

  const [platRes, repRes] = await Promise.all([
    pool.query<{
      platform: DeliveryPlatform;
      is_active: boolean;
      start_date: string;
    }>(
      `SELECT platform, is_active, to_char(start_date, 'YYYY-MM-DD') AS start_date
       FROM delivery_platform_settings`,
    ),
    pool.query<{
      id: string;
      business_date: string;
      platform: DeliveryPlatform;
      status: DeliveryEntryStatus;
      reported_sales_paise: string | null;
      order_count: number | null;
      source_label: string;
      notes: string;
      updated_at: string;
    }>(
      `SELECT id, to_char(business_date, 'YYYY-MM-DD') AS business_date,
              platform, status, reported_sales_paise, order_count,
              source_label, notes, updated_at
       FROM delivery_daily_reports
       WHERE to_char(business_date, 'YYYY-MM') = $1`,
      [month],
    ),
  ]);

  const settingsMap = new Map<DeliveryPlatform, DeliveryPlatformSetting>([
    ['zomato', { platform: 'zomato', label: 'Zomato', isActive: true, startDate: todayIst }],
    ['swiggy', { platform: 'swiggy', label: 'Swiggy', isActive: false, startDate: todayIst }],
  ]);

  for (const row of platRes.rows) {
    settingsMap.set(row.platform, {
      platform: row.platform,
      label: row.platform === 'zomato' ? 'Zomato' : 'Swiggy',
      isActive: row.is_active,
      startDate: row.start_date,
    });
  }

  const zomatoSetting = settingsMap.get('zomato')!;
  const swiggySetting = settingsMap.get('swiggy')!;

  const recordMap = new Map<string, DeliveryDailyRecord>();
  for (const r of repRes.rows) {
    recordMap.set(`${r.business_date}::${r.platform}`, {
      id: r.id,
      businessDate: r.business_date,
      platform: r.platform,
      status: r.status,
      reportedSalesPaise: r.reported_sales_paise !== null ? Number(r.reported_sales_paise) : null,
      orderCount: r.order_count,
      sourceLabel: r.source_label,
      notes: r.notes,
      updatedAt: r.updated_at,
    });
  }

  const dates = listMonthDatesUpToToday(month, todayIst);
  let missingCount = 0;

  function resolveCell(
    date: string,
    setting: DeliveryPlatformSetting,
  ): { cellStatus: DeliveryCellStatus; record: DeliveryDailyRecord | null } {
    const rec = recordMap.get(`${date}::${setting.platform}`) ?? null;
    const cellStatus = resolveDeliveryCellStatus(date, todayIst, setting, rec?.status ?? null);
    if (cellStatus === 'missing') missingCount += 1;
    return { cellStatus, record: rec };
  }

  const matrix: DeliveryDayMatrixRow[] = dates.map((date) => ({
    businessDate: date,
    zomato: resolveCell(date, zomatoSetting),
    swiggy: resolveCell(date, swiggySetting),
  }));

  return {
    databaseStatus: 'connected',
    migrationApplied: true,
    todayIst,
    month,
    platforms: [zomatoSetting, swiggySetting],
    matrix,
    missingCount,
  };
}

export async function upsertDeliveryDailyEntry(
  pool: Pool,
  input: {
    businessDate: string;
    platform: DeliveryPlatform;
    status: DeliveryEntryStatus;
    reportedSalesPaise?: number | null;
    orderCount?: number | null;
    sourceLabel?: string;
    notes?: string;
  },
): Promise<DeliveryDailyRecord> {
  const todayIst = getTodayIstDate();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.businessDate || '')) {
    throw new DeliveryError('Valid business date (YYYY-MM-DD) is required.');
  }
  if (input.businessDate > todayIst) {
    throw new DeliveryError('Cannot record delivery sales for a future date.');
  }
  if (input.platform !== 'zomato' && input.platform !== 'swiggy') {
    throw new DeliveryError('Platform must be Zomato or Swiggy.');
  }
  if (
    input.status !== 'recorded' &&
    input.status !== 'confirmed_zero' &&
    input.status !== 'closed'
  ) {
    throw new DeliveryError('Status must be recorded, confirmed_zero, or closed.');
  }

  let salesPaise: number | null = null;
  let orderCount: number | null = null;
  let sourceLabel = input.sourceLabel?.trim() || '';

  if (input.status === 'recorded') {
    if (
      typeof input.reportedSalesPaise !== 'number' ||
      !Number.isInteger(input.reportedSalesPaise) ||
      input.reportedSalesPaise < 0
    ) {
      throw new DeliveryError('Reported sales amount in ₹ must be 0 or greater.');
    }
    salesPaise = input.reportedSalesPaise;
    if (input.orderCount !== undefined && input.orderCount !== null) {
      if (!Number.isInteger(input.orderCount) || input.orderCount < 0) {
        throw new DeliveryError('Delivered order count must be a non-negative integer.');
      }
      orderCount = input.orderCount;
    }
    if (!sourceLabel) {
      sourceLabel = defaultSourceLabel(input.platform);
    }
  } else if (input.status === 'confirmed_zero') {
    salesPaise = 0;
    orderCount = 0;
    if (!sourceLabel) {
      sourceLabel = defaultSourceLabel(input.platform);
    }
  } else {
    // closed
    salesPaise = null;
    orderCount = null;
  }

  const res = await pool.query<{
    id: string;
    business_date: string;
    platform: DeliveryPlatform;
    status: DeliveryEntryStatus;
    reported_sales_paise: string | null;
    order_count: number | null;
    source_label: string;
    notes: string;
    updated_at: string;
  }>(
    `INSERT INTO delivery_daily_reports (
       id, business_date, platform, status, reported_sales_paise, order_count, source_label, notes, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
     ON CONFLICT (business_date, platform) DO UPDATE SET
       status = EXCLUDED.status,
       reported_sales_paise = EXCLUDED.reported_sales_paise,
       order_count = EXCLUDED.order_count,
       source_label = EXCLUDED.source_label,
       notes = EXCLUDED.notes,
       updated_at = NOW()
     RETURNING id, to_char(business_date, 'YYYY-MM-DD') AS business_date,
               platform, status, reported_sales_paise, order_count, source_label, notes, updated_at`,
    [
      `del-${randomUUID()}`,
      input.businessDate,
      input.platform,
      input.status,
      salesPaise,
      orderCount,
      sourceLabel,
      input.notes?.trim() ?? '',
    ],
  );

  const r = res.rows[0];
  return {
    id: r.id,
    businessDate: r.business_date,
    platform: r.platform,
    status: r.status,
    reportedSalesPaise: r.reported_sales_paise !== null ? Number(r.reported_sales_paise) : null,
    orderCount: r.order_count,
    sourceLabel: r.source_label,
    notes: r.notes,
    updatedAt: r.updated_at,
  };
}

export async function updatePlatformSetting(
  pool: Pool,
  input: { platform: DeliveryPlatform; isActive: boolean; startDate: string },
): Promise<void> {
  if (input.platform !== 'zomato' && input.platform !== 'swiggy') {
    throw new DeliveryError('Platform must be Zomato or Swiggy.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate || '')) {
    throw new DeliveryError('Valid start date (YYYY-MM-DD) is required.');
  }

  await pool.query(
    `INSERT INTO delivery_platform_settings (platform, is_active, start_date, updated_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (platform) DO UPDATE SET
       is_active = EXCLUDED.is_active,
       start_date = EXCLUDED.start_date,
       updated_at = NOW()`,
    [input.platform, Boolean(input.isActive), input.startDate],
  );
}
