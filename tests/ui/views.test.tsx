import React from 'react';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CreateAccountDialog } from '@/components/CreateAccountDialog';
import TradeLogView from '@/components/TradeLogView';
import AnalyticsView from '@/components/AnalyticsView';
import DashboardView from '@/components/DashboardView';
import type { AccountContext, TradeRecord } from '@/lib/types';

const account: AccountContext = {
  id: 'acct-demo',
  accountId: 'acct-demo',
  accountName: 'Demo — London Test',
  strategyName: 'London Breakout',
  strategyDescription: 'H1 sweep into London open.',
  accountNumber: '51234567',
  initialCapital: 10000,
  currency: 'USD',
  defaultRiskPct: 1,
  breakevenThreshold: 1,
  dailyLossLimitPct: 5,
  timezoneOffsetHours: 1,
  createdAt: '2026-11-01T00:00:00Z',
};

function trade(overrides: Partial<TradeRecord> = {}): TradeRecord {
  return {
    accountId: 'acct-demo',
    id: 'tr-1',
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
    commission: -1,
    swap: 0,
    brokerPnl: 125,
    followedPlan: 'Yes',
    marketCondition: 'Trending',
    timeframe: 'H1',
    emotion: '2 — Composed',
    brokerTicket: '84920145',
    fingerprint: 'fp-1',
    chartUrl: null,
    beforeScreenshot: null,
    afterScreenshot: null,
    mistakes: null,
    maePips: null,
    mfePips: null,
    notes: 'Clean sweep and reclaim.',
    source: 'manual',
    importBatchId: null,
    createdAt: '2026-11-18T12:00:00Z',
    updatedAt: '2026-11-18T12:00:00Z',
    ...overrides,
  };
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('First-run / account creation: strategy is required', () => {
  it('blocks submit and shows a field error when the strategy is empty', async () => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    render(<CreateAccountDialog onClose={() => {}} onCreated={onCreated} />);

    // The account name is filled, the strategy is not.
    await user.type(screen.getByLabelText(/account name/i), 'Demo');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/strategy/i);
    expect(onCreated).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('rejects a whitespace-only strategy too', async () => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    render(<CreateAccountDialog onClose={() => {}} onCreated={onCreated} />);

    await user.type(screen.getByLabelText(/account name/i), 'Demo');
    await user.type(screen.getByLabelText(/strategy name/i), '   ');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/strategy/i);
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('surfaces the server-side field error when the API rejects the draft', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: 'Please correct the highlighted fields.',
              fieldErrors: { strategyName: 'Name the strategy you are testing on this account.' },
            }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          )
      )
    );
    const onCreated = vi.fn();
    render(<CreateAccountDialog onClose={() => {}} onCreated={onCreated} />);

    await user.type(screen.getByLabelText(/account name/i), 'Demo');
    await user.type(screen.getByLabelText(/strategy name/i), 'London Breakout');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some((a) => /strategy/i.test(a.textContent || ''))).toBe(true);
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('creates the account and hands the new id back when valid', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ account: { id: 'acct-new' } }), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          })
      )
    );
    const onCreated = vi.fn();
    render(<CreateAccountDialog onClose={() => {}} onCreated={onCreated} />);

    await user.type(screen.getByLabelText(/account name/i), 'Phase 1');
    await user.type(screen.getByLabelText(/strategy name/i), 'Strategy B');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('acct-new'));
    const [, init] = (globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(JSON.parse(String(init.body))).toMatchObject({
      accountName: 'Phase 1',
      strategyName: 'Strategy B',
    });
  });
});

describe('Trade log', () => {
  it('shows an empty state, not a broken table, when the account has no trades', () => {
    render(
      <TradeLogView
        account={account}
        rawTrades={[]}
        onSelectTrade={() => {}}
        onEditTrade={() => {}}
        onDeleteTrade={() => {}}
      />
    );
    expect(screen.getByText(/no trades/i)).toBeInTheDocument();
  });

  it('renders both accounts’ trades distinctly, including the same broker ticket', () => {
    render(
      <TradeLogView
        account={account}
        rawTrades={[
          trade({ id: 'a', sn: 1, pair: 'EURUSD', brokerTicket: '999001' }),
          trade({ id: 'b', sn: 2, pair: 'XAUUSD', brokerTicket: '999001', position: 'Sell' }),
        ]}
        onSelectTrade={() => {}}
        onEditTrade={() => {}}
        onDeleteTrade={() => {}}
      />
    );
    expect(screen.getAllByText('#999001')).toHaveLength(2);
    expect(screen.getByText('EURUSD')).toBeInTheDocument();
    expect(screen.getByText('XAUUSD')).toBeInTheDocument();
  });

  it('filters by search and by status tab', async () => {
    const user = userEvent.setup();
    render(
      <TradeLogView
        account={account}
        rawTrades={[
          trade({ id: 'c1', pair: 'EURUSD', brokerTicket: '111' }),
          trade({
            id: 'o1',
            pair: 'GBPUSD',
            brokerTicket: '222',
            exitPrice: null,
            exitDate: null,
            exitTime: null,
            exitDatetime: null,
            brokerPnl: null,
            fingerprint: 'fp-open',
          }),
        ]}
        onSelectTrade={() => {}}
        onEditTrade={() => {}}
        onDeleteTrade={() => {}}
      />
    );

    await user.click(screen.getByRole('tab', { name: /^open/i }));
    expect(screen.getByText('GBPUSD')).toBeInTheDocument();
    expect(screen.queryByText('EURUSD')).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /^all/i }));
    await user.type(screen.getByRole('searchbox'), 'EUR');
    expect(screen.getByText('EURUSD')).toBeInTheDocument();
    expect(screen.queryByText('GBPUSD')).not.toBeInTheDocument();
  });

  it('opens a trade from the keyboard', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <TradeLogView
        account={account}
        rawTrades={[trade()]}
        onSelectTrade={onSelect}
        onEditTrade={() => {}}
        onDeleteTrade={() => {}}
      />
    );
    const row = screen.getAllByRole('row').find((r) => r.textContent?.includes('EURUSD'))!;
    row.focus();
    await user.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('labels estimated P&L rather than implying it came from the broker', () => {
    render(
      <TradeLogView
        account={account}
        rawTrades={[trade({ brokerPnl: null })]}
        onSelectTrade={() => {}}
        onEditTrade={() => {}}
        onDeleteTrade={() => {}}
      />
    );
    // Either an explicit "est." marker or a tooltip title must be present.
    const est = screen.queryAllByTitle(/estimat/i);
    const text = screen.queryAllByText(/est\./i);
    expect(est.length + text.length).toBeGreaterThan(0);
  });
});

