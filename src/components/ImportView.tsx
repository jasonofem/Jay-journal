'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  FileSpreadsheet,
  History,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import { SETUPS, TIMEFRAMES, TRADING_SESSIONS } from '@/lib/trading-math';
import type {
  AccountContext,
  ClassifiedImportRow,
  ImportBatchRecord,
  ImportPreviewResponse,
  TradingSession,
} from '@/lib/types';
import { formatMoney, formatPrice, formatRelativeTime } from '@/lib/format';
import { Alert, Badge, Button, Card, CardHeader, EmptyState, cx } from './ui/primitives';

const TIMEZONES = [
  { value: 0, label: 'UTC+0 (London GMT)' },
  { value: 1, label: 'UTC+1 (WAT Lagos / BST)' },
  { value: 2, label: 'UTC+2 (Broker EET winter)' },
  { value: 3, label: 'UTC+3 (Broker EEST summer)' },
  { value: -5, label: 'UTC-5 (New York EST)' },
  { value: 8, label: 'UTC+8 (Singapore)' },
];

export default function ImportView({
  account,
  batches,
  onChanged,
}: {
  account: AccountContext;
  batches: ImportBatchRecord[];
  onChanged: () => Promise<void>;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [rawText, setRawText] = useState('');
  const [tz, setTz] = useState<number>(account.timezoneOffsetHours ?? 1);
  const [defaultSetup, setDefaultSetup] = useState<string>(SETUPS[0]);
  const [defaultTimeframe, setDefaultTimeframe] = useState<string>('H1');

  const [scanning, setScanning] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [rows, setRows] = useState<ClassifiedImportRow[]>([]);
  const [rowFilter, setRowFilter] = useState<'all' | 'actionable' | 'duplicates'>('all');

  const actionableCount = rows.filter((r) => r.include && r.action !== 'SKIP_DUPLICATE').length;

  const displayedRows = useMemo(
    () =>
      rows
        .map((r, idx) => ({ r, idx }))
        .filter(({ r }) => {
          if (rowFilter === 'actionable') return r.action !== 'SKIP_DUPLICATE';
          if (rowFilter === 'duplicates') return r.action === 'SKIP_DUPLICATE';
          return true;
        }),
    [rows, rowFilter]
  );

  async function scanFile(file: File) {
    setError(null);
    setSuccess(null);
    setScanning(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('accountId', account.id);
      form.append('timezoneOffsetHours', String(tz));
      form.append('defaultSetup', defaultSetup);
      form.append('defaultTimeframe', defaultTimeframe);
      const res = await fetch('/api/trades/import/preview', { method: 'POST', body: form });
      const data = (await res.json()) as ImportPreviewResponse & { error?: string };
      if (!res.ok) {
        setError(data.error || 'Failed to parse the report.');
        return;
      }
      setPreview(data);
      setRows(data.items || []);
    } catch {
      setError('Network error while scanning the report.');
    } finally {
      setScanning(false);
    }
  }

  async function scanPastedText() {
    if (!rawText.trim()) {
      setError('Paste a broker report or JSON backup first.');
      return;
    }
    setError(null);
    setSuccess(null);
    setScanning(true);
    try {
      const res = await fetch('/api/trades/import/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawText,
          fileName: 'pasted-broker-report.txt',
          accountId: account.id,
          timezoneOffsetHours: tz,
          defaultSetup,
          defaultTimeframe,
        }),
      });
      const data = (await res.json()) as ImportPreviewResponse & { error?: string };
      if (!res.ok) {
        setError(data.error || 'Could not parse the pasted text.');
        return;
      }
      setPreview(data);
      setRows(data.items || []);
    } catch {
      setError('Network error while scanning the pasted text.');
    } finally {
      setScanning(false);
    }
  }

  async function commit() {
    if (!preview) return;
    const selected = rows.filter((r) => r.include && r.action !== 'SKIP_DUPLICATE');
    if (selected.length === 0) {
      setError('Every parsed trade is already in this account or unchecked.');
      return;
    }
    setError(null);
    setCommitting(true);
    try {
      const res = await fetch('/api/trades/import/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: preview.fileName,
          sourceType: preview.detectedFormat,
          timezoneOffsetHours: tz,
          accountId: account.id,
          items: selected,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        insertedCount?: number;
        updatedCount?: number;
        skippedCount?: number;
      };
      if (!res.ok) {
        setError(data.error || 'Failed to commit trades.');
        return;
      }
      setSuccess(
        `Synced into “${account.accountName}” (${account.strategyName}): +${data.insertedCount ?? 0} new, ${
          data.updatedCount ?? 0
        } closed/updated, ${data.skippedCount ?? 0} skipped.`
      );
      setPreview(null);
      setRows([]);
      setRawText('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      await onChanged();
    } catch {
      setError('Network error while committing trades.');
    } finally {
      setCommitting(false);
    }
  }

  function toggleRow(idx: number) {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, include: !r.include } : r)));
  }

  function updateRowField(idx: number, field: 'session' | 'setup' | 'timeframe', value: string) {
    setRows((prev) =>
      prev.map((r, i) =>
        i === idx
          ? {
              ...r,
              [field]:
                field === 'session' ? (value as TradingSession) : field === 'timeframe' ? value || null : value,
            }
          : r
      )
    );
  }

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">Import a broker report</h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[var(--jj-text-muted)]">
              Upload an MT4 statement (.html), MT5 trade history (.html/.xlsx) or CSV/TSV. Every row is
              classified against <strong className="text-[var(--jj-text-secondary)]">{account.accountName}</strong>{' '}
              only, so re-uploading the same file is idempotent and never touches another account.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-[var(--jj-border)] bg-[var(--jj-surface-sunken)] px-3 py-2 text-xs">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--jj-accent)]" aria-hidden="true" />
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[var(--jj-text-muted)]">Target account</div>
              <div className="font-medium text-[var(--jj-text)]">{account.accountName}</div>
              <div className="text-[11px] text-[var(--jj-accent)]">{account.strategyName}</div>
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="jj-label" htmlFor="import-tz">
              Report timezone (session tagging)
            </label>
            <select id="import-tz" className="jj-input" value={tz} onChange={(e) => setTz(Number(e.target.value))}>
              {TIMEZONES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="jj-label" htmlFor="import-setup">
              Default per-trade setup
            </label>
            <select id="import-setup" className="jj-input" value={defaultSetup} onChange={(e) => setDefaultSetup(e.target.value)}>
              {SETUPS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="jj-label" htmlFor="import-timeframe">
              Default timeframe
            </label>
            <select id="import-timeframe" className="jj-input" value={defaultTimeframe} onChange={(e) => setDefaultTimeframe(e.target.value)}>
              <option value="">None</option>
              {TIMEFRAMES.map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {success ? <Alert tone="success">{success}</Alert> : null}

      {!preview ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="p-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const file = e.dataTransfer.files?.[0];
                if (file) void scanFile(file);
              }}
              className={cx(
                'flex flex-col items-center justify-center rounded-xl border border-dashed px-4 py-8 text-center transition-colors',
                dragOver
                  ? 'border-[var(--jj-accent)] bg-[var(--jj-accent-soft)]'
                  : 'border-[var(--jj-border-strong)] bg-[var(--jj-surface-sunken)]'
              )}
            >
              <UploadCloud className="h-7 w-7 text-[var(--jj-accent)]" aria-hidden="true" />
              <p className="mt-2 text-xs font-medium text-[var(--jj-text-secondary)]">
                Drop a report here, or choose a file
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--jj-text-muted)]">.html · .htm · .xlsx · .csv · .tsv · .json</p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".html,.htm,.xlsx,.xlsm,.csv,.tsv,.txt,.json"
                className="mt-3 block w-full max-w-xs text-xs text-[var(--jj-text-secondary)] file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--jj-accent-soft)] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[var(--jj-accent)]"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void scanFile(file);
                }}
                aria-label="Choose a broker report file"
              />
              {scanning ? (
                <p className="mt-2 text-[11px] text-[var(--jj-accent)]">Scanning…</p>
              ) : null}
            </div>
          </Card>

          <Card className="p-4">
            <label className="jj-label flex items-center gap-1.5" htmlFor="import-paste">
              <ClipboardPaste className="h-3.5 w-3.5" /> Paste report text / HTML / JSON
            </label>
            <textarea
              id="import-paste"
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Paste MT4/MT5 HTML source, copied table rows, CSV or a JSON backup…"
              className="jj-input min-h-[150px] resize-y font-num text-[11px]"
            />
            <div className="mt-2 flex justify-end">
              <Button variant="secondary" onClick={scanPastedText} disabled={scanning || !rawText.trim()}>
                <RefreshCw className="h-3.5 w-3.5" /> {scanning ? 'Scanning…' : 'Scan pasted text'}
              </Button>
            </div>
          </Card>
        </div>
      ) : (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--jj-border)] px-4 py-3">
            <div>
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-[var(--jj-accent)]" />
                <span className="text-sm font-semibold">{preview.fileName}</span>
                <Badge tone="neutral">{preview.detectedFormat}</Badge>
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--jj-text-muted)]">
                {preview.stats.totalParsed} parsed · {preview.stats.newCount} new ·{' '}
                {preview.stats.updateCount} close-open · {preview.stats.duplicateCount} duplicate ·{' '}
                {preview.stats.ignoredRows} ignored · target {preview.target.accountName} (
                {preview.target.strategyName})
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                onClick={() => {
                  setPreview(null);
                  setRows([]);
                  setError(null);
                }}
              >
                Cancel
              </Button>
              <Button variant="primary" onClick={commit} disabled={committing || actionableCount === 0}>
                <CheckCircle2 className="h-3.5 w-3.5" />
                {committing
                  ? 'Committing…'
                  : actionableCount > 0
                    ? `Commit ${actionableCount} trade${actionableCount === 1 ? '' : 's'}`
                    : 'Nothing to commit'}
              </Button>
            </div>
          </div>

          {preview.warnings.length > 0 ? (
            <div className="border-b border-[var(--jj-border)] bg-[var(--jj-warning-soft)] px-4 py-2 text-[11px] text-[var(--jj-warning)]">
              {preview.warnings.join(' · ')}
            </div>
          ) : null}

          <div className="flex items-center gap-2 border-b border-[var(--jj-border)] px-4 py-2 text-xs">
            {(
              [
                ['all', `All (${rows.length})`],
                ['actionable', `New & updates (${preview.stats.newCount + preview.stats.updateCount})`],
                ['duplicates', `Duplicates (${preview.stats.duplicateCount})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setRowFilter(id)}
                className={cx(
                  'rounded-lg px-2.5 py-1 transition-colors',
                  rowFilter === id
                    ? 'bg-[var(--jj-accent-soft)] font-semibold text-[var(--jj-accent)]'
                    : 'text-[var(--jj-text-muted)] hover:text-[var(--jj-text)]'
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="max-h-[460px] overflow-auto">
            <table className="w-full min-w-[940px] text-left text-xs">
              <thead className="sticky top-0 z-10 bg-[var(--jj-surface-sunken)] text-[10px] uppercase tracking-wider text-[var(--jj-text-muted)]">
                <tr>
                  <th className="px-3 py-2">Sync</th>
                  <th className="px-3 py-2">Action</th>
                  <th className="px-3 py-2">Ticket</th>
                  <th className="px-3 py-2">Entry</th>
                  <th className="px-3 py-2">Pair</th>
                  <th className="px-3 py-2">Side</th>
                  <th className="px-3 py-2 text-right">Lots</th>
                  <th className="px-3 py-2 text-right">Entry → Exit</th>
                  <th className="px-3 py-2 text-right">Broker P&L</th>
                  <th className="px-3 py-2">Session</th>
                  <th className="px-3 py-2">Setup</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--jj-border)]">
                {displayedRows.map(({ r, idx }) => {
                  const isDup = r.action === 'SKIP_DUPLICATE';
                  return (
                    <tr key={`${r.candidate.tempId}-${idx}`} className={isDup ? 'bg-[var(--jj-surface-sunken)] opacity-70' : 'hover:bg-white/[0.02]'}>
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          disabled={isDup}
                          checked={r.include && !isDup}
                          onChange={() => toggleRow(idx)}
                          aria-label={`Include trade ${r.candidate.pair} ${r.candidate.entryDatetime}`}
                          className="h-3.5 w-3.5 accent-[var(--jj-accent)]"
                        />
                      </td>
                      <td className="max-w-[230px] px-3 py-2">
                        <Badge tone={r.action === 'NEW' ? 'positive' : r.action === 'UPDATE_CLOSE' ? 'warning' : 'neutral'}>
                          {r.action === 'NEW' ? 'New trade' : r.action === 'UPDATE_CLOSE' ? 'Close open' : 'Duplicate'}
                        </Badge>
                        <div className="mt-0.5 truncate text-[10px] text-[var(--jj-text-muted)]" title={r.reason}>
                          {r.reason}
                        </div>
                      </td>
                      <td className="px-3 py-2 font-num text-[var(--jj-text-muted)]">{r.candidate.brokerTicket || '—'}</td>
                      <td className="whitespace-nowrap px-3 py-2 font-num text-[var(--jj-text-secondary)]">{r.candidate.entryDatetime}</td>
                      <td className="px-3 py-2 font-num font-semibold text-[var(--jj-text)]">{r.candidate.pair}</td>
                      <td className="px-3 py-2">
                        <Badge tone={r.candidate.position === 'Buy' ? 'positive' : 'negative'}>{r.candidate.position}</Badge>
                      </td>
                      <td className="px-3 py-2 text-right font-num">{r.candidate.lots.toFixed(2)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-num text-[var(--jj-text-secondary)]">
                        {formatPrice(r.candidate.entryPrice, r.candidate.pair)} →{' '}
                        {r.candidate.isOpen ? <span className="text-[var(--jj-info)]">OPEN</span> : formatPrice(r.candidate.exitPrice, r.candidate.pair)}
                      </td>
                      <td className={cx('px-3 py-2 text-right font-num', r.candidate.brokerPnl === null ? 'text-[var(--jj-text-muted)]' : r.candidate.brokerPnl >= 0 ? 'text-[var(--jj-positive)]' : 'text-[var(--jj-negative)]')}>
                        {formatMoney(r.candidate.brokerPnl, account.currency, true)}
                      </td>
                      <td className="px-3 py-2">
                        <select
                          disabled={isDup}
                          value={r.session}
                          onChange={(e) => updateRowField(idx, 'session', e.target.value)}
                          aria-label="Session for this row"
                          className="rounded border border-[var(--jj-border-strong)] bg-[var(--jj-surface-sunken)] px-1.5 py-1 text-[11px] text-[var(--jj-text)]"
                        >
                          {TRADING_SESSIONS.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-2">
                        <select
                          disabled={isDup}
                          value={r.setup}
                          onChange={(e) => updateRowField(idx, 'setup', e.target.value)}
                          aria-label="Setup for this row"
                          className="rounded border border-[var(--jj-border-strong)] bg-[var(--jj-surface-sunken)] px-1.5 py-1 text-[11px] text-[var(--jj-text)]"
                        >
                          {SETUPS.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card className="overflow-hidden">
        <CardHeader
          title={
            <span className="flex items-center gap-1.5">
              <History className="h-4 w-4 text-[var(--jj-accent)]" /> Import history
            </span>
          }
          description={`Only batches for ${account.accountName} are listed here.`}
        />
        {batches.length === 0 ? (
          <EmptyState title="No imports yet" description="Every committed import is logged here for this account." />
        ) : (
          <ul className="divide-y divide-[var(--jj-border)]">
            {batches.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                <div className="min-w-0">
                  <div className="truncate font-medium text-[var(--jj-text)]">{b.fileName}</div>
                  <div className="text-[11px] text-[var(--jj-text-muted)]">
                    {b.sourceType} · TZ UTC{b.reportTimezoneOffset >= 0 ? '+' : ''}
                    {b.reportTimezoneOffset} · {formatRelativeTime(b.createdAt)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 font-num">
                  <Badge tone="positive">+{b.insertedCount} new</Badge>
                  {b.updatedCount > 0 ? <Badge tone="warning">{b.updatedCount} closed</Badge> : null}
                  <Badge tone="neutral">{b.skippedCount} skipped</Badge>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Alert tone="info" title="No-export MT5 auto-sync lives in Settings">
        <span className="flex items-center gap-1.5">
          <AlertCircle className="h-3.5 w-3.5" />
          Generate an MT5 Expert Advisor or Python watcher bound to this account’s own sync token in
          the Settings tab.
        </span>
      </Alert>
    </div>
  );
}
