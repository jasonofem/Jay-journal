/**
 * ─────────────────────────────────────────────────────────────────────────────
 * Jay Journal — account-scoped journal operations
 *
 * Every export here takes an explicitly resolved JournalAccount. Nothing reads
 * "the currently selected account" from a session or global, which is what keeps
 * manual entries, imports, webhook syncs, restores, exports and wipes from ever
 * crossing accounts.
 * ─────────────────────────────────────────────────────────────────────────────
 */
import {
  createImportBatchRecord,
  createTradeRecord,
  deleteTradeRecord,
  deleteTradesByAccount,
  getAccount,
  getTradeForAccount,
  insertTradeIfNew,
  listImportBatchesByAccount,
  listTradesByAccount,
  updateImportBatchCounts,
  updateTradeRecord,
  withAccountLock,
  type DbMode,
} from '../db';
import { classifyImportedTrades } from '../dedupe';
import { EXAMPLE_TRADES } from '../examples';
import { parsePastedOrTextReport, parseReportBuffer } from '../import-parser';
import type {
  AccountBackupFile,
  ClassifiedImportRow,
  ImportPreviewResponse,
  JournalAccount,
  ParsedTradeCandidate,
  TradeInput,
  TradingSession,
} from '../types';

export interface AccountRef {
  id: string;
  accountName: string;
  strategyName: string;
  strategyDescription: string | null;
  initialCapital: number;
  currency: string;
  defaultRiskPct: number;
  breakevenThreshold: number;
  dailyLossLimitPct: number;
  timezoneOffsetHours: number;
}

export function toAccountRef(account: JournalAccount): AccountRef {
  return {
    id: account.id,
    accountName: account.accountName,
    strategyName: account.strategyName,
    strategyDescription: account.strategyDescription,
    initialCapital: account.initialCapital,
    currency: account.currency,
    defaultRiskPct: account.defaultRiskPct,
    breakevenThreshold: account.breakevenThreshold,
    dailyLossLimitPct: account.dailyLossLimitPct,
    timezoneOffsetHours: account.timezoneOffsetHours,
  };
}

/** Resolves an account for an owner, or null when it does not belong to them. */
export async function resolveOwnedAccount(
  ownerId: string,
  accountId: string | null | undefined
): Promise<JournalAccount | null> {
  if (!accountId) return null;
  return getAccount(ownerId, accountId);
}

/**
 * Default accounting setup used for imported trades when a row carries no
 * account-level setup of its own. The account strategy lives on the account, not
 * on every trade, so imports only choose the finer per-trade `setup` label.
 */
const IMPORT_DEFAULT_SETUP = 'Imported';

// ── Manual trades ───────────────────────────────────────────────────────────

export async function addManualTrade(
  account: AccountRef,
  input: TradeInput
) {
  return createTradeRecord(
    { id: account.id, timezoneOffsetHours: account.timezoneOffsetHours },
    { ...input, source: 'manual' }
  );
}

export async function patchTrade(
  account: AccountRef,
  tradeId: string,
  patch: Partial<TradeInput>
) {
  return updateTradeRecord(
    { id: account.id, timezoneOffsetHours: account.timezoneOffsetHours },
    tradeId,
    patch
  );
}

export async function removeTrade(account: AccountRef, tradeId: string) {
  return deleteTradeRecord(account.id, tradeId);
}

/** Wipes trades for this account only. */
export async function wipeAccountTrades(
  account: AccountRef,
  mode: 'examples' | 'all'
) {
  return deleteTradesByAccount(account.id, mode === 'examples');
}

export async function loadExampleTrades(account: AccountRef) {
  return withAccountLock(account.id, async () => {
    const existing = await listTradesByAccount(account.id);
    let added = 0;
    for (const ex of EXAMPLE_TRADES) {
      const dup = existing.some(
        (t) =>
          t.pair === ex.pair &&
          t.entryDate === ex.entryDate &&
          t.entryPrice === ex.entryPrice
      );
      if (dup) continue;
      await insertTradeIfNew(
        { id: account.id, timezoneOffsetHours: account.timezoneOffsetHours },
        ex
      );
      added++;
    }
    return added;
  });
}

