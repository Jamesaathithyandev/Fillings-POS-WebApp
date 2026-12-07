import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { parseCookieHeader } from '../../auth/session';

export const GUEST_ORDERS_COOKIE_NAME = 'fillings_qr_orders_v1';
const MAX_COOKIE_ENTRIES = 8;
const TOKEN_TTL_SECONDS = 36 * 60 * 60;

export interface GuestOrderAuthEntry {
  orderId: string;
  token: string;
  iat: number;
}

export function generateGuestOrderToken(): string {
  return randomBytes(24).toString('base64url');
}

export function deriveIdempotentGuestToken(orderId: string, idempotencyKey: string): string {
  return createHmac('sha256', getSigningSecret())
    .update(`qr-guest:${orderId}:${idempotencyKey}`)
    .digest('base64url');
}

export function hashGuestToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function verifyGuestTokenHash(token: string, expectedHash: string | null | undefined): boolean {
  if (!token || !expectedHash) return false;
  const computed = hashGuestToken(token);
  const a = Buffer.from(computed, 'utf8');
  const b = Buffer.from(expectedHash, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function getSigningSecret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) {
    // Fallback deterministic runtime key ONLY if SESSION_SECRET wasn't set in isolated unit test;
    // in production/dev server, SESSION_SECRET is always set (64 hex chars).
    throw new Error('SESSION_SECRET (32+ chars) is required for guest order tokens.');
  }
  return s;
}

function signPayload(encodedPayload: string): string {
  return createHmac('sha256', getSigningSecret()).update(encodedPayload).digest('base64url');
}

export function parseAuthorizedGuestOrders(cookieHeader: string | undefined): GuestOrderAuthEntry[] {
  const raw = parseCookieHeader(cookieHeader, GUEST_ORDERS_COOKIE_NAME);
  if (!raw) return [];
  const parts = raw.split('.');
  if (parts.length !== 2) return [];
  const [encodedPayload, providedSig] = parts;

  try {
    const expectedSig = signPayload(encodedPayload);
    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) return [];

    const parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    if (!Array.isArray(parsed)) return [];
    const cutoff = Math.floor(Date.now() / 1000) - TOKEN_TTL_SECONDS;
    return parsed.filter(
      (e): e is GuestOrderAuthEntry =>
        Boolean(e) &&
        typeof e.orderId === 'string' &&
        typeof e.token === 'string' &&
        typeof e.iat === 'number' &&
        e.iat >= cutoff,
    );
  } catch {
    return [];
  }
}

export function buildUpdatedGuestCookieHeader(
  existingEntries: GuestOrderAuthEntry[],
  nextOrder: { orderId: string; token: string },
): string {
  const now = Math.floor(Date.now() / 1000);
  const filtered = existingEntries.filter((e) => e.orderId !== nextOrder.orderId);
  const updated: GuestOrderAuthEntry[] = [
    { orderId: nextOrder.orderId, token: nextOrder.token, iat: now },
    ...filtered,
  ].slice(0, MAX_COOKIE_ENTRIES);

  const encoded = Buffer.from(JSON.stringify(updated), 'utf8').toString('base64url');
  const sig = signPayload(encoded);
  const cookieVal = encodeURIComponent(`${encoded}.${sig}`);
  return `${GUEST_ORDERS_COOKIE_NAME}=${cookieVal}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${TOKEN_TTL_SECONDS}`;
}
