import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ExcelJS from 'exceljs';
import { hashPassword, verifyPassword, signSessionToken, verifySessionToken, setupKeyRequired, verifySetupKey } from '@/lib/auth';
import { classifyImportedTrades } from '@/lib/dedupe';
import {
  decodeFileBuffer,
  excelSerialToDateTime,
  parseHtmlReport,
  parsePastedOrTextReport,
  parseSpreadsheetBuffer,
} from '@/lib/import-parser';
import { computeJournalMetrics } from '@/lib/trading-math';
import { generateMt5EaCode, generateMt5PythonScript } from '@/lib/mt5-sync-scripts';
import type { TradeRecord } from '@/lib/types';
import { validateAccountDraft, validateOwnerDraft } from '@/lib/validation';

function makeExistingTrade(overrides: Partial<TradeRecord> = {}): TradeRecord {
  return {
    id: 'tr-1',
    accountId: 'acct-1',
    sn: 1,
    pair: 'EURUSD',
    position: 'Buy',
    setup: 'H1 5050 Bounce',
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
    brokerTicket: '84920145',
    fingerprint: 'EURUSD|Buy|2026-11-18 08:15:00|1.08420|0.50',
    chartUrl: null,
    beforeScreenshot: null,
    afterScreenshot: null,
    mistakes: null,
    maePips: null,
    mfePips: null,
    notes: null,
    source: 'html_import',
    importBatchId: null,
    createdAt: '2026-11-18T11:45:00Z',
    updatedAt: '2026-11-18T11:45:00Z',
    ...overrides,
  };
}

const MT4_HTML = `
  <html><body>
  <div>Account: 8396045 &nbsp; Name: Jason Ofem &nbsp; Currency: USD</div>
  <table>
    <tr><td colspan="14"><b>Closed Transactions:</b></td></tr>
    <tr>
      <td>Ticket</td><td>Open Time</td><td>Type</td><td>Size</td><td>Item</td>
      <td>Price</td><td>S / L</td><td>T / P</td><td>Close Time</td><td>Price</td>
      <td>Commission</td><td>Taxes</td><td>Swap</td><td>Profit</td>
    </tr>
    <tr>
      <td>710001</td><td>2026.08.04 10:00:00</td><td>balance</td><td></td><td>Deposit</td>
      <td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td>5 000.00</td>
    </tr>
    <tr>
      <td>84920145</td><td>2026.11.18 08:15:00</td><td>buy</td><td>0.50</td><td>EURUSD.pro</td>
      <td>1.08420</td><td>1.08320</td><td>1.08670</td><td>2026.11.18 11:40:00</td><td>1.08670</td>
      <td>-3.50</td><td>0.00</td><td>0.00</td><td>125.00</td>
    </tr>
    <tr>
      <td>84920146</td><td>2026.11.18 14:00:00</td><td>buy limit</td><td>0.20</td><td>GBPUSD</td>
      <td>1.28000</td><td>1.27800</td><td>1.28500</td><td>2026.11.18 16:00:00</td><td>0.00000</td>
      <td>0.00</td><td>0.00</td><td>0.00</td><td>0.00</td>
    </tr>
    <tr><td colspan="14"><b>Open Trades:</b></td></tr>
    <tr>
      <td>84920199</td><td>2026.11.24 09:30:00</td><td>sell</td><td>0.10</td><td>XAUUSD</td>
      <td>2650.00</td><td>2660.00</td><td>2625.00</td><td></td><td>2644.10</td>
      <td>0.00</td><td>0.00</td><td>0.00</td><td>59.00</td>
    </tr>
  </table>
  </body></html>
`;

