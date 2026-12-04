import type { Pool } from 'pg';
import { tableExists } from '../database.js';

const MAX_FAILED_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;

interface MemoryAttempt {
  failedCount: number;
  windowStartedAt: number;
  lockedUntil: number | null;
}

const memoryFallback = new Map<string, MemoryAttempt>();

export interface RateLimitCheck {
  allowed: boolean;
  retryAfterSeconds?: number;
}

export async function checkLoginRateLimit(pool: Pool | null, key: string): Promise<RateLimitCheck> {
  const now = Date.now();
  if (pool && (await tableExists(pool, 'auth_login_attempts'))) {
    const res = await pool.query<{
      failed_count: number;
      window_started_at: string;
      locked_until: string | null;
    }>(
      'SELECT failed_count, window_started_at, locked_until FROM auth_login_attempts WHERE attempt_key = $1',
      [key],
    );
    const row = res.rows[0];
    if (!row || !row.locked_until) return { allowed: true };
    const lockedMs = new Date(row.locked_until).getTime();
    if (lockedMs > now) {
      return { allowed: false, retryAfterSeconds: Math.ceil((lockedMs - now) / 1000) };
    }
    return { allowed: true };
  }

  const entry = memoryFallback.get(key);
  if (entry?.lockedUntil && entry.lockedUntil > now) {
    return { allowed: false, retryAfterSeconds: Math.ceil((entry.lockedUntil - now) / 1000) };
  }
  return { allowed: true };
}

export async function recordFailedLogin(pool: Pool | null, key: string): Promise<void> {
  const now = Date.now();
  if (pool && (await tableExists(pool, 'auth_login_attempts'))) {
    const res = await pool.query<{
      failed_count: number;
      window_started_at: string;
    }>(
      'SELECT failed_count, window_started_at FROM auth_login_attempts WHERE attempt_key = $1',
      [key],
    );
    const row = res.rows[0];
    const windowExpired = !row || now - new Date(row.window_started_at).getTime() > WINDOW_MS;
    const nextCount = windowExpired ? 1 : row.failed_count + 1;
    const lockedUntil = nextCount >= MAX_FAILED_ATTEMPTS ? new Date(now + LOCK_MS).toISOString() : null;
    const windowStart = windowExpired ? new Date(now).toISOString() : row.window_started_at;

    await pool.query(
      `INSERT INTO auth_login_attempts (attempt_key, failed_count, window_started_at, locked_until)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (attempt_key) DO UPDATE SET
         failed_count = EXCLUDED.failed_count,
         window_started_at = EXCLUDED.window_started_at,
         locked_until = EXCLUDED.locked_until`,
      [key, nextCount, windowStart, lockedUntil],
    );
    return;
  }

  const existing = memoryFallback.get(key);
  const expired = !existing || now - existing.windowStartedAt > WINDOW_MS;
  const nextCount = expired ? 1 : existing.failedCount + 1;
  memoryFallback.set(key, {
    failedCount: nextCount,
    windowStartedAt: expired ? now : existing.windowStartedAt,
    lockedUntil: nextCount >= MAX_FAILED_ATTEMPTS ? now + LOCK_MS : null,
  });
}

export async function clearLoginRateLimit(pool: Pool | null, key: string): Promise<void> {
  if (pool && (await tableExists(pool, 'auth_login_attempts'))) {
    await pool.query('DELETE FROM auth_login_attempts WHERE attempt_key = $1', [key]);
    return;
  }
  memoryFallback.delete(key);
}
