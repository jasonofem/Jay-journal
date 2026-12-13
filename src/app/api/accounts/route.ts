import { NextRequest, NextResponse } from 'next/server';
import { guardOwner } from '@/lib/api-guard';
import {
  createAccountRecord,
  listAccountSummaries,
  rotateAccountToken,
  deleteAccountRecord,
  getAccount,
  updateAccountRecord,
} from '@/lib/db';
import { jsonError, readJsonBody } from '@/lib/http';
import {
  toAccountCreateInput,
  validateAccountDraft,
} from '@/lib/validation';

export const dynamic = 'force-dynamic';

/** Lists every account (no tokens) plus trade counts. */
export async function GET(req: NextRequest) {
  const guard = await guardOwner(req);
  if (!guard.ok) return guard.response;
  const accounts = await listAccountSummaries(guard.owner.id);
  return NextResponse.json({ accounts });
}

/**
 * Creates a new named trading account. A strategy is mandatory — the server
 * rejects a missing or blank one even if the UI is bypassed.
 */
export async function POST(req: NextRequest) {
  const guard = await guardOwner(req);
  if (!guard.ok) return guard.response;

  const body = await readJsonBody<Record<string, unknown>>(req);
  if (!body) return jsonError('Invalid request body.', 400);

  const { result, normalized } = validateAccountDraft(
    {
      accountName: body.accountName,
      strategyName: body.strategyName,
      strategyDescription: body.strategyDescription,
      accountNumber: body.accountNumber,
      initialCapital: body.initialCapital,
      currency: body.currency,
      defaultRiskPct: body.defaultRiskPct,
      breakevenThreshold: body.breakevenThreshold,
      dailyLossLimitPct: body.dailyLossLimitPct,
      timezoneOffsetHours: body.timezoneOffsetHours,
    },
    { requireStrategy: true }
  );

  if (!result.ok || !normalized) {
    return NextResponse.json(
      { error: 'Please correct the highlighted fields.', fieldErrors: result.errors },
      { status: 400 }
    );
  }

  const account = await createAccountRecord(
    toAccountCreateInput(guard.owner.id, normalized)
  );
  const { apiToken: _token, ...safe } = account;
  // The token is returned once, only to the authenticated owner.
  return NextResponse.json(
    { account: safe, token: account.apiToken },
    { status: 201 }
  );
}

/** Edits an account, rotates its sync token, or deletes it. */
export async function PATCH(req: NextRequest) {
  const guard = await guardOwner(req);
  if (!guard.ok) return guard.response;

  const body = await readJsonBody<Record<string, unknown>>(req);
  if (!body) return jsonError('Invalid request body.', 400);
  const accountId = typeof body.accountId === 'string' ? body.accountId : '';
  const account = await getAccount(guard.owner.id, accountId);
  if (!account) return jsonError('Account not found.', 404);

  if (body.regenerateToken === true) {
    const rotated = await rotateAccountToken(guard.owner.id, accountId);
    return NextResponse.json({ account: stripToken(rotated), token: rotated?.apiToken });
  }

  if (body.action === 'revealToken') {
    return NextResponse.json({ token: account.apiToken });
  }

  const { result, normalized } = validateAccountDraft(
    {
      accountName: body.accountName ?? account.accountName,
      strategyName: body.strategyName ?? account.strategyName,
      strategyDescription:
        body.strategyDescription !== undefined
          ? body.strategyDescription
          : account.strategyDescription,
      accountNumber:
        body.accountNumber !== undefined ? body.accountNumber : account.accountNumber,
      initialCapital:
        body.initialCapital !== undefined
          ? body.initialCapital
          : account.initialCapital,
      currency: body.currency ?? account.currency,
      defaultRiskPct:
        body.defaultRiskPct !== undefined
          ? body.defaultRiskPct
          : account.defaultRiskPct,
      breakevenThreshold:
        body.breakevenThreshold !== undefined
          ? body.breakevenThreshold
          : account.breakevenThreshold,
      dailyLossLimitPct:
        body.dailyLossLimitPct !== undefined
          ? body.dailyLossLimitPct
          : account.dailyLossLimitPct,
      timezoneOffsetHours:
        body.timezoneOffsetHours !== undefined
          ? body.timezoneOffsetHours
          : account.timezoneOffsetHours,
    },
    { requireStrategy: true }
  );

  if (!result.ok || !normalized) {
    return NextResponse.json(
      { error: 'Please correct the highlighted fields.', fieldErrors: result.errors },
      { status: 400 }
    );
  }

  // Renaming the strategy is allowed, but must be an explicit, acknowledged
  // action when it differs from the stored one — see /api/accounts/strategy.
  if (
    normalized.strategyName.toLowerCase() !== account.strategyName.toLowerCase() &&
    body.confirmStrategyRename !== true
  ) {
    return NextResponse.json(
      {
        error:
          'Changing the strategy name on an existing account re-labels all of its history. Send confirmStrategyRename to proceed, or create a new account for a genuinely different strategy.',
        requiresConfirmation: true,
      },
      { status: 409 }
    );
  }

  const updated = await updateAccountRecord(guard.owner.id, accountId, {
    accountName: normalized.accountName,
    strategyName: normalized.strategyName,
    strategyDescription: normalized.strategyDescription,
    accountNumber: normalized.accountNumber,
    initialCapital: normalized.initialCapital,
    currency: normalized.currency,
    defaultRiskPct: normalized.defaultRiskPct,
    breakevenThreshold: normalized.breakevenThreshold,
    dailyLossLimitPct: normalized.dailyLossLimitPct,
    timezoneOffsetHours: normalized.timezoneOffsetHours,
  });
  return NextResponse.json({ account: stripToken(updated) });
}

/**
 * Deletes an account and its trades/import history. Requires the exact account
 * name to be echoed back as a destructive-operation confirmation.
 */
export async function DELETE(req: NextRequest) {
  const guard = await guardOwner(req);
  if (!guard.ok) return guard.response;

  const body = await readJsonBody<{ accountId?: string; confirmName?: string }>(req);
  const accountId = typeof body?.accountId === 'string' ? body.accountId : '';
  const account = await getAccount(guard.owner.id, accountId);
  if (!account) return jsonError('Account not found.', 404);

  const accounts = await listAccountSummaries(guard.owner.id);
  if (accounts.length <= 1) {
    return jsonError(
      'This is your only account. Create another account before deleting this one.',
      400
    );
  }

  if ((body?.confirmName || '').trim() !== account.accountName) {
    return jsonError(
      `Type the exact account name "${account.accountName}" to confirm deletion.`,
      400
    );
  }

  await deleteAccountRecord(guard.owner.id, accountId);
  return NextResponse.json({ ok: true });
}

function stripToken<T extends { apiToken: string } | null>(account: T) {
  if (!account) return null;
  const { apiToken: _token, ...rest } = account;
  return rest;
}