// ── Import preview & commit ─────────────────────────────────────────────────

export interface PreviewOptions {
  rawText?: string;
  fileBuffer?: Buffer;
  fileName?: string;
  timezoneOffsetHours?: number;
  defaultSetup?: string;
  defaultTimeframe?: string | null;
}

export async function previewImport(
  account: AccountRef,
  opts: PreviewOptions
): Promise<ImportPreviewResponse> {
  const tz = opts.timezoneOffsetHours ?? account.timezoneOffsetHours;
  const fileName = opts.fileName || 'pasted-report.txt';
  const parsed =
    opts.fileBuffer && opts.fileBuffer.length > 0
      ? await parseReportBuffer(opts.fileBuffer, fileName, tz)
      : parsePastedOrTextReport(opts.rawText || '', fileName, tz);

  const existing = await listTradesByAccount(account.id);
  const rows = classifyImportedTrades(parsed.trades, existing, {
    setup: opts.defaultSetup || IMPORT_DEFAULT_SETUP,
    timeframe: opts.defaultTimeframe ?? null,
  });

  return {
    fileName,
    detectedFormat: parsed.detectedFormat,
    target: {
      accountId: account.id,
      accountName: account.accountName,
      strategyName: account.strategyName,
    },
    accountMeta: parsed.accountMeta,
    stats: {
      totalParsed: rows.length,
      newCount: rows.filter((r) => r.action === 'NEW').length,
      updateCount: rows.filter((r) => r.action === 'UPDATE_CLOSE').length,
      duplicateCount: rows.filter((r) => r.action === 'SKIP_DUPLICATE').length,
      ignoredRows: parsed.ignoredRows,
    },
    warnings: parsed.warnings,
    items: rows,
  };
}

export interface CommitItemInput {
  candidate: ParsedTradeCandidate;
  session?: TradingSession;
  setup?: string;
  timeframe?: string | null;
  include?: boolean;
}

export interface CommitResult {
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  batchId: string;
  /** Import history entry persisted for this account. */
  duplicateSuppressed: number;
}

/**
 * Re-classifies against live account data and writes inside an account lock, so
 * double-clicks, retries and overlapping syncs converge on the same rows.
 */
