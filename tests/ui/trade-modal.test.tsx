import React from 'react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TradeFormModal } from '@/components/TradeModal';
import type { AccountContext } from '@/lib/types';

const account: AccountContext = {
  id: 'acct-a',
  accountId: 'acct-a',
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
  createdAt: '2026-11-01T00:00:00Z',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Trade form modal', () => {
  it('submits the account id with a manual trade', async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.fn(
      async () =>
        new Response(JSON.stringify({ trade: { id: 'new' } }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        })
    );
    vi.stubGlobal('fetch', fetchSpy);
    const onSaved = vi.fn();

    render(<TradeFormModal account={account} onClose={() => {}} onSaved={onSaved} />);

    // The form must be submittable with the defaults alone (no hidden native
    // validation deadlock) as soon as the mandatory prices are filled in.
    await user.type(screen.getByLabelText(/entry price/i), '1.0842');
    await user.click(screen.getByRole('button', { name: /record trade|save changes/i }));

    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/trades');
    const body = JSON.parse(String(init.body));
    expect(body.accountId).toBe('acct-a');
    expect(body.pair).toBe('EURUSD');
    expect(body.entryPrice).toBeCloseTo(1.0842, 4);
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });

  it('treats blank exit fields as an open position', async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.fn(
      async () =>
        new Response(JSON.stringify({ trade: { id: 'new' } }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        })
    );
    vi.stubGlobal('fetch', fetchSpy);

    render(<TradeFormModal account={account} onClose={() => {}} onSaved={() => {}} />);
    await user.type(screen.getByLabelText(/entry price/i), '1.0842');
    await user.click(screen.getByRole('button', { name: /record trade|save changes/i }));

    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    const [, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.exitDate ?? null).toBeNull();
    expect(body.exitPrice ?? null).toBeNull();
  });

  it('blocks an exit price without an exit date before hitting the network', async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    render(<TradeFormModal account={account} onClose={() => {}} onSaved={() => {}} />);
    await user.type(screen.getByLabelText(/entry price/i), '1.0842');
    await user.type(screen.getByLabelText(/exit price/i), '1.0900');
    await user.click(screen.getByRole('button', { name: /record trade|save changes/i }));

    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some((a) => /exit date/i.test(a.textContent || ''))).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('never renders Titan/TCM branding', async () => {
    vi.stubGlobal('fetch', vi.fn());
    render(<TradeFormModal account={account} onClose={() => {}} onSaved={() => {}} />);
    expect(document.body.textContent).not.toMatch(/Titan|TCM|prop firm/i);
  });
});
