'use client';

import React, { useState } from 'react';
import { ChevronDown, Plus, Target, Wallet } from 'lucide-react';
import { useJournal } from './account-context';
import { Badge, Button, cx } from './ui/primitives';
import { CreateAccountDialog } from './CreateAccountDialog';

/**
 * Always-visible account + strategy context. Shows the selected account name AND
 * its strategy on every breakpoint, and lets Jay create another account without
 * leaving the journal.
 */
export default function AccountBar() {
  const { account, accounts, loading, selectAccount, selectedAccountId, refresh, refreshAccounts } =
    useJournal();
  const [menuOpen, setMenuOpen] = useState(false);
  const [creating, setCreating] = useState(false);

  return (
    <div className="border-b border-[var(--jj-border)] bg-[var(--jj-surface-sunken)]">
      <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-2 px-3 py-2.5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-1 items-stretch gap-2">
          <div className="relative min-w-0 flex-1 lg:max-w-sm">
            <button
              type="button"
              aria-haspopup="listbox"
              aria-expanded={menuOpen}
              aria-label={`Selected account: ${account?.accountName ?? 'none'}. Choose account`}
              onClick={() => setMenuOpen((v) => !v)}
              disabled={loading || accounts.length === 0}
              className="flex w-full items-center gap-2 rounded-lg border border-[var(--jj-border-strong)] bg-[var(--jj-surface)] px-3 py-2 text-left text-sm text-[var(--jj-text)] hover:border-[var(--jj-accent-border)] disabled:opacity-60"
            >
              <Wallet className="h-4 w-4 shrink-0 text-[var(--jj-accent)]" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--jj-text-muted)]">
                  Trading account
                </span>
                <span className="block truncate font-medium">
                  {account?.accountName ?? (accounts.length ? 'Loading account…' : 'Select an account')}
                </span>
              </span>
              <ChevronDown className="h-4 w-4 shrink-0 text-[var(--jj-text-muted)]" aria-hidden="true" />
            </button>

            {menuOpen ? (
              <>
                <div
                  className="fixed inset-0 z-20"
                  aria-hidden="true"
                  onClick={() => setMenuOpen(false)}
                />
                <ul
                  role="listbox"
                  aria-label="Trading accounts"
                  className="absolute z-30 mt-1 max-h-72 w-full min-w-[260px] overflow-y-auto rounded-lg border border-[var(--jj-border-strong)] bg-[var(--jj-surface-raised)] p-1 shadow-[var(--jj-shadow)]"
                >
                  {accounts.map((a) => (
                    <li key={a.id}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={a.id === selectedAccountId}
                        onClick={() => {
                          setMenuOpen(false);
                          selectAccount(a.id);
                        }}
                        className={cx(
                          'flex w-full flex-col gap-0.5 rounded-md px-2.5 py-2 text-left text-xs hover:bg-white/[0.06]',
                          a.id === selectedAccountId && 'bg-white/[0.05]'
                        )}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[var(--jj-text)]">{a.accountName}</span>
                          <span className="font-num text-[10px] text-[var(--jj-text-muted)]">
                            {a.tradeCount} trades
                          </span>
                        </span>
                        <span className="truncate text-[11px] text-[var(--jj-accent)]">
                          {a.strategyName}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>

          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-[var(--jj-accent-border)] bg-[var(--jj-accent-soft)] px-3 py-2">
            <Target className="h-4 w-4 shrink-0 text-[var(--jj-accent)]" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--jj-accent)]">
                Strategy under test
              </div>
              <div
                className="truncate text-sm font-medium text-[var(--jj-text)]"
                title={account?.strategyName}
              >
                {account?.strategyName ?? (accounts.length ? 'Loading…' : '—')}
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 lg:justify-end">
          {account ? (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--jj-text-muted)]">
              <Badge tone="neutral" title="Starting balance for this account">
                Start {account.currency} {account.initialCapital.toLocaleString('en-US')}
              </Badge>
              {account.accountNumber ? (
                <Badge tone="neutral" title="Broker account number stored on this journal account">
                  #{account.accountNumber}
                </Badge>
              ) : null}
              <Badge tone="info" title="All figures on screen are scoped to this account">
                Account-scoped
              </Badge>
            </div>
          ) : null}
          <Button variant="accentSoft" onClick={() => setCreating(true)} aria-label="Create a new trading account">
            <Plus className="h-3.5 w-3.5" /> New account
          </Button>
        </div>
      </div>

      {creating ? (
        <CreateAccountDialog
          onClose={() => setCreating(false)}
          onCreated={async (accountId) => {
            setCreating(false);
            await refreshAccounts();
            selectAccount(accountId);
            const res = await fetch(`/api/trades?accountId=${encodeURIComponent(accountId)}`, {
              cache: 'no-store',
            });
            if (res.ok) await refresh();
          }}
        />
      ) : null}
    </div>
  );
}