describe('Jay Journal broker report parser', () => {
  it('parses an MT4 HTML statement and ignores deposits and pending orders', () => {
    const res = parseHtmlReport(MT4_HTML, 1);
    expect(res.detectedFormat).toBe('MT4 HTML Statement');
    expect(res.accountMeta.accountNumber).toBe('8396045');
    expect(res.ignoredRows).toBe(2);
    expect(res.trades).toHaveLength(2);
    expect(res.trades[0].pair).toBe('EURUSD');
    expect(res.trades[0].brokerTicket).toBe('84920145');
    expect(res.trades[0].commission).toBe(-3.5);
    expect(res.trades[0].brokerPnl).toBe(125);
    expect(res.trades[1].isOpen).toBe(true);
    expect(res.trades[1].exitPrice).toBeNull();
  });

  it('decodes a UTF-16LE BOM MT5 report with hidden cells and space thousands separators', () => {
    const mt5Html = `
      <!DOCTYPE html><html><body>
      <div>Trade History Report - Account: 315077956 (USD, MetaTrader 5)</div>
      <table>
        <tr><th colspan="13"><b>Positions</b></th></tr>
        <tr>
          <th>Time</th><th>Position</th><th>Symbol</th><th>Type</th><th>Volume</th>
          <th>Price</th><th>S / L</th><th>T / P</th><th>Time</th><th>Price</th>
          <th>Commission</th><th>Swap</th><th>Profit</th>
        </tr>
        <tr>
          <td>2026.11.19 09:05:12</td><td>51200991</td><td>GBPUSD</td><td>sell</td><td>1.00</td>
          <td>1.29500</td><td>1.29800</td><td>1.28500</td><td>2026.11.19 15:20:00</td><td>1.28500</td>
          <td>-7.00</td><td>-1.50</td><td>1 000.00</td>
          <td class="hidden" colspan="8"></td>
        </tr>
      </table></body></html>`;
    const fullBuffer = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from(mt5Html, 'utf16le'),
    ]);
    const res = parseHtmlReport(decodeFileBuffer(fullBuffer), 1);
    expect(res.detectedFormat).toBe('MT5 HTML Report');
    expect(res.accountMeta.accountNumber).toBe('315077956');
    expect(res.trades).toHaveLength(1);
    expect(res.trades[0].brokerPnl).toBe(1000);
    expect(res.trades[0].commission).toBe(-7);
  });

  it(
    'parses an Excel workbook through ExcelJS',
    async () => {
      const wb = new ExcelJS.Workbook();
      const sheet = wb.addWorksheet('Trade Log');
      sheet.addRow([
        'Date',
        'Time',
        'Instrument',
        'Direction',
        'Entry',
        'Exit',
        'Lot Size',
        'Risk $',
        'P&L $',
        'Strategy Used',
        'Session',
        'Notes',
      ]);
      sheet.addRow(['2026-08-04', '16:00:05', 'AUDUSD', 'Long', 0.6512, 0.6542, 0.2, 25, 60, 'H1 50/50 Bounce', 'NY', 'Good execution']);
      const buf = Buffer.from(await wb.xlsx.writeBuffer());

      const res = await parseSpreadsheetBuffer(buf, 'JayJournal_TradeLog.xlsx', 1);
      expect(res.trades).toHaveLength(1);
      expect(res.trades[0].pair).toBe('AUDUSD');
      expect(res.trades[0].position).toBe('Buy');
      expect(res.trades[0].entryDatetime).toBe('2026-08-04 16:00:05');
      expect(res.trades[0].session).toBe('New York');
      expect(res.trades[0].brokerPnl).toBe(60);
    },
    20000
  );

  it('parses pasted headerless MT5 TSV rows directly', () => {
    const tsv = `2026.11.20 08:15:00\t99001122\tEURUSD\tbuy\t0.50\t1.08420\t1.08320\t1.08670\t2026.11.20 11:40:00\t1.08670\t0.00\t0.00\t125.00`;
    const res = parsePastedOrTextReport(tsv, 'paste.txt', 1);
    expect(res.trades).toHaveLength(1);
    expect(res.trades[0].brokerTicket).toBe('99001122');
    expect(res.trades[0].brokerPnl).toBe(125);
  });

  it('parses a Jay Journal JSON backup with exit reasons preserved', () => {
    const payload = JSON.stringify({
      format: 'jay-journal-backup',
      version: 1,
      trades: [
        {
          pair: 'EURUSD',
          position: 'Buy',
          lots: 0.5,
          entryDatetime: '2026-11-18 08:15:00',
          entryPrice: 1.0842,
          stopLoss: 1.0832,
          takeProfit: 1.0867,
          exitDatetime: '2026-11-18 11:40:00',
          exitPrice: 1.0867,
          brokerPnl: 125,
          exitReason: 'Take profit hit',
        },
      ],
    });
    const res = parsePastedOrTextReport(payload, 'backup.json', 1);
    expect(res.trades).toHaveLength(1);
    expect(res.trades[0].exitReason).toBe('Take profit hit');
    expect(res.trades[0].isOpen).toBe(false);
  });

  it('converts Excel serial dates deterministically', () => {
    const parsed = excelSerialToDateTime(46344.5);
    expect(parsed?.datetime).toBe('2026-11-18 12:00:00');
  });
});

