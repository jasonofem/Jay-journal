import { NextRequest, NextResponse } from 'next/server';
import { guardOwner } from '@/lib/api-guard';
import { getDbMode, updateOwnerProfile } from '@/lib/db';
import { jsonError, readJsonBody } from '@/lib/http';
import { asOptionalString } from '@/lib/http';

export const dynamic = 'force-dynamic';

/** Owner-level profile (not account settings — see /api/accounts). */
export async function GET(req: NextRequest) {
  const guard = await guardOwner(req);
  if (!guard.ok) return guard.response;
  return NextResponse.json({
    owner: guard.owner,
    dbMode: getDbMode(),
  });
}

export async function PATCH(req: NextRequest) {
  const guard = await guardOwner(req);
  if (!guard.ok) return guard.response;

  const body = await readJsonBody<{ name?: string; email?: string | null }>(req);
  if (!body) return jsonError('Invalid request body.', 400);

  const name = asOptionalString(body.name, 120);
  if (body.name !== undefined && !name) return jsonError('Name cannot be empty.', 400);

  const updated = await updateOwnerProfile(guard.owner.id, {
    name: body.name !== undefined ? name! : undefined,
    email: body.email !== undefined ? asOptionalString(body.email, 200) : undefined,
  });
  return NextResponse.json({ owner: updated });
}
