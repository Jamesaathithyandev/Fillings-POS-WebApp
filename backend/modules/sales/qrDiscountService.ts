import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { tableExists } from '../../database';
import type { QrDiscountRule, QrDiscountTriggerType } from './qrIntegration';

export async function listQrDiscountRules(
  pool: Pool | null,
): Promise<{ rules: QrDiscountRule[]; migrationApplied: boolean }> {
  if (!pool) return { rules: [], migrationApplied: false };
  const hasTable = await tableExists(pool, 'qr_discount_rules');
  if (!hasTable) return { rules: [], migrationApplied: false };

  const res = await pool.query<{
    id: string;
    name: string;
    trigger_type: QrDiscountTriggerType;
    trigger_value: string;
    discount_type: 'percent' | 'flat';
    discount_value: number;
    min_spend_paise: number;
    max_saving_paise: number | null;
    expires_date: string | null;
    allow_with_menu_deals: boolean;
    max_redemptions_per_customer: number | null;
    is_active: boolean;
    sort_order: number;
  }>(
    `SELECT id, name, trigger_type, trigger_value, discount_type, discount_value,
            min_spend_paise, max_saving_paise,
            to_char(expires_date, 'YYYY-MM-DD') AS expires_date,
            allow_with_menu_deals, max_redemptions_per_customer, is_active, sort_order
     FROM qr_discount_rules
     ORDER BY sort_order ASC, name ASC`,
  );

  return {
    migrationApplied: true,
    rules: res.rows.map((r) => ({
      id: r.id,
      name: r.name,
      triggerType: r.trigger_type,
      triggerValue: r.trigger_value,
      discountType: r.discount_type,
      discountValue: Number(r.discount_value),
      minSpendPaise: Number(r.min_spend_paise),
      maxSavingPaise: r.max_saving_paise !== null ? Number(r.max_saving_paise) : null,
      expiresDate: r.expires_date ?? null,
      allowWithMenuDeals: Boolean(r.allow_with_menu_deals),
      maxRedemptionsPerCustomer:
        r.max_redemptions_per_customer !== null ? Number(r.max_redemptions_per_customer) : null,
      isActive: Boolean(r.is_active),
      sortOrder: Number(r.sort_order),
    })),
  };
}

export async function upsertQrDiscountRule(
  pool: Pool,
  input: Partial<QrDiscountRule>,
): Promise<QrDiscountRule> {
  const hasTable = await tableExists(pool, 'qr_discount_rules');
  if (!hasTable) {
    throw new Error('QR discount rules table is not migrated yet (run migration 018).');
  }

  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name) throw new Error('Discount rule name is required.');

  const triggerType: QrDiscountTriggerType =
    input.triggerType === 'first_visit' ||
    input.triggerType === 'discovery_source' ||
    input.triggerType === 'campaign'
      ? input.triggerType
      : 'first_visit';
  const triggerValue =
    triggerType === 'first_visit'
      ? ''
      : typeof input.triggerValue === 'string'
        ? input.triggerValue.trim()
        : '';
  if (triggerType !== 'first_visit' && !triggerValue) {
    throw new Error(
      triggerType === 'discovery_source'
        ? 'Select which discovery source qualifies for this discount.'
        : 'Enter the campaign code for this campaign discount.',
    );
  }

  const discountType = input.discountType === 'flat' ? 'flat' : 'percent';
  const discountValue = Math.round(Number(input.discountValue));
  if (!Number.isFinite(discountValue) || discountValue <= 0) {
    throw new Error('Discount value must be greater than 0.');
  }
  if (discountType === 'percent' && discountValue > 100) {
    throw new Error('Percentage discount cannot exceed 100%.');
  }

  const minSpendPaise = Math.max(0, Math.round(Number(input.minSpendPaise) || 0));
  const maxSavingPaise =
    input.maxSavingPaise !== null && input.maxSavingPaise !== undefined && input.maxSavingPaise !== ('' as never)
      ? Math.max(0, Math.round(Number(input.maxSavingPaise)))
      : null;
  const expiresDate =
    typeof input.expiresDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.expiresDate.trim())
      ? input.expiresDate.trim()
      : null;
  const maxRedemptionsPerCustomer =
    input.maxRedemptionsPerCustomer !== null &&
    input.maxRedemptionsPerCustomer !== undefined &&
    Number(input.maxRedemptionsPerCustomer) >= 1
      ? Math.round(Number(input.maxRedemptionsPerCustomer))
      : null;

  const id = input.id?.trim() || `disc-${randomUUID().slice(0, 8)}`;
  const allowWithMenuDeals =
    typeof input.allowWithMenuDeals === 'boolean' ? input.allowWithMenuDeals : true;
  const isActive = typeof input.isActive === 'boolean' ? input.isActive : true;
  const sortOrder = Math.round(Number(input.sortOrder) || 1);

  await pool.query(
    `INSERT INTO qr_discount_rules (
      id, name, trigger_type, trigger_value, discount_type, discount_value,
      min_spend_paise, max_saving_paise, expires_date, allow_with_menu_deals,
      max_redemptions_per_customer, is_active, sort_order, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::date,$10,$11,$12,$13,NOW())
    ON CONFLICT (id) DO UPDATE SET
      name = EXCLUDED.name,
      trigger_type = EXCLUDED.trigger_type,
      trigger_value = EXCLUDED.trigger_value,
      discount_type = EXCLUDED.discount_type,
      discount_value = EXCLUDED.discount_value,
      min_spend_paise = EXCLUDED.min_spend_paise,
      max_saving_paise = EXCLUDED.max_saving_paise,
      expires_date = EXCLUDED.expires_date,
      allow_with_menu_deals = EXCLUDED.allow_with_menu_deals,
      max_redemptions_per_customer = EXCLUDED.max_redemptions_per_customer,
      is_active = EXCLUDED.is_active,
      sort_order = EXCLUDED.sort_order,
      updated_at = NOW()`,
    [
      id,
      name.slice(0, 80),
      triggerType,
      triggerValue.slice(0, 80),
      discountType,
      discountValue,
      minSpendPaise,
      maxSavingPaise,
      expiresDate,
      allowWithMenuDeals,
      maxRedemptionsPerCustomer,
      isActive,
      sortOrder,
    ],
  );

  const { rules } = await listQrDiscountRules(pool);
  const saved = rules.find((r) => r.id === id);
  if (!saved) throw new Error('Saved rule could not be reloaded.');
  return saved;
}

export async function deleteQrDiscountRule(pool: Pool, id: string): Promise<void> {
  await pool.query('DELETE FROM qr_discount_rules WHERE id = $1', [id]);
}
