'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  Download,
  KeyRound,
  RefreshCw,
  Save,
  ShieldCheck,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AccountContext, OwnerProfile } from '@/lib/types';
import { generateMt5EaCode, generateMt5PythonScript } from '@/lib/mt5-sync-scripts';
import { useJournal } from './account-context';
import { AccountFormFields, type AccountFormValues } from './CreateAccountDialog';
import { Alert, Badge, Button, Card, CardHeader, Field, cx } from './ui/primitives';

type Section = 'account' | 'sync' | 'owner' | 'utilities';

export default function SettingsView({
  account,
  owner,
  onChanged,
}: {
  account: AccountContext;
  owner: OwnerProfile | null;
  onChanged: () => Promise<void>;
}) {
  const { accounts, refreshAccounts } = useJournal();
  const [section, setSection] = useState<Section>('account');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1 rounded-xl border border-[var(--jj-border)] bg-[var(--jj-surface)] p-1">
        {(
          [
            ['account', 'Account & strategy'],
            ['sync', 'MT5 sync'],
            ['owner', 'Owner & security'],
            ['utilities', 'Backup, restore & reset'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSection(id)}
            aria-current={section === id ? 'page' : undefined}
            className={cx(
              'rounded-lg px-3 py-1.5 text-xs transition-colors',
              section === id
                ? 'bg-[var(--jj-accent-soft)] font-semibold text-[var(--jj-accent)]'
                : 'text-[var(--jj-text-secondary)] hover:bg-white/[0.05]'
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {section === 'account' ? (
        <AccountSettings account={account} onChanged={onChanged} />
      ) : null}
      {section === 'sync' ? <SyncSettings account={account} /> : null}
      {section === 'owner' ? <OwnerSettings owner={owner} /> : null}
      {section === 'utilities' ? (
        <UtilitiesSettings
          account={account}
          onChanged={async () => {
            await onChanged();
            await refreshAccounts();
          }}
          canDelete={accounts.length > 1}
        />
      ) : null}
    </div>
  );
}

// ── Account + strategy ──────────────────────────────────────────────────────

function AccountSettings({
  account,
  onChanged,
}: {
  account: AccountContext;
  onChanged: () => Promise<void>;
}) {
  const { refreshAccounts } = useJournal();
  const [values, setValues] = useState<AccountFormValues>({
    accountName: account.accountName,
    strategyName: account.strategyName,
    strategyDescription: account.strategyDescription || '',
    accountNumber: account.accountNumber || '',
    initialCapital: String(account.initialCapital),
    currency: account.currency,
    defaultRiskPct: String(account.defaultRiskPct),
    breakevenThreshold: String(account.breakevenThreshold),
    dailyLossLimitPct: String(account.dailyLossLimitPct),
    timezoneOffsetHours: String(account.timezoneOffsetHours),
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: 'success' | 'error' | 'warning'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [renameConfirm, setRenameConfirm] = useState(false);

  const strategyChanged =
    values.strategyName.trim().toLowerCase() !== account.strategyName.toLowerCase();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setErrors({});
    if (!values.strategyName.trim()) {
      setErrors({ strategyName: 'Every account needs a strategy name.' });
      return;
    }
    if (strategyChanged && !renameConfirm) {
      setMessage({
        tone: 'warning',
        text:
          'Renaming the strategy re-labels this account’s entire history. If this is a different strategy, create a new account instead. Tick the confirmation box to continue.',
      });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/accounts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: account.id,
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
          confirmStrategyRename: renameConfirm || !strategyChanged,
        }),
      });
      const data = (await res.json()) as { error?: string; fieldErrors?: Record<string, string>; requiresConfirmation?: boolean };
      if (!res.ok) {
        if (data.requiresConfirmation) {
          setMessage({ tone: 'warning', text: data.error || 'Strategy rename needs confirmation.' });
        } else {
          setMessage({ tone: 'error', text: data.error || 'Could not save the account.' });
        }
        if (data.fieldErrors) setErrors(data.fieldErrors);
        return;
      }
      setMessage({ tone: 'success', text: 'Account details saved.' });
      setRenameConfirm(false);
      await onChanged();
      await refreshAccounts();
    } catch {
      setMessage({ tone: 'error', text: 'Network error while saving.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Account & strategy"
        description="Changing the starting balance re-scores equity and ROI for this account only."
        action={<Badge tone="info">{account.accountName}</Badge>}
      />
      <form noValidate onSubmit={save} className="space-y-4 p-4">
        {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
        <AccountFormFields
          values={values}
          errors={errors}
          idPrefix="settings-acct"
          onChange={(field, value) => setValues((v) => ({ ...v, [field]: value }))}
        />
        {strategyChanged ? (
          <label className="flex items-start gap-2 rounded-lg border border-[rgba(251,191,36,0.35)] bg-[var(--jj-warning-soft)] px-3 py-2 text-[11px] text-[var(--jj-warning)]">
            <input
              type="checkbox"
              checked={renameConfirm}
              onChange={(e) => setRenameConfirm(e.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 accent-[var(--jj-warning)]"
            />
            <span>
              I understand this re-labels all existing trades in “{account.accountName}” under the new
              strategy name. A genuinely different strategy belongs in a new account.
            </span>
          </label>
        ) : null}
        <div className="flex justify-end">
          <Button type="submit" variant="primary" disabled={saving}>
            <Save className="h-3.5 w-3.5" /> {saving ? 'Saving…' : 'Save account'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

// ── MT5 sync ────────────────────────────────────────────────────────────────

function SyncSettings({ account }: { account: AccountContext }) {
  const [token, setToken] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [login, setLogin] = useState(account.accountNumber || '');
  const [copied, setCopied] = useState<string | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const webhookUrl = `${origin}/api/ingest/webhook`;

  const cfg = (apiToken: string) => ({
    webhookUrl,
    apiToken,
    accountName: account.accountName,
    strategyName: account.strategyName,
    brokerLogin: login || null,
  });

  async function reveal() {
    if (revealing) return;
    setRevealing(true);
    try {
      const res = await fetch('/api/accounts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId: account.id, action: 'revealToken' }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (res.ok && data.token) setToken(data.token);
      else setMessage(data.error || 'Could not read the token.');
    } finally {
      setRevealing(false);
    }
  }

  async function rotate() {
    if (!window.confirm('Rotate the sync token? Any MT5 script using the old token will stop working immediately.')) {
      return;
    }
    setRotating(true);
    setMessage(null);
    try {
      const res = await fetch('/api/accounts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId: account.id, regenerateToken: true }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (res.ok && data.token) {
        setToken(data.token);
        setMessage('Token rotated. Update your MT5 script or watcher with the new token.');
      } else {
        setMessage(data.error || 'Could not rotate the token.');
      }
    } finally {
      setRotating(false);
    }
  }

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      setMessage('Clipboard access was blocked. Select the text and copy it manually.');
    }
  }

  function download(filename: string, content: string) {
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  const eaCode = useMemo(() => (token ? generateMt5EaCode(cfg(token)) : ''), [token, account, login, webhookUrl]); // eslint-disable-line react-hooks/exhaustive-deps
  const pyCode = useMemo(() => (token ? generateMt5PythonScript(cfg(token)) : ''), [token, account, login, webhookUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Zero-export MT5 sync"
          description="An Expert Advisor or Python watcher runs next to your MT5 terminal and pushes trades to this account only."
        />
        <div className="space-y-3 p-4">
          <Alert tone="warning" title="This is not a cloud broker API">
            A running MT5 terminal and the correct script are required. Jay Journal cannot reach your
            broker directly, and cannot confirm what your terminal reports — verify the sync result in
            the import history.
          </Alert>

          <div className="rounded-lg border border-[var(--jj-border)] bg-[var(--jj-surface-sunken)] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--jj-text-muted)]">
                Sync token for this account
              </div>
              <div className="flex gap-1.5">
                {token ? (
                  <Button variant="ghost" onClick={() => copy(token, 'token')}>
                    <Copy className="h-3.5 w-3.5" /> {copied === 'token' ? 'Copied' : 'Copy'}
                  </Button>
                ) : (
                  <Button variant="secondary" onClick={reveal} disabled={revealing}>
                    <KeyRound className="h-3.5 w-3.5" /> {revealing ? 'Reading…' : 'Reveal token'}
                  </Button>
                )}
                <Button variant="danger" onClick={rotate} disabled={rotating}>
                  <RefreshCw className={cx('h-3.5 w-3.5', rotating && 'animate-spin')} /> Rotate
                </Button>
              </div>
            </div>
            <div className="mt-1.5 break-all font-num text-[11px] text-[var(--jj-text-secondary)]">
              {token || '•••••••••••••••••••••••••••••••• (hidden until revealed)'}
            </div>
            <div className="mt-1 text-[11px] text-[var(--jj-text-muted)]">
              Bound to <strong className="text-[var(--jj-text)]">{account.accountName}</strong> ·{' '}
              <span className="text-[var(--jj-accent)]">{account.strategyName}</span>. Sending this
              token always writes to this account, even while another account is selected.
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field
              label="MT5 broker login to validate against"
              htmlFor="sync-login"
              hint="Optional. The generated script warns (EA) or refuses (Python) if the terminal login differs."
            >
              <input
                id="sync-login"
                className="jj-input font-num"
                value={login}
                onChange={(e) => setLogin(e.target.value)}
                placeholder={account.accountNumber || 'e.g. 51234567'}
              />
            </Field>
            <Field label="Webhook endpoint" htmlFor="sync-url" hint="Generated scripts post here.">
              <div className="flex gap-1.5">
                <input id="sync-url" readOnly value={webhookUrl} className="jj-input font-num text-[11px]" />
                <Button variant="ghost" onClick={() => copy(webhookUrl, 'url')}>
                  <Copy className="h-3.5 w-3.5" />
                </Button>
              </div>
            </Field>
          </div>

          {message ? <Alert tone="info">{message}</Alert> : null}

          {token ? (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <div className="rounded-lg border border-[var(--jj-border)] p-3">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold">
                    <Terminal className="h-3.5 w-3.5 text-[var(--jj-accent)]" /> MT5 Expert Advisor (.mq5)
                  </h3>
                  <div className="flex gap-1.5">
                    <Button variant="ghost" onClick={() => copy(eaCode, 'ea')}>
                      <Copy className="h-3.5 w-3.5" /> {copied === 'ea' ? 'Copied' : 'Copy'}
                    </Button>
                    <Button variant="secondary" onClick={() => download('JayJournal_Sync.mq5', eaCode)}>
                      <Download className="h-3.5 w-3.5" /> .mq5
                    </Button>
                  </div>
                </div>
                <ol className="mt-2 list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-[var(--jj-text-muted)]">
                  <li>MT5 → Tools → Options → Expert Advisors → allow WebRequest for <span className="font-num text-[var(--jj-text-secondary)]">{origin}</span>.</li>
                  <li>Compile the file in MetaEditor (F7).</li>
                  <li>Attach it to any one chart on the terminal signed in to <strong className="text-[var(--jj-text)]">{account.accountName}</strong>.</li>
                </ol>
                <pre className="mt-2 max-h-40 overflow-auto rounded bg-[var(--jj-surface-sunken)] p-2 font-num text-[10px] leading-snug text-[var(--jj-text-muted)]">
                  {eaCode.split('\n').slice(0, 8).join('\n')}
                </pre>
              </div>

              <div className="rounded-lg border border-[var(--jj-border)] p-3">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold">
                    <Terminal className="h-3.5 w-3.5 text-[var(--jj-accent)]" /> Python watcher
                  </h3>
                  <div className="flex gap-1.5">
                    <Button variant="ghost" onClick={() => copy(pyCode, 'py')}>
                      <Copy className="h-3.5 w-3.5" /> {copied === 'py' ? 'Copied' : 'Copy'}
                    </Button>
                    <Button variant="secondary" onClick={() => download('jay_journal_mt5_autosync.py', pyCode)}>
                      <Download className="h-3.5 w-3.5" /> .py
                    </Button>
                  </div>
                </div>
                <ol className="mt-2 list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-[var(--jj-text-muted)]">
                  <li><span className="font-num text-[var(--jj-text-secondary)]">pip install MetaTrader5 requests</span> on the Windows machine running MT5.</li>
                  <li>Sign the terminal in to the broker account for <strong className="text-[var(--jj-text)]">{account.accountName}</strong>.</li>
                  <li>Run <span className="font-num text-[var(--jj-text-secondary)]">python jay_journal_mt5_autosync.py</span>.</li>
                </ol>
                <p className="mt-2 text-[11px] text-[var(--jj-text-muted)]">
                  One watcher per MT5 login. If you run two accounts, run two watchers with their own
                  tokens — never point one script at two accounts.
                </p>
              </div>
            </div>
          ) : (
            <p className="text-[11px] text-[var(--jj-text-muted)]">
              Reveal the token to generate the ready-to-run EA and Python scripts for this account.
            </p>
          )}

          <div className="flex items-center gap-1.5 text-[11px] text-[var(--jj-text-muted)]">
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--jj-accent)]" />
            Tokens are only shown to you, in this browser. They are never written to exports, backups or
            logs.
          </div>
        </div>
      </Card>
    </div>
  );
}

// ── Owner & security ────────────────────────────────────────────────────────

function OwnerSettings({ owner }: { owner: OwnerProfile | null }) {
  const [name, setName] = useState(owner?.name || '');
  const [email, setEmail] = useState(owner?.email || '');
  const [profileMsg, setProfileMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [pwMsg, setPwMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileMsg(null);
    const res = await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email }),
    });
    const data = (await res.json()) as { error?: string };
    setProfileMsg(
      res.ok
        ? { tone: 'success', text: 'Owner profile saved.' }
        : { tone: 'error', text: data.error || 'Could not save the profile.' }
    );
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwMsg(null);
    if (next.length < 10) {
      setPwMsg({ tone: 'error', text: 'Use at least 10 characters.' });
      return;
    }
    if (next !== confirm) {
      setPwMsg({ tone: 'error', text: 'Passwords do not match.' });
      return;
    }
    setPwBusy(true);
    try {
      const res = await fetch('/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: current, newPassword: next, confirmPassword: confirm }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setPwMsg({ tone: 'error', text: data.error || 'Could not change the password.' });
        return;
      }
      setPwMsg({ tone: 'success', text: 'Password updated. You stay signed in on this device.' });
      setCurrent('');
      setNext('');
      setConfirm('');
    } finally {
      setPwBusy(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader title="Owner profile" description="Only you can sign in to this journal." />
        <form noValidate onSubmit={saveProfile} className="space-y-3 p-4">
          {profileMsg ? <Alert tone={profileMsg.tone}>{profileMsg.text}</Alert> : null}
          <Field label="Name" htmlFor="owner-name" required>
            <input id="owner-name" className="jj-input" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Email (optional)" htmlFor="owner-email">
            <input id="owner-email" type="email" className="jj-input" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <div className="flex justify-end">
            <Button type="submit" variant="primary">
              <Save className="h-3.5 w-3.5" /> Save profile
            </Button>
          </div>
        </form>
      </Card>

      <Card>
        <CardHeader title="Change password" description="Minimum 10 characters. Sign-in is rate-limited." />
        <form noValidate onSubmit={changePassword} className="space-y-3 p-4">
          {pwMsg ? <Alert tone={pwMsg.tone}>{pwMsg.text}</Alert> : null}
          <Field label="Current password" htmlFor="pw-current" required>
            <input id="pw-current" type="password" autoComplete="current-password" className="jj-input" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="New password" htmlFor="pw-new" required>
              <input id="pw-new" type="password" autoComplete="new-password" className="jj-input" value={next} onChange={(e) => setNext(e.target.value)} />
            </Field>
            <Field label="Confirm" htmlFor="pw-confirm" required>
              <input id="pw-confirm" type="password" autoComplete="new-password" className="jj-input" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </Field>
          </div>
          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={pwBusy}>
              {pwBusy ? 'Updating…' : 'Update password'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

// ── Utilities ───────────────────────────────────────────────────────────────

function UtilitiesSettings({
  account,
  onChanged,
  canDelete,
}: {
  account: AccountContext;
  onChanged: () => Promise<void>;
  canDelete: boolean;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'error' | 'warning'; text: string } | null>(null);
  const [confirmName, setConfirmName] = useState('');
  const [restoreText, setRestoreText] = useState('');

  async function runBulk(action: 'load_examples' | 'wipe_examples' | 'wipe_all', requiresConfirm = false) {
    if (requiresConfirm && confirmName.trim() !== account.accountName) {
      setMessage({ tone: 'warning', text: `Type the exact account name “${account.accountName}” to confirm.` });
      return;
    }
    if (action === 'wipe_all') {
      const ok = window.confirm(
        `This permanently deletes every trade in “${account.accountName}”. Other accounts are untouched. Continue?`
      );
      if (!ok) return;
    }
    setBusy(action);
    setMessage(null);
    try {
      const res = await fetch('/api/trades/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, accountId: account.id, confirmName }),
      });
      const data = (await res.json()) as { error?: string; added?: number; deleted?: number };
      if (!res.ok) {
        setMessage({ tone: 'error', text: data.error || 'Operation failed.' });
        return;
      }
      setMessage({
        tone: 'success',
        text:
          action === 'load_examples'
            ? `Added ${data.added ?? 0} sample trade(s) to ${account.accountName}.`
            : `Deleted ${data.deleted ?? 0} trade(s) from ${account.accountName}.`,
      });
      setConfirmName('');
      await onChanged();
    } finally {
      setBusy(null);
    }
  }

  async function restore() {
    if (!restoreText.trim()) {
      setMessage({ tone: 'warning', text: 'Paste a Jay Journal JSON backup first.' });
      return;
    }
    setBusy('restore');
    setMessage(null);
    try {
      const res = await fetch('/api/trades/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'restore_json', accountId: account.id, jsonPayload: restoreText }),
      });
      const data = (await res.json()) as {
        error?: string;
        inserted?: number;
        skipped?: number;
        sourceAccount?: { accountName: string | null; strategyName: string | null };
      };
      if (!res.ok) {
        setMessage({ tone: 'error', text: data.error || 'Restore failed.' });
        return;
      }
      const origin =
        data.sourceAccount?.accountName || data.sourceAccount?.strategyName
          ? ` Backup came from “${data.sourceAccount?.accountName ?? 'unknown account'}” (${data.sourceAccount?.strategyName ?? 'unknown strategy'}).`
          : '';
      setMessage({
        tone: 'success',
        text: `Restored ${data.inserted ?? 0} trade(s) into ${account.accountName}; ${data.skipped ?? 0} already existed.${origin}`,
      });
      setRestoreText('');
      await onChanged();
    } finally {
      setBusy(null);
    }
  }

  async function handleRestoreFile(file: File) {
    const text = await file.text();
    setRestoreText(text);
  }

  async function deleteAccount() {
    if (confirmName.trim() !== account.accountName) {
      setMessage({ tone: 'warning', text: `Type the exact account name “${account.accountName}” to confirm.` });
      return;
    }
    const ok = window.confirm(
      `Delete “${account.accountName}” and all of its trades and import history? Other accounts are untouched. This cannot be undone.`
    );
    if (!ok) return;
    setBusy('delete-account');
    try {
      const res = await fetch('/api/accounts', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId: account.id, confirmName }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setMessage({ tone: 'error', text: data.error || 'Could not delete the account.' });
        return;
      }
      window.location.reload();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}

      <Card>
        <CardHeader title="Export" description="Downloads are always scoped to the selected account." />
        <div className="flex flex-wrap gap-2 p-4">
          <a
            href={`/api/export/excel?accountId=${encodeURIComponent(account.id)}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--jj-border-strong)] bg-[var(--jj-surface-raised)] px-3 py-1.5 text-xs text-[var(--jj-text)] hover:border-[var(--jj-accent-border)]"
          >
            <Download className="h-3.5 w-3.5 text-[var(--jj-accent)]" /> Excel workbook
          </a>
          <Button
            variant="secondary"
            onClick={async () => {
              const res = await fetch(`/api/trades?accountId=${encodeURIComponent(account.id)}`, { cache: 'no-store' });
              if (!res.ok) return;
              const data = (await res.json()) as { trades: unknown[] };
              const backup = {
                format: 'jay-journal-backup',
                version: 1,
                exportedAt: new Date().toISOString(),
                account: {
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
                },
                trades: data.trades,
              };
              const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `JayJournal_${account.accountName.replace(/[^a-z0-9]+/gi, '_')}_${new Date().toISOString().slice(0, 10)}.json`;
              a.click();
              URL.revokeObjectURL(url);
            }}
          >
            <Download className="h-3.5 w-3.5 text-[var(--jj-accent)]" /> JSON backup
          </Button>
        </div>
      </Card>

      <Card>
        <CardHeader title="Restore a JSON backup" description="Restores into the selected account only, skipping trades it already has." />
        <div className="space-y-3 p-4">
          <Alert tone="info" title="Restore limitations">
            A backup restores trades into the account you currently have selected — it does not move
            them to the backup’s original account. Account settings (balance, risk %) are not
            overwritten. Trades already present (matched by pair, entry time, price and lots) are
            skipped, so a restore is safe to repeat.
          </Alert>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--jj-border-strong)] bg-[var(--jj-surface-raised)] px-3 py-1.5 text-xs hover:border-[var(--jj-accent-border)]">
            <Upload className="h-3.5 w-3.5 text-[var(--jj-accent)]" />
            Choose backup file
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleRestoreFile(file);
              }}
            />
          </label>
          <textarea
            value={restoreText}
            onChange={(e) => setRestoreText(e.target.value)}
            placeholder="…or paste the contents of a Jay Journal JSON backup here"
            className="jj-input min-h-[110px] resize-y font-num text-[11px]"
          />
          <div className="flex justify-end">
            <Button variant="primary" onClick={restore} disabled={busy === 'restore'}>
              {busy === 'restore' ? 'Restoring…' : `Restore into ${account.accountName}`}
            </Button>
          </div>
        </div>
      </Card>

      <Card className="border-[rgba(251,113,133,0.3)]">
        <CardHeader
          title={
            <span className="flex items-center gap-1.5 text-[var(--jj-negative)]">
              <AlertTriangle className="h-4 w-4" /> Destructive operations
            </span>
          }
          description="These affect only the account named below. Type its exact name to enable them."
        />
        <div className="space-y-3 p-4">
          <Field label={`Type “${account.accountName}” to confirm`} htmlFor="confirm-account-name">
            <input
              id="confirm-account-name"
              className="jj-input"
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
              placeholder={account.accountName}
              autoComplete="off"
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => runBulk('load_examples')} disabled={busy !== null}>
              Add sample trades
            </Button>
            <Button
              variant="danger"
              onClick={() => runBulk('wipe_examples', true)}
              disabled={busy !== null || confirmName.trim() !== account.accountName}
            >
              <Trash2 className="h-3.5 w-3.5" /> Remove sample trades
            </Button>
            <Button
              variant="danger"
              onClick={() => runBulk('wipe_all', true)}
              disabled={busy !== null || confirmName.trim() !== account.accountName}
            >
              <Trash2 className="h-3.5 w-3.5" /> Wipe all trades in this account
            </Button>
          </div>
          <div className="border-t border-[var(--jj-border)] pt-3">
            <p className="text-[11px] leading-relaxed text-[var(--jj-text-muted)]">
              Deleting the account also removes its trades, import history and sync token.
              {canDelete ? '' : ' You cannot delete your only account — create another one first.'}
            </p>
            <div className="mt-2">
              <Button
                variant="danger"
                onClick={deleteAccount}
                disabled={!canDelete || busy !== null || confirmName.trim() !== account.accountName}
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete this account permanently
              </Button>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
