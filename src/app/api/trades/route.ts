import { NextRequest, NextResponse } from 'next/server';
import { guardOwner } from '@/lib/api-guard';
import { listAccountSummaries, listAccounts } from '@/lib/db';
import { asFiniteNumber, asOptionalString, jsonError, readJsonBody } from '@/lib/http';
import { listAccountBatches, resolveOwnedAccount, addManualTrade, toAccountRef } from '@/lib/services/journal';
import { accountTradeSnapshot } from '@/lib/services/journal';
import type { AccountContext, AccountJournalResponse, TradeInput } from '@/lib/types';

export const dynamic = 'force-dynamic';

function toContext(account: {
  id: string;
  accountName: string;
  strategyName: string;
  strategyDescription: string | null;
  accountNumber: string | null;
  initialCapital: number;
  currency: string;
  defaultRiskPct: number;
  breakevenThreshold: number;
  dailyLossLimitPct: number;
  timezoneOffsetHours: number;
  createdAt: string;
}): AccountContext {
  return {
    id: account.id,
    accountId: account.id,
    accountName: account.accountName,
    strategyName: account.strategyName,
    strategyDescription: account.strategyDescription,
    accountNumber: account.accountNumber,
    initialCapital: account.initialCapital,
    currency: account.currency,
    defaultRiskPct: account.defaultRiskPct,
    breakevenThreshold: account.breakevenThreshold,
    dailyLossLimitPct: account.dailyLossLimitPct,
    timezoneOffsetHours: account.timezoneOffsetHours,
    createdAt: account.createdAt,
  };
}

/**
 * Returns the journal for exactly one account. The accountId must be supplied:
 * there is deliberately no implicit "current account" on the server.
 */
export async function GET(req: NextRequest) {
  const guard = await guardOwner(req);
  if (!guard.ok) return guard.response;

  const accountId = req.nextUrl.searchParams.get('accountId');
  const accounts = await listAccounts(guard.owner.id);
  if (accounts.length === 0) {
    return NextResponse.json({
      owner: guard.owner,
      account: null,
      accounts: [],
      trades: [],
      batches: [],
    });
  }

  const account = await resolveOwnedAccount(guard.owner.id, accountId);
  if (!account) {
    return jsonError('Account not found for this Jay Journal owner.', 404);
  }

  const [trades, batches, summaries] = await Promise.all([
    accountTradeSnapshot(account.id),
    listAccountBatches(account.id),
    listAccountSummaries(guard.owner.id),
  ]);

  const payload: AccountJournalResponse = {
    owner: guard.owner,
    account: toContext(account),
    accounts: summaries,
    trades,
    batches,
  };
  return NextResponse.json(payload);
}

/** Adds a manual trade to an explicitly specified account. */
export async function POST(req: NextRequest) {
  const guard = await guardOwner(req);
  if (!guard.ok) return guard.response;

  const body = await readJsonBody<TradeInput & { accountId?: string }>(req);
  if (!body) return jsonError('Invalid request body.', 400);

  const account = await resolveOwnedAccount(guard.owner.id, body.accountId);
  if (!account) return jsonError('Account not found for this Jay Journal owner.', 404);

  const pair = asOptionalString(body.pair, 24);
  const entryDate = asOptionalString(body.entryDate, 10);
  const entryPrice = asFiniteNumber(body.entryPrice);
  const lots = asFiniteNumber(body.lots);

  if (!pair || !entryDate || entryPrice === null || lots === null || lots <= 0) {
    return jsonError('Pair, entry date, lot size and entry price are required.', 400);
  }
  if (body.position !== 'Buy' && body.position !== 'Sell') {
    return jsonError('Choose Buy or Sell.', 400);
  }

  const trade = await addManualTrade(toAccountRef(account), {
    ...body,
    pair,
    entryDate,
    entryPrice,
    lots,
    position: body.position === 'Sell' ? 'Sell' : 'Buy',
  });
  return NextResponse.json({ trade }, { status: 201 });
}
