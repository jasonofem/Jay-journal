'use client';

import React, { useMemo, useState } from 'react';
import { AlertTriangle, ChevronRight, Download, Search, Trash2 } from 'lucide-react';
import { computeJournalMetrics } from '@/lib/trading-math';
import type { AccountContext, ComputedTrade, TradeRecord } from '@/lib/types';
import { formatPrice } from '@/lib/format';
import { Badge, Button, Card, EmptyState, Money, cx } from './ui/primitives';

type StatusTab = 'all' | 'closed' | 'open' | 'qc';

export default function TradeLogView({
  account,
  rawTrades,
  onSelectTrade,
  onEditTrade,
  onDeleteTrade,
}: {
  account: AccountContext;
  rawTrades: TradeRecord[];
  onSelectTrade: (t: ComputedTrade) => void;
  onEditTrade: (t: ComputedTrade) => void;
  onDeleteTrade: (t: ComputedTrade) => void;
}) {
  const [tab, setTab] = useState<StatusTab>('all');
  const [search, setSearch] = useState('');

  const { computedTrades } = useMemo(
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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...computedTrades]
      .sort((a, b) => b.entryDatetime.localeCompare(a.entryDatetime) || b.sn - a.sn)
      .filter((t) => {
        if (tab === 'closed' && t.outcome === 'Open') return false;
        if (tab === 'open' && t.outcome !== 'Open') return false;
        if (tab === 'qc' && t.flags.length === 0) return false;
        if (q) {
          const hay = `${t.pair} ${t.effectiveSetup} ${t.session} ${t.brokerTicket || ''} ${t.notes || ''} ${t.mistakes || ''} ${t.exitReason || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [computedTrades, tab, search]);

  const closedCount = computedTrades.filter((t) => t.outcome !== 'Open').length;
  const openCount = computedTrades.filter((t) => t.outcome === 'Open').length;
  const qcCount = computedTrades.filter((t) => t.flags.length > 0).length;

  function downloadJsonBackup() {
    const payload = {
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
      trades: rawTrades,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `JayJournal_${account.accountName.replace(/[^a-z0-9]+/gi, '_')}_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-3">
      <Card className="flex flex-wrap items-center justify-between gap-3 p-3">
        <div role="tablist" aria-label="Trade status" className="flex flex-wrap items-center gap-1">
          {(
            [
              ['all', `All (${computedTrades.length})`],
              ['closed', `Closed (${closedCount})`],
              ['open', `Open (${openCount})`],
              ['qc', `Quality flags (${qcCount})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cx(
                'rounded-lg px-2.5 py-1.5 text-xs transition-colors',
                tab === id
                  ? 'bg-[var(--jj-accent-soft)] font-semibold text-[var(--jj-accent)]'
                  : 'text-[var(--jj-text-secondary)] hover:bg-white/[0.05]'
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-1 flex-wrap items-center justify-end gap-2 sm:flex-nowrap">
          <div className="relative min-w-[180px] flex-1 sm:w-64 sm:flex-none">
            <Search
              className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--jj-text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search pair, setup, ticket, notes…"
              aria-label="Search trades"
              className="jj-input pl-8"
            />
          </div>
          <Button
            variant="secondary"
            onClick={downloadJsonBackup}
            disabled={rawTrades.length === 0}
            title={`Download a JSON backup of ${account.accountName}`}
          >
            <Download className="h-3.5 w-3.5 text-[var(--jj-accent)]" /> JSON
          </Button>
          <a
            href={`/api/export/excel?accountId=${encodeURIComponent(account.id)}`}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--jj-border-strong)] bg-[var(--jj-surface-raised)] px-3 py-1.5 text-xs text-[var(--jj-text)] transition-colors hover:border-[var(--jj-accent-border)]"
            title={`Download the Excel workbook for ${account.accountName}`}
          >
            <Download className="h-3.5 w-3.5 text-[var(--jj-accent)]" /> Excel
          </a>
        </div>
      </Card>

      <Card className="overflow-hidden">
        {filtered.length === 0 ? (
          <EmptyState
            title={rawTrades.length === 0 ? 'No trades in this account yet' : 'No trades match this view'}
            description={
              rawTrades.length === 0
                ? `Trades you log or import into “${account.accountName}” will appear here — they stay tied to this account and its strategy.`
                : 'Adjust the status tab or search text.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1040px] text-left text-xs">
              <thead className="sticky top-0 z-10 bg-[var(--jj-surface-sunken)] text-[10px] uppercase tracking-wider text-[var(--jj-text-muted)]">
                <tr>
                  <th className="px-3 py-2.5">S/N</th>
                  <th className="px-3 py-2.5">Entry</th>
                  <th className="px-3 py-2.5">Pair</th>
                  <th className="px-3 py-2.5">Side</th>
                  <th className="px-3 py-2.5">Setup / session</th>
                  <th className="px-3 py-2.5 text-right">Lots</th>
                  <th className="px-3 py-2.5 text-right">Entry / SL / TP</th>
                  <th className="px-3 py-2.5 text-right">Exit</th>
                  <th className="px-3 py-2.5 text-right">R</th>
                  <th className="px-3 py-2.5 text-right">Net P&L</th>
                  <th className="px-3 py-2.5">Outcome</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--jj-border)]">
                {filtered.map((t) => (
                  <tr
                    key={t.id}
                    tabIndex={0}
                    className="cursor-pointer hover:bg-white/[0.03] focus:bg-white/[0.04]"
                    onClick={() => onSelectTrade(t)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') onSelectTrade(t);
                    }}
                    aria-label={`Trade ${t.sn}, ${t.pair}, ${t.outcome}`}
                  >
                    <td className="px-3 py-2.5 font-num text-[var(--jj-text-muted)]">
                      {t.sn}
                      {t.brokerTicket ? (
                        <div className="text-[9px] text-[var(--jj-text-muted)]">#{t.brokerTicket}</div>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-num text-[var(--jj-text-secondary)]">
                      {t.entryDate}
                      <div className="text-[10px] text-[var(--jj-text-muted)]">{t.entryTime}</div>
                    </td>
                    <td className="px-3 py-2.5 font-num font-semibold text-[var(--jj-text)]">{t.pair}</td>
                    <td className="px-3 py-2.5">
                      <Badge tone={t.position === 'Buy' ? 'positive' : 'negative'}>{t.position}</Badge>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="max-w-[150px] truncate text-[var(--jj-text-secondary)]">{t.effectiveSetup}</div>
                      <div className="text-[10px] text-[var(--jj-text-muted)]">
                        {t.session}
                        {t.timeframe ? ` · ${t.timeframe}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-num">{t.lots.toFixed(2)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-num">
                      <div className="text-[var(--jj-text)]">{formatPrice(t.entryPrice, t.pair)}</div>
                      <div className="text-[10px] text-[var(--jj-text-muted)]">
                        {t.stopLoss ? formatPrice(t.stopLoss, t.pair) : 'No SL'} / {t.takeProfit ? formatPrice(t.takeProfit, t.pair) : '—'}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-num">
                      {t.outcome === 'Open' ? (
                        <Badge tone="info">Open</Badge>
                      ) : (
                        <>
                          <div className="text-[var(--jj-text)]">{formatPrice(t.exitPrice, t.pair)}</div>
                          <div className="text-[10px] text-[var(--jj-text-muted)]">{t.durationLabel}</div>
                        </>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-num text-[var(--jj-accent)]">
                      {t.realizedRr !== null ? `${t.realizedRr >= 0 ? '+' : ''}${t.realizedRr.toFixed(2)}R` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <Money value={t.netPnl} currency={account.currency} />
                      {t.pnlSource === 'estimated' ? (
                        <span
                          className="ml-1 align-middle text-[10px] font-medium uppercase tracking-wide text-[var(--jj-text-muted)]"
                          title="Estimated from price movement × lot size — this trade has no broker-reported P&L."
                        >
                          est.
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1">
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
                        {t.flags.length > 0 ? (
                          <span title={t.flags.map((f) => f.message).join(' | ')}>
                            <AlertTriangle className="h-3.5 w-3.5 text-[var(--jj-warning)]" aria-label={`${t.flags.length} quality flags`} />
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => onEditTrade(t)}
                        className="mr-2 text-[11px] font-medium text-[var(--jj-accent)] hover:underline"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteTrade(t)}
                        aria-label={`Delete trade ${t.sn}`}
                        className="text-[var(--jj-text-muted)] hover:text-[var(--jj-negative)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <ChevronRight className="ml-1 inline h-3.5 w-3.5 text-[var(--jj-text-muted)]" aria-hidden="true" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
