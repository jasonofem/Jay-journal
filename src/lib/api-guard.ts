/**
 * Shared guards for protected API routes.
 */
import { NextResponse } from 'next/server';
import { getCurrentOwner, requestOriginAllowed } from './auth';
import { getDbMode, getDbModeMessage } from './db';
import type { OwnerProfile } from './types';

export type Guarded =
  | { ok: true; owner: OwnerProfile }
  | { ok: false; response: NextResponse };

/**
 * Ensures the request comes from a signed-in owner, from the same origin, and
 * that storage is configured. All mutating journal routes call this first.
 */
export async function guardOwner(req: Request): Promise<Guarded> {
  if (!requestOriginAllowed(req)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Cross-site request blocked.' },
        { status: 403 }
      ),
    };
  }
  if (getDbMode() === 'unconfigured') {
    return {
      ok: false,
      response: NextResponse.json(
        { error: getDbModeMessage() || 'Database not configured.' },
        { status: 503 }
      ),
    };
  }
  const owner = await getCurrentOwner();
  if (!owner) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
    };
  }
  return { ok: true, owner };
}
