'use client';

import React, { useState } from 'react';
import { AlertTriangle, ArrowRight, Eye, EyeOff, KeyRound, Lock, ShieldCheck, Target } from 'lucide-react';
import { Alert, Button, Field } from './ui/primitives';
import { AccountFormFields, EMPTY_ACCOUNT_FORM, type AccountFormValues } from './CreateAccountDialog';

export interface BootstrapStatus {
  dbMode: 'postgres' | 'local_sqlite' | 'unconfigured';
  hasOwner: boolean;
  setupKeyRequired: boolean;
  error?: string;
}

export default function AuthGateway({ status }: { status: BootstrapStatus }) {
  return (
    <div className="jj-field flex min-h-screen flex-col px-4 py-8 sm:px-6">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3 text-xs text-[var(--jj-text-muted)]">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--jj-accent-border)] bg-[var(--jj-accent-soft)]">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="var(--jj-accent)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 19V5" />
              <path d="M4 15l5-5 4 3 6-7" />
              <path d="M19 6h-4" />
              <path d="M19 6v4" />
            </svg>
          </span>
          <span className="font-display text-sm font-semibold tracking-wide text-[var(--jj-text)]">
            Jay Journal
          </span>
        </div>
        <div className="flex items-center gap-2 font-num">
          <span
            className={`inline-block h-2 w-2 rounded-full ${
              status.dbMode === 'unconfigured' ? 'bg-[var(--jj-warning)]' : 'bg-[var(--jj-accent)]'
            }`}
          />
          <span>
            {status.dbMode === 'postgres'
              ? 'Cloud database connected'
              : status.dbMode === 'local_sqlite'
                ? 'Local database (development)'
                : 'Database not configured'}
          </span>
        </div>
      </header>

      <main className="mx-auto my-8 w-full max-w-[460px] flex-1">
        <div className="mb-6 text-center">
          <h1 className="font-display text-3xl font-semibold text-[var(--jj-text)]">
            {status.hasOwner ? 'Welcome back' : 'Set up your journal'}
          </h1>
          <p className="mt-2 text-sm text-[var(--jj-text-muted)]">
            {status.hasOwner
              ? 'Sign in to your private trading journal.'
              : 'One owner, one journal. Your first account and its strategy are created together.'}
          </p>
        </div>

        {status.error ? (
          <div className="mb-4">
            <Alert tone="error" title="Storage problem">
              {status.error}
            </Alert>
          </div>
        ) : null}

        {status.hasOwner ? <LoginForm /> : <SetupForm status={status} />}
      </main>

      <footer className="mx-auto w-full max-w-5xl text-center text-[11px] leading-relaxed text-[var(--jj-text-muted)]">
        Jay Journal is a single-owner journal. Accounts, trades and sync tokens are scoped per
        trading account. P&amp;L marked “estimated” is derived from prices, not reported by a broker.
      </footer>
    </div>
  );
}

function PasswordInput({
  id,
  label,
  value,
  onChange,
  autoComplete,
  error,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
  error?: string;
  hint?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <Field label={label} htmlFor={id} error={error} hint={hint} required>
      <div className="relative">
        <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--jj-text-muted)]" aria-hidden="true" />
        <input
          id={id}
          className="jj-input pl-9 pr-10"
          type={show ? 'text' : 'password'}
          value={value}
          autoComplete={autoComplete}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? 'Hide password' : 'Show password'}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-[var(--jj-text-muted)] hover:text-[var(--jj-text)]"
        >
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    </Field>
  );
}

function LoginForm() {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!password) {
      setError('Enter your password.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Could not sign in.');
        return;
      }
      window.location.reload();
    } catch {
      setError('Network error while signing in.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      noValidate
      onSubmit={submit}
      className="rounded-2xl border border-[var(--jj-border-strong)] bg-[var(--jj-surface)] p-5 shadow-[var(--jj-shadow)] sm:p-6"
    >
      <div className="space-y-4">
        {error ? <Alert tone="error">{error}</Alert> : null}
        <PasswordInput
          id="login-password"
          label="Password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          hint="Sign-in is rate-limited. Six incorrect attempts pause access for 15 minutes."
        />
        <Button type="submit" variant="primary" className="w-full py-2.5 text-sm" disabled={busy}>
          <KeyRound className="h-4 w-4" />
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </div>
    </form>
  );
}

