'use client';

import React, { useMemo, useState } from 'react';
import { BreakdownRow, ComputedTrade, EquityPoint } from '@/lib/types';
import { formatMoney, formatR } from '@/lib/format';

export function EquityCurveChart({
  points,
  initialCapital,
  currency,
}: {
  points: EquityPoint[];
  initialCapital: number;
  currency: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <div className="h-56 flex items-center justify-center text-xs text-[var(--jj-text-muted)] border border-dashed border-[var(--jj-border)] rounded-xl">
        No closed trades yet — equity curve plots automatically after your first closed trade.
      </div>
    );
  }

  const allPoints: EquityPoint[] = [
    {
      index: 0,
      label: 'Start',
      date: points[0].date,
      pair: '',
      netPnl: 0,
      cumPnl: 0,
      equity: initialCapital,
      drawdown: 0,
    },
    ...points,
  ];

  const width = 760;
  const height = 220;
  const padL = 58;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const vals = allPoints.map((p) => p.equity);
  const minVal = Math.min(...vals, initialCapital);
  const maxVal = Math.max(...vals, initialCapital);
  const span = Math.max(maxVal - minVal, initialCapital * 0.01, 10);
  const yMin = minVal - span * 0.12;
  const yMax = maxVal + span * 0.12;

  const xFor = (i: number) =>
    allPoints.length <= 1 ? padL : padL + (i / (allPoints.length - 1)) * plotW;
  const yFor = (v: number) => padT + ((yMax - v) / (yMax - yMin)) * plotH;

  const linePath = allPoints
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(p.equity).toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${xFor(allPoints.length - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${xFor(0).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

  const baseY = yFor(initialCapital);
  const latest = allPoints[allPoints.length - 1];
  const isPositive = latest.equity >= initialCapital;
  const strokeColor = isPositive ? 'var(--jj-accent)' : 'var(--jj-negative)';

  const activePoint = hoverIdx !== null ? allPoints[hoverIdx] : null;

  return (
    <div className="relative">
      {activePoint && (
        <div className="absolute right-3 top-1 z-10 bg-[var(--jj-surface-raised)]/95 border border-[var(--jj-accent)]/40 rounded-lg px-3 py-1.5 text-[11px] font-num shadow-lg pointer-events-none">
          <div className="text-[var(--jj-text-secondary)]">
            {activePoint.label} · {activePoint.date}
          </div>
          <div className="text-[var(--jj-text)] font-semibold">
            Equity: {formatMoney(activePoint.equity, currency)}
          </div>
          <div className="text-[var(--jj-accent)]">
            DD: {formatMoney(activePoint.drawdown, currency)} · Trade:{' '}
            {formatMoney(activePoint.netPnl, currency, true)}
          </div>
        </div>
      )}
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-56 overflow-visible select-none"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id="jjEqGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Gridlines */}
        {[0, 0.25, 0.5, 0.75, 1].map((t, idx) => {
          const y = padT + t * plotH;
          const v = yMax - t * (yMax - yMin);
          return (
            <g key={idx}>
              <line
                x1={padL}
                x2={width - padR}
                y1={y}
                y2={y}
                stroke="rgba(255,255,255,0.06)"
                strokeDasharray="3 4"
              />
              <text
                x={padL - 8}
                y={y + 3}
                textAnchor="end"
                fill="var(--jj-text-muted)"
                fontSize="10"
                className="font-num"
              >
                {Math.round(v).toLocaleString()}
              </text>
            </g>
          );
        })}

        {/* Initial capital baseline */}
        <line
          x1={padL}
          x2={width - padR}
          y1={baseY}
          y2={baseY}
          stroke="rgba(52,211,153,0.35)"
          strokeDasharray="5 5"
        />

        <path d={areaPath} fill="url(#jjEqGrad)" />
        <path d={linePath} fill="none" stroke={strokeColor} strokeWidth="2.2" />

        {allPoints.map((p, i) => (
          <g key={i}>
            <circle
              cx={xFor(i)}
              cy={yFor(p.equity)}
              r={hoverIdx === i ? 5 : allPoints.length > 35 ? 1.8 : 3}
              fill={p.equity >= initialCapital ? 'var(--jj-accent)' : 'var(--jj-negative)'}
              className="transition-all"
            />
            <rect
              x={xFor(i) - plotW / Math.max(allPoints.length * 2, 10)}
              y={padT}
              width={Math.max(plotW / Math.max(allPoints.length, 4), 10)}
              height={plotH}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(i)}
            />
          </g>
        ))}

        {/* X labels */}
        <text x={padL} y={height - 6} fill="var(--jj-text-muted)" fontSize="10" className="font-num">
          {allPoints[0].date}
        </text>
        <text
          x={width - padR}
          y={height - 6}
          textAnchor="end"
          fill="var(--jj-text-muted)"
          fontSize="10"
          className="font-num"
        >
          {latest.date}
        </text>
      </svg>
    </div>
  );
}

