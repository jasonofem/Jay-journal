import { NextResponse } from 'next/server';
import { countOwners, getDbMode, getDbModeMessage } from '@/lib/db';

export const dynamic = 'force-dynamic';

/**
 * Public readiness probe. Reports storage state and whether setup is complete —
 * never credentials, tokens or journal contents.
 */
export async function GET() {
  const dbMode = getDbMode();
  if (dbMode === 'unconfigured') {
    return NextResponse.json(
      { ok: false, dbMode, message: getDbModeMessage() },
      { status: 503 }
    );
  }
  try {
    const owners = await countOwners();
    return NextResponse.json({ ok: true, dbMode, setupComplete: owners > 0 });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        dbMode,
        message: err instanceof Error ? err.message : 'Database connection error.',
      },
      { status: 500 }
    );
  }
}
