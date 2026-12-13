'use client';

import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Flame,
  Plus,
  ShieldAlert,
  Target,
} from 'lucide-react';
import {
  DAYS_OF_WEEK,
  TRADING_SESSIONS,
  computeJournalMetrics,
  formatDurationMinutes,
} from '@/lib/trading-math';
import type { AccountContext, ComputedTrade, DashboardFilters, TradeRecord } from '@/lib/types';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  DirectionGlyph,
  EmptyState,
  Money,
  StatTile,
  cx,
} from './ui/primitives';
import {
  DailyPnlChart,
  EquityCurveChart,
  HorizontalBreakdownBars,
  OutcomeDonut,
  buildDailyPnlSeries,
} from './Charts';

const ALL = 'ALL';

export default function DashboardView({
  account,
  rawTrades,
  onSelectTrade,
  onGoToImport,
}: {
  account: AccountContext;
  rawTrades: TradeRecord[];
  onSelectTrade: (t: ComputedTrade) => void;
  onGoToImport: () => void;
}) {
  const [filters, setFilters] = useState<DashboardFilters>({
    pair: ALL,
    weekday: ALL,
    session: ALL,
    setup: ALL,
    dateFrom: '',
    dateTo: '',
  });

  const availablePairs = useMemo(
    () => Array.from(new Set(rawTrades.map((t) => t.pair))).sort(),
    [rawTrades]
  );
  const availableSetups = useMemo(
    () => Array.from(new Set(rawTrades.map((t) => (t.setup === 'Other' && t.customSetup ? t.customSetup : t.setup)))).sort(),
    [rawTrades]
  );

  const filteredRaw = useMemo(() => {
    return rawTrades.filter((t) => {
      const setup = t.setup === 'Other' && t.customSetup ? t.customSetup : t.setup;
      if (filters.pair !== ALL && t.pair !== filters.pair) return false;
      if (filters.weekday !== ALL && t.dayOfWeek !== filters.weekday) return false;
      if (filters.session !== ALL && t.session !== filters.session) return false;
      if (filters.setup !== ALL && setup !== filters.setup) return false;
      if (filters.dateFrom && t.entryDate < filters.dateFrom) return false;
      if (filters.dateTo && t.entryDate > filters.dateTo) return false;
      return true;
    });
  }, [rawTrades, filters]);

  const { computedTrades, metrics } = useMemo(
    () =>
      computeJournalMetrics(filteredRaw, {
        initialCapital: account.initialCapital,
        defaultRiskPct: account.defaultRiskPct,
        breakevenThreshold: account.breakevenThreshold,
        dailyLossLimitPct: account.dailyLossLimitPct,
        timezoneOffsetHours: account.timezoneOffsetHours,
      }),
    [filteredRaw, account]
  );

  const extra = useMemo(() => {
    const closed = computedTrades.filter((t) => t.outcome !== 'Open');
    const withDuration = closed.filter((t) => t.durationMinutes !== null);
    const avgDuration =
      withDuration.length > 0
        ? withDuration.reduce((s, t) => s + (t.durationMinutes || 0), 0) / withDuration.length
        : null;
    const qcFlags = computedTrades.reduce((s, t) => s + t.flags.length, 0);
    const noSl = computedTrades.filter((t) => t.stopLoss === null || t.stopLoss <= 0).length;

    // streak
    const sorted = [...closed].sort((a, b) =>
      (a.exitDatetime || a.entryDatetime).localeCompare(b.exitDatetime || b.entryDatetime)
    );
    let streakType: 'Win' | 'Loss' | null = null;
    let streakCount = 0;
    for (let i = sorted.length - 1; i >= 0; i--) {
      const o = sorted[i].outcome;
      if (o === 'BE') break;
      if (streakType === null) {
        streakType = o === 'Win' ? 'Win' : 'Loss';
        streakCount = 1;
      } else if ((o === 'Win' ? 'Win' : 'Loss') === streakType) {
        streakCount++;
      } else break;
    }
    let maxWin = 0;
    let maxLoss = 0;
    let run = 0;
    let runType: 'Win' | 'Loss' | null = null;
    for (const t of sorted) {
      if (t.outcome === 'BE') {
        run = 0;
        runType = null;
        continue;
      }
      const type = t.outcome === 'Win' ? 'Win' : 'Loss';
      if (type === runType) run++;
      else {
        runType = type;
        run = 1;
      }
      if (type === 'Win') maxWin = Math.max(maxWin, run);
      else maxLoss = Math.max(maxLoss, run);
    }

    return { avgDuration, qcFlags, noSl, streakType, streakCount, maxWin, maxLoss };
  }, [computedTrades]);

  const recentTrades = useMemo(
    () =>
      [...computedTrades]
        .sort(
          (a, b) =>
            (b.exitDatetime || b.entryDatetime).localeCompare(
              a.exitDatetime || a.entryDatetime
            ) || b.sn - a.sn
        )
        .slice(0, 8),
    [computedTrades]
  );

  const dailySeries = useMemo(() => buildDailyPnlSeries(computedTrades), [computedTrades]);
  const hasTrades = rawTrades.length > 0;
  const hasClosed = metrics.closedCount > 0;

  const filtersActive =
    filters.pair !== ALL ||
    filters.weekday !== ALL ||
    filters.session !== ALL ||
    filters.setup !== ALL ||
    Boolean(filters.dateFrom) ||
    Boolean(filters.dateTo);

  return (
    <div className="space-y-4">
      {/* Filter bar */}
      <Card className="p-3">
        <div className="flex flex-wrap items-end gap-2">
          <FilterSelect
            label="Pair"
            value={filters.pair}
            onChange={(v) => setFilters((f) => ({ ...f, pair: v }))}
            options={availablePairs}
          />
          <FilterSelect
            label="Weekday"
            value={filters.weekday}
            onChange={(v) => setFilters((f) => ({ ...f, weekday: v }))}
            options={[...DAYS_OF_WEEK]}
          />
          <FilterSelect
            label="Session"
            value={filters.session}
            onChange={(v) => setFilters((f) => ({ ...f, session: v }))}
            options={[...TRADING_SESSIONS]}
          />
          <FilterSelect
            label="Setup"
            value={filters.setup}
            onChange={(v) => setFilters((f) => ({ ...f, setup: v }))}
            options={availableSetups}
          />
          <div>
            <label className="jj-label" htmlFor="filter-from">
              From
            </label>
            <input
              id="filter-from"
              type="date"
              className="jj-input w-[140px] font-num"
              value={filters.dateFrom}
              onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value }))}
            />
          </div>
          <div>
            <label className="jj-label" htmlFor="filter-to">
              To
            </label>
            <input
              id="filter-to"
              type="date"
              className="jj-input w-[140px] font-num"
              value={filters.dateTo}
              onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value }))}
            />
          </div>
          {filtersActive ? (
            <Button
              variant="ghost"
              onClick={() =>
                setFilters({ pair: ALL, weekday: ALL, session: ALL, setup: ALL, dateFrom: '', dateTo: '' })
              }
            >
              Clear filters
            </Button>
          ) : null}
          <span className="ml-auto font-num text-[11px] text-[var(--jj-text-muted)]">
            {filteredRaw.length} / {rawTrades.length} trades
          </span>
        </div>
      </Card>

      {!hasTrades ? (
        <Card>
          <EmptyState
            icon={<Target className="h-7 w-7" />}
            title={`${account.accountName} has no trades yet`}
            description={`This account is testing “${account.strategyName}”. Log a trade in the Trade Log tab, or import an MT4/MT5 statement to populate the dashboard.`}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="primary" onClick={onGoToImport}>
                  Import a broker report
                </Button>
              </div>
            }
          />
        </Card>
      ) : null}

      {/* KPI grid */}
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-6">
        <StatTile
          label="Current equity"
          value={<Money value={metrics.currentEquity} currency={account.currency} signed={false} />}
          sub={`Start ${account.currency} ${account.initialCapital.toLocaleString('en-US')}`}
          tone={metrics.totalNetPnl >= 0 ? 'positive' : 'negative'}
        />
        <StatTile
          label="Net P&L"
          value={<Money value={metrics.totalNetPnl} currency={account.currency} />}
          sub={
            <span className="inline-flex items-center gap-1">
              <DirectionGlyph value={metrics.totalNetPnl} /> ROI {metrics.roiPct.toFixed(2)}%
            </span>
          }
          tone={metrics.totalNetPnl >= 0 ? 'positive' : 'negative'}
        />
        <StatTile
          label="Win rate"
          value={metrics.winRate !== null ? `${metrics.winRate.toFixed(1)}%` : '—'}
          sub={`${metrics.wins}W / ${metrics.losses}L / ${metrics.breakeven}BE`}
        />
        <StatTile
          label="Profit factor"
          value={
            metrics.profitFactorInfinite
              ? '∞'
              : metrics.profitFactor !== null
                ? metrics.profitFactor.toFixed(2)
                : '—'
          }
          sub={`Expectancy ${
            metrics.expectancy !== null
              ? `${account.currency} ${metrics.expectancy.toFixed(2)}`
              : '—'
          }`}
        />
        <StatTile
          label="Max drawdown"
          value={<Money value={-metrics.maxDrawdown} currency={account.currency} showPlus={false} />}
          sub={`${metrics.maxDrawdownPct.toFixed(2)}% from peak`}
          tone={metrics.maxDrawdown > 0 ? 'warning' : 'neutral'}
        />
        <StatTile
          label="Today vs loss limit"
          value={<Money value={metrics.todayPnl} currency={account.currency} />}
          sub={
            metrics.dllBreachedToday
              ? `Limit breached (${account.dailyLossLimitPct}%)`
              : `${metrics.todayLossPct.toFixed(2)}% of ${account.dailyLossLimitPct}% limit`
          }
          tone={metrics.dllBreachedToday ? 'negative' : 'neutral'}
        />
      </div>

      {metrics.dllBreachedToday ? (
        <Alert tone="error" title="Daily loss limit reached for this account">
          Today’s realised loss is {metrics.todayLossPct.toFixed(2)}%, at or beyond this account’s{' '}
          {account.dailyLossLimitPct}% limit. Jay Journal is a record, not a broker-side brake — stop
          trading manually if that is your rule.
        </Alert>
      ) : null}

      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
        <StatTile label="Closed trades" value={metrics.closedCount} />
        <StatTile label="Open positions" value={metrics.openCount} />
        <StatTile
          label="Largest win / loss"
          value={
            <span className="flex items-center gap-1.5 text-sm">
              <Money value={metrics.largestWin} currency={account.currency} />
              <span className="text-[var(--jj-text-muted)]">/</span>
              <Money value={metrics.largestLoss} currency={account.currency} />
            </span>
          }
        />
        <StatTile
          label="Plan adherence"
          value={metrics.planAdherencePct !== null ? `${metrics.planAdherencePct.toFixed(0)}%` : '—'}
          sub={
            <span className="inline-flex items-center gap-1">
              <Flame className="h-3 w-3 text-[var(--jj-accent)]" />
              {extra.streakType ? `${extra.streakCount} ${extra.streakType} streak` : 'No streak'}
            </span>
          }
        />
      </div>

      {hasClosed ? (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader
                title="Equity curve"
                description={`Cumulative closed-trade balance, starting at ${account.currency} ${account.initialCapital.toLocaleString('en-US')}`}
                action={
                  <Badge tone="neutral" title="Highest equity reached">
                    Peak {account.currency} {(account.initialCapital + metrics.totalNetPnl + metrics.maxDrawdown).toFixed(2)}
                  </Badge>
                }
              />
              <div className="p-3 sm:p-4">
                <EquityCurveChart
                  points={metrics.equityCurve}
                  initialCapital={account.initialCapital}
                  currency={account.currency}
                />
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Outcome mix"
                description={`Breakeven band ±${account.currency} ${account.breakevenThreshold}`}
              />
              <div className="p-4">
                <OutcomeDonut
                  wins={metrics.wins}
                  losses={metrics.losses}
                  be={metrics.breakeven}
                />
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader title="Daily net P&L" description="Realised outcome by closing date" />
              <div className="p-4">
                <DailyPnlChart days={dailySeries} currency={account.currency} />
              </div>
            </Card>
            <Card>
              <CardHeader title="By pair" description="Top instruments by net P&L" />
              <div className="p-4">
                <HorizontalBreakdownBars rows={metrics.byPair} currency={account.currency} />
              </div>
            </Card>
            <Card>
              <CardHeader title="By session" description="Asian · Tokyo · London · New York" />
              <div className="p-4">
                <HorizontalBreakdownBars rows={metrics.bySession} currency={account.currency} />
              </div>
            </Card>
          </div>

          <Alert tone={metrics.totalNetPnl >= 0 ? 'success' : 'warning'} title="What the data says">
            {metrics.insightSummary}
            {extra.qcFlags > 0 ? (
              <span className="mt-1 flex items-center gap-1.5 text-[var(--jj-text-muted)]">
                <AlertTriangle className="h-3.5 w-3.5 text-[var(--jj-warning)]" />
                {extra.qcFlags} quality flag{extra.qcFlags === 1 ? '' : 's'} across this slice
                {extra.noSl > 0 ? ` · ${extra.noSl} trade(s) without a stop loss` : ''}.
              </span>
            ) : null}
          </Alert>
        </>
      ) : hasTrades ? (
        <Card>
          <EmptyState
            icon={<Activity className="h-6 w-6" />}
            title="Every trade here is still open"
            description="Charts and outcome analytics appear as soon as the first position is closed — import a fresh report to capture its exit."
          />
        </Card>
      ) : null}

      {/* Recent trades */}
      <Card className="overflow-hidden">
        <CardHeader
          title="Recent executions"
          description="Click a row to inspect the full record"
          action={
            <span className="flex items-center gap-2 text-[11px] text-[var(--jj-text-muted)]">
              <ShieldAlert className="h-3.5 w-3.5" /> {account.accountName}
            </span>
          }
        />
        {recentTrades.length === 0 ? (
          <EmptyState
            title="No trades to show"
            description="Log or import a trade for this account to see it here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="bg-[var(--jj-surface-sunken)] text-[10px] uppercase tracking-wider text-[var(--jj-text-muted)]">
                <tr>
                  <th className="px-3 py-2">#</th>
                  <th className="px-3 py-2">Entry</th>
                  <th className="px-3 py-2">Pair</th>
                  <th className="px-3 py-2">Side</th>
                  <th className="px-3 py-2">Setup</th>
                  <th className="px-3 py-2 text-right">R</th>
                  <th className="px-3 py-2 text-right">Net P&L</th>
                  <th className="px-3 py-2">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--jj-border)]">
                {recentTrades.map((t) => (
                  <tr
                    key={t.id}
                    tabIndex={0}
                    role="button"
                    aria-label={`Inspect trade ${t.sn} ${t.pair}`}
                    onClick={() => onSelectTrade(t)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectTrade(t);
                      }
                    }}
                    className="cursor-pointer hover:bg-white/[0.03]"
                  >
                    <td className="px-3 py-2 font-num text-[var(--jj-text-muted)]">{t.sn}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-num text-[var(--jj-text-secondary)]">
                      {t.entryDate} <span className="text-[var(--jj-text-muted)]">{t.entryTime.slice(0, 5)}</span>
                    </td>
                    <td className="px-3 py-2 font-num font-semibold text-[var(--jj-text)]">{t.pair}</td>
                    <td className="px-3 py-2">
                      <Badge tone={t.position === 'Buy' ? 'positive' : 'negative'}>{t.position}</Badge>
                    </td>
                    <td className="max-w-[160px] truncate px-3 py-2 text-[var(--jj-text-secondary)]">
                      {t.effectiveSetup}
                    </td>
                    <td className="px-3 py-2 text-right font-num text-[var(--jj-accent)]">
                      {t.realizedRr !== null ? `${t.realizedRr >= 0 ? '+' : ''}${t.realizedRr.toFixed(2)}R` : '—'}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <Money value={t.netPnl} currency={account.currency} />
                    </td>
                    <td className="px-3 py-2">
                      <Badge
                        tone={
                          t.outcome === 'Win'
                            ? 'positive'
                            : t.outcome === 'Loss'
                              ? 'negative'
                              : t.outcome === 'BE'
                                ? 'warning'
                                : 'info'
                        }
                      >
                        {t.outcome}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-[var(--jj-border)] px-4 py-2.5 text-[11px] text-[var(--jj-text-muted)]">
          <span className="flex items-center gap-1.5">
            <Plus className="h-3 w-3" /> Avg hold {formatDurationMinutes(extra.avgDuration)}
          </span>
          <button
            type="button"
            onClick={onGoToImport}
            className="inline-flex items-center gap-1 font-semibold text-[var(--jj-accent)] hover:underline"
          >
            Import report <ArrowRight className="h-3 w-3" />
          </button>
        </div>
      </Card>
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: string[];
}) {
  const id = `filter-${label.toLowerCase()}`;
  return (
    <div>
      <label className="jj-label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className={cx('jj-input w-[130px]', value !== ALL && 'border-[var(--jj-accent-border)]')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value={ALL}>All</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </div>
  );
}
