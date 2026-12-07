import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { tableExists } from '../../database';
import {
  evaluateEligibleQrDiscounts,
  type QrDiscountRule,
  type QrDiscountTriggerType,
} from './qrIntegration';

async function hasPromoMetadataColumns(pool: Pool): Promise<boolean> {
  const res = await pool.query<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'qr_discount_rules'
       AND column_name IN ('attribution_channel', 'linked_campaign_id')`,
  );
  return Number(res.rows[0]?.cnt ?? 0) >= 2;
}

export async function listQrDiscountRules(
  pool: Pool | null,
): Promise<{ rules: QrDiscountRule[]; migrationApplied: boolean }> {
  if (!pool) return { rules: [], migrationApplied: false };
  const hasTable = await tableExists(pool, 'qr_discount_rules');
  if (!hasTable) return { rules: [], migrationApplied: false };

  const hasPromoCols = await hasPromoMetadataColumns(pool);

  const res = await pool.query<{
    id: string;
    name: string;
    trigger_type: QrDiscountTriggerType;
    trigger_value: string;
    attribution_channel?: string;
    linked_campaign_id?: string | null;
    linked_campaign_label?: string | null;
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
    hasPromoCols
      ? `SELECT r.id, r.name, r.trigger_type, r.trigger_value,
                r.attribution_channel, r.linked_campaign_id,
                CASE
                  WHEN ac.id IS NOT NULL THEN
                    UPPER(ac.channel) || ' (' || ac.start_date::text || ' → ' || ac.end_date::text ||
                    CASE WHEN ac.notes <> '' THEN ' · ' || ac.notes ELSE '' END || ')'
                  ELSE NULL
                END AS linked_campaign_label,
                r.discount_type, r.discount_value, r.min_spend_paise, r.max_saving_paise,
                to_char(r.expires_date, 'YYYY-MM-DD') AS expires_date,
                r.allow_with_menu_deals, r.max_redemptions_per_customer, r.is_active, r.sort_order
         FROM qr_discount_rules r
         LEFT JOIN ad_campaigns ac ON ac.id = r.linked_campaign_id
         ORDER BY r.sort_order ASC, r.name ASC`
      : `SELECT id, name, trigger_type, trigger_value, discount_type, discount_value,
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
      attributionChannel:
        r.attribution_channel === 'meta' ||
        r.attribution_channel === 'google' ||
        r.attribution_channel === 'local'
          ? r.attribution_channel
          : '',
      linkedCampaignId: r.linked_campaign_id ?? null,
      linkedCampaignLabel: r.linked_campaign_label ?? null,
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

  const hasPromoCols = await hasPromoMetadataColumns(pool);

  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name) throw new Error('Discount rule name is required.');

  const triggerType: QrDiscountTriggerType =
    input.triggerType === 'first_visit' ||
    input.triggerType === 'discovery_source' ||
    input.triggerType === 'campaign' ||
    input.triggerType === 'promo_code'
      ? input.triggerType
      : 'first_visit';

  if (triggerType === 'promo_code' && !hasPromoCols) {
    throw new Error('Promo code support requires migration 022. Run npm run migrate with DIRECT_URL.');
  }

  let triggerValue =
    triggerType === 'first_visit'
      ? ''
      : typeof input.triggerValue === 'string'
        ? input.triggerValue.trim()
        : '';
  if (triggerType === 'promo_code') {
    triggerValue = triggerValue.replace(/\s+/g, '').toUpperCase();
  }
  if (triggerType !== 'first_visit' && !triggerValue) {
    throw new Error(
      triggerType === 'discovery_source'
        ? 'Select which discovery source qualifies for this discount.'
        : triggerType === 'promo_code'
          ? 'Enter a promo code (e.g. META50).'
          : 'Enter the campaign code for this campaign discount.',
    );
  }

  const attributionChannel: 'meta' | 'google' | 'local' | '' =
    triggerType === 'promo_code' || triggerType === 'campaign'
      ? input.attributionChannel === 'google' ||
        input.attributionChannel === 'local' ||
        input.attributionChannel === 'meta'
        ? input.attributionChannel
        : triggerType === 'promo_code'
          ? 'meta'
          : ''
      : '';
  const linkedCampaignId =
    (triggerType === 'promo_code' || triggerType === 'campaign') &&
    typeof input.linkedCampaignId === 'string' &&
    input.linkedCampaignId.trim()
      ? input.linkedCampaignId.trim()
      : null;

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
  const usePromoCols = hasPromoCols || (await ensurePromoMetadataSchema(pool));

  if (usePromoCols) {
    await pool.query(
      `INSERT INTO qr_discount_rules (
        id, name, trigger_type, trigger_value, attribution_channel, linked_campaign_id,
        discount_type, discount_value, min_spend_paise, max_saving_paise, expires_date,
        allow_with_menu_deals, max_redemptions_per_customer, is_active, sort_order, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::date,$12,$13,$14,$15,NOW())
      ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        trigger_type = EXCLUDED.trigger_type,
        trigger_value = EXCLUDED.trigger_value,
        attribution_channel = EXCLUDED.attribution_channel,
        linked_campaign_id = EXCLUDED.linked_campaign_id,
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
        attributionChannel,
        linkedCampaignId,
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
  } else {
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
  }

  const { rules } = await listQrDiscountRules(pool);
  const saved = rules.find((r) => r.id === id);
  if (!saved) throw new Error('Saved rule could not be reloaded.');
  return saved;
}

export function matchAndEvaluatePromoCode(params: {
  rules: QrDiscountRule[];
  promoCode: string;
  itemSubtotalPaise: number;
  menuSavingsPaise: number;
  packagingChargePaise: number;
  todayIst: string;
}):
  | {
      valid: true;
      code: string;
      rule: QrDiscountRule;
      savingPaise: number;
      finalTotalPaise: number;
    }
  | { valid: false; error: string } {
  const normalized = params.promoCode.replace(/\s+/g, '').toUpperCase();
  if (!normalized) {
    return { valid: false, error: 'Enter a promo code to apply.' };
  }

  const matchingRules = params.rules.filter(
    (r) => r.triggerType === 'promo_code' && r.triggerValue.trim().toUpperCase() === normalized,
  );
  if (matchingRules.length === 0) {
    return { valid: false, error: `Promo code "${normalized}" is not valid.` };
  }

  const activeMatching = matchingRules.filter((r) => r.isActive);
  if (activeMatching.length === 0) {
    return { valid: false, error: `Promo code "${normalized}" is currently paused.` };
  }

  const nonExpired = activeMatching.filter((r) => !r.expiresDate || params.todayIst <= r.expiresDate);
  if (nonExpired.length === 0) {
    return { valid: false, error: `Promo code "${normalized}" has expired.` };
  }

  const evals = evaluateEligibleQrDiscounts({
    rules: nonExpired,
    insight: null,
    enteredPromoCode: normalized,
    itemSubtotalPaise: params.itemSubtotalPaise,
    menuSavingsPaise: params.menuSavingsPaise,
    packagingChargePaise: params.packagingChargePaise,
    todayIst: params.todayIst,
  });

  const bestEligible = evals.find((e) => e.isBestSaving) ?? evals.find((e) => e.eligible);
  if (bestEligible && bestEligible.eligible) {
    return {
      valid: true,
      code: normalized,
      rule: bestEligible.rule,
      savingPaise: bestEligible.savingPaise,
      finalTotalPaise: bestEligible.finalTotalBeforeLoyaltyPaise,
    };
  }

  const reason = evals.find((e) => e.reason)?.reason;
  return {
    valid: false,
    error: reason ? `${normalized}: ${reason}.` : `Promo code "${normalized}" is not eligible on this basket.`,
  };
}

let cachedPromoSchemaReady = false;

async function hasPromoSchemaApplied(q: { query: Pool['query'] }): Promise<boolean> {
  const check = await q.query<{ col_cnt: number; has_promo_check: boolean }>(
    `SELECT
       (SELECT COUNT(*)::int FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'qr_discount_rules'
          AND column_name IN ('attribution_channel', 'linked_campaign_id')) AS col_cnt,
       EXISTS (
         SELECT 1
         FROM pg_constraint c
         JOIN pg_class t ON t.oid = c.conrelid
         WHERE t.relname = 'qr_discount_rules'
           AND c.contype = 'c'
           AND pg_get_constraintdef(c.oid) ILIKE '%promo_code%'
       ) AS has_promo_check`,
  );
  const row = check.rows[0];
  return Boolean(row && Number(row.col_cnt) >= 2 && Boolean(row.has_promo_check));
}

async function applyPromoSchemaDdl(q: { query: Pool['query'] }): Promise<void> {
  await q.query(`
    DO $$
    DECLARE
      con_name text;
    BEGIN
      FOR con_name IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        WHERE t.relname = 'qr_discount_rules'
          AND c.contype = 'c'
          AND pg_get_constraintdef(c.oid) ILIKE '%trigger_type%'
      LOOP
        EXECUTE format('ALTER TABLE qr_discount_rules DROP CONSTRAINT %I', con_name);
      END LOOP;
    END $$;
  `);

  await q.query(`
    ALTER TABLE qr_discount_rules
      ADD CONSTRAINT qr_discount_rules_trigger_type_check
        CHECK (trigger_type IN ('first_visit', 'discovery_source', 'campaign', 'promo_code')),
      ADD COLUMN IF NOT EXISTS attribution_channel TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS linked_campaign_id TEXT REFERENCES ad_campaigns(id) ON DELETE SET NULL
  `);

  await q.query(`
    DO $$
    BEGIN
      IF to_regclass('public.schema_migrations') IS NOT NULL THEN
        INSERT INTO schema_migrations (version)
        VALUES ('022_qr_promo_codes.sql')
        ON CONFLICT DO NOTHING;
      END IF;
    END $$;
  `);
}

export async function ensurePromoMetadataSchemaInTx(tx: { query: Pool['query'] }): Promise<boolean> {
  if (cachedPromoSchemaReady) return true;
  if (await hasPromoSchemaApplied(tx)) {
    cachedPromoSchemaReady = true;
    return true;
  }
  try {
    await tx.query('SAVEPOINT sp_promo_schema');
    await applyPromoSchemaDdl(tx);
    await tx.query('RELEASE SAVEPOINT sp_promo_schema');
    cachedPromoSchemaReady = true;
    return true;
  } catch (err) {
    await tx.query('ROLLBACK TO SAVEPOINT sp_promo_schema').catch(() => undefined);
    console.warn('Promo schema transaction upgrade skipped:', err instanceof Error ? err.message : err);
    return false;
  }
}

export async function ensurePromoMetadataSchema(pool: Pool): Promise<boolean> {
  if (cachedPromoSchemaReady) return true;
  try {
    if (await hasPromoSchemaApplied(pool)) {
      cachedPromoSchemaReady = true;
      return true;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(73491826)');
      const tbl = await client.query<{ tbl: string | null }>(
        `SELECT to_regclass('public.qr_discount_rules')::text AS tbl`,
      );
      if (!tbl.rows[0]?.tbl) {
        await client.query('ROLLBACK');
        return false;
      }
      if (!(await hasPromoSchemaApplied(client))) {
        await applyPromoSchemaDdl(client);
      }
      await client.query('COMMIT');
      cachedPromoSchemaReady = true;
      return true;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      console.warn('Promo schema auto-upgrade skipped:', err instanceof Error ? err.message : err);
      return false;
    } finally {
      client.release();
    }
  } catch (err) {
    console.warn('Promo schema check skipped:', err instanceof Error ? err.message : err);
    return false;
  }
}

export async function deleteQrDiscountRule(pool: Pool, id: string): Promise<void> {
  await pool.query('DELETE FROM qr_discount_rules WHERE id = $1', [id]);
}
