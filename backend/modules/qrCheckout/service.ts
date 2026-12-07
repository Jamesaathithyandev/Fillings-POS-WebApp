import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { tableExists } from '../../database';
import {
  DEFAULT_DISCOVERY_OPTIONS,
  DEFAULT_PUBLIC_QR_CHECKOUT,
  DEFAULT_QR_CHECKOUT_SETTINGS,
  toPublicQrCheckoutConfig,
} from './insights';
import type {
  DiscoverySourceOption,
  PublicQrCheckoutConfig,
  PublicTakeawayOption,
  QrCheckoutSettings,
  QrQuestionKey,
} from './types';

function normalizeQuestionsOrder(raw: unknown): QrQuestionKey[] {
  if (!Array.isArray(raw)) return ['discovery', 'first_visit'];
  const valid = raw.filter(
    (k): k is QrQuestionKey => k === 'discovery' || k === 'first_visit',
  );
  const deduped = [...new Set(valid)];
  if (!deduped.includes('discovery')) deduped.push('discovery');
  if (!deduped.includes('first_visit')) deduped.push('first_visit');
  return deduped;
}

function normalizeDiscoveryOptions(raw: unknown): DiscoverySourceOption[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_DISCOVERY_OPTIONS.map((o) => ({ ...o }));
  }

  const seenIds = new Set<string>();
  const normalized: DiscoverySourceOption[] = [];

  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i] as Partial<DiscoverySourceOption> | null;
    if (!item || typeof item.label !== 'string') continue;
    const label = item.label.trim();
    if (!label) continue;

    let id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `src-${randomUUID().slice(0, 8)}`;
    while (seenIds.has(id)) {
      id = `src-${randomUUID().slice(0, 8)}`;
    }
    seenIds.add(id);

    normalized.push({
      id,
      label: label.slice(0, 80),
      sortOrder: typeof item.sortOrder === 'number' && Number.isFinite(item.sortOrder)
        ? Math.round(item.sortOrder)
        : i + 1,
      isArchived: Boolean(item.isArchived),
      ...(item.requiresOtherText ? { requiresOtherText: true } : {}),
    });
  }

  return normalized
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((opt, idx) => ({ ...opt, sortOrder: idx + 1 }));
}

export async function getQrCheckoutSettings(
  pool: Pool | null,
): Promise<{ settings: QrCheckoutSettings; migrationApplied: boolean }> {
  if (!pool) {
    return { settings: { ...DEFAULT_QR_CHECKOUT_SETTINGS }, migrationApplied: false };
  }

  const hasTable = await tableExists(pool, 'qr_checkout_settings');
  if (!hasTable) {
    return { settings: { ...DEFAULT_QR_CHECKOUT_SETTINGS }, migrationApplied: false };
  }

  const res = await pool.query<{
    intro_copy: string;
    questions_order: unknown;
    discovery_enabled: boolean;
    discovery_prompt: string;
    first_visit_enabled: boolean;
    first_visit_prompt: string;
    discovery_options: unknown;
  }>('SELECT * FROM qr_checkout_settings WHERE id = 1');

  if (res.rowCount === 0) {
    return { settings: { ...DEFAULT_QR_CHECKOUT_SETTINGS }, migrationApplied: true };
  }

  const row = res.rows[0];
  return {
    migrationApplied: true,
    settings: {
      introCopy: row.intro_copy || DEFAULT_QR_CHECKOUT_SETTINGS.introCopy,
      questionsOrder: normalizeQuestionsOrder(row.questions_order),
      discoveryEnabled: Boolean(row.discovery_enabled),
      discoveryPrompt: row.discovery_prompt || DEFAULT_QR_CHECKOUT_SETTINGS.discoveryPrompt,
      firstVisitEnabled: Boolean(row.first_visit_enabled),
      firstVisitPrompt: row.first_visit_prompt || DEFAULT_QR_CHECKOUT_SETTINGS.firstVisitPrompt,
      discoveryOptions: normalizeDiscoveryOptions(row.discovery_options),
    },
  };
}

