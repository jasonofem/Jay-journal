'use client';

import React, { useState } from 'react';
import { X, Target } from 'lucide-react';
import { Alert, Button, Field } from './ui/primitives';
import { CURRENCIES } from '@/lib/trading-math';

export interface AccountFormValues {
  accountName: string;
  strategyName: string;
  strategyDescription: string;
  accountNumber: string;
  initialCapital: string;
  currency: string;
  defaultRiskPct: string;
  breakevenThreshold: string;
  dailyLossLimitPct: string;
  timezoneOffsetHours: string;
}

export const EMPTY_ACCOUNT_FORM: AccountFormValues = {
  accountName: '',
  strategyName: '',
  strategyDescription: '',
  accountNumber: '',
  initialCapital: '10000',
  currency: 'USD',
  defaultRiskPct: '1',
  breakevenThreshold: '1',
  dailyLossLimitPct: '5',
  timezoneOffsetHours: '1',
};

export function AccountFormFields({
  values,
  onChange,
  errors,
  compact,
  idPrefix = 'acct',
}: {
  values: AccountFormValues;
  onChange: (field: keyof AccountFormValues, value: string) => void;
  errors: Record<string, string>;
  compact?: boolean;
  idPrefix?: string;
}) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field
          label="Account name"
          htmlFor={`${idPrefix}-name`}
          required
          error={errors.accountName}
          hint="A label you will recognise, e.g. “Demo — London Test”."
        >
          <input
            id={`${idPrefix}-name`}
            className="jj-input"
            value={values.accountName}
            maxLength={100}
            autoComplete="off"
            placeholder="Demo — London Test"
            onChange={(e) => onChange('accountName', e.target.value)}
          />
        </Field>

        <Field
          label="Strategy name"
          htmlFor={`${idPrefix}-strategy`}
          required
          error={errors.strategyName}
          hint="The one strategy you are testing on this account. Type your own."
        >
          <input
            id={`${idPrefix}-strategy`}
            className="jj-input"
            value={values.strategyName}
            maxLength={100}
            autoComplete="off"
            placeholder="London Breakout"
            onChange={(e) => onChange('strategyName', e.target.value)}
          />
        </Field>
      </div>

      {!compact ? (
        <Field
          label="Strategy rules / description"
          htmlFor={`${idPrefix}-strategy-desc`}
          error={errors.strategyDescription}
          hint="Optional. Entry rules, sessions, risk plan — anything that defines this test."
        >
          <textarea
            id={`${idPrefix}-strategy-desc`}
            className="jj-input min-h-[70px] resize-y"
            value={values.strategyDescription}
            maxLength={2000}
            placeholder="e.g. Trade the first H1 break of the London range, 1% risk, stop at the session low."
            onChange={(e) => onChange('strategyDescription', e.target.value)}
          />
        </Field>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="Starting balance" htmlFor={`${idPrefix}-capital`} required error={errors.initialCapital}>
          <input
            id={`${idPrefix}-capital`}
            className="jj-input font-num"
            type="number"
            min="0.01"
            step="any"
            value={values.initialCapital}
            onChange={(e) => onChange('initialCapital', e.target.value)}
          />
        </Field>
        <Field label="Currency" htmlFor={`${idPrefix}-currency`} error={errors.currency}>
          <select
            id={`${idPrefix}-currency`}
            className="jj-input"
            value={values.currency}
            onChange={(e) => onChange('currency', e.target.value)}
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Broker account #"
          htmlFor={`${idPrefix}-number`}
          error={errors.accountNumber}
          hint="Optional. Stored only — it does not connect anything."
        >
          <input
            id={`${idPrefix}-number`}
            className="jj-input font-num"
            value={values.accountNumber}
            maxLength={40}
            placeholder="e.g. 51234567"
            onChange={(e) => onChange('accountNumber', e.target.value)}
          />
        </Field>
      </div>

      {!compact ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Default risk %" htmlFor={`${idPrefix}-risk`} error={errors.defaultRiskPct}>
            <input
              id={`${idPrefix}-risk`}
              className="jj-input font-num"
              type="number"
              min="0.01"
              max="100"
              step="any"
              value={values.defaultRiskPct}
              onChange={(e) => onChange('defaultRiskPct', e.target.value)}
            />
          </Field>
          <Field
            label="Breakeven ±"
            htmlFor={`${idPrefix}-be`}
            error={errors.breakevenThreshold}
            hint="P&L this close to zero counts as BE."
          >
            <input
              id={`${idPrefix}-be`}
              className="jj-input font-num"
              type="number"
              min="0"
              step="0.5"
              value={values.breakevenThreshold}
              onChange={(e) => onChange('breakevenThreshold', e.target.value)}
            />
          </Field>
          <Field label="Daily loss limit %" htmlFor={`${idPrefix}-dll`} error={errors.dailyLossLimitPct}>
            <input
              id={`${idPrefix}-dll`}
              className="jj-input font-num"
              type="number"
              min="0.1"
              max="100"
              step="0.1"
              value={values.dailyLossLimitPct}
              onChange={(e) => onChange('dailyLossLimitPct', e.target.value)}
            />
          </Field>
          <Field
            label="Timezone (UTC±)"
            htmlFor={`${idPrefix}-tz`}
            error={errors.timezoneOffsetHours}
            hint="Broker server offset for session tagging."
          >
            <input
              id={`${idPrefix}-tz`}
              className="jj-input font-num"
              type="number"
              min="-12"
              max="14"
              step="1"
              value={values.timezoneOffsetHours}
              onChange={(e) => onChange('timezoneOffsetHours', e.target.value)}
            />
          </Field>
        </div>
      ) : null}
    </div>
  );
}