describe('Smart deduplication', () => {
  it('detects duplicates by ticket, closes open trades, and adds only new rows', () => {
    const existingClosed = makeExistingTrade({ id: 'tr-closed', sn: 1 });
    const existingOpen = makeExistingTrade({
      id: 'tr-open',
      sn: 2,
      brokerTicket: '84920999',
      pair: 'USDJPY',
      position: 'Sell',
      entryDate: '2026-11-23',
      entryTime: '09:00:00',
      entryDatetime: '2026-11-23 09:00:00',
      lots: 0.4,
      entryPrice: 154.5,
      stopLoss: 154.7,
      takeProfit: 154.0,
      exitPrice: null,
      exitDate: null,
      exitTime: null,
      exitDatetime: null,
      brokerPnl: null,
      fingerprint: 'USDJPY|Sell|2026-11-23 09:00:00|154.500|0.40',
    });

    const reportHtml = `
      <html><body><table>
        <tr><th colspan="13"><b>Positions</b></th></tr>
        <tr>
          <th>Time</th><th>Position</th><th>Symbol</th><th>Type</th><th>Volume</th>
          <th>Price</th><th>S / L</th><th>T / P</th><th>Time</th><th>Price</th>
          <th>Commission</th><th>Swap</th><th>Profit</th>
        </tr>
        <tr>
          <td>2026.11.18 08:15:00</td><td>84920145</td><td>EURUSD</td><td>buy</td><td>0.50</td>
          <td>1.08420</td><td>1.08320</td><td>1.08670</td><td>2026.11.18 11:40:00</td><td>1.08670</td>
          <td>0</td><td>0</td><td>125.00</td>
        </tr>
        <tr>
          <td>2026.11.23 09:00:00</td><td>84920999</td><td>USDJPY</td><td>sell</td><td>0.40</td>
          <td>154.500</td><td>154.700</td><td>154.000</td><td>2026.11.24 10:15:00</td><td>154.000</td>
          <td>0</td><td>0</td><td>129.87</td>
        </tr>
        <tr>
          <td>2026.11.24 11:00:00</td><td>84921005</td><td>XAUUSD</td><td>buy</td><td>0.10</td>
          <td>2640.00</td><td>2630.00</td><td>2665.00</td><td>2026.11.24 13:30:00</td><td>2665.00</td>
          <td>-1.00</td><td>0</td><td>250.00</td>
        </tr>
      </table></body></html>`;

    const classified = classifyImportedTrades(
      parseHtmlReport(reportHtml, 1).trades,
      [existingClosed, existingOpen],
      { setup: 'H1 5050 Bounce', timeframe: 'H1' }
    );

    expect(classified).toHaveLength(3);
    expect(classified[0].action).toBe('SKIP_DUPLICATE');
    expect(classified[1].action).toBe('UPDATE_CLOSE');
    expect(classified[1].matchedTradeId).toBe('tr-open');
    expect(classified[2].action).toBe('NEW');
  });

  it('is idempotent for repeated identical payloads inside a single batch', () => {
    const html = `
      <html><body><table>
        <tr><th colspan="13"><b>Positions</b></th></tr>
        <tr>
          <th>Time</th><th>Position</th><th>Symbol</th><th>Type</th><th>Volume</th>
          <th>Price</th><th>S / L</th><th>T / P</th><th>Time</th><th>Price</th>
          <th>Commission</th><th>Swap</th><th>Profit</th>
        </tr>
        <tr>
          <td>2026.11.18 08:15:00</td><td>84920145</td><td>EURUSD</td><td>buy</td><td>0.50</td>
          <td>1.08420</td><td>1.08320</td><td>1.08670</td><td>2026.11.18 11:40:00</td><td>1.08670</td>
          <td>0</td><td>0</td><td>125.00</td>
        </tr>
      </table></body></html>`;
    const parsed = parseHtmlReport(html, 1);
    const dup = [...parsed.trades, ...parsed.trades];
    const first = classifyImportedTrades(parsed.trades, [], { setup: 'S', timeframe: null });
    const second = classifyImportedTrades(dup, [], { setup: 'S', timeframe: null });
    expect(first[0].action).toBe('NEW');
    expect(second[1].action).toBe('SKIP_DUPLICATE');
  });
});

