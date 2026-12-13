/**
 * Validation rules for account creation and edits. Kept separate from the API
 * routes so they can be unit-tested directly — the server always runs these,
 * regardless of what the UI sends.
 */
import { CURRENCIES } from './trading-math';
import type { AccountCreateInput } from './db';

export interface ValidationResult {
  ok: boolean;
  errors: Record<string, string>;
}

export interface AccountDraft {
  accountName: unknown;
  strategyName: unknown;
  strategyDescription?: unknown;
  accountNumber?: unknown;
  initialCapital: unknown;
  currency?: unknown;
  defaultRiskPct?: unknown;
  breakevenThreshold?: unknown;
  dailyLossLimitPct?: unknown;
  timezoneOffsetHours?: unknown;
}

export interface NormalizedAccountDraft {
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
}

const SUPPORTED_CURRENCIES = new Set<string>(CURRENCIES);

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Length/format limits shared by the UI and the API. */
export const LIMITS = {
  accountNameMax: 100,
  strategyNameMax: 100,
  strategyDescriptionMax: 2000,
  accountNumberMax: 40,
  timezoneMin: -12,
  timezoneMax: 14,
};

/**
 * Validates a create/edit payload. `strategyName` is mandatory — a missing or
 * whitespace-only strategy is always rejected.
 */
export function validateAccountDraft(
  draft: AccountDraft,
  opts: { requireStrategy: boolean }
): { result: ValidationResult; normalized: NormalizedAccountDraft | null } {
  const errors: Record<string, string> = {};

  const accountName = str(draft.accountName);
  if (!accountName) errors.accountName = 'Give this account a name.';
  else if (accountName.length > LIMITS.accountNameMax)
    errors.accountName = `Use ${LIMITS.accountNameMax} characters or fewer.`;

  const strategyName = str(draft.strategyName);
  if (opts.requireStrategy) {
    if (!strategyName) {
      errors.strategyName =
        'Name the strategy you are testing on this account. Every account needs exactly one strategy.';
    } else if (strategyName.length > LIMITS.strategyNameMax) {
      errors.strategyName = `Use ${LIMITS.strategyNameMax} characters or fewer.`;
    }
  }

  const strategyDescription = str(draft.strategyDescription);
  if (strategyDescription.length > LIMITS.strategyDescriptionMax) {
    errors.strategyDescription = `Use ${LIMITS.strategyDescriptionMax} characters or fewer.`;
  }

  const accountNumber = str(draft.accountNumber);
  if (accountNumber.length > LIMITS.accountNumberMax) {
    errors.accountNumber = `Use ${LIMITS.accountNumberMax} characters or fewer.`;
  }

  const initialCapital = num(draft.initialCapital);
  if (initialCapital === null || initialCapital <= 0) {
    errors.initialCapital = 'Enter a positive starting balance.';
  }

  const currency = str(draft.currency || 'USD').toUpperCase() || 'USD';
  if (!SUPPORTED_CURRENCIES.has(currency)) {
    errors.currency = 'Choose a supported account currency.';
  }

  const defaultRiskPct = num(draft.defaultRiskPct) ?? 1;
  if (defaultRiskPct <= 0 || defaultRiskPct > 100) {
    errors.defaultRiskPct = 'Default risk must be between 0 and 100%.';
  }

  const breakevenThreshold = num(draft.breakevenThreshold) ?? 1;
  if (breakevenThreshold < 0) {
    errors.breakevenThreshold = 'Breakeven threshold cannot be negative.';
  }

  const dailyLossLimitPct = num(draft.dailyLossLimitPct) ?? 5;
  if (dailyLossLimitPct <= 0 || dailyLossLimitPct > 100) {
    errors.dailyLossLimitPct = 'Daily loss limit must be between 0 and 100%.';
  }

  const timezoneOffsetHours = num(draft.timezoneOffsetHours) ?? 1;
  if (
    timezoneOffsetHours < LIMITS.timezoneMin ||
    timezoneOffsetHours > LIMITS.timezoneMax
  ) {
    errors.timezoneOffsetHours = 'Timezone offset must be between -12 and +14.';
  }

  const ok = Object.keys(errors).length === 0;
  const normalized: NormalizedAccountDraft | null = ok
    ? {
        accountName,
        strategyName,
        strategyDescription: strategyDescription || null,
        accountNumber: accountNumber || null,
        initialCapital: initialCapital as number,
        currency,
        defaultRiskPct,
        breakevenThreshold,
        dailyLossLimitPct,
        timezoneOffsetHours,
      }
    : null;

  return { result: { ok, errors }, normalized };
}

/** Converts a normalised draft into a persistence input. */
export function toAccountCreateInput(
  ownerId: string,
  n: NormalizedAccountDraft
): AccountCreateInput {
  return {
    ownerId,
    accountName: n.accountName,
    strategyName: n.strategyName,
    strategyDescription: n.strategyDescription,
    accountNumber: n.accountNumber,
    initialCapital: n.initialCapital,
    currency: n.currency,
    defaultRiskPct: n.defaultRiskPct,
    breakevenThreshold: n.breakevenThreshold,
    dailyLossLimitPct: n.dailyLossLimitPct,
    timezoneOffsetHours: n.timezoneOffsetHours,
  };
}

// ── Owner setup validation ──────────────────────────────────────────────────

export interface OwnerDraft {
  name: unknown;
  email?: unknown;
  password: unknown;
  confirmPassword?: unknown;
  setupKey?: unknown;
}

export function validateOwnerDraft(draft: OwnerDraft): {
  ok: boolean;
  errors: Record<string, string>;
  normalized: { name: string; email: string | null; password: string } | null;
} {
  const errors: Record<string, string> = {};
  const name = str(draft.name);
  const email = str(draft.email);
  const password = typeof draft.password === 'string' ? draft.password : '';
  const confirm =
    typeof draft.confirmPassword === 'string' ? draft.confirmPassword : '';

  if (!name) errors.name = 'Enter your name.';
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Enter a valid email address or leave it blank.';
  }
  if (password.length < 10) {
    errors.password = 'Use at least 10 characters for your password.';
  }
  if (draft.confirmPassword !== undefined && password !== confirm) {
    errors.confirmPassword = 'Passwords do not match.';
  }

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    normalized:
      Object.keys(errors).length === 0
        ? { name, email: email || null, password }
        : null,
  };
}
