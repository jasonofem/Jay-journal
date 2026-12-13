'use client';

import React, { useMemo } from 'react';
import { computeJournalMetrics } from '@/lib/trading-math';
import type {
  AccountContext,
  BreakdownRow,
  ComputedTrade,
  TradeRecord,
} from '@/lib/types';
import { Card, CardHeader, EmptyState, Money, StatTile } from './ui/primitives';
import { EquityCurveChart } from './Charts';

function buildGroupRows(
  closed: ComputedTrade[],
  keyFn: (t: ComputedTrade) => string
): BreakdownRow[] {
  const map = new Map<string, ComputedTrade[]>();
  for (const t of closed) {
    const k = keyFn(t);
    const arr = map.get(k) || [];
    arr.push(t);
    map.set(k, arr);
  }
  return Array.from(map.entries())
    .map(([label, list]) => {
      const wins = list.filter((t) => t.outcome === 'Win').length;
      const losses = list.filter((t) => t.outcome === 'Loss').length;
      const be = list.filter((t) => t.outcome === 'BE').length;
      const netPnl = list.reduce((s, t) => s + (t.netPnl ?? 0), 0);
      const gp = list.filter((t) => (t.netPnl ?? 0) > 0).reduce((s, t) => s + (t.netPnl ?? 0), 0);
      const gl = Math.abs(
        list.filter((t) => (t.netPnl ?? 0) < 0).reduce((s, t) => s + (t.netPnl ?? 0), 0)
      );
      return {
        label,
        trades: list.length,
        wins,
        losses,
        be,
        winRate: list.length > 0 ? (wins / list.length) * 100 : 0,
        netPnl,
        avgPnl: list.length > 0 ? netPnl / list.length : 0,
        profitFactor: gl > 0 ? gp / gl : gp > 0 ? null : 0,
      };
    })
    .sort((a, b) => b.netPnl - a.netPnl);
}