export async function commitImport(
  account: AccountRef,
  input: {
    fileName?: string;
    sourceType?: string;
    timezoneOffsetHours?: number;
    items: CommitItemInput[];
  }
): Promise<CommitResult> {
  const items = Array.isArray(input.items) ? input.items : [];
  const selected = items.filter((item) => item.include !== false && item.candidate);

  return withAccountLock(account.id, async () => {
    const batch = await createImportBatchRecord({
      accountId: account.id,
      fileName: input.fileName || 'report-sync',
      sourceType: input.sourceType || 'report_import',
      totalParsed: items.length,
      insertedCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      reportTimezoneOffset:
        input.timezoneOffsetHours ?? account.timezoneOffsetHours,
    });

    const existing = await listTradesByAccount(account.id);
    const reclassified = classifyImportedTrades(
      selected.map((i) => i.candidate),
      existing,
      { setup: IMPORT_DEFAULT_SETUP, timeframe: null }
    );

    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = items.length - selected.length;
    const duplicates: Array<{ row: ClassifiedImportRow; override: CommitItemInput }> = [];

    for (let i = 0; i < reclassified.length; i++) {
      const row = reclassified[i];
      const override = selected[i];
      if (row.action === 'SKIP_DUPLICATE') {
        duplicates.push({ row, override });
      }
    }

    for (let i = 0; i < reclassified.length; i++) {
      const row = reclassified[i];
      const override = selected[i];
      const c = row.candidate;
      const finalSession = override.session || row.session;
      const finalSetup = override.setup || row.setup;
      const finalTimeframe =
        override.timeframe !== undefined ? override.timeframe : row.timeframe;

      if (row.action === 'NEW') {
        const { inserted } = await insertTradeIfNew(
          { id: account.id, timezoneOffsetHours: account.timezoneOffsetHours },
          {
            pair: c.pair,
            position: c.position,
            setup: finalSetup,
            entryDate: c.entryDate,
            entryTime: c.entryTime,
            session: finalSession,
            lots: c.lots,
            riskAmount: c.riskAmount,
            entryPrice: c.entryPrice,
            stopLoss: c.stopLoss,
            takeProfit: c.takeProfit,
            exitPrice: c.exitPrice,
            exitDate: c.exitDate,
            exitTime: c.exitTime,
            exitReason: c.exitReason,
            commission: c.commission,
            swap: c.swap,
            brokerPnl: c.brokerPnl,
            timeframe: finalTimeframe,
            brokerTicket: c.brokerTicket,
            beforeScreenshot: c.beforeScreenshot,
            afterScreenshot: c.afterScreenshot,
            mistakes: c.mistakes,
            notes: c.notes,
            source: mapSourceLabel(input.sourceType),
          },
          { importBatchId: batch.id }
        );
        if (inserted) insertedCount++;
        else skippedCount++;
      } else if (row.action === 'UPDATE_CLOSE' && row.matchedTradeId) {
        const updated = await updateTradeRecord(
          { id: account.id, timezoneOffsetHours: account.timezoneOffsetHours },
          row.matchedTradeId,
          {
            exitPrice: c.exitPrice,
            exitDate: c.exitDate,
            exitTime: c.exitTime,
            exitReason: c.exitReason,
            commission: c.commission,
            swap: c.swap,
            brokerPnl: c.brokerPnl,
            stopLoss: c.stopLoss,
            takeProfit: c.takeProfit,
            importBatchId: batch.id,
          }
        );
        if (updated) updatedCount++;
        else skippedCount++;
      } else {
        skippedCount++;
      }
    }

    await updateImportBatchCounts(account.id, batch.id, {
      insertedCount,
      updatedCount,
      skippedCount,
    });

    return {
      insertedCount,
      updatedCount,
      skippedCount,
      batchId: batch.id,
      duplicateSuppressed: duplicates.length,
    };
  });
}

function mapSourceLabel(sourceType: string | undefined): TradeInput['source'] {
  const s = (sourceType || '').toLowerCase();
  if (s.includes('html')) return 'html_import';
  if (s.includes('excel') || s.includes('xlsx') || s.includes('spreadsheet'))
    return 'excel_import';
  if (s.includes('json')) return 'json_import';
  return 'paste_import';
}

// ── Webhook / MT5 auto-sync ─────────────────────────────────────────────────

export interface WebhookResult {
  accountId: string;
  accountName: string;
  strategyName: string;
  detectedFormat: string;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
}

/**
 * Applies an MT5 EA / Python watcher payload to the account that owns the token.
 * Repeated payloads are idempotent; open positions get their SL/TP refreshed and
 * closed positions update in place without creating duplicates.
 */
