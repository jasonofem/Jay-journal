import { NextRequest, NextResponse } from 'next/server';
import { guardOwner } from '@/lib/api-guard';
import { jsonError } from '@/lib/http';
import { resolveOwnedAccount, toAccountRef } from '@/lib/services/journal';
import { buildAccountWorkbookBuffer } from '@/lib/excel-export';
import { computeJournalMetrics } from '@/lib/trading-math';
import { listTradesByAccount } from '@/lib/db';

export const dynamic = 'force-dynamic';

/** Account-specific Excel export. Includes the account + strategy header. */
export async function GET(req: NextRequest) {
  const guard = await guardOwner(req);
  if (!guard.ok) return guard.response;

  const account = await resolveOwnedAccount(
    guard.owner.id,
    req.nextUrl.searchParams.get('accountId')
  );
  if (!account) return jsonError('Account not found for this Jay Journal owner.', 404);

  const ref = toAccountRef(account);
  const trades = await listTradesByAccount(account.id);
  const { computedTrades, metrics } = computeJournalMetrics(trades, {
    initialCapital: ref.initialCapital,
    defaultRiskPct: ref.defaultRiskPct,
    breakevenThreshold: ref.breakevenThreshold,
    dailyLossLimitPct: ref.dailyLossLimitPct,
    timezoneOffsetHours: ref.timezoneOffsetHours,
  });

  const buffer = await buildAccountWorkbookBuffer(ref, guard.owner.name, computedTrades, metrics);
  const dateStr = new Date().toISOString().slice(0, 10);
  const safeName = account.accountName.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '');
  const fileName = `JayJournal_${safeName || 'account'}_${dateStr}.xlsx`;

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${fileName}"`,
      'Cache-Control': 'no-store',
    },
  });
}
