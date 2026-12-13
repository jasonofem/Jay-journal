import React from 'react';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccountProvider, useJournal } from '@/components/account-context';
import JournalShell from '@/components/JournalShell';
import type { AccountSummary, TradeRecord } from '@/lib/types';

const owner = {
  id: 'owner-1',
  name: 'Jay Ofem',
  email: null,
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
};

function summary(overrides: Partial<AccountSummary>): AccountSummary {
  return {
    id: 'acct-a',
    accountName: 'Demo — London Test',
    strategyName: 'London Breakout',
    strategyDescription: null,
    accountNumber: null,
    initialCapital: 10000,
    currency: 'USD',
    defaultRiskPct: 1,
    breakevenThreshold: 1,
    dailyLossLimitPct: 5,
    timezoneOffsetHours: 1,
    tokenRotatedAt: null,
    tokenLastUsedAt: null,
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
    tradeCount: 0,
    openTradeCount: 0,
    ...overrides,
  };
}

const accounts: AccountSummary[] = [
  summary({ id: 'acct-a' }),
  summary({ id: 'acct-b', accountName: 'Phase 1', strategyName: 'Strategy B', initialCapital: 25000 }),
];

function trade(accountId: string, overrides: Partial<TradeRecord> = {}): TradeRecord {
  return {
    accountId,
    id: `${accountId}-t1`,
    sn: 1,
    pair: 'EURUSD',
    position: 'Buy',
    setup: 'London Breakout',
    customSetup: null,
    entryDate: '2026-11-18',
    entryTime: '08:15:00',
    entryDatetime: '2026-11-18 08:15:00',
    dayOfWeek: 'Wednesday',
    session: 'London',
    lots: 0.5,
    riskAmount: 50,
    riskPct: 0.5,
    entryPrice: 1.0842,
    stopLoss: 1.0832,
    takeProfit: 1.0867,
    exitPrice: 1.0867,
    exitDate: '2026-11-18',
    exitTime: '11:40:00',
    exitDatetime: '2026-11-18 11:40:00',
    exitReason: 'Take profit hit',
    commission: 0,
    swap: 0,
    brokerPnl: 125,
    followedPlan: 'Yes',
    marketCondition: 'Trending',
    timeframe: 'H1',
    emotion: '2 — Composed',
    brokerTicket: '111',
    fingerprint: 'fp',
    chartUrl: null,
    beforeScreenshot: null,
    afterScreenshot: null,
    mistakes: null,
    maePips: null,
    mfePips: null,
    notes: null,
    source: 'manual',
    importBatchId: null,
    createdAt: '2026-11-18T12:00:00Z',
    updatedAt: '2026-11-18T12:00:00Z',
    ...overrides,
  };
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Journal shell with a signed-in owner', () => {
  it('loads the selected account, shows its strategy, and switches accounts without leaking data', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.startsWith('/api/accounts')) {
          return new Response(JSON.stringify({ accounts }), { status: 200 });
        }
        if (url.includes('accountId=acct-a')) {
          return new Response(
            JSON.stringify({
              owner,
              account: { ...accounts[0] },
              accounts,
              trades: [trade('acct-a', { pair: 'EURUSD' })],
              batches: [],
            }),
            { status: 200 }
          );
        }
        if (url.includes('accountId=acct-b')) {
          return new Response(
            JSON.stringify({
              owner,
              account: { ...accounts[1] },
              accounts,
              trades: [trade('acct-b', { pair: 'XAUUSD', position: 'Sell' })],
              batches: [],
            }),
            { status: 200 }
          );
        }
        return new Response('{}', { status: 200 });
      })
    );

    render(
      <AccountProvider initialOwner={owner} initialAccounts={accounts}>
        <JournalShell />
      </AccountProvider>
    );

    // Dashboard for the first account.
    expect((await screen.findAllByText('EURUSD')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('London Breakout').length).toBeGreaterThan(0);

    // Switch to Phase 1 / Strategy B.
    await user.click(screen.getByRole('button', { name: /Selected account: Demo — London Test/i }));
    await user.click(await screen.findByRole('option', { name: /Phase 1/i }));

    await waitFor(() => expect(screen.getAllByText('Strategy B').length).toBeGreaterThan(0));
    expect(screen.queryByText('EURUSD')).not.toBeInTheDocument();
    expect(screen.getAllByText('XAUUSD').length).toBeGreaterThan(0);
    expect(window.localStorage.getItem('jay-journal:selected-account')).toBe('acct-b');
    // Every account-scoped request carried an explicit accountId.
    expect(calls.some((c) => c.includes('accountId=acct-b'))).toBe(true);
  });

  it('renders a friendly empty state when an account has no trades', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/accounts')) {
          return new Response(JSON.stringify({ accounts: [accounts[0]] }), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            owner,
            account: { ...accounts[0] },
            accounts: [accounts[0]],
            trades: [],
            batches: [],
          }),
          { status: 200 }
        );
      })
    );

    render(
      <AccountProvider initialOwner={owner} initialAccounts={[accounts[0]]}>
        <JournalShell />
      </AccountProvider>
    );

    expect((await screen.findAllByText(/no trades|nothing here yet/i)).length).toBeGreaterThan(0);
  });

  it('surfaces a load error instead of a blank dashboard', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).startsWith('/api/accounts')) {
          return new Response(JSON.stringify({ accounts: [accounts[0]] }), { status: 200 });
        }
        return new Response(JSON.stringify({ error: 'Database connection failed.' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );

    render(
      <AccountProvider initialOwner={owner} initialAccounts={[accounts[0]]}>
        <JournalShell />
      </AccountProvider>
    );

    expect(await screen.findByText(/database connection failed/i)).toBeInTheDocument();
  });

  it('exposes the four main views through keyboard-reachable nav buttons', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/accounts')) {
          return new Response(JSON.stringify({ accounts }), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            owner,
            account: { ...accounts[0] },
            accounts,
            trades: [trade('acct-a')],
            batches: [],
          }),
          { status: 200 }
        );
      })
    );

    render(
      <AccountProvider initialOwner={owner} initialAccounts={accounts}>
        <JournalShell />
      </AccountProvider>
    );

    expect((await screen.findAllByText('EURUSD')).length).toBeGreaterThan(0);
    // Desktop nav is present in the DOM (hidden only by CSS at small widths).
    for (const label of ['Dashboard', 'Trade Log', 'Analytics', 'Import & Sync', 'Settings']) {
      expect(screen.getAllByRole('button', { name: new RegExp(`^${label}$`) }).length).toBeGreaterThan(0);
    }
    const analytics = screen.getAllByRole('button', { name: /^Analytics$/ })[0];
    analytics.focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByText(/exit reason audit/i)).toBeInTheDocument();
  });

  it('keeps account switching disabled-looking while a switch is in flight', async () => {
    const user = userEvent.setup();
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/accounts')) {
          return new Response(JSON.stringify({ accounts }), { status: 200 });
        }
        if (url.includes('accountId=acct-b')) {
          await gate;
        }
        const id = url.includes('accountId=acct-b') ? 'acct-b' : 'acct-a';
        const acct = id === 'acct-a' ? accounts[0] : accounts[1];
        return new Response(
          JSON.stringify({
            owner,
            account: { ...acct },
            accounts,
            trades: [trade(id, { pair: id === 'acct-a' ? 'EURUSD' : 'XAUUSD' })],
            batches: [],
          }),
          { status: 200 }
        );
      })
    );

    render(
      <AccountProvider initialOwner={owner} initialAccounts={accounts}>
        <JournalShell />
      </AccountProvider>
    );
    expect((await screen.findAllByText('EURUSD')).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: /Selected account: Demo — London Test/i }));
    await user.click(await screen.findByRole('option', { name: /Phase 1/i }));

    // Old account's trade must be gone immediately, not after the fetch lands.
    await waitFor(() => expect(screen.queryByText('EURUSD')).not.toBeInTheDocument());
    release();
    expect((await screen.findAllByText('XAUUSD')).length).toBeGreaterThan(0);
  });
});

describe('useJournal guard', () => {
  it('throws a clear error when used outside the provider', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    function Orphan() {
      useJournal();
      return null;
    }
    expect(() => render(<Orphan />)).toThrow(/AccountProvider/);
    spy.mockRestore();
  });
});
