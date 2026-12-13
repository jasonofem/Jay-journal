import { NextRequest, NextResponse } from 'next/server';
import {
  getCurrentOwner,
  hashPassword,
  setSessionCookie,
  verifyPassword,
} from '@/lib/auth';
import { getSingleOwnerWithSecret, updateOwnerPassword } from '@/lib/db';
import { jsonError, readJsonBody, requireSameOrigin } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const originProblem = requireSameOrigin(req);
  if (originProblem) return originProblem;

  const owner = await getCurrentOwner();
  if (!owner) return jsonError('Unauthorized', 401);

  const body = await readJsonBody<{
    currentPassword?: string;
    newPassword?: string;
    confirmPassword?: string;
  }>(req);
  const current = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
  const next = typeof body?.newPassword === 'string' ? body.newPassword : '';
  const confirm =
    typeof body?.confirmPassword === 'string' ? body.confirmPassword : '';

  if (next.length < 10) {
    return jsonError('Use at least 10 characters for your new password.', 400);
  }
  if (next !== confirm) return jsonError('Passwords do not match.', 400);

  const record = await getSingleOwnerWithSecret();
  if (!record || !verifyPassword(current, record.passSalt, record.passHash)) {
    return jsonError('Current password is incorrect.', 400);
  }

  const { salt, hash } = hashPassword(next);
  await updateOwnerPassword(owner.id, salt, hash);
  await setSessionCookie(owner.id);
  return NextResponse.json({ ok: true });
}
