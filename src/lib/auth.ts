import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cookies } from 'next/headers';
import { getOwnerById } from './db';
import type { OwnerProfile } from './types';

export const SESSION_COOKIE_NAME = 'jj_session';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 14; // 14 days

let ephemeralDevSecret: string | null = null;

/**
 * Resolves the session signing secret.
 * Production requires an explicit, randomly generated AUTH_SECRET — there is no
 * deterministic fallback. Local development gets a random per-process secret so
 * nothing predictable can be carried into production.
 */
export function getAuthSecret(): string {
  const configured = (process.env.AUTH_SECRET || '').trim();
  if (configured.length >= 32) return configured;
  if (configured.length > 0) {
    throw new Error(
      'AUTH_SECRET must be at least 32 characters. Generate one with: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"'
    );
  }
  const isProductionHost =
    process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
  if (isProductionHost) {
    throw new Error(
      'AUTH_SECRET is required in production. Generate a random 32+ character secret and set it in the deployment environment.'
    );
  }
  if (!ephemeralDevSecret) {
    ephemeralDevSecret = readOrCreateDevSecret();
  }
  return ephemeralDevSecret;
}

/**
 * In development we still need ONE stable secret for every bundle. Next.js
 * compiles the page and each route handler as separate module instances, so a
 * per-process random value would mean a session signed by the login route could
 * never be verified by the page that reads it. We therefore persist a dev-only
 * secret to .data/ (gitignored) and reuse it. Production never reaches here.
 */
function readOrCreateDevSecret(): string {
  // Keep the dev secret beside the local database so `JJ_SQLITE_PATH` (used by
  // tests and isolated dev databases) also isolates the signing secret.
  const dbPath = (process.env.JJ_SQLITE_PATH || '').trim();
  const file = dbPath
    ? `${dbPath}.dev-auth-secret`
    : path.join(process.cwd(), '.data', 'dev-auth-secret');
  try {
    const existing = fs.readFileSync(file, 'utf8').trim();
    if (existing.length >= 32) {
      // eslint-disable-next-line no-console
      console.warn(
        '[Jay Journal] AUTH_SECRET is not set. Using the development secret in .data/dev-auth-secret. Set AUTH_SECRET before deploying.'
      );
      return existing;
    }
  } catch {
    // fall through and create one
  }
  const generated = crypto.randomBytes(48).toString('hex');
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, generated, { mode: 0o600 });
  } catch {
    // eslint-disable-next-line no-console
    console.warn(
      '[Jay Journal] AUTH_SECRET is not set and the development secret could not be saved. Sessions may not persist across bundles.'
    );
  }
  // eslint-disable-next-line no-console
  console.warn(
    '[Jay Journal] AUTH_SECRET is not set. Generated a development-only secret in .data/dev-auth-secret. Set AUTH_SECRET before deploying.'
  );
  return generated;
}

// ── Password hashing (scrypt, per-user salt) ─────────────────────────────────

export function hashPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

export function verifyPassword(
  password: string,
  salt: string,
  storedHash: string
): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(storedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

// ── Signed session tokens ────────────────────────────────────────────────────

interface SessionPayload {
  uid: string;
  role: 'owner';
  iat: number;
  exp: number;
}

export function signSessionToken(userId: string): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    uid: userId,
    role: 'owner',
    iat: now,
    exp: now + SESSION_MAX_AGE_SECONDS,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getAuthSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(
  token: string | undefined | null
): SessionPayload | null {
  if (!token) return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const body = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  let expectedSig: string;
  try {
    expectedSig = crypto
      .createHmac('sha256', getAuthSecret())
      .update(body)
      .digest('base64url');
  } catch {
    return null;
  }

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8')
    ) as SessionPayload;
    if (!parsed.uid || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    if (parsed.role !== 'owner') return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function getCurrentOwner(): Promise<OwnerProfile | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const payload = verifySessionToken(rawToken);
  if (!payload) return null;
  try {
    return await getOwnerById(payload.uid);
  } catch {
    return null;
  }
}

function cookieIsSecure(): boolean {
  if (process.env.JJ_INSECURE_COOKIES === '1') return false;
  return process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
}

export async function setSessionCookie(userId: string): Promise<void> {
  const token = signSessionToken(userId);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: cookieIsSecure(),
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: cookieIsSecure(),
    path: '/',
    maxAge: 0,
  });
}

// ── First-run setup gate ─────────────────────────────────────────────────────

/**
 * First-time owner setup is only permitted when a SETUP_KEY is configured.
 * This prevents a stranger from claiming a freshly deployed instance. In local
 * development a key is not required (set JS_REQUIRE_SETUP_KEY=1 to test the
 * gated path).
 */
export function setupKeyRequired(): boolean {
  const isProductionHost =
    process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
  return isProductionHost || process.env.JJ_REQUIRE_SETUP_KEY === '1';
}

export function verifySetupKey(supplied: string | undefined | null): boolean {
  const configured = (process.env.SETUP_KEY || '').trim();
  if (!configured) {
    return !setupKeyRequired();
  }
  const given = (supplied || '').trim();
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(configured);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// ── Sign-in throttling ───────────────────────────────────────────────────────

interface AttemptBucket {
  failures: number;
  firstFailureAt: number;
  blockedUntil: number;
}

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 6;
const BLOCK_MS = 15 * 60 * 1000;
const attempts = new Map<string, AttemptBucket>();

export function signInBlockedFor(key: string): number {
  const bucket = attempts.get(key);
  if (!bucket) return 0;
  const now = Date.now();
  if (bucket.blockedUntil > now) return bucket.blockedUntil - now;
  return 0;
}

export function recordSignInFailure(key: string): void {
  const now = Date.now();
  const bucket = attempts.get(key);
  if (!bucket || now - bucket.firstFailureAt > WINDOW_MS) {
    attempts.set(key, { failures: 1, firstFailureAt: now, blockedUntil: 0 });
    return;
  }
  bucket.failures += 1;
  if (bucket.failures >= MAX_FAILURES) {
    bucket.blockedUntil = now + BLOCK_MS;
    bucket.failures = 0;
    bucket.firstFailureAt = now;
  }
}

export function clearSignInFailures(key: string): void {
  attempts.delete(key);
}

/** Test helper. */
export function __resetSignInThrottle(): void {
  attempts.clear();
}

// ── CSRF defence ─────────────────────────────────────────────────────────────

/**
 * Session cookies are SameSite=Lax and every mutating API additionally checks
 * that the request Origin (when present) matches the Host it was sent to. This
 * blocks cross-site form/fetch writes while still allowing the Arena preview
 * proxy and Vercel deployments, which forward the original Host header.
 */
export function requestOriginAllowed(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;

  const origin = req.headers.get('origin');
  if (!origin) {
    // Non-browser clients (MT5 EA / Python watcher) do not send Origin.
    return true;
  }
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  const host = req.headers.get('host');
  if (host && originHost === host) return true;

  const forwardedHost = req.headers.get('x-forwarded-host');
  if (forwardedHost) {
    for (const candidate of forwardedHost.split(',')) {
      if (candidate.trim().split(':')[0] === originHost.split(':')[0]) return true;
    }
  }
  const allowed = (process.env.JJ_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return allowed.some((a) => {
    try {
      return new URL(a).host === originHost;
    } catch {
      return a === originHost;
    }
  });
}