export async function updateQrCheckoutSettings(
  pool: Pool,
  input: Partial<QrCheckoutSettings>,
): Promise<QrCheckoutSettings> {
  const hasTable = await tableExists(pool, 'qr_checkout_settings');
  if (!hasTable) {
    throw new Error('QR checkout settings table is unavailable (run migration 017).');
  }

  const introCopy =
    typeof input.introCopy === 'string' && input.introCopy.trim()
      ? input.introCopy.trim().slice(0, 180)
      : DEFAULT_QR_CHECKOUT_SETTINGS.introCopy;
  const discoveryPrompt =
    typeof input.discoveryPrompt === 'string' && input.discoveryPrompt.trim()
      ? input.discoveryPrompt.trim().slice(0, 140)
      : DEFAULT_QR_CHECKOUT_SETTINGS.discoveryPrompt;
  const firstVisitPrompt =
    typeof input.firstVisitPrompt === 'string' && input.firstVisitPrompt.trim()
      ? input.firstVisitPrompt.trim().slice(0, 140)
      : DEFAULT_QR_CHECKOUT_SETTINGS.firstVisitPrompt;

  const questionsOrder = normalizeQuestionsOrder(input.questionsOrder);
  const discoveryEnabled =
    typeof input.discoveryEnabled === 'boolean' ? input.discoveryEnabled : true;
  const firstVisitEnabled =
    typeof input.firstVisitEnabled === 'boolean' ? input.firstVisitEnabled : true;

  const existing = (await getQrCheckoutSettings(pool)).settings.discoveryOptions;
  const incoming = Array.isArray(input.discoveryOptions) ? input.discoveryOptions : existing;
  if (incoming.length === 0) {
    throw new Error('Keep at least one discovery source option.');
  }

  // Validate option labels cleanly; assign stable UUID to new entries while preserving existing IDs.
  const seenLabels = new Set<string>();
  const cleanedOptions = normalizeDiscoveryOptions(incoming);
  if (cleanedOptions.length === 0) {
    throw new Error('Each discovery source option needs a non-empty label.');
  }
  for (const opt of cleanedOptions) {
    if (!opt.isArchived) {
      const key = opt.label.toLowerCase();
      if (seenLabels.has(key)) {
        throw new Error(`Duplicate active discovery source "${opt.label}".`);
      }
      seenLabels.add(key);
    }
  }

  await pool.query(
    `INSERT INTO qr_checkout_settings (
      id, intro_copy, questions_order, discovery_enabled, discovery_prompt,
      first_visit_enabled, first_visit_prompt, discovery_options, updated_at
    ) VALUES (1, $1, $2::jsonb, $3, $4, $5, $6, $7::jsonb, NOW())
    ON CONFLICT (id) DO UPDATE SET
      intro_copy = EXCLUDED.intro_copy,
      questions_order = EXCLUDED.questions_order,
      discovery_enabled = EXCLUDED.discovery_enabled,
      discovery_prompt = EXCLUDED.discovery_prompt,
      first_visit_enabled = EXCLUDED.first_visit_enabled,
      first_visit_prompt = EXCLUDED.first_visit_prompt,
      discovery_options = EXCLUDED.discovery_options,
      updated_at = NOW()`,
    [
      introCopy,
      JSON.stringify(questionsOrder),
      discoveryEnabled,
      discoveryPrompt,
      firstVisitEnabled,
      firstVisitPrompt,
      JSON.stringify(cleanedOptions),
    ],
  );

  return (await getQrCheckoutSettings(pool)).settings;
}

export async function getPublicQrCheckoutConfig(pool: Pool | null): Promise<PublicQrCheckoutConfig> {
  if (!pool) return { ...DEFAULT_PUBLIC_QR_CHECKOUT };

  const { settings } = await getQrCheckoutSettings(pool);
  let taxLabel = '';
  let takeawayOptions: PublicTakeawayOption[] = [];

  try {
    const hasReceipt = await tableExists(pool, 'receipt_settings');
    if (hasReceipt) {
      const r = await pool.query<{ tax_label?: string; takeaway_options?: unknown }>(
        'SELECT tax_label, takeaway_options FROM receipt_settings WHERE id = 1',
      );
      const row = r.rows[0];
      if (row) {
        taxLabel = typeof row.tax_label === 'string' ? row.tax_label.trim() : '';
        if (Array.isArray(row.takeaway_options)) {
          takeawayOptions = row.takeaway_options
            .filter(
              (o): o is PublicTakeawayOption =>
                Boolean(o) &&
                typeof (o as PublicTakeawayOption).label === 'string' &&
                Number.isFinite((o as PublicTakeawayOption).paise),
            )
            .map((o) => ({ label: o.label, paise: Math.max(0, Math.round(o.paise)) }));
        }
      }
    }
  } catch {
    // Fallback cleanly without blocking guest QR menu
  }

  return toPublicQrCheckoutConfig(settings, { taxLabel, takeawayOptions });
}
