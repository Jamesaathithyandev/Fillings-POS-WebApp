import { Pool } from 'pg';
import { ensureDemoModeSynced } from './modules/demo/service';

export const SUPABASE_DB_QUOTA_BYTES = 500 * 1024 * 1024; // 500 MB
export const SUPABASE_FILE_QUOTA_BYTES = 1024 * 1024 * 1024; // 1 GB

let sharedPool: Pool | null = null;

export function getPostgresPool(): Pool | null {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    return null;
  }
  if (!sharedPool) {
    sharedPool = new Pool({
      connectionString,
      ssl: connectionString.includes('localhost') || connectionString.includes('127.0.0.1')
        ? false
        : { rejectUnauthorized: false },
      max: 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 5000,
    });
  }
  return sharedPool;
}

export async function getSyncedPostgresPool(): Promise<Pool | null> {
  const pool = getPostgresPool();
  if (pool) {
    await ensureDemoModeSynced(pool).catch((err) => {
      console.error('Demo mode sync failed:', err instanceof Error ? err.message : err);
    });
  }
  return pool;
}

export async function closePostgresPool(): Promise<void> {
  if (sharedPool) {
    const poolToClose = sharedPool;
    sharedPool = null;
    await poolToClose.end();
  }
}

export async function checkDatabaseHealth(
  pool: Pool | null,
): Promise<{ connected: boolean; reason?: string }> {
  if (!pool) {
    return { connected: false, reason: 'DATABASE_URL is not configured.' };
  }
  try {
    await pool.query('SELECT 1');
    return { connected: true };
  } catch (err) {
    return {
      connected: false,
      reason: err instanceof Error ? err.message : 'Postgres connection failed.',
    };
  }
}

export async function tableExists(pool: Pool, tableName: string): Promise<boolean> {
  const result = await pool.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = $1
     ) AS exists`,
    [tableName],
  );
  return Boolean(result.rows[0]?.exists);
}

export interface StorageUsageSummary {
  dbBytes: number;
  dbQuotaBytes: number;
  dbPct: number;
  trackedFileBytes: number;
  fileQuotaBytes: number;
  filePct: number;
  fileBytesAreEstimate: true;
}

export async function getStorageUsage(pool: Pool): Promise<StorageUsageSummary> {
  const dbRes = await pool.query<{ db_bytes: string }>(
    'SELECT pg_database_size(current_database())::bigint AS db_bytes',
  );
  const dbBytes = Number(dbRes.rows[0]?.db_bytes ?? 0);

  let trackedFileBytes = 0;
  if (await tableExists(pool, 'storage_objects')) {
    const fileRes = await pool.query<{ file_bytes: string }>(
      'SELECT COALESCE(SUM(byte_size), 0)::bigint AS file_bytes FROM storage_objects',
    );
    trackedFileBytes = Number(fileRes.rows[0]?.file_bytes ?? 0);
  }

  return {
    dbBytes,
    dbQuotaBytes: SUPABASE_DB_QUOTA_BYTES,
    dbPct: Number(((dbBytes / SUPABASE_DB_QUOTA_BYTES) * 100).toFixed(1)),
    trackedFileBytes,
    fileQuotaBytes: SUPABASE_FILE_QUOTA_BYTES,
    filePct: Number(((trackedFileBytes / SUPABASE_FILE_QUOTA_BYTES) * 100).toFixed(1)),
    fileBytesAreEstimate: true,
  };
}
