import { NextRequest, NextResponse } from 'next/server';
import {
  clearSignInFailures,
  getCurrentOwner,
  recordSignInFailure,
  setSessionCookie,
  signInBlockedFor,
  verifyPassword,
} from '@/lib/auth';
import {
  countOwners,
  getDbMode,
  getDbModeMessage,
  getSingleOwnerWithSecret,
} from '@/lib/db';
import { asTrimmedString, jsonError, readJsonBody, requireSameOrigin } from '@/lib/http';

export const dynamic = 'force-dynamic';

function clientKey(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  const ip = forwarded?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'local';
  return `login:${ip}`;
}

export async function POST(req: NextRequest) {
  const originProblem = requireSameOrigin(req);
  if (originProblem) return originProblem;

  if (getDbMode() === 'unconfigured') {
    return jsonError(getDbModeMessage() || 'Database not configured.', 503);
  }

  const ownerCount = await countOwners();
  if (ownerCount === 0) {
    return jsonError('Set up your Jay Journal owner account first.', 409);
  }

  const blockedFor = signInBlockedFor(clientKey(req));
  if (blockedFor > 0) {
    return jsonError(
      `Too many failed attempts. Try again in ${Math.ceil(blockedFor / 60000)} minute(s).`,
      429
    );
  }

  const body = await readJsonBody<{ password?: string; ownerId?: string }>(req);
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!password) return jsonError('Enter your password.', 400);

  const record = await getSingleOwnerWithSecret();
  if (!record) return jsonError('Owner account not found.', 401);

  if (!verifyPassword(password, record.passSalt, record.passHash)) {
    recordSignInFailure(clientKey(req));
    return jsonError('Incorrect password.', 401);
  }

  clearSignInFailures(clientKey(req));
  await setSessionCookie(record.owner.id);
  const user = await getCurrentOwner();
  return NextResponse.json({ user });
}

export async function DELETE() {
  const { clearSessionCookie } = await import('@/lib/auth');
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