function SetupForm({ status }: { status: BootstrapStatus }) {
  const [owner, setOwner] = useState({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
    setupKey: '',
  });
  const [account, setAccount] = useState<AccountFormValues>(EMPTY_ACCOUNT_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setServerError('');
    const next: Record<string, string> = {};
    if (!owner.name.trim()) next.name = 'Enter your name.';
    // Keys are flat here: `AccountFormFields` reads `errors[strategyName]`, so a
    // prefixed key would silently render nothing.
    if (!account.accountName.trim()) next.accountName = 'Give this account a name.';
    if (!account.strategyName.trim()) {
      next.strategyName = 'Name the strategy you are testing on this account.';
    }
    if (owner.password.length < 10) next.password = 'Use at least 10 characters.';
    if (owner.password !== owner.confirmPassword) next.confirmPassword = 'Passwords do not match.';
    if (status.setupKeyRequired && !owner.setupKey.trim()) {
      next.setupKey = 'Enter the SETUP_KEY configured for this deployment.';
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setBusy(true);
    try {
      const res = await fetch('/api/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: owner.name,
          email: owner.email,
          password: owner.password,
          confirmPassword: owner.confirmPassword,
          setupKey: owner.setupKey,
          account: {
            accountName: account.accountName,
            strategyName: account.strategyName,
            strategyDescription: account.strategyDescription,
            accountNumber: account.accountNumber,
            initialCapital: Number(account.initialCapital),
            currency: account.currency,
            defaultRiskPct: Number(account.defaultRiskPct),
            breakevenThreshold: Number(account.breakevenThreshold),
            dailyLossLimitPct: Number(account.dailyLossLimitPct),
            timezoneOffsetHours: Number(account.timezoneOffsetHours),
          },
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        fieldErrors?: Record<string, string>;
      };
      if (!res.ok) {
        setServerError(data.error || 'Setup failed.');
        if (data.fieldErrors) {
          // The route scopes account-field errors as `account.<field>` so the
          // owner form and the account form can be validated together. Map them
          // onto the ids this form actually renders.
          const mapped: Record<string, string> = {};
          for (const [key, value] of Object.entries(data.fieldErrors)) {
            mapped[key.startsWith('account.') ? key.slice('account.'.length) : key] = value;
          }
          setErrors(mapped);
        }
        return;
      }
      window.location.reload();
    } catch {
      setServerError('Network error during setup.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      noValidate
      onSubmit={submit}
      className="space-y-5 rounded-2xl border border-[var(--jj-border-strong)] bg-[var(--jj-surface)] p-5 shadow-[var(--jj-shadow)] sm:p-6"
    >
      {status.dbMode === 'unconfigured' ? (
        <Alert tone="warning" title="Connect a database first">
          Add a persistent PostgreSQL <code className="font-num">DATABASE_URL</code> to this
          deployment before creating the owner account.
        </Alert>
      ) : null}
      {serverError ? <Alert tone="error">{serverError}</Alert> : null}

      <section aria-labelledby="owner-heading" className="space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[var(--jj-accent)]" aria-hidden="true" />
          <h2 id="owner-heading" className="text-sm font-semibold">
            Owner access
          </h2>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Your name" htmlFor="setup-name" required error={errors.name}>
            <input
              id="setup-name"
              className="jj-input"
              value={owner.name}
              autoComplete="name"
              onChange={(e) => setOwner({ ...owner, name: e.target.value })}
            />
          </Field>
          <Field label="Email (optional)" htmlFor="setup-email" error={errors.email}>
            <input
              id="setup-email"
              className="jj-input"
              type="email"
              value={owner.email}
              autoComplete="email"
              onChange={(e) => setOwner({ ...owner, email: e.target.value })}
            />
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <PasswordInput
            id="setup-password"
            label="Password"
            value={owner.password}
            onChange={(v) => setOwner({ ...owner, password: v })}
            autoComplete="new-password"
            error={errors.password}
          />
          <PasswordInput
            id="setup-confirm"
            label="Confirm password"
            value={owner.confirmPassword}
            onChange={(v) => setOwner({ ...owner, confirmPassword: v })}
            autoComplete="new-password"
            error={errors.confirmPassword}
          />
        </div>
        {status.setupKeyRequired ? (
          <Field
            label="Setup key"
            htmlFor="setup-key"
            required
            error={errors.setupKey}
            hint="Set as SETUP_KEY in the deployment environment. Keeps a public URL from being claimed by anyone else."
          >
            <input
              id="setup-key"
              className="jj-input font-num"
              type="password"
              value={owner.setupKey}
              autoComplete="off"
              onChange={(e) => setOwner({ ...owner, setupKey: e.target.value })}
            />
          </Field>
        ) : (
          <Alert tone="info" title="Local development">
            No setup key is configured. In production, SETUP_KEY is required before the owner
            account can be created.
          </Alert>
        )}
      </section>

      <section aria-labelledby="first-account-heading" className="space-y-3 border-t border-[var(--jj-border)] pt-4">
        <div className="flex items-center gap-2">
          <Target className="h-4 w-4 text-[var(--jj-accent)]" aria-hidden="true" />
          <h2 id="first-account-heading" className="text-sm font-semibold">
            First trading account
          </h2>
        </div>
        <p className="text-xs leading-relaxed text-[var(--jj-text-muted)]">
          Creating an account is a journal record. Connecting MT5 is a separate step you can do
          later from Settings — entering a broker number here does not connect or verify it.
        </p>
        <AccountFormFields
          values={account}
          errors={errors}
          idPrefix="setup-acct"
          onChange={(field, value) => setAccount((v) => ({ ...v, [field]: value }))}
        />
      </section>

      <Button type="submit" variant="primary" className="w-full py-2.5 text-sm" disabled={busy}>
        {busy ? 'Creating your journal…' : 'Create owner & first account'}
        <ArrowRight className="h-4 w-4" />
      </Button>

      {status.dbMode === 'unconfigured' ? (
        <p className="flex items-center gap-1.5 text-[11px] text-[var(--jj-warning)]">
          <AlertTriangle className="h-3.5 w-3.5" /> Setup is disabled until storage is configured.
        </p>
      ) : null}
    </form>
  );
}