describe('Analytics and dashboard', () => {
  const trades = [
    trade({ id: 'w', brokerPnl: 200, exitReason: 'Take profit hit' }),
    trade({
      id: 'l',
      sn: 2,
      position: 'Sell',
      pair: 'GBPUSD',
      brokerPnl: -100,
      exitReason: 'Stop loss hit',
      entryDate: '2026-11-19',
      entryDatetime: '2026-11-19 09:00:00',
      fingerprint: 'fp-2',
    }),
  ];

  it('renders every analytics breakdown section for a populated account', () => {
    render(<AnalyticsView account={account} rawTrades={trades} />);
    for (const heading of [
      /currency pair/i,
      /per-trade setup/i,
      /trading session/i,
      /day of week/i,
      /direction bias/i,
      /exit reason audit/i,
    ]) {
      expect(screen.getByText(heading)).toBeInTheDocument();
    }
    // Profit factor / expectancy style stats must be present.
    expect(screen.getByText(/profit factor/i)).toBeInTheDocument();
  });

  it('handles the empty analytics state without NaN or Infinity leaking into the UI', () => {
    const { container } = render(<AnalyticsView account={account} rawTrades={[]} />);
    expect(container.textContent).not.toMatch(/NaN|Infinity/);
  });

  it('shows the account name and strategy on the dashboard', () => {
    render(
      <DashboardView account={account} rawTrades={trades} onSelectTrade={() => {}} onGoToImport={() => {}} />
    );
    expect(screen.getAllByText('Demo — London Test').length).toBeGreaterThan(0);
    expect(screen.getAllByText('London Breakout').length).toBeGreaterThan(0);
    expect(containerNeverSaysFirm(document.body)).toBe(true);
  });
});

function containerNeverSaysFirm(root: HTMLElement): boolean {
  const text = root.textContent || '';
  return !/Titan|TCM|prop firm|traders/i.test(text);
}

describe('First-run setup form', () => {
  const setupStatus = {
    dbMode: 'local_sqlite' as const,
    hasOwner: false,
    setupKeyRequired: false,
  };

  it('requires a strategy before it will even call the server', async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const { default: AuthGateway } = await import('@/components/AuthGateway');
    render(<AuthGateway status={setupStatus} />);

    await user.type(screen.getByLabelText(/your name/i), 'Jay');
    await user.type(screen.getByLabelText(/^password/i), 'a-very-long-password');
    await user.type(screen.getByLabelText(/confirm password/i), 'a-very-long-password');
    await user.type(screen.getByLabelText(/account name/i), 'Demo');
    await user.click(screen.getByRole('button', { name: /create owner & first account/i }));

    expect(await screen.findByText(/name the strategy you are testing/i)).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('renders a server-rejected empty strategy as a visible field error', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: 'Please correct the highlighted fields.',
              fieldErrors: {
                'account.strategyName':
                  'Name the strategy you are testing on this account. Every account needs exactly one strategy.',
              },
            }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          )
      )
    );
    const { default: AuthGateway } = await import('@/components/AuthGateway');
    render(<AuthGateway status={setupStatus} />);

    await user.type(screen.getByLabelText(/your name/i), 'Jay');
    await user.type(screen.getByLabelText(/^password/i), 'a-very-long-password');
    await user.type(screen.getByLabelText(/confirm password/i), 'a-very-long-password');
    await user.type(screen.getByLabelText(/account name/i), 'Demo');
    // A strategy is typed here, but the server still rejects it — the form must
    // show the mapped `account.*` error rather than swallowing it.
    await user.type(screen.getByLabelText(/strategy name/i), 'X');
    await user.click(screen.getByRole('button', { name: /create owner & first account/i }));

    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some((a) => /every account needs exactly one strategy/i.test(a.textContent || ''))).toBe(
      true
    );
  });
});