export function CreateAccountDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (accountId: string) => void | Promise<void>;
}) {
  const [values, setValues] = useState<AccountFormValues>(EMPTY_ACCOUNT_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setServerError('');
    setErrors({});
    if (!values.accountName.trim()) {
      setErrors({ accountName: 'Give this account a name.' });
      return;
    }
    if (!values.strategyName.trim()) {
      setErrors({ strategyName: 'Name the strategy you are testing on this account.' });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountName: values.accountName,
          strategyName: values.strategyName,
          strategyDescription: values.strategyDescription,
          accountNumber: values.accountNumber,
          initialCapital: Number(values.initialCapital),
          currency: values.currency,
          defaultRiskPct: Number(values.defaultRiskPct),
          breakevenThreshold: Number(values.breakevenThreshold),
          dailyLossLimitPct: Number(values.dailyLossLimitPct),
          timezoneOffsetHours: Number(values.timezoneOffsetHours),
        }),
      });
      const data = (await res.json()) as {
        account?: { id: string };
        error?: string;
        fieldErrors?: Record<string, string>;
      };
      if (!res.ok) {
        setServerError(data.error || 'Could not create the account.');
        if (data.fieldErrors) setErrors(data.fieldErrors);
        return;
      }
      await onCreated(data.account!.id);
    } catch {
      setServerError('Network error while creating the account.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-3 backdrop-blur-sm sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-account-title"
    >
      <div className="my-6 w-full max-w-2xl rounded-2xl border border-[var(--jj-border-strong)] bg-[var(--jj-surface)] shadow-[var(--jj-shadow)]">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--jj-border)] px-5 py-4">
          <div>
            <h2 id="create-account-title" className="flex items-center gap-2 text-base font-semibold">
              <Target className="h-4 w-4 text-[var(--jj-accent)]" aria-hidden="true" />
              New trading account
            </h2>
            <p className="mt-1 max-w-lg text-xs leading-relaxed text-[var(--jj-text-muted)]">
              Each account keeps its own trades, balance, analytics and MT5 sync token — and one
              strategy. For a genuinely different strategy, create a new account instead of
              repurposing this one.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-[var(--jj-text-muted)] hover:bg-white/[0.06] hover:text-[var(--jj-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form noValidate onSubmit={submit} className="space-y-4 px-5 py-4">
          {serverError ? <Alert tone="error">{serverError}</Alert> : null}
          <AccountFormFields
            values={values}
            errors={errors}
            idPrefix="new-acct"
            onChange={(field, value) => setValues((v) => ({ ...v, [field]: value }))}
          />
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--jj-border)] pt-3">
            <Button variant="ghost" onClick={onClose} type="button">
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={saving}>
              {saving ? 'Creating…' : 'Create account'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
