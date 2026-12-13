'use client';

import React, { useState } from 'react';
import { AlertTriangle, Save, Trash2, X } from 'lucide-react';
import {
  EMOTIONS,
  EXIT_REASONS,
  FOLLOWED_PLAN_OPTIONS,
  MARKET_CONDITIONS,
  PAIRS,
  SETUPS,
  TIMEFRAMES,
  TRADING_SESSIONS,
} from '@/lib/trading-math';
import type {
  AccountContext,
  ComputedTrade,
  PositionSide,
  TradeInput,
  TradingSession,
} from '@/lib/types';
import { formatPrice, formatR } from '@/lib/format';
import { Alert, Badge, Button, Field, Money, cx } from './ui/primitives';

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--jj-text-muted)]">
      {children}
    </h3>
  );
}

export function TradeFormModal({
  account,
  initialTrade,
  onClose,
  onSaved,
}: {
  account: AccountContext;
  initialTrade?: ComputedTrade | null;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const isEdit = Boolean(initialTrade);
  const today = new Date().toISOString().slice(0, 10);
  const nowHm = new Date().toISOString().slice(11, 16);

  const [pair, setPair] = useState(initialTrade?.pair || 'EURUSD');
  const [position, setPosition] = useState<PositionSide>(initialTrade?.position || 'Buy');
  const [setup, setSetup] = useState(initialTrade?.setup || SETUPS[0]);
  const [customSetup, setCustomSetup] = useState(initialTrade?.customSetup || '');
  const [entryDate, setEntryDate] = useState(initialTrade?.entryDate || today);
  const [entryTime, setEntryTime] = useState(initialTrade?.entryTime?.slice(0, 5) || nowHm);
  const [session, setSession] = useState<TradingSession>(initialTrade?.session || 'London');
  const [lots, setLots] = useState(String(initialTrade?.lots ?? '0.50'));
  const [riskAmount, setRiskAmount] = useState(
    initialTrade?.riskAmount != null ? String(initialTrade.riskAmount) : ''
  );
  const [entryPrice, setEntryPrice] = useState(initialTrade?.entryPrice ? String(initialTrade.entryPrice) : '');
  const [stopLoss, setStopLoss] = useState(initialTrade?.stopLoss ? String(initialTrade.stopLoss) : '');
  const [takeProfit, setTakeProfit] = useState(initialTrade?.takeProfit ? String(initialTrade.takeProfit) : '');
  const [exitPrice, setExitPrice] = useState(initialTrade?.exitPrice ? String(initialTrade.exitPrice) : '');
  const [exitDate, setExitDate] = useState(initialTrade?.exitDate || '');
  const [exitTime, setExitTime] = useState(initialTrade?.exitTime?.slice(0, 5) || '');
  const [exitReason, setExitReason] = useState(initialTrade?.exitReason || '');
  const [commission, setCommission] = useState(String(initialTrade?.commission ?? '0'));
  const [swap, setSwap] = useState(String(initialTrade?.swap ?? '0'));
  const [brokerPnl, setBrokerPnl] = useState(
    initialTrade?.brokerPnl != null ? String(initialTrade.brokerPnl) : ''
  );
  const [followedPlan, setFollowedPlan] = useState(initialTrade?.followedPlan || 'Yes');
  const [marketCondition, setMarketCondition] = useState(initialTrade?.marketCondition || 'Trending');
  const [timeframe, setTimeframe] = useState(initialTrade?.timeframe || 'H1');
  const [emotion, setEmotion] = useState(initialTrade?.emotion || EMOTIONS[1]);
  const [brokerTicket, setBrokerTicket] = useState(initialTrade?.brokerTicket || '');
  const [beforeScreenshot, setBeforeScreenshot] = useState(initialTrade?.beforeScreenshot || '');
  const [afterScreenshot, setAfterScreenshot] = useState(initialTrade?.afterScreenshot || '');
  const [mistakes, setMistakes] = useState(initialTrade?.mistakes || '');
  const [notes, setNotes] = useState(initialTrade?.notes || '');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!entryPrice.trim() || !lots.trim()) {
      setError('Entry price and lot size are required.');
      return;
    }
    if (exitPrice.trim() && !exitDate.trim()) {
      setError('An exit price needs an exit date. Leave both blank for an open position.');
      return;
    }
    setSaving(true);
    const payload: TradeInput & { accountId: string } = {
      accountId: account.id,
      pair,
      position,
      setup,
      customSetup: setup === 'Other' ? customSetup || null : null,
      entryDate,
      entryTime: entryTime.length === 5 ? `${entryTime}:00` : entryTime,
      session,
      lots: Number(lots),
      riskAmount: riskAmount.trim() ? Number(riskAmount) : null,
      entryPrice: Number(entryPrice),
      stopLoss: stopLoss.trim() ? Number(stopLoss) : null,
      takeProfit: takeProfit.trim() ? Number(takeProfit) : null,
      exitPrice: exitPrice.trim() ? Number(exitPrice) : null,
      exitDate: exitDate.trim() || null,
      exitTime: exitTime.trim() ? (exitTime.length === 5 ? `${exitTime}:00` : exitTime) : null,
      exitReason: exitReason || null,
      commission: Number(commission) || 0,
      swap: Number(swap) || 0,
      brokerPnl: brokerPnl.trim() ? Number(brokerPnl) : null,
      followedPlan: followedPlan || null,
      marketCondition: marketCondition || null,
      timeframe: timeframe || null,
      emotion: emotion || null,
      brokerTicket: brokerTicket.trim() || null,
      beforeScreenshot: beforeScreenshot.trim() || null,
      afterScreenshot: afterScreenshot.trim() || null,
      mistakes: mistakes.trim() || null,
      notes: notes.trim() || null,
      source: 'manual',
    };

    try {
      const res = await fetch(
        isEdit && initialTrade ? `/api/trades/${initialTrade.id}` : '/api/trades',
        {
          method: isEdit ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Failed to save the trade.');
        return;
      }
      await onSaved();
      onClose();
    } catch {
      setError('Network error while saving the trade.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-3 backdrop-blur-sm sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trade-modal-title"
    >
      <div className="my-4 w-full max-w-3xl rounded-2xl border border-[var(--jj-border-strong)] bg-[var(--jj-surface)] shadow-[var(--jj-shadow)]">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--jj-border)] px-5 py-3.5">
          <div className="min-w-0">
            <h2 id="trade-modal-title" className="text-base font-semibold">
              {isEdit ? `Edit trade #${initialTrade?.sn}` : 'Log a trade'}
            </h2>
            <p className="mt-0.5 text-[11px] text-[var(--jj-text-muted)]">
              <span className="font-medium text-[var(--jj-text-secondary)]">{account.accountName}</span> ·{' '}
              <span className="text-[var(--jj-accent)]">{account.strategyName}</span> · leave the exit
              fields blank to keep this position open.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-[var(--jj-text-muted)] hover:bg-white/[0.06] hover:text-[var(--jj-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form noValidate onSubmit={submit} className="max-h-[78vh] space-y-5 overflow-y-auto px-5 py-4">
          {error ? <Alert tone="error">{error}</Alert> : null}

          <section>
            <SectionTitle>Execution</SectionTitle>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="Pair" htmlFor="tm-pair">
                <select id="tm-pair" className="jj-input font-num" value={pair} onChange={(e) => setPair(e.target.value)}>
                  {PAIRS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                  <option value="OTHER">OTHER</option>
                </select>
              </Field>
              <Field label="Direction" htmlFor="tm-side">
                <select
                  id="tm-side"
                  className="jj-input"
                  value={position}
                  onChange={(e) => setPosition(e.target.value as PositionSide)}
                >
                  <option value="Buy">Buy / Long</option>
                  <option value="Sell">Sell / Short</option>
                </select>
              </Field>
              <Field label="Lots" htmlFor="tm-lots" required>
                <input
                  id="tm-lots"
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="jj-input font-num"
                  value={lots}
                  onChange={(e) => setLots(e.target.value)}
                />
              </Field>
              <Field label="Session" htmlFor="tm-session">
                <select
                  id="tm-session"
                  className="jj-input"
                  value={session}
                  onChange={(e) => setSession(e.target.value as TradingSession)}
                >
                  {TRADING_SESSIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </section>

          <section>
            <SectionTitle>Entry</SectionTitle>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="Entry date" htmlFor="tm-entry-date" required>
                <input id="tm-entry-date" type="date" className="jj-input font-num" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
              </Field>
              <Field label="Entry time" htmlFor="tm-entry-time">
                <input id="tm-entry-time" type="time" className="jj-input font-num" value={entryTime} onChange={(e) => setEntryTime(e.target.value)} />
              </Field>
              <Field label="Entry price" htmlFor="tm-entry-price" required>
                <input id="tm-entry-price" type="number" step="any" className="jj-input font-num" value={entryPrice} onChange={(e) => setEntryPrice(e.target.value)} />
              </Field>
              <Field label="Risk amount" htmlFor="tm-risk" hint="Optional; auto-estimated from SL.">
                <input id="tm-risk" type="number" step="any" className="jj-input font-num" value={riskAmount} onChange={(e) => setRiskAmount(e.target.value)} />
              </Field>
              <Field label="Stop loss" htmlFor="tm-sl">
                <input id="tm-sl" type="number" step="any" className="jj-input font-num" value={stopLoss} onChange={(e) => setStopLoss(e.target.value)} />
              </Field>
              <Field label="Take profit" htmlFor="tm-tp">
                <input id="tm-tp" type="number" step="any" className="jj-input font-num" value={takeProfit} onChange={(e) => setTakeProfit(e.target.value)} />
              </Field>
              <Field label="Timeframe" htmlFor="tm-tf">
                <select id="tm-tf" className="jj-input" value={timeframe} onChange={(e) => setTimeframe(e.target.value)}>
                  <option value="">None</option>
                  {TIMEFRAMES.map((tf) => (
                    <option key={tf} value={tf}>
                      {tf}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Broker ticket" htmlFor="tm-ticket" hint="Used to match imports.">
                <input id="tm-ticket" className="jj-input font-num" value={brokerTicket} onChange={(e) => setBrokerTicket(e.target.value)} placeholder="Optional" />
              </Field>
            </div>
          </section>

          <section>
            <SectionTitle>Exit (leave blank if still open)</SectionTitle>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="Exit date" htmlFor="tm-exit-date">
                <input id="tm-exit-date" type="date" className="jj-input font-num" value={exitDate} onChange={(e) => setExitDate(e.target.value)} />
              </Field>
              <Field label="Exit time" htmlFor="tm-exit-time">
                <input id="tm-exit-time" type="time" className="jj-input font-num" value={exitTime} onChange={(e) => setExitTime(e.target.value)} />
              </Field>
              <Field label="Exit price" htmlFor="tm-exit-price">
                <input id="tm-exit-price" type="number" step="any" className="jj-input font-num" value={exitPrice} onChange={(e) => setExitPrice(e.target.value)} />
              </Field>
              <Field label="Exit reason" htmlFor="tm-exit-reason">
                <select id="tm-exit-reason" className="jj-input" value={exitReason} onChange={(e) => setExitReason(e.target.value)}>
                  <option value="">Not tagged</option>
                  {EXIT_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Broker P&L (gross)" htmlFor="tm-broker-pnl" hint="Blank = estimated from prices.">
                <input id="tm-broker-pnl" type="number" step="any" className="jj-input font-num" value={brokerPnl} onChange={(e) => setBrokerPnl(e.target.value)} />
              </Field>
              <Field label="Commission" htmlFor="tm-commission">
                <input id="tm-commission" type="number" step="any" className="jj-input font-num" value={commission} onChange={(e) => setCommission(e.target.value)} />
              </Field>
              <Field label="Swap" htmlFor="tm-swap">
                <input id="tm-swap" type="number" step="any" className="jj-input font-num" value={swap} onChange={(e) => setSwap(e.target.value)} />
              </Field>
            </div>
          </section>

          <section>
            <SectionTitle>Trade journal</SectionTitle>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="Setup (per-trade)" htmlFor="tm-setup">
                <select id="tm-setup" className="jj-input" value={setup} onChange={(e) => setSetup(e.target.value)}>
                  {SETUPS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </Field>
              {setup === 'Other' ? (
                <Field label="Custom setup name" htmlFor="tm-custom-setup">
                  <input id="tm-custom-setup" className="jj-input" value={customSetup} onChange={(e) => setCustomSetup(e.target.value)} placeholder="e.g. Asian sweep" />
                </Field>
              ) : null}
              <Field label="Followed plan" htmlFor="tm-plan">
                <select id="tm-plan" className="jj-input" value={followedPlan} onChange={(e) => setFollowedPlan(e.target.value)}>
                  {FOLLOWED_PLAN_OPTIONS.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Market condition" htmlFor="tm-condition">
                <select id="tm-condition" className="jj-input" value={marketCondition} onChange={(e) => setMarketCondition(e.target.value)}>
                  {MARKET_CONDITIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Emotion" htmlFor="tm-emotion">
                <select id="tm-emotion" className="jj-input" value={emotion} onChange={(e) => setEmotion(e.target.value)}>
                  {EMOTIONS.map((e2) => (
                    <option key={e2} value={e2}>
                      {e2}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Before screenshot URL" htmlFor="tm-before">
                <input id="tm-before" className="jj-input" value={beforeScreenshot} onChange={(e) => setBeforeScreenshot(e.target.value)} placeholder="https://…" />
              </Field>
              <Field label="After screenshot URL" htmlFor="tm-after">
                <input id="tm-after" className="jj-input" value={afterScreenshot} onChange={(e) => setAfterScreenshot(e.target.value)} placeholder="https://…" />
              </Field>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Mistakes" htmlFor="tm-mistakes">
                <textarea id="tm-mistakes" className="jj-input min-h-[64px] resize-y" value={mistakes} onChange={(e) => setMistakes(e.target.value)} placeholder="What would you change?" />
              </Field>
              <Field label="Notes & thesis" htmlFor="tm-notes">
                <textarea id="tm-notes" className="jj-input min-h-[64px] resize-y" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Why this trade, and how it played out." />
              </Field>
            </div>
          </section>

          <div className="flex items-center justify-end gap-2 border-t border-[var(--jj-border)] pt-3">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              <Save className="h-3.5 w-3.5" /> {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Record trade'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function TradeInspectorDrawer({
  trade,
  account,
  onClose,
  onEdit,
  onDelete,
  deleting,
}: {
  trade: ComputedTrade;
  account: AccountContext;
  onClose: () => void;
  onEdit: (t: ComputedTrade) => void;
  onDelete: () => void;
  deleting?: boolean;
}) {
  const details: Array<[string, React.ReactNode]> = [
    ['Entry', `${trade.entryDatetime}`],
    ['Exit', trade.exitDatetime || 'Still open'],
    ['Duration', trade.durationLabel],
    ['Session', trade.session],
    ['Setup', trade.effectiveSetup],
    ['Timeframe', trade.timeframe || '—'],
    ['Lots', trade.lots.toFixed(2)],
    ['Entry price', formatPrice(trade.entryPrice, trade.pair)],
    ['Stop loss', trade.stopLoss ? formatPrice(trade.stopLoss, trade.pair) : 'None'],
    ['Take profit', trade.takeProfit ? formatPrice(trade.takeProfit, trade.pair) : 'None'],
    ['Exit price', trade.exitPrice ? formatPrice(trade.exitPrice, trade.pair) : '—'],
    ['Planned R/R', trade.plannedRr !== null ? `${trade.plannedRr.toFixed(2)}` : '—'],
    ['Realized R', formatR(trade.realizedRr)],
    ['Pips', trade.resultPips !== null ? trade.resultPips.toFixed(1) : '—'],
    ['Commission', trade.commission.toFixed(2)],
    ['Swap', trade.swap.toFixed(2)],
    ['Risk amount', trade.computedRiskAmount !== null ? trade.computedRiskAmount.toFixed(2) : '—'],
    ['Broker ticket', trade.brokerTicket || '—'],
    ['Source', trade.source],
    ['P&L basis', trade.pnlSource],
    ['Exit reason', trade.exitReason || 'Not tagged'],
    ['Followed plan', trade.followedPlan || '—'],
    ['Market condition', trade.marketCondition || '—'],
    ['Emotion', trade.emotion || '—'],
  ];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
      <div
        className="flex h-full w-full max-w-lg flex-col overflow-y-auto border-l border-[var(--jj-border-strong)] bg-[var(--jj-surface)] shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="inspector-title"
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-[var(--jj-border)] bg-[var(--jj-surface)] px-5 py-3.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-num text-xs text-[var(--jj-text-muted)]">#{trade.sn}</span>
              <h2 id="inspector-title" className="text-lg font-semibold">
                {trade.pair}
              </h2>
              <Badge tone={trade.position === 'Buy' ? 'positive' : 'negative'}>
                {trade.position} {trade.lots.toFixed(2)}L
              </Badge>
              <Badge
                tone={
                  trade.outcome === 'Win'
                    ? 'positive'
                    : trade.outcome === 'Loss'
                      ? 'negative'
                      : trade.outcome === 'BE'
                        ? 'warning'
                        : 'info'
                }
              >
                {trade.outcome}
              </Badge>
            </div>
            <p className="mt-1 text-[11px] text-[var(--jj-text-muted)]">
              {account.accountName} · <span className="text-[var(--jj-accent)]">{account.strategyName}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-[var(--jj-text-muted)] hover:bg-white/[0.06] hover:text-[var(--jj-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-lg border border-[var(--jj-border)] bg-[var(--jj-surface-sunken)] p-2.5">
              <div className="text-[10px] uppercase text-[var(--jj-text-muted)]">Net P&L</div>
              <div className="mt-1 text-base font-semibold">
                {trade.outcome === 'Open' ? (
                  <Badge tone="info">Open</Badge>
                ) : (
                  <Money value={trade.netPnl} currency={account.currency} />
                )}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--jj-border)] bg-[var(--jj-surface-sunken)] p-2.5">
              <div className="text-[10px] uppercase text-[var(--jj-text-muted)]">Realized R</div>
              <div className="mt-1 font-num text-base font-semibold text-[var(--jj-accent)]">{formatR(trade.realizedRr)}</div>
            </div>
            <div className="rounded-lg border border-[var(--jj-border)] bg-[var(--jj-surface-sunken)] p-2.5">
              <div className="text-[10px] uppercase text-[var(--jj-text-muted)]">Balance after</div>
              <div className="mt-1 text-base font-semibold">
                <Money value={trade.balanceAfter} currency={account.currency} signed={false} />
              </div>
            </div>
          </div>

          {trade.flags.length > 0 ? (
            <div className="space-y-1.5">
              {trade.flags.map((f, i) => (
                <div
                  key={i}
                  className={cx(
                    'flex items-start gap-1.5 rounded-lg border px-2.5 py-2 text-[11px]',
                    f.level === 'error'
                      ? 'border-[rgba(251,113,133,0.35)] bg-[var(--jj-negative-soft)] text-[var(--jj-negative)]'
                      : 'border-[rgba(251,191,36,0.35)] bg-[var(--jj-warning-soft)] text-[var(--jj-warning)]'
                  )}
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  {f.message}
                </div>
              ))}
            </div>
          ) : null}

          <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
            {details.map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-2 border-b border-[var(--jj-border)] py-1">
                <dt className="text-[var(--jj-text-muted)]">{k}</dt>
                <dd className="text-right font-num text-[var(--jj-text-secondary)]">{v}</dd>
              </div>
            ))}
          </dl>

          {trade.notes ? (
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--jj-text-muted)]">Notes</div>
              <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-[var(--jj-text-secondary)]">{trade.notes}</p>
            </div>
          ) : null}
          {trade.mistakes ? (
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--jj-text-muted)]">Mistakes</div>
              <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-[var(--jj-text-secondary)]">{trade.mistakes}</p>
            </div>
          ) : null}
          {trade.beforeScreenshot || trade.afterScreenshot ? (
            <div className="flex flex-wrap gap-2 text-[11px]">
              {trade.beforeScreenshot ? (
                <a className="text-[var(--jj-accent)] hover:underline" href={trade.beforeScreenshot} target="_blank" rel="noreferrer noopener">
                  Before chart
                </a>
              ) : null}
              {trade.afterScreenshot ? (
                <a className="text-[var(--jj-accent)] hover:underline" href={trade.afterScreenshot} target="_blank" rel="noreferrer noopener">
                  After chart
                </a>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="sticky bottom-0 mt-auto flex gap-2 border-t border-[var(--jj-border)] bg-[var(--jj-surface)] px-5 py-3">
          <Button variant="danger" onClick={onDelete} disabled={deleting} className="flex-1">
            <Trash2 className="h-3.5 w-3.5" /> {deleting ? 'Deleting…' : 'Delete'}
          </Button>
          <Button variant="primary" onClick={() => onEdit(trade)} className="flex-1">
            Edit trade
          </Button>
        </div>
      </div>
    </div>
  );
}