function BreakdownTable({
  title,
  description,
  rows,
  currency,
}: {
  title: string;
  description: string;
  rows: BreakdownRow[];
  currency: string;
}) {
  return (
    <Card className="overflow-hidden">
      <CardHeader title={title} description={description} />
      {rows.length === 0 ? (
        <EmptyState title="No closed trades yet" description="This breakdown fills in after a position closes." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-xs">
            <thead className="bg-[var(--jj-surface-sunken)] text-[10px] uppercase tracking-wider text-[var(--jj-text-muted)]">
              <tr>
                <th className="px-3 py-2">Segment</th>
                <th className="px-3 py-2 text-right">Trades</th>
                <th className="px-3 py-2 text-right">W / L / BE</th>
                <th className="px-3 py-2 text-right">Win %</th>
                <th className="px-3 py-2 text-right">PF</th>
                <th className="px-3 py-2 text-right">Avg P&L</th>
                <th className="px-3 py-2 text-right">Net P&L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--jj-border)]">
              {rows.map((r) => (
                <tr key={r.label} className="hover:bg-white/[0.02]">
                  <td className="px-3 py-2 font-medium text-[var(--jj-text)]">{r.label}</td>
                  <td className="px-3 py-2 text-right font-num text-[var(--jj-text-secondary)]">{r.trades}</td>
                  <td className="px-3 py-2 text-right font-num text-[var(--jj-text-muted)]">
                    <span className="text-[var(--jj-positive)]">{r.wins}</span> /{' '}
                    <span className="text-[var(--jj-negative)]">{r.losses}</span> /{' '}
                    <span className="text-[var(--jj-warning)]">{r.be}</span>
                  </td>
                  <td className="px-3 py-2 text-right font-num text-[var(--jj-text-secondary)]">{r.winRate.toFixed(1)}%</td>
                  <td className="px-3 py-2 text-right font-num text-[var(--jj-accent)]">
                    {r.profitFactor === null ? '∞' : r.profitFactor.toFixed(2)}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Money value={r.avgPnl} currency={currency} />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Money value={r.netPnl} currency={currency} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export default function AnalyticsView({
  account,
  rawTrades,
}: {
  account: AccountContext;
  rawTrades: TradeRecord[];
}) {
  const { computedTrades, metrics } = useMemo(
    () =>
      computeJournalMetrics(rawTrades, {
        initialCapital: account.initialCapital,
        defaultRiskPct: account.defaultRiskPct,
        breakevenThreshold: account.breakevenThreshold,
        dailyLossLimitPct: account.dailyLossLimitPct,
        timezoneOffsetHours: account.timezoneOffsetHours,
      }),
    [rawTrades, account]
  );

  const closedTrades = useMemo(
    () => computedTrades.filter((t) => t.outcome !== 'Open'),
    [computedTrades]
  );

  const bySide = useMemo(() => buildGroupRows(closedTrades, (t) => t.position), [closedTrades]);
  const byExitReason = useMemo(
    () => buildGroupRows(closedTrades, (t) => t.exitReason || 'Not tagged'),
    [closedTrades]
  );
  const byTimeframe = useMemo(
    () => buildGroupRows(closedTrades, (t) => t.timeframe || 'Not tagged'),
    [closedTrades]
  );

  const bestRr = useMemo(() => {
    const withRr = closedTrades.filter((t) => t.realizedRr !== null);
    if (!withRr.length) return null;
    return [...withRr].sort((a, b) => (b.realizedRr ?? 0) - (a.realizedRr ?? 0))[0];
  }, [closedTrades]);

  const avgR = useMemo(() => {
    const withRr = closedTrades.filter((t) => t.realizedRr !== null);
    if (!withRr.length) return null;
    return withRr.reduce((s, t) => s + (t.realizedRr || 0), 0) / withRr.length;
  }, [closedTrades]);

  const estimatedCount = closedTrades.filter((t) => t.pnlSource === 'estimated').length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-6">
        <StatTile label="Closed trades" value={metrics.closedCount} />
        <StatTile
          label="Average R"
          value={avgR !== null ? `${avgR >= 0 ? '+' : ''}${avgR.toFixed(2)}R` : '—'}
          sub="Realized R per closed trade"
        />
        <StatTile
          label="Best R"
          value={bestRr?.realizedRr != null ? `${bestRr.realizedRr >= 0 ? '+' : ''}${bestRr.realizedRr.toFixed(2)}R` : '—'}
          sub={bestRr ? `${bestRr.pair} · #${bestRr.sn}` : undefined}
        />
        <StatTile
          label="Profit factor"
          value={metrics.profitFactorInfinite ? '∞' : metrics.profitFactor !== null ? metrics.profitFactor.toFixed(2) : '—'}
        />
        <StatTile
          label="Expectancy"
          value={<Money value={metrics.expectancy} currency={account.currency} />}
          sub="Net P&L per closed trade"
        />
        <StatTile
          label="Max drawdown"
          value={`${metrics.maxDrawdownPct.toFixed(2)}%`}
          sub={<Money value={-metrics.maxDrawdown} currency={account.currency} showPlus={false} />}
        />
      </div>

      {estimatedCount > 0 ? (
        <div className="rounded-lg border border-[var(--jj-border)] bg-[var(--jj-surface)] px-3 py-2 text-[11px] text-[var(--jj-text-muted)]">
          {estimatedCount} closed trade{estimatedCount === 1 ? '' : 's'} have P&amp;L marked{' '}
          <span className="font-semibold text-[var(--jj-warning)]">estimated</span> — calculated from
          entry/exit prices, not reported by the broker. Those numbers are not broker-verified.
        </div>
      ) : null}

      <Card>
        <CardHeader title="Equity curve" description="Closed-trade balance for this account" />
        <div className="p-3 sm:p-4">
          <EquityCurveChart
            points={metrics.equityCurve}
            initialCapital={account.initialCapital}
            currency={account.currency}
          />
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <BreakdownTable title="By currency pair" description="Net P&L per instrument" rows={metrics.byPair} currency={account.currency} />
        <BreakdownTable title="By per-trade setup" description="The trade-level setup tag (separate from the account strategy)" rows={metrics.bySetup} currency={account.currency} />
        <BreakdownTable title="By trading session" description="Session tagging uses this account's timezone" rows={metrics.bySession} currency={account.currency} />
        <BreakdownTable title="By day of week" description="Where the week's edge actually is" rows={metrics.byWeekday} currency={account.currency} />
        <BreakdownTable title="Direction bias" description="Long vs short performance" rows={bySide} currency={account.currency} />
        <BreakdownTable title="Exit reason audit" description="How positions actually closed" rows={byExitReason} currency={account.currency} />
        <BreakdownTable title="By timeframe" description="Timeframe recorded on each trade" rows={byTimeframe} currency={account.currency} />
        <Card className="overflow-hidden">
          <CardHeader title="Realized R distribution" description="How outcomes cluster around your risk" />
          <div className="p-4">
            {metrics.rrBuckets.every((b) => b.count === 0) ? (
              <EmptyState title="No realized R yet" description="Add a stop loss to closed trades to measure R multiples." />
            ) : (
              <ul className="space-y-2">
                {metrics.rrBuckets.map((b) => {
                  const max = Math.max(...metrics.rrBuckets.map((x) => x.count), 1);
                  return (
                    <li key={b.label} className="flex items-center gap-2 text-xs">
                      <span className="w-28 shrink-0 text-[var(--jj-text-muted)]">{b.label}</span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--jj-surface-sunken)]">
                        <span
                          className="block h-full rounded-full bg-[var(--jj-accent)]/70"
                          style={{ width: `${Math.max((b.count / max) * 100, b.count > 0 ? 4 : 0)}%` }}
                        />
                      </span>
                      <span className="w-8 shrink-0 text-right font-num text-[var(--jj-text-secondary)]">{b.count}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