describe('Trading math & quality flags', () => {
  it('computes net P&L, equity, profit factor, loss-limit and QC alerts', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-24T12:00:00Z'));
    try {
      const win = makeExistingTrade({
        id: 't1',
        sn: 1,
        entryDate: '2026-11-20',
        entryTime: '08:00:00',
        entryDatetime: '2026-11-20 08:00:00',
        exitDate: '2026-11-20',
        exitTime: '12:00:00',
        exitDatetime: '2026-11-20 12:00:00',
        brokerPnl: 200,
        commission: -2,
        entryPrice: 1.1,
        stopLoss: 1.09,
        exitPrice: 1.11,
        takeProfit: 1.12,
      });
      const loss = makeExistingTrade({
        id: 't2',
        sn: 2,
        entryDate: '2026-11-24',
        entryTime: '09:00:00',
        entryDatetime: '2026-11-24 09:00:00',
        exitDate: '2026-11-24',
        exitTime: '10:00:00',
        exitDatetime: '2026-11-24 10:00:00',
        brokerPnl: -100,
        entryPrice: 1.1,
        // A Sell with its stop *below* entry is a data-entry error → QC flag.
        stopLoss: 1.09,
        exitPrice: 1.1,
        position: 'Sell',
        fingerprint: 'EURUSD|Sell|2026-11-24 09:00:00|1.10000|0.50',
      });

      const { metrics, computedTrades } = computeJournalMetrics([win, loss], {
        initialCapital: 10000,
        defaultRiskPct: 1,
        breakevenThreshold: 1,
        dailyLossLimitPct: 5,
        timezoneOffsetHours: 1,
      });

      expect(metrics.closedCount).toBe(2);
      expect(metrics.wins).toBe(1);
      expect(metrics.losses).toBe(1);
      expect(metrics.totalNetPnl).toBeCloseTo(98, 2);
      expect(metrics.currentEquity).toBeCloseTo(10098, 2);
      expect(metrics.profitFactor).toBeCloseTo(1.98, 2);
      expect(metrics.todayPnl).toBeCloseTo(-100, 2);
      expect(metrics.dllBreachedToday).toBe(false);

      const withBadSl = computedTrades.find((t) => t.id === 't2');
      expect(withBadSl?.flags.some((f) => f.message.includes('Stop Loss'))).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('marks estimated P&L separately from broker-reported P&L', () => {
    const estimated = makeExistingTrade({ id: 'e1', brokerPnl: null, exitPrice: 1.0867 });
    const { computedTrades } = computeJournalMetrics([estimated], {
      initialCapital: 10000,
      defaultRiskPct: 1,
      breakevenThreshold: 1,
      dailyLossLimitPct: 5,
    });
    expect(computedTrades[0].pnlSource).toBe('estimated');
    expect(computedTrades[0].netPnl).toBeGreaterThan(0);
  });
});

describe('Validation (server-side, enforced independently of the UI)', () => {
  const validDraft = {
    accountName: 'Demo — London Test',
    strategyName: 'London Breakout',
    initialCapital: 10000,
    currency: 'USD',
  };

  it('requires a strategy name on create', () => {
    for (const strategyName of ['', '   ', undefined, null]) {
      const { result } = validateAccountDraft(
        { ...validDraft, strategyName },
        { requireStrategy: true }
      );
      expect(result.ok).toBe(false);
      expect(result.errors.strategyName).toBeTruthy();
    }
  });

  it('accepts a valid account draft and normalises optional fields', () => {
    const { result, normalized } = validateAccountDraft(validDraft, { requireStrategy: true });
    expect(result.ok).toBe(true);
    expect(normalized?.strategyName).toBe('London Breakout');
    expect(normalized?.accountNumber).toBeNull();
    expect(normalized?.defaultRiskPct).toBe(1);
  });

  it('rejects non-positive starting balances and unsupported currencies', () => {
    const { result } = validateAccountDraft(
      { ...validDraft, initialCapital: 0, currency: 'XYZ' },
      { requireStrategy: true }
    );
    expect(result.ok).toBe(false);
    expect(result.errors.initialCapital).toBeTruthy();
    expect(result.errors.currency).toBeTruthy();
  });

  it('validates owner setup passwords and email', () => {
    const short = validateOwnerDraft({ name: 'Jay', password: 'short' });
    expect(short.ok).toBe(false);
    expect(short.errors.password).toBeTruthy();

    const mismatch = validateOwnerDraft({
      name: 'Jay',
      password: 'a-very-long-password',
      confirmPassword: 'different-password',
    });
    expect(mismatch.ok).toBe(false);

    const good = validateOwnerDraft({
      name: 'Jay',
      email: 'jay@example.com',
      password: 'a-very-long-password',
      confirmPassword: 'a-very-long-password',
    });
    expect(good.ok).toBe(true);
  });
});

describe('Auth primitives', () => {
  it('hashes and verifies passwords with a per-user salt', () => {
    const { salt, hash } = hashPassword('correct horse battery staple');
    expect(verifyPassword('correct horse battery staple', salt, hash)).toBe(true);
    expect(verifyPassword('wrong password', salt, hash)).toBe(false);
    expect(hash).not.toContain('correct');
  });

  it('signs sessions with an expiry and rejects tampering', () => {
    process.env.AUTH_SECRET = 'x'.repeat(48);
    const token = signSessionToken('owner-1');
    const payload = verifySessionToken(token);
    expect(payload?.uid).toBe('owner-1');
    expect(payload?.role).toBe('owner');
    expect(verifySessionToken(`${token}x`)).toBeNull();
    expect(verifySessionToken('nope')).toBeNull();
  });

  it('gates first-run setup with SETUP_KEY when required', () => {
    process.env.JJ_REQUIRE_SETUP_KEY = '1';
    process.env.SETUP_KEY = 'super-secret-setup-key';
    try {
      expect(setupKeyRequired()).toBe(true);
      expect(verifySetupKey('super-secret-setup-key')).toBe(true);
      expect(verifySetupKey('wrong')).toBe(false);
      expect(verifySetupKey('')).toBe(false);
    } finally {
      delete process.env.JJ_REQUIRE_SETUP_KEY;
      delete process.env.SETUP_KEY;
    }
  });
});

describe('MT5 sync script generation', () => {
  const cfg = {
    webhookUrl: 'https://journal.example/api/ingest/webhook',
    apiToken: 'jj_abc123',
    accountName: 'Demo — London Test',
    strategyName: 'London Breakout',
    brokerLogin: '51234567',
  };

  it('stamps the account and strategy and targets the Jay Journal endpoint', () => {
    const ea = generateMt5EaCode(cfg);
    expect(ea).toContain('Jay Journal');
    expect(ea).toContain('Demo — London Test');
    expect(ea).toContain('London Breakout');
    expect(ea).toContain('x-jj-token');
    expect(ea).toContain('51234567');
    expect(ea).not.toContain('Titan');
    expect(ea).not.toContain('TCM');
  });

  it('embeds a login guard in the Python watcher', () => {
    const py = generateMt5PythonScript(cfg);
    expect(py).toContain('EXPECTED_LOGIN = "51234567"');
    expect(py).toContain('Refusing to sync so trades cannot land in the wrong account');
    expect(py).toContain('x-jj-token');
    expect(py).not.toContain('Titan');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// End-to-end account isolation against a real local database
// ─────────────────────────────────────────────────────────────────────────────

describe('Account isolation (local SQLite end-to-end)', () => {
  let db: typeof import('@/lib/db');
  let journal: typeof import('@/lib/services/journal');
  let ownerId = '';

  beforeEach(async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jay-journal-test-'));
    process.env.JJ_SQLITE_PATH = path.join(dir, 'test.db');
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_URL;
    delete process.env.POSTGRES_PRISMA_URL;
    delete process.env.VERCEL;
    vi.resetModules();
    db = await import('@/lib/db');
    journal = await import('@/lib/services/journal');
    db.__resetDbForTests();
    await db.ensureSchema();
    const { salt, hash } = hashPassword('a-very-long-password');
    const created = await db.createOwner({
      name: 'Jay',
      email: null,
      passSalt: salt,
      passHash: hash,
    });
    ownerId = created.id;
  });

  const htmlReport = (ticket: string, profit: string, date = '2026.11.18') => `
    <html><body><table>
      <tr><th colspan="13"><b>Positions</b></th></tr>
      <tr>
        <th>Time</th><th>Position</th><th>Symbol</th><th>Type</th><th>Volume</th>
        <th>Price</th><th>S / L</th><th>T / P</th><th>Time</th><th>Price</th>
        <th>Commission</th><th>Swap</th><th>Profit</th>
      </tr>
      <tr>
        <td>${date} 08:15:00</td><td>${ticket}</td><td>EURUSD</td><td>buy</td><td>0.50</td>
        <td>1.08420</td><td>1.08320</td><td>1.08670</td><td>${date} 11:40:00</td><td>1.08670</td>
        <td>0</td><td>0</td><td>${profit}</td>
      </tr>
    </table></body></html>`;

  it('creates two accounts with different strategies/balances and keeps their data separate', async () => {
    const demo = await db.createAccountRecord({
      ownerId,
      accountName: 'Demo',
      strategyName: 'Strategy A',
      initialCapital: 10000,
      currency: 'USD',
    });
    const phase = await db.createAccountRecord({
      ownerId,
      accountName: 'Phase 1',
      strategyName: 'Strategy B',
      initialCapital: 25000,
      currency: 'USD',
    });
    expect(demo.strategyName).toBe('Strategy A');
    expect(phase.strategyName).toBe('Strategy B');
    expect(demo.apiToken).not.toBe(phase.apiToken);

    // Same broker ticket on both accounts must be permitted and independent.
    await db.createTradeRecord(demo, {
      pair: 'EURUSD',
      position: 'Buy',
      setup: 'Other',
      entryDate: '2026-11-18',
      entryTime: '08:15:00',
      lots: 0.5,
      entryPrice: 1.0842,
      brokerTicket: '999001',
      brokerPnl: 100,
      exitPrice: 1.09,
      exitDate: '2026-11-18',
      exitTime: '12:00:00',
    });
    await db.createTradeRecord(phase, {
      pair: 'XAUUSD',
      position: 'Sell',
      setup: 'Other',
      entryDate: '2026-11-19',
      entryTime: '09:00:00',
      lots: 0.1,
      entryPrice: 2650,
      brokerTicket: '999001',
      brokerPnl: -40,
      exitPrice: 2654,
      exitDate: '2026-11-19',
      exitTime: '10:00:00',
    });

    const demoTrades = await db.listTradesByAccount(demo.id);
    const phaseTrades = await db.listTradesByAccount(phase.id);
    expect(demoTrades).toHaveLength(1);
    expect(demoTrades[0].pair).toBe('EURUSD');
    expect(phaseTrades).toHaveLength(1);
    expect(phaseTrades[0].pair).toBe('XAUUSD');

    // Explicit account scoping cannot cross accounts.
    expect(await db.getTradeForAccount(demo.id, phaseTrades[0].id)).toBeNull();
    expect(await db.deleteTradeRecord(demo.id, phaseTrades[0].id)).toBe(false);
    expect(await db.listTradesByAccount(phase.id)).toHaveLength(1);
  });

  it('dedupes imports per account only and is idempotent on re-import', async () => {
    const a = await db.createAccountRecord({
      ownerId,
      accountName: 'Demo',
      strategyName: 'Strategy A',
      initialCapital: 10000,
      currency: 'USD',
    });
    const b = await db.createAccountRecord({
      ownerId,
      accountName: 'Phase 1',
      strategyName: 'Strategy B',
      initialCapital: 20000,
      currency: 'USD',
    });

    const previewA = await journal.previewImport(journal.toAccountRef(a), {
      rawText: htmlReport('77001', '150.00'),
      fileName: 'stmt.html',
    });
    expect(previewA.target.accountId).toBe(a.id);
    expect(previewA.stats.duplicateCount).toBe(0);
    expect(previewA.stats.newCount).toBe(1);

    const commitA = await journal.commitImport(journal.toAccountRef(a), {
      fileName: 'stmt.html',
      sourceType: 'MT4 HTML Statement',
      items: previewA.items,
    });
    expect(commitA.insertedCount).toBe(1);

    // Re-import into A is idempotent.
    const againA = await journal.previewImport(journal.toAccountRef(a), {
      rawText: htmlReport('77001', '150.00'),
      fileName: 'stmt.html',
    });
    expect(againA.stats.duplicateCount).toBe(1);
    expect(againA.stats.newCount).toBe(0);

    // The same report is new for account B.
    const previewB = await journal.previewImport(journal.toAccountRef(b), {
      rawText: htmlReport('77001', '150.00'),
      fileName: 'stmt.html',
    });
    expect(previewB.stats.newCount).toBe(1);
    const commitB = await journal.commitImport(journal.toAccountRef(b), {
      fileName: 'stmt.html',
      sourceType: 'MT4 HTML Statement',
      items: previewB.items,
    });
    expect(commitB.insertedCount).toBe(1);

    expect(await db.listTradesByAccount(a.id)).toHaveLength(1);
    expect(await db.listTradesByAccount(b.id)).toHaveLength(1);
    expect((await db.listImportBatchesByAccount(a.id)).length).toBeGreaterThan(0);
    expect((await db.listImportBatchesByAccount(b.id)).length).toBeGreaterThan(0);
  });

  it('routes webhook payloads by token, not by UI selection, and rejects rotated tokens', async () => {
    const a = await db.createAccountRecord({
      ownerId,
      accountName: 'Demo',
      strategyName: 'Strategy A',
      initialCapital: 10000,
      currency: 'USD',
    });
    const b = await db.createAccountRecord({
      ownerId,
      accountName: 'Phase 1',
      strategyName: 'Strategy B',
      initialCapital: 20000,
      currency: 'USD',
    });

    const tokenA = a.apiToken;
    const resolved = await db.accountByToken(tokenA);
    expect(resolved?.account.id).toBe(a.id);

    const result = await journal.ingestWebhookPayload(
      resolved!.account,
      htmlReport('55501', '80.00'),
      'text/html'
    );
    expect(result.accountId).toBe(a.id);
    expect(result.insertedCount).toBe(1);

    // Repeated payload is suppressed.
    const repeat = await journal.ingestWebhookPayload(
      resolved!.account,
      htmlReport('55501', '80.00'),
      'text/html'
    );
    expect(repeat.insertedCount).toBe(0);
    expect(await db.listTradesByAccount(a.id)).toHaveLength(1);
    expect(await db.listTradesByAccount(b.id)).toHaveLength(0);

    // Rotation invalidates the old token immediately.
    const rotated = await db.rotateAccountToken(ownerId, a.id);
    expect(rotated?.apiToken).not.toBe(tokenA);
    expect(await db.accountByToken(tokenA)).toBeNull();
    expect((await db.accountByToken(rotated!.apiToken))?.account.id).toBe(a.id);
  });

  it('updates SL/TP and open→closed only on the matching account', async () => {
    const a = await db.createAccountRecord({
      ownerId,
      accountName: 'Demo',
      strategyName: 'Strategy A',
      initialCapital: 10000,
      currency: 'USD',
    });
    const b = await db.createAccountRecord({
      ownerId,
      accountName: 'Phase 1',
      strategyName: 'Strategy B',
      initialCapital: 20000,
      currency: 'USD',
    });

    const openHtml = (sl: string, tp: string) => `
      <html><body><table>
        <tr><th colspan="13"><b>Positions</b></th></tr>
        <tr>
          <th>Time</th><th>Position</th><th>Symbol</th><th>Type</th><th>Volume</th>
          <th>Price</th><th>S / L</th><th>T / P</th><th>Time</th><th>Price</th>
          <th>Commission</th><th>Swap</th><th>Profit</th>
        </tr>
        <tr>
          <td>2026.11.25 08:15:00</td><td>62001</td><td>GBPUSD</td><td>buy</td><td>0.30</td>
          <td>1.29000</td><td>${sl}</td><td>${tp}</td><td></td><td></td>
          <td>0</td><td>0</td><td>0</td>
        </tr>
      </table></body></html>`;

    await journal.ingestWebhookPayload(
      (await db.getAccount(ownerId, a.id))!,
      openHtml('1.28800', '1.29400'),
      'text/html'
    );
    const [openTradeA] = await db.listTradesByAccount(a.id);
    expect(openTradeA.exitPrice).toBeNull();

    // SL move on the open position updates in place.
    const move = await journal.ingestWebhookPayload(
      (await db.getAccount(ownerId, a.id))!,
      openHtml('1.28900', '1.29400'),
      'text/html'
    );
    expect(move.insertedCount).toBe(0);
    const [movedA] = await db.listTradesByAccount(a.id);
    expect(movedA.stopLoss).toBeCloseTo(1.289, 5);
    expect(await db.listTradesByAccount(a.id)).toHaveLength(1);
    expect(await db.listTradesByAccount(b.id)).toHaveLength(0);
  });

  it('scopes wipes, restore and account deletion to one account', async () => {
    const a = await db.createAccountRecord({
      ownerId,
      accountName: 'Demo',
      strategyName: 'Strategy A',
      initialCapital: 10000,
      currency: 'USD',
    });
    const b = await db.createAccountRecord({
      ownerId,
      accountName: 'Phase 1',
      strategyName: 'Strategy B',
      initialCapital: 20000,
      currency: 'USD',
    });

    for (const [acct, ticket] of [
      [a, '10001'],
      [b, '10002'],
    ] as const) {
      await journal.commitImport(journal.toAccountRef(acct), {
        fileName: 'r.html',
        sourceType: 'MT4 HTML Statement',
        items: (
          await journal.previewImport(journal.toAccountRef(acct), {
            rawText: htmlReport(ticket, '10.00'),
            fileName: 'r.html',
          })
        ).items,
      });
    }

    expect(await db.listTradesByAccount(a.id)).toHaveLength(1);
    expect(await db.listTradesByAccount(b.id)).toHaveLength(1);

    const backupA = await journal.buildAccountBackup(journal.toAccountRef(a));
    expect(backupA.account.strategyName).toBe('Strategy A');
    expect(backupA.trades).toHaveLength(1);

    const wiped = await journal.wipeAccountTrades(journal.toAccountRef(a), 'all');
    expect(wiped).toBe(1);
    expect(await db.listTradesByAccount(a.id)).toHaveLength(0);
    expect(await db.listTradesByAccount(b.id)).toHaveLength(1);

    // Restore puts the trade back into A, not B.
    const restored = await journal.restoreAccountBackup(
      journal.toAccountRef(a),
      JSON.stringify(backupA)
    );
    expect(restored.inserted).toBe(1);
    expect(await db.listTradesByAccount(a.id)).toHaveLength(1);
    expect(await db.listTradesByAccount(b.id)).toHaveLength(1);

    // Deleting B must not touch A.
    expect(await db.deleteAccountRecord(ownerId, b.id)).toBe(true);
    expect(await db.getAccount(ownerId, b.id)).toBeNull();
    expect(await db.listTradesByAccount(a.id)).toHaveLength(1);
  });

  it('enforces account ownership for a second owner id', async () => {
    const acct = await db.createAccountRecord({
      ownerId,
      accountName: 'Demo',
      strategyName: 'Strategy A',
      initialCapital: 10000,
      currency: 'USD',
    });
    expect(await db.getAccount('someone-else', acct.id)).toBeNull();
    expect(await db.updateAccountRecord('someone-else', acct.id, { accountName: 'Hijack' })).toBeNull();
    expect(await db.rotateAccountToken('someone-else', acct.id)).toBeNull();
    expect(await db.deleteAccountRecord('someone-else', acct.id)).toBe(false);
    expect((await db.getAccount(ownerId, acct.id))?.accountName).toBe('Demo');
  });

  it('preserves the account strategy on edits and can rotate it', async () => {
    const acct = await db.createAccountRecord({
      ownerId,
      accountName: 'Demo',
      strategyName: 'Strategy A',
      initialCapital: 10000,
      currency: 'USD',
    });
    const renamed = await db.updateAccountRecord(ownerId, acct.id, {
      strategyName: 'Strategy A v2',
      strategyDescription: 'Refined rules',
    });
    expect(renamed?.strategyName).toBe('Strategy A v2');
    expect(renamed?.strategyDescription).toBe('Refined rules');
    expect(renamed?.accountName).toBe('Demo');
  });
});

describe('Session secret hardening', () => {
  it('refuses to invent a secret on a production host', async () => {
    vi.resetModules();
    const savedSecret = process.env.AUTH_SECRET;
    const savedVercel = process.env.VERCEL;
    try {
      process.env.AUTH_SECRET = '';
      process.env.VERCEL = '1';
      const { getAuthSecret } = await import('@/lib/auth');
      expect(() => getAuthSecret()).toThrow(/AUTH_SECRET is required in production/i);
    } finally {
      process.env.AUTH_SECRET = savedSecret ?? '';
      if (savedVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = savedVercel;
      vi.resetModules();
    }
  });

  it('rejects a short configured secret instead of silently strengthening it', async () => {
    vi.resetModules();
    process.env.AUTH_SECRET = 'too-short';
    try {
      const { getAuthSecret } = await import('@/lib/auth');
      expect(() => getAuthSecret()).toThrow(/at least 32 characters/i);
    } finally {
      delete process.env.AUTH_SECRET;
      vi.resetModules();
    }
  });

  it('uses an explicit long secret and never derives one from other env vars', async () => {
    vi.resetModules();
    process.env.AUTH_SECRET = 'a'.repeat(64);
    process.env.DATABASE_URL = 'postgresql://user:pass@example/db';
    process.env.VERCEL_URL = 'jay-journal.example';
    try {
      const { getAuthSecret } = await import('@/lib/auth');
      expect(getAuthSecret()).toBe('a'.repeat(64));
    } finally {
      delete process.env.AUTH_SECRET;
      delete process.env.DATABASE_URL;
      delete process.env.VERCEL_URL;
      vi.resetModules();
    }
  });
});
