import { createHash, randomUUID } from 'node:crypto';
import type { Pool } from 'pg';

export const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB

function getStorageConfig(): { url: string; serviceKey: string; bucket: string } | null {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const bucket = process.env.SUPABASE_MENU_BUCKET || 'menu-photos';
  if (!url || !serviceKey) return null;
  return { url, serviceKey, bucket };
}

export function isPhotoStorageConfigured(): boolean {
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

export async function uploadItemPhoto(
  pool: Pool,
  itemId: string,
  mimeType: string,
  buffer: Buffer,
): Promise<{ storageId: string; byteSize: number }> {
  const cfg = getStorageConfig();
  if (!cfg) {
    throw new Error('Private photo storage is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing).');
  }
  if (!ALLOWED_IMAGE_TYPES.has(mimeType)) {
    throw new Error('Unsupported image type. Use JPEG, PNG, or WebP.');
  }
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_PHOTO_BYTES) {
    throw new Error('Image must be between 1 byte and 5 MB.');
  }

  const storageId = `photo-${randomUUID()}`;
  const ext = extensionForMime(mimeType);
  const storagePath = `items/${itemId}/${storageId}.${ext}`;
  const sha256 = createHash('sha256').update(buffer).digest('hex');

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

  try {
    await pool.query('BEGIN');
    await pool.query(
      `INSERT INTO storage_objects (id, owning_module, storage_path, sha256, byte_size, mime_type)
       VALUES ($1, 'menu/', $2, $3, $4, $5)`,
      [storageId, storagePath, sha256, buffer.byteLength, mimeType],
    );
    const updateRes = await pool.query(
      `UPDATE menu_items SET photo_storage_id = $1, updated_at = NOW() WHERE id = $2`,
      [storageId, itemId],
    );
    if (updateRes.rowCount === 0) {
      throw new Error('Menu item not found.');
    }
    await pool.query('COMMIT');
    return { storageId, byteSize: buffer.byteLength };
  } catch (err) {
    await pool.query('ROLLBACK').catch(() => undefined);
    // Cleanup incomplete upload so retries do not silently consume storage quota
    await deleteRemoteObject(cfg, storagePath);
    throw err;
  }
}

export async function downloadMenuPhoto(
  pool: Pool,
  storageId: string,
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  const cfg = getStorageConfig();
  if (!cfg) return null;

  const res = await pool.query<{ storage_path: string; mime_type: string }>(
    `SELECT storage_path, mime_type FROM storage_objects WHERE id = $1 AND owning_module = 'menu/'`,
    [storageId],
  );
  const row = res.rows[0];
  if (!row) return null;

  const fileRes = await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}/${row.storage_path}`, {
    headers: {
      Authorization: `Bearer ${cfg.serviceKey}`,
      apikey: cfg.serviceKey,
    },
  });
  if (!fileRes.ok) return null;

  const arrayBuf = await fileRes.arrayBuffer();
  return { buffer: Buffer.from(arrayBuf), mimeType: row.mime_type };
}
