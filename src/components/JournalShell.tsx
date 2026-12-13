'use client';

import React, { useState } from 'react';
import {
  BarChart3,
  FileUp,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Plus,
  Settings,
} from 'lucide-react';
import { useJournal } from './account-context';
import AccountBar from './AccountBar';
import DashboardView from './DashboardView';
import AnalyticsView from './AnalyticsView';
import TradeLogView from './TradeLogView';
import ImportView from './ImportView';
import SettingsView from './SettingsView';
import { TradeFormModal, TradeInspectorDrawer } from './TradeModal';
import { Alert, Button, cx, Skeleton } from './ui/primitives';
import type { ComputedTrade } from '@/lib/types';

export type AppTab = 'dashboard' | 'trades' | 'analytics' | 'import' | 'settings';

const TABS: Array<{ id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'trades', label: 'Trade Log', icon: ListOrdered },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'import', label: 'Import & Sync', icon: FileUp },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function JournalShell() {
  const { owner, account, trades, batches, loading, error, refresh, reset } = useJournal();
  const [tab, setTab] = useState<AppTab>('dashboard');
  const [showTradeModal, setShowTradeModal] = useState(false);
  const [editingTrade, setEditingTrade] = useState<ComputedTrade | null>(null);
  const [inspecting, setInspecting] = useState<ComputedTrade | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    reset();
    window.location.reload();
  }

  async function deleteTrade(trade: ComputedTrade) {
    if (!account) return;
    if (!window.confirm(`Delete trade #${trade.sn} (${trade.pair}) from ${account.accountName}? This cannot be undone.`)) {
      return;
    }
    setDeleting(true);
    try {
      const res = await fetch(
        `/api/trades/${trade.id}?accountId=${encodeURIComponent(account.id)}`,
        { method: 'DELETE' }
      );
      if (res.ok) {
        setInspecting(null);
        await refresh();
      }
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 border-b border-[var(--jj-border)] bg-[var(--jj-bg)]/95 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-[1440px] items-center justify-between gap-3 px-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandMark />
            <div className="min-w-0">
              <div className="font-display text-base font-semibold leading-tight text-[var(--jj-text)]">
                Jay Journal
              </div>
              <div className="truncate text-[10px] uppercase tracking-[0.16em] text-[var(--jj-text-muted)]">
                Personal strategy lab
              </div>
            </div>
          </div>

          <nav aria-label="Primary" className="hidden lg:flex items-center gap-0.5 rounded-lg border border-[var(--jj-border)] bg-[var(--jj-surface)] p-0.5">
            {TABS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                aria-current={tab === id ? 'page' : undefined}
                className={cx(
                  'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs transition-colors',
                  tab === id
                    ? 'bg-[var(--jj-accent-soft)] font-semibold text-[var(--jj-accent)]'
                    : 'text-[var(--jj-text-secondary)] hover:bg-white/[0.05] hover:text-[var(--jj-text)]'
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <span className="hidden max-w-[140px] truncate text-xs text-[var(--jj-text-muted)] sm:block">
              {owner?.name}
            </span>
            <Button
              variant="primary"
              onClick={() => {
                setEditingTrade(null);
                setShowTradeModal(true);
              }}
              disabled={!account}
            >
              <Plus className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Log trade</span>
              <span className="sm:hidden">Trade</span>
            </Button>
            <button
              type="button"
              onClick={logout}
              aria-label="Sign out"
              title="Sign out"
              className="rounded-lg border border-transparent p-2 text-[var(--jj-text-muted)] hover:border-[rgba(251,113,133,0.3)] hover:bg-[var(--jj-negative-soft)] hover:text-[var(--jj-negative)]"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Mobile / tablet navigation */}
        <nav aria-label="Primary mobile" className="flex gap-1 overflow-x-auto border-t border-[var(--jj-border)] px-2 py-1.5 lg:hidden">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              aria-current={tab === id ? 'page' : undefined}
              className={cx(
                'flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs',
                tab === id
                  ? 'bg-[var(--jj-accent-soft)] font-semibold text-[var(--jj-accent)]'
                  : 'text-[var(--jj-text-secondary)]'
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </nav>
      </header>

      <AccountBar />

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-3 py-4 sm:px-6 sm:py-6">
        {error ? (
          <div className="mb-4">
            <Alert tone="error" title="Could not load this account">
              {error}
            </Alert>
          </div>
        ) : null}

        {loading && !account ? (
          <LoadingState />
        ) : !account ? (
          <NoAccounts />
        ) : (
          <>
            {tab === 'dashboard' ? (
              <DashboardView
                account={account}
                rawTrades={trades}
                onSelectTrade={setInspecting}
                onGoToImport={() => setTab('import')}
              />
            ) : null}
            {tab === 'trades' ? (
              <TradeLogView
                account={account}
                rawTrades={trades}
                onSelectTrade={setInspecting}
                onEditTrade={(t) => {
                  setEditingTrade(t);
                  setShowTradeModal(true);
                }}
                onDeleteTrade={(t) => deleteTrade(t as ComputedTrade)}
              />
            ) : null}
            {tab === 'analytics' ? (
              <AnalyticsView account={account} rawTrades={trades} />
            ) : null}
            {tab === 'import' ? (
              <ImportView account={account} batches={batches} onChanged={refresh} />
            ) : null}
            {tab === 'settings' ? (
              <SettingsView account={account} owner={owner} onChanged={refresh} />
            ) : null}
          </>
        )}
      </main>

      {showTradeModal && account ? (
        <TradeFormModal
          account={account}
          initialTrade={editingTrade}
          onClose={() => {
            setShowTradeModal(false);
            setEditingTrade(null);
          }}
          onSaved={refresh}
        />
      ) : null}

      {inspecting && account ? (
        <TradeInspectorDrawer
          trade={inspecting}
          account={account}
          onClose={() => setInspecting(null)}
          onEdit={(t) => {
            setInspecting(null);
            setEditingTrade(t);
            setShowTradeModal(true);
          }}
          onDelete={() => deleteTrade(inspecting)}
          deleting={deleting}
        />
      ) : null}
    </div>
  );
}

function BrandMark() {
  return (
    <span
      aria-hidden="true"
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--jj-accent-border)] bg-[var(--jj-accent-soft)]"
    >
      <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none" stroke="var(--jj-accent)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 19V5" />
        <path d="M4 15l5-5 4 3 6-7" />
        <path d="M19 6h-4" />
        <path d="M19 6v4" />
      </svg>
    </span>
  );
}

function LoadingState() {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading account…</span>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-20" />
        ))}
      </div>
      <Skeleton className="h-64 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

function NoAccounts() {
  const { refreshAccounts } = useJournal();
  return (
    <div className="rounded-xl border border-[var(--jj-border)] bg-[var(--jj-surface)] px-6 py-12 text-center">
      <h2 className="text-base font-semibold">No trading accounts yet</h2>
      <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-[var(--jj-text-muted)]">
        Create your first account and name the strategy you are testing on it. Every trade, import
        and sync token is kept inside that account.
      </p>
      <div className="mt-4 flex justify-center">
        <Button variant="primary" onClick={() => void refreshAccounts()}>
          Refresh accounts
        </Button>
      </div>
    </div>
  );
}
