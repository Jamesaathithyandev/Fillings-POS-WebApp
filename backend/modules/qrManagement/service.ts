import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { tableExists } from '../../database';
import { getTodayIstDate } from '../sales/service';
import {
  checkOrderingAvailability,
  DEFAULT_QR_ORDERING_SETTINGS,
  isLocalOrExampleHost,
  normalizePublicBaseUrl,
  normalizeSpecialClosures,
  normalizeWeeklyHours,
  resolveScannedQrCodeValidation,
  sanitizeQrTokenInput,
} from './logic';
import type {
  OrderingAvailabilityStatus,
  QrCodeKind,
  QrCodeRecord,
  QrCodeStatus,
  QrOrderingSettings,
  QrScanValidationResult,
  QrTelemetryEventInput,
} from './types';

function mapQrCodeRow(r: {
  id: string;
  kind: QrCodeKind;
  code: string;
  name: string;
  table_label: string | null;
  linked_campaign_id: string | null;
  linked_campaign_label?: string | null;
  status: QrCodeStatus;
  replaced_by_id: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
}): QrCodeRecord {
  return {
    id: r.id,
    kind: r.kind,
    code: r.code,
    name: r.name,
    tableLabel: r.table_label,
    linkedCampaignId: r.linked_campaign_id,
    linkedCampaignLabel: r.linked_campaign_label ?? null,
    status: r.status,
    replacedById: r.replaced_by_id,
    notes: r.notes ?? '',
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

export async function getQrOrderingSettings(
  pool: Pool | null,
): Promise<{ settings: QrOrderingSettings; migrationApplied: boolean }> {
  if (!pool) {
    return { settings: { ...DEFAULT_QR_ORDERING_SETTINGS }, migrationApplied: false };
  }
  const exists = await tableExists(pool, 'qr_ordering_settings');
  if (!exists) {
    return { settings: { ...DEFAULT_QR_ORDERING_SETTINGS }, migrationApplied: false };
  }

  const res = await pool.query<{
    public_base_url: string;
    public_url_confirmed: boolean;
    pause_new_orders: boolean;
    pause_reason: string;
    allow_additions_when_paused: boolean;
    weekly_hours: unknown;
    special_closures: unknown;
    tracking_started_at: string;
  }>('SELECT * FROM qr_ordering_settings WHERE id = 1');

  const row = res.rows[0];
  if (!row) {
    return { settings: { ...DEFAULT_QR_ORDERING_SETTINGS }, migrationApplied: true };
  }

  return {
    migrationApplied: true,
    settings: {
      publicBaseUrl: row.public_base_url ?? '',
      publicUrlConfirmed: Boolean(row.public_url_confirmed),
      pauseNewOrders: Boolean(row.pause_new_orders),
      pauseReason: row.pause_reason ?? '',
      allowAdditionsWhenPaused: Boolean(row.allow_additions_when_paused),
      weeklyHours: normalizeWeeklyHours(row.weekly_hours),
      specialClosures: normalizeSpecialClosures(row.special_closures),
      trackingStartedAt: new Date(row.tracking_started_at).toISOString(),
    },
  };
}

export async function updateQrOrderingSettings(
  pool: Pool,
  input: Partial<QrOrderingSettings>,
): Promise<QrOrderingSettings> {
  if (!(await tableExists(pool, 'qr_ordering_settings'))) {
    throw new Error('Stage 6 settings table is not migrated yet (run migration 020).');
  }

  const current = (await getQrOrderingSettings(pool)).settings;
  const publicBaseUrl =
    input.publicBaseUrl !== undefined
      ? normalizePublicBaseUrl(input.publicBaseUrl)
      : current.publicBaseUrl;
  const publicUrlConfirmed =
    typeof input.publicUrlConfirmed === 'boolean'
      ? input.publicUrlConfirmed
      : current.publicUrlConfirmed;

  if (publicUrlConfirmed && (!publicBaseUrl || isLocalOrExampleHost(publicBaseUrl))) {
    throw new Error(
      'Enter a real owned domain (not localhost, LAN IP, or example.com) before confirming permanent cards.',
    );
  }

  const pauseNewOrders =
    typeof input.pauseNewOrders === 'boolean' ? input.pauseNewOrders : current.pauseNewOrders;
  const pauseReason =
    typeof input.pauseReason === 'string'
      ? input.pauseReason.trim().slice(0, 180)
      : current.pauseReason;
  const allowAdditionsWhenPaused =
    typeof input.allowAdditionsWhenPaused === 'boolean'
      ? input.allowAdditionsWhenPaused
      : current.allowAdditionsWhenPaused;
  const weeklyHours =
    input.weeklyHours !== undefined ? normalizeWeeklyHours(input.weeklyHours) : current.weeklyHours;
  const specialClosures =
    input.specialClosures !== undefined
      ? normalizeSpecialClosures(input.specialClosures)
      : current.specialClosures;

  const res = await pool.query<{ tracking_started_at: string }>(
    `INSERT INTO qr_ordering_settings (
       id, public_base_url, public_url_confirmed, pause_new_orders, pause_reason,
       allow_additions_when_paused, weekly_hours, special_closures, updated_at
     ) VALUES (1, $1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, NOW())
     ON CONFLICT (id) DO UPDATE SET
       public_base_url = EXCLUDED.public_base_url,
       public_url_confirmed = EXCLUDED.public_url_confirmed,
       pause_new_orders = EXCLUDED.pause_new_orders,
       pause_reason = EXCLUDED.pause_reason,
       allow_additions_when_paused = EXCLUDED.allow_additions_when_paused,
       weekly_hours = EXCLUDED.weekly_hours,
       special_closures = EXCLUDED.special_closures,
       updated_at = NOW()
     RETURNING tracking_started_at`,
    [
      publicBaseUrl,
      publicUrlConfirmed,
      pauseNewOrders,
      pauseReason,
      allowAdditionsWhenPaused,
      JSON.stringify(weeklyHours),
      JSON.stringify(specialClosures),
    ],
  );

  return {
    publicBaseUrl,
    publicUrlConfirmed,
    pauseNewOrders,
    pauseReason,
    allowAdditionsWhenPaused,
    weeklyHours,
    specialClosures,
    trackingStartedAt: new Date(res.rows[0].tracking_started_at).toISOString(),
  };
}

export async function listQrCodes(
  pool: Pool | null,
): Promise<{ codes: QrCodeRecord[]; migrationApplied: boolean }> {
  if (!pool) return { codes: [], migrationApplied: false };
  if (!(await tableExists(pool, 'qr_codes'))) {
    return { codes: [], migrationApplied: false };
  }

  const res = await pool.query<{
    id: string;
    kind: QrCodeKind;
    code: string;
    name: string;
    table_label: string | null;
    linked_campaign_id: string | null;
    linked_campaign_label: string | null;
    status: QrCodeStatus;
    replaced_by_id: string | null;
    notes: string;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT q.*,
            CASE
              WHEN ac.id IS NOT NULL THEN CONCAT(UPPER(ac.channel), ' (', ac.start_date::text, ' → ', ac.end_date::text, CASE WHEN ac.notes <> '' THEN ' · ' || ac.notes ELSE '' END, ')')
              ELSE NULL
            END AS linked_campaign_label
     FROM qr_codes q
     LEFT JOIN ad_campaigns ac ON ac.id = q.linked_campaign_id
     ORDER BY
       CASE q.kind WHEN 'general' THEN 1 WHEN 'table' THEN 2 ELSE 3 END,
       CASE q.status WHEN 'active' THEN 1 WHEN 'disabled' THEN 2 ELSE 3 END,
       q.created_at ASC`,
  );

  return { migrationApplied: true, codes: res.rows.map(mapQrCodeRow) };
}

export async function createQrCode(
  pool: Pool,
  input: {
    kind: QrCodeKind;
    code?: string;
    name: string;
    tableLabel?: string | null;
    linkedCampaignId?: string | null;
    notes?: string;
  },
): Promise<QrCodeRecord> {
  if (!(await tableExists(pool, 'qr_codes'))) {
    throw new Error('QR code management table is not migrated yet (run migration 020).');
  }

  const kind: QrCodeKind =
    input.kind === 'table' || input.kind === 'campaign' ? input.kind : 'general';
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 60) : '';
  if (!name) throw new Error('Enter a display name for the QR code.');

  let rawToken = typeof input.code === 'string' && input.code.trim() ? input.code : name;
  let code = sanitizeQrTokenInput(rawToken);
  if (!code) code = `${kind}-${randomUUID().slice(0, 6)}`;

  const existing = await pool.query('SELECT id FROM qr_codes WHERE LOWER(code) = LOWER($1)', [code]);
  if (existing.rowCount && existing.rowCount > 0) {
    throw new Error(`Code "${code}" already exists. Use another link code.`);
  }

  const tableLabel =
    kind === 'table'
      ? (input.tableLabel?.trim() || name).slice(0, 40)
      : null;
  const linkedCampaignId =
    kind === 'campaign' && input.linkedCampaignId?.trim() ? input.linkedCampaignId.trim() : null;
  const notes = typeof input.notes === 'string' ? input.notes.trim().slice(0, 140) : '';
  const id = `qr-${kind}-${randomUUID().slice(0, 8)}`;

  const res = await pool.query(
    `INSERT INTO qr_codes (id, kind, code, name, table_label, linked_campaign_id, status, notes)
     VALUES ($1, $2, $3, $4, $5, $6, 'active', $7)
     RETURNING *`,
    [id, kind, code, name, tableLabel, linkedCampaignId, notes],
  );
  return mapQrCodeRow(res.rows[0]);
}

export async function updateQrCodeDetails(
  pool: Pool,
  id: string,
  input: {
    name?: string;
    tableLabel?: string | null;
    linkedCampaignId?: string | null;
    status?: 'active' | 'disabled';
    notes?: string;
  },
): Promise<QrCodeRecord> {
  const curRes = await pool.query('SELECT * FROM qr_codes WHERE id = $1', [id]);
  const cur = curRes.rows[0];
  if (!cur) throw new Error('QR code not found.');
  if (cur.status === 'replaced' && input.status === 'active') {
    throw new Error('Replaced QR cards stay permanently retired so old printed cards cannot conflict.');
  }

  const nextName =
    typeof input.name === 'string' && input.name.trim() ? input.name.trim().slice(0, 60) : cur.name;
  const nextTableLabel =
    cur.kind === 'table'
      ? typeof input.tableLabel === 'string'
        ? input.tableLabel.trim().slice(0, 40) || nextName
        : cur.table_label
      : null;
  const nextCampaignId =
    cur.kind === 'campaign'
      ? input.linkedCampaignId !== undefined
        ? input.linkedCampaignId?.trim() || null
        : cur.linked_campaign_id
      : null;
  const nextStatus: QrCodeStatus =
    cur.status === 'replaced'
      ? 'replaced'
      : input.status === 'disabled' || input.status === 'active'
        ? input.status
        : cur.status;
  const nextNotes =
    typeof input.notes === 'string' ? input.notes.trim().slice(0, 140) : cur.notes;

  // Printed URL link (`code`) stays 100% immutable during rename/edit!
  const upd = await pool.query(
    `UPDATE qr_codes SET
       name = $2,
       table_label = $3,
       linked_campaign_id = $4,
       status = $5,
       notes = $6,
       updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [id, nextName, nextTableLabel, nextCampaignId, nextStatus, nextNotes],
  );
  return mapQrCodeRow(upd.rows[0]);
}

export async function replaceQrCode(
  pool: Pool,
  id: string,
  customNewCode?: string,
): Promise<{ oldCode: QrCodeRecord; newCode: QrCodeRecord }> {
  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    const curRes = await tx.query('SELECT * FROM qr_codes WHERE id = $1 FOR UPDATE', [id]);
    const cur = curRes.rows[0];
    if (!cur) throw new Error('QR code not found.');
    if (cur.status === 'replaced') {
      throw new Error('This QR code was already replaced.');
    }

    let nextCode = customNewCode ? sanitizeQrTokenInput(customNewCode) : '';
    if (!nextCode) {
      nextCode = `${sanitizeQrTokenInput(cur.code).slice(0, 20) || cur.kind}-${randomUUID().slice(0, 4)}`;
    }
    const clash = await tx.query('SELECT id FROM qr_codes WHERE LOWER(code) = LOWER($1)', [nextCode]);
    if (clash.rowCount && clash.rowCount > 0) {
      throw new Error(`Replacement code "${nextCode}" is already taken.`);
    }

    const newId = `qr-${cur.kind}-${randomUUID().slice(0, 8)}`;
    const ins = await tx.query(
      `INSERT INTO qr_codes (id, kind, code, name, table_label, linked_campaign_id, status, notes)
       VALUES ($1, $2, $3, $4, $5, $6, 'active', $7)
       RETURNING *`,
      [newId, cur.kind, nextCode, cur.name, cur.table_label, cur.linked_campaign_id, cur.notes || ''],
    );
    const updOld = await tx.query(
      `UPDATE qr_codes SET status = 'replaced', replaced_by_id = $2, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [id, newId],
    );
    await tx.query('COMMIT');
    return {
      oldCode: mapQrCodeRow(updOld.rows[0]),
      newCode: mapQrCodeRow(ins.rows[0]),
    };
  } catch (err) {
    await tx.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    tx.release();
  }
}

export async function resolvePublicQrContext(
  pool: Pool | null,
  entryType: QrCodeKind,
  code: string | null,
): Promise<{
  settings: QrOrderingSettings;
  availability: OrderingAvailabilityStatus;
  validation: QrScanValidationResult;
}> {
  const [{ settings }, { codes }] = await Promise.all([
    getQrOrderingSettings(pool),
    listQrCodes(pool),
  ]);
  const availability = checkOrderingAvailability(settings);
  const validation = resolveScannedQrCodeValidation({ entryType, code, records: codes });
  return { settings, availability, validation };
}

export async function recordQrTelemetryEvent(
  pool: Pool | null,
  input: QrTelemetryEventInput,
): Promise<{ recorded: boolean }> {
  if (input.isDemoPreview) return { recorded: false };
  if (!pool || !(await tableExists(pool, 'qr_telemetry_events'))) {
    return { recorded: false };
  }

  const sessionId = typeof input.sessionId === 'string' ? input.sessionId.trim().slice(0, 80) : '';
  const dedupKey = typeof input.dedupKey === 'string' ? input.dedupKey.trim().slice(0, 140) : '';
  if (!sessionId || !dedupKey) return { recorded: false };

  const entryType: QrCodeKind =
    input.entryType === 'table' || input.entryType === 'campaign' ? input.entryType : 'general';
  const businessDate = getTodayIstDate();
  const res = await pool.query(
    `INSERT INTO qr_telemetry_events (
       id, session_id, event_type, dedup_key, business_date,
       entry_type, code_value, suggestion_kind, suggestion_key,
       target_item_id, target_item_name, original_unit_price_paise,
       extra_paid_per_unit_paise, metadata
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb)
     ON CONFLICT (event_type, dedup_key) DO NOTHING`,
    [
      `evt-${randomUUID()}`,
      sessionId,
      input.eventType,
      dedupKey,
      businessDate,
      entryType,
      input.codeValue?.trim().slice(0, 40) || null,
      input.suggestionKind || null,
      input.suggestionKey?.slice(0, 120) || null,
      input.targetItemId || null,
      input.targetItemName?.slice(0, 100) || null,
      Math.max(0, Math.round(Number(input.originalUnitPricePaise) || 0)),
      Math.max(0, Math.round(Number(input.extraPaidPerUnitPaise) || 0)),
      JSON.stringify(input.metadata ?? {}),
    ],
  );
  return { recorded: (res.rowCount ?? 0) > 0 };
}
