export const SESSION_COOKIE_NAME = 'fillings_owner_session';
export const SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours

export interface OwnerSession {
  sub: 'owner';
  email: string;
  iat: number;
  exp: number;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(value: string): Uint8Array | null {
  try {
    const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

async function hmacSha256(secret: string, message: string): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await globalThis.crypto.subtle.sign('HMAC', key, enc.encode(message));
  return new Uint8Array(sig);
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function createSessionToken(email: string): Promise<string> {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('SESSION_SECRET (32+ chars) is not configured.');
  }
  const now = Math.floor(Date.now() / 1000);
  const payload: OwnerSession = {
    sub: 'owner',
    email,
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  };
  const encodedPayload = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await hmacSha256(secret, encodedPayload);
  return `${encodedPayload}.${toBase64Url(signature)}`;
}

export async function verifySessionToken(token: string | undefined | null): Promise<OwnerSession | null> {
  const secret = process.env.SESSION_SECRET;
  if (!token || !secret || secret.length < 32) {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, encodedSig] = parts;

  const providedSig = fromBase64Url(encodedSig);
  if (!providedSig) return null;

  const expectedSig = await hmacSha256(secret, encodedPayload);
  if (!constantTimeEqual(providedSig, expectedSig)) {
    return null;
  }

  const payloadBytes = fromBase64Url(encodedPayload);
  if (!payloadBytes) return null;

  try {
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as Partial<OwnerSession>;
    const now = Math.floor(Date.now() / 1000);
    if (
      parsed.sub !== 'owner' ||
      typeof parsed.email !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= now
    ) {
      return null;
    }
    return parsed as OwnerSession;
  } catch {
    return null;
  }
}

export function parseCookieHeader(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return null;
}
