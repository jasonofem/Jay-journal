import { NextRequest, NextResponse } from 'next/server';
import {
  hashPassword,
  setSessionCookie,
  setupKeyRequired,
  verifySetupKey,
} from '@/lib/auth';
import {
  countOwners,
  createOwnerWithFirstAccount,
  getDbMode,
  getDbModeMessage,
} from '@/lib/db';
import { jsonError, readJsonBody, requireSameOrigin } from '@/lib/http';
import {
  toAccountCreateInput,
  validateAccountDraft,
  validateOwnerDraft,
} from '@/lib/validation';

export const dynamic = 'force-dynamic';

/**
 * First-time owner setup.
 * Creates the single owner AND their first named account (with its required
 * strategy) in one guarded operation. Available only while no owner exists, and
 * gated by SETUP_KEY in production so a public URL cannot be claimed by anyone.
 */
export async function POST(req: NextRequest) {
  const originProblem = requireSameOrigin(req);
  if (originProblem) return originProblem;

  if (getDbMode() === 'unconfigured') {
    return jsonError(getDbModeMessage() || 'Database not configured.', 503);
  }

  if ((await countOwners()) > 0) {
    return jsonError('Jay Journal is already set up. Sign in instead.', 409);
  }

  const body = await readJsonBody<{
    name?: string;
    email?: string;
    password?: string;
    confirmPassword?: string;
    setupKey?: string;
    account?: Record<string, unknown>;
  }>(req);
  if (!body) return jsonError('Invalid request body.', 400);

  if (setupKeyRequired() && !verifySetupKey(body.setupKey)) {
    return jsonError(
      'A valid setup key is required. Copy SETUP_KEY from the deployment environment.',
      403
    );
  }

  const ownerDraft = validateOwnerDraft({
    name: body.name,
    email: body.email,
    password: body.password,
    confirmPassword: body.confirmPassword,
  });
  const accountDraft = validateAccountDraft(
    {
      accountName: body.account?.accountName,
      strategyName: body.account?.strategyName,
      strategyDescription: body.account?.strategyDescription,
      accountNumber: body.account?.accountNumber,
      initialCapital: body.account?.initialCapital,
      currency: body.account?.currency,
      defaultRiskPct: body.account?.defaultRiskPct,
      breakevenThreshold: body.account?.breakevenThreshold,
      dailyLossLimitPct: body.account?.dailyLossLimitPct,
      timezoneOffsetHours: body.account?.timezoneOffsetHours,
    },
    { requireStrategy: true }
  );

  if (!ownerDraft.ok || !accountDraft.result.ok || !accountDraft.normalized) {
    return NextResponse.json(
      {
        error: 'Please correct the highlighted fields.',
        fieldErrors: {
          ...prefix(ownerDraft.errors, ''),
          ...prefix(accountDraft.result.errors, 'account.'),
        },
      },
      { status: 400 }
    );
  }

  const { salt, hash } = hashPassword(ownerDraft.normalized!.password);
  const accountInput = toAccountCreateInput('pending', accountDraft.normalized);
  const { owner, account } = await createOwnerWithFirstAccount({
    owner: {
      name: ownerDraft.normalized!.name,
      email: ownerDraft.normalized!.email,
      passSalt: salt,
      passHash: hash,
    },
    account: {
      accountName: accountInput.accountName,
      strategyName: accountInput.strategyName,
      strategyDescription: accountInput.strategyDescription,
      accountNumber: accountInput.accountNumber,
      initialCapital: accountInput.initialCapital,
      currency: accountInput.currency,
      defaultRiskPct: accountInput.defaultRiskPct,
      breakevenThreshold: accountInput.breakevenThreshold,
      dailyLossLimitPct: accountInput.dailyLossLimitPct,
      timezoneOffsetHours: accountInput.timezoneOffsetHours,
    },
  });

  await setSessionCookie(owner.id);

  const { apiToken: _token, ...safeAccount } = account;
  return NextResponse.json({ user: owner, account: safeAccount }, { status: 201 });
}

/** Validates the setup key alone so the form can confirm it before filling in. */
export async function GET(req: NextRequest) {
  const key = req.nextUrl.searchParams.get('key') || '';
  const required = setupKeyRequired();
  return NextResponse.json({
    required,
    valid: !required || verifySetupKey(key),
  });
}

function prefix(
  errors: Record<string, string>,
  pre: string
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(errors)) out[`${pre}${k}`] = v;
  return out;
}
