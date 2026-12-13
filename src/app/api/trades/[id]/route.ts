import { NextRequest, NextResponse } from 'next/server';
import { guardOwner } from '@/lib/api-guard';
import { jsonError, readJsonBody } from '@/lib/http';
import {
  findTradeInAccount,
  patchTrade,
  removeTrade,
  resolveOwnedAccount,
  toAccountRef,
} from '@/lib/services/journal';
import type { TradeInput } from '@/lib/types';

export const dynamic = 'force-dynamic';

/**
 * Every handler first resolves the account from the request body/query and then
 * looks the trade up *inside that account*. A trade id from another account can
 * never be read, edited or deleted here.
 */
async function resolveTarget(req: NextRequest, tradeId: string) {
  const guard = await guardOwner(req);
  if (!guard.ok) return { error: guard.response as NextResponse };

  const accountId =
    req.nextUrl.searchParams.get('accountId') || (await peekAccountId(req));
  const account = await resolveOwnedAccount(guard.owner.id, accountId);
  if (!account) {
    return { error: jsonError('Account not found for this Jay Journal owner.', 404) };
  }
  const trade = await findTradeInAccount(account.id, tradeId);
  if (!trade) {
    return { error: jsonError('Trade not found in this account.', 404) };
  }
  return { account, trade };
}

/** Reads the account ID without consuming the body stream for PATCH. */
async function peekAccountId(req: NextRequest): Promise<string | null> {
  try {
    const clone = req.clone();
    const body = (await clone.json()) as { accountId?: string };
    return typeof body?.accountId === 'string' ? body.accountId : null;
  } catch {
    return null;
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const target = await resolveTarget(req, id);
  if ('error' in target) return target.error;
  return NextResponse.json({ trade: target.trade });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const body = await readJsonBody<Partial<TradeInput> & { accountId?: string }>(req);
  if (!body) return jsonError('Invalid request body.', 400);

  const guard = await guardOwner(req);
  if (!guard.ok) return guard.response;
  const account = await resolveOwnedAccount(guard.owner.id, body.accountId);
  if (!account) return jsonError('Account not found for this Jay Journal owner.', 404);
  const existing = await findTradeInAccount(account.id, id);
  if (!existing) return jsonError('Trade not found in this account.', 404);

  const { accountId: _accountId, ...patch } = body;
  const updated = await patchTrade(toAccountRef(account), id, patch);
  return NextResponse.json({ trade: updated });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const accountId =
    req.nextUrl.searchParams.get('accountId') ||
    (await peekAccountId(req));

  const guard = await guardOwner(req);
  if (!guard.ok) return guard.response;
  const account = await resolveOwnedAccount(guard.owner.id, accountId);
  if (!account) return jsonError('Account not found for this Jay Journal owner.', 404);

  const deleted = await removeTrade(toAccountRef(account), id);
  if (!deleted) return jsonError('Trade not found in this account.', 404);
  return NextResponse.json({ ok: true });
}