export function DailyPnlChart({
  days,
  currency,
}: {
  days: Array<{ date: string; pnl: number; count: number }>;
  currency: string;
}) {
  if (days.length === 0) {
    return (
      <div className="h-48 flex items-center justify-center text-xs text-[var(--jj-text-muted)] border border-dashed border-[var(--jj-border)] rounded-xl">
        No closed trading days yet.
      </div>
    );
  }

  const slice = days.slice(-24);
  const maxAbs = Math.max(...slice.map((d) => Math.abs(d.pnl)), 10);

  return (
    <div className="h-48 flex flex-col justify-between">
      <div className="flex-1 flex items-end gap-1.5 pt-4 pb-2 border-b border-[var(--jj-border)] relative">
        {slice.map((d) => {
          const pct = Math.max((Math.abs(d.pnl) / maxAbs) * 100, 6);
          const win = d.pnl >= 0;
          return (
            <div
              key={d.date}
              title={`${d.date}: ${formatMoney(d.pnl, currency, true)} (${d.count} trade${d.count === 1 ? '' : 's'})`}
              className="flex-1 flex flex-col items-center justify-end h-full group relative"
            >
              <div
                style={{ height: `${pct}%` }}
                className={`w-full max-w-[24px] rounded-t transition-all ${
                  win
                    ? 'bg-[var(--jj-positive)]/75 group-hover:brightness-110'
                    : 'bg-[var(--jj-negative)]/80 group-hover:brightness-110'
                }`}
              />
            </div>
          );
        })}
      </div>
      <div className="flex justify-between text-[10px] font-num text-[var(--jj-text-muted)] pt-1.5">
        <span>{slice[0]?.date}</span>
        <span>Last {slice.length} active days</span>
        <span>{slice[slice.length - 1]?.date}</span>
      </div>
    </div>
  );
}