export async function ingestWebhookPayload(
  account: JournalAccount,
  rawBody: string,
  contentType: string
): Promise<WebhookResult> {
  let reportText = rawBody;
  let fileName = 'webhook-sync';

  if (contentType.includes('application/json')) {
    let json: unknown;
    try {
      json = JSON.parse(rawBody);
    } catch {
      throw new Error('Webhook body was not valid JSON.');
    }
    const obj = (json || {}) as {
      rawReport?: string;
      fileName?: string;
      trades?: unknown[];
    };
    if (obj.rawReport) {
      reportText = obj.rawReport;
      fileName = obj.fileName || 'webhook-report';
    } else if (Array.isArray(obj.trades)) {
      reportText = JSON.stringify(obj.trades);
      fileName = obj.fileName || 'webhook-json';
    } else {
      reportText = JSON.stringify([json]);
      fileName = obj.fileName || 'webhook-single-trade';
    }
  }

  const tz = account.timezoneOffsetHours;
  const parsed = parsePastedOrTextReport(reportText, fileName, tz);

  return withAccountLock(account.id, async () => {
    const existing = await listTradesByAccount(account.id);
    const existingById = new Map(existing.map((t) => [t.id, t]));
    const rows = classifyImportedTrades(parsed.trades, existing, {
      setup: IMPORT_DEFAULT_SETUP,
      timeframe: null,
    });

    const hasOpenUpdates = rows.some((r) => {
      if (r.action !== 'SKIP_DUPLICATE' || !r.matchedTradeId || !r.candidate.isOpen)
        return false;
      const prev = existingById.get(r.matchedTradeId);
      if (!prev || prev.exitPrice !== null) return false;
      const slChanged =
        r.candidate.stopLoss !== null && r.candidate.stopLoss !== prev.stopLoss;
      const tpChanged =
        r.candidate.takeProfit !== null && r.candidate.takeProfit !== prev.takeProfit;
      return slChanged || tpChanged;
    });

    const hasChanges =
      hasOpenUpdates ||
      rows.some((r) => r.action === 'NEW' || r.action === 'UPDATE_CLOSE');

    const batch = hasChanges
      ? await createImportBatchRecord({
          accountId: account.id,
          fileName,
          sourceType: 'webhook',
          totalParsed: rows.length,
          insertedCount: 0,
          updatedCount: 0,
          skippedCount: 0,
          reportTimezoneOffset: tz,
        })
      : null;

    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    for (const row of rows) {
      const c = row.candidate;
      if (row.action === 'NEW') {
        const { inserted } = await insertTradeIfNew(
          { id: account.id, timezoneOffsetHours: tz },
          {
            pair: c.pair,
            position: c.position,
            setup: row.setup,
            entryDate: c.entryDate,
            entryTime: c.entryTime,
            session: row.session,
            lots: c.lots,
            riskAmount: c.riskAmount,
            entryPrice: c.entryPrice,
            stopLoss: c.stopLoss,
            takeProfit: c.takeProfit,
            exitPrice: c.exitPrice,
            exitDate: c.exitDate,
            exitTime: c.exitTime,
            exitReason: c.exitReason,
            commission: c.commission,
            swap: c.swap,
            brokerPnl: c.brokerPnl,
            brokerTicket: c.brokerTicket,
            notes: c.notes,
            source: 'webhook',
          },
          { importBatchId: batch?.id ?? null }
        );
        if (inserted) insertedCount++;
        else skippedCount++;
      } else if (row.action === 'UPDATE_CLOSE' && row.matchedTradeId) {
        const updated = await updateTradeRecord(
          { id: account.id, timezoneOffsetHours: tz },
          row.matchedTradeId,
          {
            stopLoss: c.stopLoss ?? undefined,
            takeProfit: c.takeProfit ?? undefined,
            exitPrice: c.exitPrice,
            exitDate: c.exitDate,
            exitTime: c.exitTime,
            exitReason: c.exitReason,
            commission: c.commission,
            swap: c.swap,
            brokerPnl: c.brokerPnl,
            importBatchId: batch?.id ?? null,
          }
        );
        if (updated) updatedCount++;
        else skippedCount++;
      } else if (
        row.action === 'SKIP_DUPLICATE' &&
        row.matchedTradeId &&
        c.isOpen
      ) {
        const prev = existingById.get(row.matchedTradeId);
        const slChanged =
          prev &&
          prev.exitPrice === null &&
          c.stopLoss !== null &&
          c.stopLoss !== prev.stopLoss;
        const tpChanged =
          prev &&
          prev.exitPrice === null &&
          c.takeProfit !== null &&
          c.takeProfit !== prev.takeProfit;
        if (slChanged || tpChanged) {
          const updated = await updateTradeRecord(
            { id: account.id, timezoneOffsetHours: tz },
            row.matchedTradeId,
            {
              stopLoss: c.stopLoss ?? undefined,
              takeProfit: c.takeProfit ?? undefined,
              importBatchId: batch?.id ?? null,
            }
          );
          if (updated) updatedCount++;
          else skippedCount++;
        } else {
          skippedCount++;
        }
      } else {
        skippedCount++;
      }
    }

    if (batch) {
      await updateImportBatchCounts(account.id, batch.id, {
        insertedCount,
        updatedCount,
        skippedCount,
      });
    }

    return {
      accountId: account.id,
      accountName: account.accountName,
      strategyName: account.strategyName,
      detectedFormat: parsed.detectedFormat,
      insertedCount,
      updatedCount,
      skippedCount,
    };
  });
}

