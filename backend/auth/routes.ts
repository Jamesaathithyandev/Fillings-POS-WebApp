import { scryptSync, timingSafeEqual } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { getPostgresPool } from '../database';
import { checkLoginRateLimit, clearLoginRateLimit, recordFailedLogin } from './rateLimit';
import {
  createSessionToken,
  parseCookieHeader,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  verifySessionToken,
} from './session';

function verifyOwnerPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [saltHex, keyHex] = parts;
  if (!saltHex || !keyHex) return false;
  try {
    const expected = Buffer.from(keyHex, 'hex');
    const derived = scryptSync(password, saltHex, expected.length);
    return expected.length === derived.length && timingSafeEqual(expected, derived);
  } catch {
    return false;
  }
}

function getClientKey(request: Request, email: string): string {
  const forwarded = request.headers['x-forwarded-for'];
  const firstIp = typeof forwarded === 'string'
    ? forwarded.split(',')[0].trim()
    : request.ip || 'unknown';
  return `${firstIp}:${email.toLowerCase()}`;
}

function buildCookieString(token: string, maxAgeSeconds: number, isSecure: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isSecure) parts.push('Secure');
  return parts.join('; ');
}

export async function requireOwner(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const token = parseCookieHeader(request.headers.cookie, SESSION_COOKIE_NAME);
  const session = await verifySessionToken(token);
  if (!session) {
    response.status(401).json({ error: 'Owner authentication required.' });
    return;
  }
  next();
}

export function createAuthRouter(): Router {
  const router = Router();

  router.get('/session', async (request, response) => {
    const token = parseCookieHeader(request.headers.cookie, SESSION_COOKIE_NAME);
    const session = await verifySessionToken(token);
    if (!session) {
      response.status(401).json({ authenticated: false });
      return;
    }
    response.json({ authenticated: true, email: session.email });
  });

  router.post('/login', async (request, response) => {
    const ownerEmail = process.env.OWNER_EMAIL?.trim().toLowerCase();
    const ownerHash = process.env.OWNER_PASSWORD_HASH?.trim();
    const sessionSecret = process.env.SESSION_SECRET?.trim();

    if (!ownerEmail || !ownerHash || !sessionSecret || sessionSecret.length < 32) {
      response.status(503).json({
        error: 'Owner authentication environment variables are not configured.',
      });
      return;
    }

    const email = typeof request.body?.email === 'string' ? request.body.email.trim().toLowerCase() : '';
    const password = typeof request.body?.password === 'string' ? request.body.password : '';
    if (!email || !password) {
      response.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const pool = getPostgresPool();
    const attemptKey = getClientKey(request, email);
    const limit = await checkLoginRateLimit(pool, attemptKey);
    if (!limit.allowed) {
      if (limit.retryAfterSeconds) {
        response.setHeader('Retry-After', String(limit.retryAfterSeconds));
      }
      response.status(429).json({
        error: 'Too many failed login attempts. Please wait 15 minutes and try again.',
      });
      return;
    }

    const validEmail = email === ownerEmail;
    const validPassword = verifyOwnerPassword(password, ownerHash);
    if (!validEmail || !validPassword) {
      await recordFailedLogin(pool, attemptKey);
      response.status(401).json({ error: 'Invalid owner credentials.' });
      return;
    }

    await clearLoginRateLimit(pool, attemptKey);
    const token = await createSessionToken(ownerEmail);
    const isSecure =
      request.secure ||
      request.headers['x-forwarded-proto'] === 'https' ||
      process.env.VERCEL === '1';
    response.setHeader('Set-Cookie', buildCookieString(token, SESSION_TTL_SECONDS, isSecure));
    response.json({ ok: true, email: ownerEmail });
  });

  router.post('/logout', (request, response) => {
    const isSecure =
      request.secure ||
      request.headers['x-forwarded-proto'] === 'https' ||
      process.env.VERCEL === '1';
    response.setHeader('Set-Cookie', buildCookieString('', 0, isSecure));
    response.json({ ok: true });
  });

  return router;
}