export function HorizontalBreakdownBars({
  rows,
  currency,
}: {
  rows: BreakdownRow[];
  currency: string;
}) {
  if (rows.length === 0) {
    return (
      <div className="py-8 text-center text-xs text-[var(--jj-text-muted)]">
        No closed trades matching current filters.
      </div>
    );
  }
  const top = rows.slice(0, 8);
  const maxAbs = Math.max(...top.map((r) => Math.abs(r.netPnl)), 10);

  return (
    <div className="space-y-2.5">
      {top.map((r) => {
        const pct = Math.max((Math.abs(r.netPnl) / maxAbs) * 100, 4);
        const pos = r.netPnl >= 0;
        return (
          <div key={r.label} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-medium text-[var(--jj-text)] truncate">{r.label}</span>
                <span className="text-[10px] font-num text-[var(--jj-text-muted)]">
                  {r.trades}T · {r.winRate.toFixed(0)}% WR
                </span>
              </div>
              <span
                className={`font-num font-semibold ${
                  pos ? 'text-[var(--jj-positive)]' : 'text-[var(--jj-negative)]'
                }`}
              >
                {formatMoney(r.netPnl, currency, true)}
              </span>
            </div>
            <div className="h-1.5 bg-[var(--jj-surface-sunken)] rounded-full overflow-hidden">
              <div
                style={{ width: `${pct}%` }}
                className={`h-full rounded-full ${
                  pos ? 'bg-gradient-to-r from-[var(--jj-accent)] to-[var(--jj-positive)]' : 'bg-[var(--jj-negative)]/80'
                }`}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function OutcomeDonut({
  wins,
  losses,
  be,
}: {
  wins: number;
  losses: number;
  be: number;
}) {
  const total = wins + losses + be;
  if (total === 0) {
    return (
      <div className="py-8 text-center text-xs text-[var(--jj-text-muted)]">No closed outcomes yet.</div>
    );
  }

  const r = 42;
  const c = 2 * Math.PI * r;
  const winLen = (wins / total) * c;
  const lossLen = (losses / total) * c;
  const beLen = (be / total) * c;

  return (
    <div className="flex items-center gap-6">
      <svg width="110" height="110" viewBox="0 0 110 110" className="shrink-0 -rotate-90">
        <circle cx="55" cy="55" r={r} fill="none" stroke="var(--jj-border-strong)" strokeWidth="12" />
        {wins > 0 && (
          <circle
            cx="55"
            cy="55"
            r={r}
            fill="none"
            stroke="var(--jj-positive)"
            strokeWidth="12"
            strokeDasharray={`${winLen} ${c}`}
            strokeDashoffset={0}
          />
        )}
        {losses > 0 && (
          <circle
            cx="55"
            cy="55"
            r={r}
            fill="none"
            stroke="var(--jj-negative)"
            strokeWidth="12"
            strokeDasharray={`${lossLen} ${c}`}
            strokeDashoffset={-winLen}
          />
        )}
        {be > 0 && (
          <circle
            cx="55"
            cy="55"
            r={r}
            fill="none"
            stroke="var(--jj-accent)"
            strokeWidth="12"
            strokeDasharray={`${beLen} ${c}`}
            strokeDashoffset={-(winLen + lossLen)}
          />
        )}
      </svg>
      <div className="space-y-2 text-xs flex-1">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-[var(--jj-text-secondary)]">
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--jj-positive)]" /> Wins
          </span>
          <span className="font-num font-semibold text-[var(--jj-text)]">
            {wins} ({((wins / total) * 100).toFixed(1)}%)
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-[var(--jj-text-secondary)]">
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--jj-negative)]" /> Losses
          </span>
          <span className="font-num font-semibold text-[var(--jj-text)]">
            {losses} ({((losses / total) * 100).toFixed(1)}%)
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-[var(--jj-text-secondary)]">
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--jj-accent)]" /> Breakeven
          </span>
          <span className="font-num font-semibold text-[var(--jj-text)]">
            {be} ({((be / total) * 100).toFixed(1)}%)
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * Fritsch-Carlson monotone cubic interpolation path builder.
 * Produces smooth flowing SVG curves that pass through every exact trade point without overshoot.
 */
function buildMonotoneSpline(coords: Array<{ x: number; y: number }>): string {
  const n = coords.length;
  if (n === 0) return '';
  if (n === 1) return `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`;
  if (n === 2) {
    return `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)} L ${coords[1].x.toFixed(2)} ${coords[1].y.toFixed(2)}`;
  }

  const dx: number[] = [];
  const dy: number[] = [];
  const m: number[] = new Array(n).fill(0);

  for (let i = 0; i < n - 1; i++) {
    dx.push(Math.max(coords[i + 1].x - coords[i].x, 0.0001));
    dy.push(coords[i + 1].y - coords[i].y);
  }
  const slopes = dy.map((v, i) => v / dx[i]);

  m[0] = slopes[0];
  m[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      m[i] = 0;
    } else {
      m[i] = (slopes[i - 1] + slopes[i]) / 2;
    }
  }

  // Clamp tangents to preserve strict monotonicity
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(slopes[i]) < 1e-6) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const a = m[i] / slopes[i];
      const b = m[i + 1] / slopes[i];
      const h = Math.hypot(a, b);
      if (h > 3) {
        const t = 3 / h;
        m[i] = t * a * slopes[i];
        m[i + 1] = t * b * slopes[i];
      }
    }
  }

  let d = `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const seg = dx[i] / 3;
    const cp1x = coords[i].x + seg;
    const cp1y = coords[i].y + m[i] * seg;
    const cp2x = coords[i + 1].x - seg;
    const cp2y = coords[i + 1].y - m[i + 1] * seg;
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${coords[i + 1].x.toFixed(2)} ${coords[i + 1].y.toFixed(2)}`;
  }
  return d;
}

function formatAxisCompact(value: number, mode: 'equity' | 'pnl' | 'roi'): string {
  if (mode === 'roi') {
    const sign = value > 0 ? '+' : '';
    return `${sign}${value.toFixed(1)}%`;
  }
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : mode === 'pnl' && value > 0 ? '+' : '';
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`;
  return `${sign}$${Math.round(abs).toLocaleString()}`;
}

/** Builds a daily realised-P&L series keyed by exit date, for the dashboard bars. */
export function buildDailyPnlSeries(
  trades: ComputedTrade[]
): Array<{ date: string; pnl: number; count: number }> {
  const map = new Map<string, { pnl: number; count: number }>();
  trades
    .filter((t) => t.outcome !== 'Open' && t.netPnl !== null)
    .forEach((t) => {
      const key = t.exitDate || t.entryDate;
      const cur = map.get(key) || { pnl: 0, count: 0 };
      cur.pnl += t.netPnl || 0;
      cur.count += 1;
      map.set(key, cur);
    });
  return Array.from(map.entries())
    .map(([date, v]) => ({ date, ...v }))
    .sort((a, b) => a.date.localeCompare(b.date));
}
