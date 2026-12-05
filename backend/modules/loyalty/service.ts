import type { Pool } from 'pg';
import { tableExists } from '../../database';
import type { LoyaltyLedgerRow, LoyaltySettings } from './types';

export function computePointsEarned(
  eligiblePaise: number,
  businessDate: string,
  settings: LoyaltySettings,
): number {
  if (!settings.isEnabled) return 0;
  if (businessDate < settings.launchDate) return 0;
  if (eligiblePaise < settings.minEligibleSpendPaise) return 0;
  if (settings.pointsPer100Rupees <= 0) return 0;
  return Math.floor((eligiblePaise * settings.pointsPer100Rupees) / 10000);
}

export function computeRedemptionDiscountPaise(
  pointsToRedeem: number,
  subtotalPaise: number,
  currentBalance: number,
  settings: LoyaltySettings,
): { valid: boolean; discountPaise: number; error?: string } {
  if (pointsToRedeem <= 0) {
    return { valid: true, discountPaise: 0 };
  }
  if (!settings.isEnabled) {
    return { valid: false, discountPaise: 0, error: 'Loyalty redemption is currently disabled.' };
  }
  if (!Number.isInteger(pointsToRedeem)) {
    return { valid: false, discountPaise: 0, error: 'Points to redeem must be a whole number.' };
  }
  if (pointsToRedeem < settings.minRedeemPoints) {
    return {
      valid: false,
      discountPaise: 0,
      error: `Minimum ${settings.minRedeemPoints} points required to redeem.`,
    };
  }
  if (pointsToRedeem > currentBalance) {
    return {
      valid: false,
      discountPaise: 0,
      error: `Insufficient loyalty balance (${currentBalance} pts available).`,
    };
  }
  const rawDiscount = pointsToRedeem * settings.redeemPaisePerPoint;
  const discountPaise = Math.min(rawDiscount, subtotalPaise);
  return { valid: true, discountPaise };
}

export async function getLoyaltySettings(pool: Pool | null): Promise<LoyaltySettings> {
  const defaults: LoyaltySettings = {
    isEnabled: false,
    pointsPer100Rupees: 5,
    minEligibleSpendPaise: 10000,
    redeemPaisePerPoint: 100,
    minRedeemPoints: 10,
    launchDate: new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date()),
  };
  if (!pool || !(await tableExists(pool, 'loyalty_settings'))) {
    return defaults;
  }
  const res = await pool.query<{
    is_enabled: boolean;
    points_per_100_rupees: number;
    min_eligible_spend_paise: string;
    redeem_paise_per_point: string;
    min_redeem_points: number;
    launch_date: string;
  }>(
    `SELECT is_enabled, points_per_100_rupees, min_eligible_spend_paise,
            redeem_paise_per_point, min_redeem_points, to_char(launch_date, 'YYYY-MM-DD') AS launch_date
     FROM loyalty_settings WHERE id = 1`,
  );
  const r = res.rows[0];
  if (!r) return defaults;
  return {
    isEnabled: r.is_enabled,
    pointsPer100Rupees: r.points_per_100_rupees,
    minEligibleSpendPaise: Number(r.min_eligible_spend_paise),
    redeemPaisePerPoint: Number(r.redeem_paise_per_point),
    minRedeemPoints: r.min_redeem_points,
    launchDate: r.launch_date,
  };
}

export async function updateLoyaltySettings(pool: Pool, input: LoyaltySettings): Promise<LoyaltySettings> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.launchDate || '')) {
    throw new Error('Valid launch date (YYYY-MM-DD) is required.');
  }
  await pool.query(
    `INSERT INTO loyalty_settings (
       id, is_enabled, points_per_100_rupees, min_eligible_spend_paise,
       redeem_paise_per_point, min_redeem_points, launch_date, updated_at
     ) VALUES (1, $1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (id) DO UPDATE SET
       is_enabled = EXCLUDED.is_enabled,
       points_per_100_rupees = EXCLUDED.points_per_100_rupees,
       min_eligible_spend_paise = EXCLUDED.min_eligible_spend_paise,
       redeem_paise_per_point = EXCLUDED.redeem_paise_per_point,
       min_redeem_points = EXCLUDED.min_redeem_points,
       launch_date = EXCLUDED.launch_date,
       updated_at = NOW()`,
    [
      Boolean(input.isEnabled),
      Math.max(0, Math.round(input.pointsPer100Rupees)),
      Math.max(0, Math.round(input.minEligibleSpendPaise)),
      Math.max(0, Math.round(input.redeemPaisePerPoint)),
      Math.max(1, Math.round(input.minRedeemPoints)),
      input.launchDate,
    ],
  );
  return getLoyaltySettings(pool);
}

export async function getCustomerLoyalty(
  pool: Pool,
  customerId: string,
): Promise<{ pointsBalance: number; ledger: LoyaltyLedgerRow[] }> {
  if (!(await tableExists(pool, 'loyalty_ledger'))) {
    return { pointsBalance: 0, ledger: [] };
  }
  const [balRes, listRes] = await Promise.all([
    pool.query<{ bal: string }>(
      'SELECT COALESCE(SUM(points_delta), 0)::bigint AS bal FROM loyalty_ledger WHERE customer_id = $1',
      [customerId],
    ),
    pool.query<{
      id: string;
      customer_id: string;
      bill_id: string | null;
      entry_type: LoyaltyLedgerRow['entryType'];
      points_delta: number;
      paise_value: string;
      note: string;
      created_at: string;
    }>(
      `SELECT id, customer_id, bill_id, entry_type, points_delta, paise_value, note, created_at
       FROM loyalty_ledger WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [customerId],
    ),
  ]);

  return {
    pointsBalance: Number(balRes.rows[0]?.bal ?? 0),
    ledger: listRes.rows.map((r) => ({
      id: r.id,
      customerId: r.customer_id,
      billId: r.bill_id,
      entryType: r.entry_type,
      pointsDelta: r.points_delta,
      paiseValue: Number(r.paise_value),
      note: r.note,
      createdAt: r.created_at,
    })),
  };
}
