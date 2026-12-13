import { NextResponse } from 'next/server';
import { getCurrentOwner } from '@/lib/auth';
import { countOwners, getDbMode, getDbModeMessage } from '@/lib/db';
import { setupKeyRequired } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/**
 * Bootstrapping probe used by the login/setup screens.
 * Reveals only what the UI needs: whether an owner exists, whether setup is
 * gated by a key, and whether storage is configured. Never leaks credentials.
 */
export async function GET() {
  const dbMode = getDbMode();
  if (dbMode === 'unconfigured') {
    return NextResponse.json({
      user: null,
      dbMode,
      hasOwner: false,
      setupRequired: true,
      setupKeyRequired: setupKeyRequired(),
      error: getDbModeMessage(),
    });
  }

  try {
    const [user, ownerCount] = await Promise.all([getCurrentOwner(), countOwners()]);
    return NextResponse.json({
      user,
      dbMode,
      hasOwner: ownerCount > 0,
      setupRequired: ownerCount === 0,
      setupKeyRequired: setupKeyRequired(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        user: null,
        dbMode,
        hasOwner: false,
        setupRequired: true,
        setupKeyRequired: setupKeyRequired(),
        error: err instanceof Error ? err.message : 'Database check failed.',
      },
      { status: 500 }
    );
  }
}
