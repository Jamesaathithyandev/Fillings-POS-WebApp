import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Pool } from 'pg';

export const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB

const LOCAL_PHOTO_DIR = resolve(process.cwd(), 'var', 'menu-photos');

function getStorageConfig(): { url: string; serviceKey: string; bucket: string } | null {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const bucket = process.env.SUPABASE_MENU_BUCKET || 'menu-photos';
  if (!url || !serviceKey) return null;
  return { url, serviceKey, bucket };
}

export function isPhotoStorageConfigured(): boolean {
  // Either private Supabase Storage or local var/menu-photos storage is ready
  return true;
}

export function isRemotePhotoStorageConfigured(): boolean {
  return getStorageConfig() !== null;
}

function extensionForMime(mime: string): string {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return 'jpg';
}

async function deleteRemoteObject(
  cfg: { url: string; serviceKey: string; bucket: string },
  storagePath: string,
): Promise<void> {
  await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}/${storagePath}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${cfg.serviceKey}`,
      apikey: cfg.serviceKey,
    },
  }).catch(() => undefined);
}

async function uploadPhotoObject(
  pool: Pool,
  folderPrefix: string,
  mimeType: string,
  buffer: Buffer,
  updateTarget: (storageId: string) => Promise<boolean>,
): Promise<{ storageId: string; byteSize: number }> {
  if (!ALLOWED_IMAGE_TYPES.has(mimeType)) {
    throw new Error('Unsupported image type. Use JPEG, PNG, or WebP.');
  }
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_PHOTO_BYTES) {
    throw new Error('Image must be between 1 byte and 5 MB.');
  }

  const storageId = `photo-${randomUUID()}`;
  const ext = extensionForMime(mimeType);
  const filename = `${storageId}.${ext}`;
  const storagePath = `${folderPrefix}/${filename}`;
  const sha256 = createHash('sha256').update(buffer).digest('hex');

  const cfg = getStorageConfig();
  let localWrittenPath: string | null = null;

  if (cfg) {
    const uploadRes = await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}/${storagePath}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.serviceKey}`,
        apikey: cfg.serviceKey,
        'Content-Type': mimeType,
        'x-upsert': 'false',
      },
      body: new Uint8Array(buffer),
    });

    if (!uploadRes.ok) {
      const errText = await uploadRes.text().catch(() => '');
      throw new Error(`Private storage upload failed (${uploadRes.status}): ${errText || 'unknown error'}`);
    }
  } else {
    mkdirSync(LOCAL_PHOTO_DIR, { recursive: true });
    localWrittenPath = resolve(LOCAL_PHOTO_DIR, filename);
    writeFileSync(localWrittenPath, buffer);
  }

  try {
    await pool.query('BEGIN');
    await pool.query(
      `INSERT INTO storage_objects (id, owning_module, storage_path, sha256, byte_size, mime_type)
       VALUES ($1, 'menu/', $2, $3, $4, $5)`,
      [storageId, cfg ? storagePath : `local/${filename}`, sha256, buffer.byteLength, mimeType],
    );
    const updated = await updateTarget(storageId);
    if (!updated) {
      throw new Error('Target menu entry not found.');
    }
    await pool.query('COMMIT');
    return { storageId, byteSize: buffer.byteLength };
  } catch (err) {
    await pool.query('ROLLBACK').catch(() => undefined);
    if (cfg) await deleteRemoteObject(cfg, storagePath);
    if (localWrittenPath && existsSync(localWrittenPath)) {
      try {
        unlinkSync(localWrittenPath);
      } catch {
        // ignore cleanup error
      }
    }
    throw err;
  }
}

export async function uploadItemPhoto(
  pool: Pool,
  itemId: string,
  mimeType: string,
  buffer: Buffer,
): Promise<{ storageId: string; byteSize: number }> {
  return uploadPhotoObject(pool, `items/${itemId}`, mimeType, buffer, async (storageId) => {
    const updateRes = await pool.query(
      `UPDATE menu_items SET photo_storage_id = $1, updated_at = NOW() WHERE id = $2`,
      [storageId, itemId],
    );
    return (updateRes.rowCount ?? 0) > 0;
  });
}

export async function uploadOfferPhoto(
  pool: Pool,
  offerId: string,
  mimeType: string,
  buffer: Buffer,
): Promise<{ storageId: string; byteSize: number }> {
  return uploadPhotoObject(pool, `offers/${offerId}`, mimeType, buffer, async (storageId) => {
    const updateRes = await pool.query(
      `UPDATE menu_offers SET photo_storage_id = $1, updated_at = NOW() WHERE id = $2`,
      [storageId, offerId],
    );
    return (updateRes.rowCount ?? 0) > 0;
  });
}

export async function downloadMenuPhoto(
  pool: Pool,
  storageId: string,
  publicPublishedOnly = false,
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  if (publicPublishedOnly) {
    const pubCheck = await pool.query<{ allowed: boolean }>(
      `SELECT (
         EXISTS (
           SELECT 1 FROM menu_items
           WHERE photo_storage_id = $1 AND is_archived = FALSE AND show_on_qr = TRUE
         )
         OR EXISTS (
           SELECT 1 FROM menu_offers
           WHERE photo_storage_id = $1 AND is_archived = FALSE AND is_paused = FALSE
         )
       ) AS allowed`,
      [storageId],
    );
    if (!pubCheck.rows[0]?.allowed) return null;
  }

  const res = await pool.query<{ storage_path: string; mime_type: string }>(
    `SELECT storage_path, mime_type FROM storage_objects WHERE id = $1 AND owning_module = 'menu/'`,
    [storageId],
  );
  const row = res.rows[0];
  if (!row) return null;

  if (row.storage_path.startsWith('local/')) {
    const filename = row.storage_path.slice('local/'.length).replace(/[^a-zA-Z0-9._-]/g, '');
    const fullPath = resolve(LOCAL_PHOTO_DIR, filename);
    if (!existsSync(fullPath)) return null;
    return { buffer: readFileSync(fullPath), mimeType: row.mime_type };
  }

  const cfg = getStorageConfig();
  if (!cfg) return null;

  const fileRes = await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}/${row.storage_path}`, {
    headers: {
      Authorization: `Bearer ${cfg.serviceKey}`,
      apikey: cfg.serviceKey,
    },
  });
  if (!fileRes.ok) return null;

  const arrayBuffer = await fileRes.arrayBuffer();
  return { buffer: Buffer.from(arrayBuffer), mimeType: row.mime_type };
}
