import { NextRequest, NextResponse } from 'next/server';
import { guardOwner } from '@/lib/api-guard';
import { jsonError, readJsonBody } from '@/lib/http';
import {
  commitImport,
  resolveOwnedAccount,
  toAccountRef,
  type CommitItemInput,
} from '@/lib/services/journal';
import type { ParsedTradeCandidate, TradingSession } from '@/lib/types';

export const dynamic = 'force-dynamic';

/**
 * Commits selected, classified rows into one account. Rows are re-classified
 * server-side inside an account lock, so a double submit or a retry cannot
 * create duplicates.
 */
export async function POST(req: NextRequest) {
  const guard = await guardOwner(req);
  if (!guard.ok) return guard.response;

  const body = await readJsonBody<{
    accountId?: string;
    fileName?: string;
    sourceType?: string;
    timezoneOffsetHours?: number;
    items?: CommitItemInput[];
  }>(req);
  if (!body) return jsonError('Invalid request body.', 400);

  const account = await resolveOwnedAccount(guard.owner.id, body.accountId);
  if (!account) return jsonError('Account not found for this Jay Journal owner.', 404);

  const items = Array.isArray(body.items) ? body.items : [];
  const selected = items.filter(
    (item) => item.include !== false && item.candidate
  );
  if (selected.length === 0) {
    return jsonError('No new or updatable trades are selected to sync.', 400);
  }

  try {
    const result = await commitImport(toAccountRef(account), {
      fileName: body.fileName,
      sourceType: body.sourceType,
      timezoneOffsetHours: body.timezoneOffsetHours,
      items,
    });
    return NextResponse.json({
      ok: true,
      ...result,
      target: { accountName: account.accountName, strategyName: account.strategyName },
    });
  } catch (err) {
    return jsonError(
      err instanceof Error ? err.message : 'Failed to commit imported trades.',
      500
    );
  }
}

export type { ParsedTradeCandidate, TradingSession };