// ── Backup / restore ────────────────────────────────────────────────────────

export async function buildAccountBackup(
  account: AccountRef
): Promise<AccountBackupFile> {
  const trades = await listTradesByAccount(account.id);
  return {
    format: 'jay-journal-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    account: {
      accountName: account.accountName,
      strategyName: account.strategyName,
      strategyDescription: account.strategyDescription,
      accountNumber: null,
      initialCapital: account.initialCapital,
      currency: account.currency,
      defaultRiskPct: account.defaultRiskPct,
      breakevenThreshold: account.breakevenThreshold,
      dailyLossLimitPct: account.dailyLossLimitPct,
      timezoneOffsetHours: account.timezoneOffsetHours,
    },
    trades,
  };
}

export interface RestoreResult {
  inserted: number;
  skipped: number;
  sourceAccount: { accountName: string | null; strategyName: string | null };
}

/**
 * Restores a Jay Journal backup into the currently selected account. The backup
 * header travels with the file for attribution; trades are matched by account
 * fingerprint so a restore is always idempotent.
 */
export async function restoreAccountBackup(
  account: AccountRef,
  payloadText: string
): Promise<RestoreResult> {
  let parsedHeader: {
    accountName: string | null;
    strategyName: string | null;
  } = { accountName: null, strategyName: null };

  let items: ParsedTradeCandidate[] = [];

  try {
    const data = JSON.parse(payloadText) as {
      format?: string;
      account?: { accountName?: string; strategyName?: string };
      trades?: unknown[];
      [key: string]: unknown;
    };
    if (data && data.format === 'jay-journal-backup') {
      parsedHeader = {
        accountName: data.account?.accountName?.trim() || null,
        strategyName: data.account?.strategyName?.trim() || null,
      };
      items = Array.isArray(data.trades)
        ? parsePastedOrTextReport(
            JSON.stringify(data.trades),
            'backup.json',
            account.timezoneOffsetHours
          ).trades
        : [];
    }
  } catch {
    // fall through to generic parse
  }

  if (items.length === 0) {
    items = parsePastedOrTextReport(
      payloadText,
      'backup.json',
      account.timezoneOffsetHours
    ).trades;
  }

  if (items.length === 0) {
    return { inserted: 0, skipped: 0, sourceAccount: parsedHeader };
  }

  const result = await commitImport(account, {
    fileName: 'backup-restore.json',
    sourceType: 'JSON Backup',
    items: items.map((c) => ({ candidate: c })),
  });

  return {
    inserted: result.insertedCount,
    skipped: result.skippedCount + result.updatedCount,
    sourceAccount: parsedHeader,
  };
}

export async function listAccountBatches(accountId: string) {
  return listImportBatchesByAccount(accountId, 20);
}

export async function accountTradeSnapshot(accountId: string) {
  return listTradesByAccount(accountId);
}

export async function findTradeInAccount(accountId: string, tradeId: string) {
  return getTradeForAccount(accountId, tradeId);
}

export type { DbMode };
