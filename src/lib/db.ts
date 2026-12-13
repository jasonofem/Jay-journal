import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Pool as PgPool } from 'pg';
import type {
  AccountSummary,
  ImportBatchRecord,
  JournalAccount,
  OwnerProfile,
  TradeInput,
  TradeRecord,
  TradeSource,
} from './types';
import { buildTradeFingerprint } from './dedupe';
import {
  getDayOfWeekFromDate,
  normalizePair,
  normalizeSession,
  normalizeSetup,
} from './trading-math';

/**
 * Storage modes:
 *  - `postgres`  — any persistent PostgreSQL instance (production).
 *  - `local_sqlite` — Node's built-in SQLite file under .data/ (local dev +
 *    automated tests). Never used automatically on a production host.
 *  - `unconfigured` — a production host without a database. The app refuses to
 *    fall back to ephemeral storage and tells you to configure DATABASE_URL.
 */
export type DbMode = 'postgres' | 'local_sqlite' | 'unconfigured';

function getPgUrl(): string | null {
  return (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    null
  );
}

const isProductionHost = () =>
  process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';

export function getDbMode(): DbMode {
  if (getPgUrl()) return 'postgres';
  if (isProductionHost()) return 'unconfigured';
  return 'local_sqlite';
}

export function getDbModeMessage(): string | null {
  if (getDbMode() !== 'unconfigured') return null;
  return 'No database is configured. Add a persistent PostgreSQL DATABASE_URL to the deployment environment and redeploy. Jay Journal will not use ephemeral file storage in production.';
}

interface SqliteDbLike {
  exec(sql: string): void;
  prepare(sql: string): {
    all(...params: unknown[]): Record<string, unknown>[];
    get(...params: unknown[]): Record<string, unknown> | undefined;
    run(...params: unknown[]): { changes: number };
  };
}

let pgPool: PgPool | null = null;
let sqliteDb: SqliteDbLike | null = null;
let schemaInitialized = false;
let schemaPromise: Promise<void> | null = null;

/**
 * On serverless hosts each invocation may load a fresh copy of this module, so a
 * module-level pool would open new connections on every call and exhaust the
 * database's connection limit. Hanging the pool off `globalThis` lets warm
 * invocations reuse it, which is what Neon/pgBouncer expect.
 */
const PG_POOL_KEY = Symbol.for('jay-journal.pgPool');

function readSharedPgPool(): PgPool | null {
  const holder = globalThis as unknown as Record<symbol, PgPool | undefined>;
  return holder[PG_POOL_KEY] ?? null;
}

async function getPgPool(): Promise<PgPool> {
  if (pgPool) return pgPool;
  const shared = readSharedPgPool();
  if (shared) {
    pgPool = shared;
    return pgPool;
  }
  const connStr = getPgUrl();
  if (!connStr) {
    throw new Error('No PostgreSQL DATABASE_URL configured.');
  }
  const { Pool } = await import('pg');
  const isLocal =
    connStr.includes('localhost') ||
    connStr.includes('127.0.0.1') ||
    connStr.includes('sslmode=disable');

  pgPool = new Pool({
    connectionString: connStr,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: 5,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 15000,
    allowExitOnIdle: true,
  });
  // A dead connection must not poison the pool for warm invocations.
  pgPool.on('error', () => {
    /* handled per-query; swallow so the process does not crash */
  });
  (globalThis as unknown as Record<symbol, PgPool>)[PG_POOL_KEY] = pgPool;
  return pgPool;
}

function getSqliteDb(): SqliteDbLike {
  if (sqliteDb) return sqliteDb;
  const configuredPath = (process.env.JJ_SQLITE_PATH || '').trim();
  const dbPath = configuredPath || path.join(process.cwd(), '.data', 'jay-journal.db');
  // Either location may be a directory that does not exist yet. Create it so a
  // custom JJ_SQLITE_PATH (used for isolated dev/test databases) just works
  // instead of failing with "unable to open database file".
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  // Indirect require so Next/Turbopack does not try to bundle node:sqlite.
  const dynamicRequire = eval('require') as NodeRequire;
  const { DatabaseSync } = dynamicRequire('node:sqlite') as {
    DatabaseSync: new (filePath: string) => SqliteDbLike;
  };
  sqliteDb = new DatabaseSync(dbPath);
  return sqliteDb;
}

function toSqliteParams(
  sql: string,
  params: unknown[]
): { sql: string; expandedParams: unknown[] } {
  const expandedParams: unknown[] = [];
  const convertedSql = sql.replace(/\$(\d+)/g, (_, numStr) => {
    const idx = Number(numStr) - 1;
    const val = params[idx];
    if (typeof val === 'boolean') expandedParams.push(val ? 1 : 0);
    else if (val === undefined) expandedParams.push(null);
    else expandedParams.push(val);
    return '?';
  });
  return { sql: convertedSql, expandedParams };
}

/** Runs a parameterised query. Supported SQL is the portable subset shared by
 *  PostgreSQL and SQLite (no casts, no jsonb, no ON CONFLICT target tricks). */
export async function dbQuery<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  await ensureSchema();
  const mode = getDbMode();
  if (mode === 'unconfigured') {
    throw new Error(getDbModeMessage() || 'Database not configured.');
  }

  if (mode === 'postgres') {
    const pool = await getPgPool();
    const res = await pool.query(sql, params);
    return res.rows as T[];
  }

  const db = getSqliteDb();
  const { sql: sqliteSql, expandedParams } = toSqliteParams(sql, params);
  const trimmed = sqliteSql.trim().toUpperCase();
  if (trimmed.startsWith('SELECT') || trimmed.includes('RETURNING')) {
    return db.prepare(sqliteSql).all(...expandedParams) as T[];
  }
  db.prepare(sqliteSql).run(...expandedParams);
  return [];
}

/**
 * Serialises account-scoped write sequences (import commits, webhook syncs,
 * restores) per account inside a single server process. Combined with the
 * unique account_id + fingerprint index this makes repeated imports idempotent
 * even when two requests land at the same moment.
 */
const accountLocks = new Map<string, Promise<unknown>>();

export async function withAccountLock<T>(
  accountId: string,
  fn: () => Promise<T>
): Promise<T> {
  const previous = accountLocks.get(accountId) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => gate);
  accountLocks.set(accountId, chained);
  try {
    await previous.catch(() => undefined);
    return await fn();
  } finally {
    release();
    if (accountLocks.get(accountId) === chained) accountLocks.delete(accountId);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Schema
// ─────────────────────────────────────────────────────────────────────────────

const TABLES = [
  `CREATE TABLE IF NOT EXISTS owner (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT,
    pass_salt TEXT NOT NULL,
    pass_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS journal_accounts (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    account_name TEXT NOT NULL,
    strategy_name TEXT NOT NULL,
    strategy_description TEXT,
    account_number TEXT,
    initial_capital DOUBLE PRECISION NOT NULL,
    currency TEXT NOT NULL,
    default_risk_pct DOUBLE PRECISION NOT NULL,
    breakeven_threshold DOUBLE PRECISION NOT NULL,
    daily_loss_limit_pct DOUBLE PRECISION NOT NULL,
    timezone_offset_hours INTEGER NOT NULL,
    api_token TEXT NOT NULL UNIQUE,
    token_rotated_at TEXT,
    token_last_used_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS import_batches (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    file_name TEXT NOT NULL,
    source_type TEXT NOT NULL,
    total_parsed INTEGER NOT NULL DEFAULT 0,
    inserted_count INTEGER NOT NULL DEFAULT 0,
    updated_count INTEGER NOT NULL DEFAULT 0,
    skipped_count INTEGER NOT NULL DEFAULT 0,
    report_timezone_offset INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS trades (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    sn INTEGER NOT NULL,
    pair TEXT NOT NULL,
    position TEXT NOT NULL,
    setup TEXT NOT NULL,
    custom_setup TEXT,
    entry_date TEXT NOT NULL,
    entry_time TEXT NOT NULL,
    entry_datetime TEXT NOT NULL,
    day_of_week TEXT NOT NULL,
    session TEXT NOT NULL,
    lots DOUBLE PRECISION NOT NULL,
    risk_amount DOUBLE PRECISION,
    risk_pct DOUBLE PRECISION,
    entry_price DOUBLE PRECISION NOT NULL,
    stop_loss DOUBLE PRECISION,
    take_profit DOUBLE PRECISION,
    exit_price DOUBLE PRECISION,
    exit_date TEXT,
    exit_time TEXT,
    exit_datetime TEXT,
    exit_reason TEXT,
    commission DOUBLE PRECISION NOT NULL DEFAULT 0,
    swap DOUBLE PRECISION NOT NULL DEFAULT 0,
    broker_pnl DOUBLE PRECISION,
    followed_plan TEXT,
    market_condition TEXT,
    timeframe TEXT,
    emotion TEXT,
    broker_ticket TEXT,
    fingerprint TEXT NOT NULL,
    chart_url TEXT,
    before_screenshot TEXT,
    after_screenshot TEXT,
    mistakes TEXT,
    mae_pips DOUBLE PRECISION,
    mfe_pips DOUBLE PRECISION,
    notes TEXT,
    source TEXT NOT NULL DEFAULT 'manual',
    import_batch_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_trades_account_fingerprint ON trades(account_id, fingerprint)`,
  `CREATE INDEX IF NOT EXISTS idx_trades_account ON trades(account_id)`,
  `CREATE INDEX IF NOT EXISTS idx_trades_account_ticket ON trades(account_id, broker_ticket)`,
  `CREATE INDEX IF NOT EXISTS idx_batches_account ON import_batches(account_id)`,
];

/** Columns added after the first release. Added idempotently so an existing
 *  database is migrated forward without discarding any rows. */
const ADDED_COLUMNS: Array<{ table: string; column: string; ddl: string }> = [
  {
    table: 'journal_accounts',
    column: 'strategy_description',
    ddl: 'ALTER TABLE journal_accounts ADD COLUMN strategy_description TEXT',
  },
  {
    table: 'journal_accounts',
    column: 'token_rotated_at',
    ddl: 'ALTER TABLE journal_accounts ADD COLUMN token_rotated_at TEXT',
  },
  {
    table: 'journal_accounts',
    column: 'token_last_used_at',
    ddl: 'ALTER TABLE journal_accounts ADD COLUMN token_last_used_at TEXT',
  },
];

async function hasColumn(
  mode: DbMode,
  table: string,
  column: string
): Promise<boolean> {
  if (mode === 'postgres') {
    const pool = await getPgPool();
    const res = await pool.query(
      'SELECT column_name FROM information_schema.columns WHERE table_name = $1',
      [table]
    );
    return res.rows.some((r) => r.column_name === column);
  }
  const db = getSqliteDb();
  try {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all();
    return cols.some((c) => c.name === column);
  } catch {
    return false;
  }
}

export async function ensureSchema(): Promise<void> {
  if (schemaInitialized) return;
  if (schemaPromise) return schemaPromise;

  schemaPromise = (async () => {
    const mode = getDbMode();
    if (mode === 'unconfigured') return;

    if (mode === 'postgres') {
      const pool = await getPgPool();
      for (const stmt of TABLES) await pool.query(stmt);
      for (const col of ADDED_COLUMNS) {
        if (!(await hasColumn(mode, col.table, col.column))) {
          await pool.query(col.ddl);
        }
      }
    } else {
      const db = getSqliteDb();
      db.exec('PRAGMA journal_mode = WAL;');
      db.exec('PRAGMA foreign_keys = ON;');
      for (const stmt of TABLES) db.exec(stmt);
      for (const col of ADDED_COLUMNS) {
        if (!(await hasColumn(mode, col.table, col.column))) {
          db.exec(col.ddl);
        }
      }
    }
    schemaInitialized = true;
  })();

  try {
    await schemaPromise;
  } finally {
    schemaPromise = null;
  }
}

/** Test helper: forget the cached connection so a fresh file is used. */
export function __resetDbForTests(): void {
  pgPool = null;
  delete (globalThis as unknown as Record<symbol, unknown>)[PG_POOL_KEY];
  sqliteDb = null;
  schemaInitialized = false;
  schemaPromise = null;
  accountLocks.clear();
}

// ─────────────────────────────────────────────────────────────────────────────
// Mappers
// ─────────────────────────────────────────────────────────────────────────────

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function mapOwner(row: Record<string, unknown>): OwnerProfile {
  return {
    id: String(row.id),
    name: String(row.name),
    email: row.email ? String(row.email) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapAccount(row: Record<string, unknown>): JournalAccount {
  return {
    id: String(row.id),
    accountName: String(row.account_name),
    strategyName: String(row.strategy_name),
    strategyDescription: row.strategy_description
      ? String(row.strategy_description)
      : null,
    accountNumber: row.account_number ? String(row.account_number) : null,
    initialCapital: Number(row.initial_capital),
    currency: String(row.currency),
    defaultRiskPct: Number(row.default_risk_pct),
    breakevenThreshold: Number(row.breakeven_threshold),
    dailyLossLimitPct: Number(row.daily_loss_limit_pct),
    timezoneOffsetHours: Number(row.timezone_offset_hours),
    apiToken: String(row.api_token),
    tokenRotatedAt: row.token_rotated_at ? String(row.token_rotated_at) : null,
    tokenLastUsedAt: row.token_last_used_at
      ? String(row.token_last_used_at)
      : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapTrade(row: Record<string, unknown>): TradeRecord {
  return {
    id: String(row.id),
    accountId: String(row.account_id),
    sn: Number(row.sn),
    pair: String(row.pair),
    position: String(row.position) === 'Sell' ? 'Sell' : 'Buy',
    setup: String(row.setup),
    customSetup: row.custom_setup ? String(row.custom_setup) : null,
    entryDate: String(row.entry_date),
    entryTime: String(row.entry_time),
    entryDatetime: String(row.entry_datetime),
    dayOfWeek: String(row.day_of_week),
    session: (String(row.session) as TradeRecord['session']) || 'London',
    lots: Number(row.lots),
    riskAmount: numOrNull(row.risk_amount),
    riskPct: numOrNull(row.risk_pct),
    entryPrice: Number(row.entry_price),
    stopLoss: numOrNull(row.stop_loss),
    takeProfit: numOrNull(row.take_profit),
    exitPrice: numOrNull(row.exit_price),
    exitDate: row.exit_date ? String(row.exit_date) : null,
    exitTime: row.exit_time ? String(row.exit_time) : null,
    exitDatetime: row.exit_datetime ? String(row.exit_datetime) : null,
    exitReason: row.exit_reason ? String(row.exit_reason) : null,
    commission: Number(row.commission ?? 0),
    swap: Number(row.swap ?? 0),
    brokerPnl: numOrNull(row.broker_pnl),
    followedPlan: row.followed_plan ? String(row.followed_plan) : null,
    marketCondition: row.market_condition ? String(row.market_condition) : null,
    timeframe: row.timeframe ? String(row.timeframe) : null,
    emotion: row.emotion ? String(row.emotion) : null,
    brokerTicket: row.broker_ticket ? String(row.broker_ticket) : null,
    fingerprint: String(row.fingerprint),
    chartUrl: row.chart_url ? String(row.chart_url) : null,
    beforeScreenshot: row.before_screenshot ? String(row.before_screenshot) : null,
    afterScreenshot: row.after_screenshot ? String(row.after_screenshot) : null,
    mistakes: row.mistakes ? String(row.mistakes) : null,
    maePips: numOrNull(row.mae_pips),
    mfePips: numOrNull(row.mfe_pips),
    notes: row.notes ? String(row.notes) : null,
    source: String(row.source || 'manual') as TradeSource,
    importBatchId: row.import_batch_id ? String(row.import_batch_id) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapBatch(row: Record<string, unknown>): ImportBatchRecord {
  return {
    id: String(row.id),
    accountId: String(row.account_id),
    fileName: String(row.file_name),
    sourceType: String(row.source_type),
    totalParsed: Number(row.total_parsed ?? 0),
    insertedCount: Number(row.inserted_count ?? 0),
    updatedCount: Number(row.updated_count ?? 0),
    skippedCount: Number(row.skipped_count ?? 0),
    reportTimezoneOffset: Number(row.report_timezone_offset ?? 1),
    createdAt: String(row.created_at),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Owner
// ─────────────────────────────────────────────────────────────────────────────

export async function countOwners(): Promise<number> {
  const rows = await dbQuery<{ cnt: number | string }>(
    'SELECT COUNT(*) as cnt FROM owner'
  );
  return Number(rows[0]?.cnt ?? 0);
}

export async function getOwnerById(id: string): Promise<OwnerProfile | null> {
  const rows = await dbQuery('SELECT * FROM owner WHERE id = $1 LIMIT 1', [id]);
  return rows[0] ? mapOwner(rows[0]) : null;
}

export async function getOwnerWithSecret(
  id: string
): Promise<{ owner: OwnerProfile; passSalt: string; passHash: string } | null> {
  const rows = await dbQuery('SELECT * FROM owner WHERE id = $1 LIMIT 1', [id]);
  if (!rows[0]) return null;
  return {
    owner: mapOwner(rows[0]),
    passSalt: String(rows[0].pass_salt),
    passHash: String(rows[0].pass_hash),
  };
}

/** Returns the single owner record with its password hash (there is only one). */
export async function getSingleOwnerWithSecret(): Promise<{
  owner: OwnerProfile;
  passSalt: string;
  passHash: string;
} | null> {
  const rows = await dbQuery('SELECT * FROM owner LIMIT 1');
  if (!rows[0]) return null;
  return {
    owner: mapOwner(rows[0]),
    passSalt: String(rows[0].pass_salt),
    passHash: String(rows[0].pass_hash),
  };
}

/**
 * Creates the single owner. Throws if an owner already exists so first-run
 * setup can never be repeated or raced.
 */
export async function createOwner(input: {
  name: string;
  email: string | null;
  passSalt: string;
  passHash: string;
}): Promise<OwnerProfile> {
  const existing = await countOwners();
  if (existing > 0) throw new Error('An owner account already exists.');
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await dbQuery(
    `INSERT INTO owner (id, name, email, pass_salt, pass_hash, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [id, input.name.trim(), input.email?.trim() || null, input.passSalt, input.passHash, now, now]
  );
  const created = await getOwnerById(id);
  if (!created) throw new Error('Failed to create owner.');
  return created;
}

/**
 * Creates the owner together with their first account in one guarded sequence,
 * so a reload can never produce an owner with no account or a strategy-less
 * first account.
 */
export async function createOwnerWithFirstAccount(input: {
  owner: {
    name: string;
    email: string | null;
    passSalt: string;
    passHash: string;
  };
  account: Omit<AccountCreateInput, 'ownerId'>;
}): Promise<{ owner: OwnerProfile; account: JournalAccount }> {
  return withAccountLock('__owner_setup__', async () => {
    const owner = await createOwner(input.owner);
    const account = await createAccountRecord({
      ...input.account,
      ownerId: owner.id,
    });
    return { owner, account };
  });
}

export async function updateOwnerProfile(
  id: string,
  patch: { name?: string; email?: string | null }
): Promise<OwnerProfile | null> {
  const cur = await getOwnerById(id);
  if (!cur) return null;
  await dbQuery('UPDATE owner SET name = $1, email = $2, updated_at = $3 WHERE id = $4', [
    patch.name !== undefined ? patch.name.trim() : cur.name,
    patch.email !== undefined ? patch.email : cur.email,
    new Date().toISOString(),
    id,
  ]);
  return getOwnerById(id);
}

export async function updateOwnerPassword(
  id: string,
  passSalt: string,
  passHash: string
): Promise<void> {
  await dbQuery('UPDATE owner SET pass_salt = $1, pass_hash = $2, updated_at = $3 WHERE id = $4', [
    passSalt,
    passHash,
    new Date().toISOString(),
    id,
  ]);
}

// ─────────────────────────────────────────────────────────────────────────────
// Accounts
// ─────────────────────────────────────────────────────────────────────────────

export function generateSyncToken(): string {
  return `jj_${crypto.randomBytes(24).toString('hex')}`;
}

export interface AccountCreateInput {
  ownerId: string;
  accountName: string;
  strategyName: string;
  strategyDescription?: string | null;
  accountNumber?: string | null;
  initialCapital: number;
  currency: string;
  defaultRiskPct?: number;
  breakevenThreshold?: number;
  dailyLossLimitPct?: number;
  timezoneOffsetHours?: number;
}

export async function createAccountRecord(
  input: AccountCreateInput
): Promise<JournalAccount> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await dbQuery(
    `INSERT INTO journal_accounts (
      id, owner_id, account_name, strategy_name, strategy_description, account_number,
      initial_capital, currency, default_risk_pct, breakeven_threshold,
      daily_loss_limit_pct, timezone_offset_hours, api_token, token_rotated_at,
      token_last_used_at, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
    [
      id,
      input.ownerId,
      input.accountName.trim(),
      input.strategyName.trim(),
      input.strategyDescription?.trim() || null,
      input.accountNumber?.trim() || null,
      input.initialCapital,
      input.currency,
      input.defaultRiskPct ?? 1.0,
      input.breakevenThreshold ?? 1.0,
      input.dailyLossLimitPct ?? 5.0,
      input.timezoneOffsetHours ?? 1,
      generateSyncToken(),
      now,
      null,
      now,
      now,
    ]
  );
  const created = await getAccount(input.ownerId, id);
  if (!created) throw new Error('Failed to create account.');
  return created;
}

export async function getAccount(
  ownerId: string,
  accountId: string
): Promise<JournalAccount | null> {
  if (!accountId) return null;
  const rows = await dbQuery(
    'SELECT * FROM journal_accounts WHERE owner_id = $1 AND id = $2 LIMIT 1',
    [ownerId, accountId]
  );
  return rows[0] ? mapAccount(rows[0]) : null;
}

export async function listAccounts(ownerId: string): Promise<JournalAccount[]> {
  const rows = await dbQuery(
    'SELECT * FROM journal_accounts WHERE owner_id = $1 ORDER BY created_at ASC, id ASC',
    [ownerId]
  );
  return rows.map(mapAccount);
}

/**
 * Resolve an account purely from its sync token. The token always selects its
 * own account, regardless of what the browser currently has selected.
 */
export async function accountByToken(
  token: string
): Promise<{ account: JournalAccount; owner: OwnerProfile } | null> {
  const trimmed = (token || '').trim();
  if (!trimmed) return null;
  const rows = await dbQuery(
    'SELECT * FROM journal_accounts WHERE api_token = $1 LIMIT 1',
    [trimmed]
  );
  if (!rows[0]) return null;
  const account = mapAccount(rows[0]);
  const ownerRows = await dbQuery('SELECT * FROM owner WHERE id = $1 LIMIT 1', [
    rows[0].owner_id,
  ]);
  if (!ownerRows[0]) return null;
  return { account, owner: mapOwner(ownerRows[0]) };
}

export async function touchAccountToken(
  accountId: string,
  when: string
): Promise<void> {
  await dbQuery(
    'UPDATE journal_accounts SET token_last_used_at = $1 WHERE id = $2',
    [when, accountId]
  );
}

export interface AccountPatch {
  accountName?: string;
  strategyName?: string;
  strategyDescription?: string | null;
  accountNumber?: string | null;
  initialCapital?: number;
  currency?: string;
  defaultRiskPct?: number;
  breakevenThreshold?: number;
  dailyLossLimitPct?: number;
  timezoneOffsetHours?: number;
}

export async function updateAccountRecord(
  ownerId: string,
  accountId: string,
  patch: AccountPatch
): Promise<JournalAccount | null> {
  const a = await getAccount(ownerId, accountId);
  if (!a) return null;
  await dbQuery(
    `UPDATE journal_accounts SET
      account_name = $1, strategy_name = $2, strategy_description = $3,
      account_number = $4, initial_capital = $5, currency = $6,
      default_risk_pct = $7, breakeven_threshold = $8, daily_loss_limit_pct = $9,
      timezone_offset_hours = $10, updated_at = $11
    WHERE owner_id = $12 AND id = $13`,
    [
      patch.accountName !== undefined ? patch.accountName.trim() : a.accountName,
      patch.strategyName !== undefined ? patch.strategyName.trim() : a.strategyName,
      patch.strategyDescription !== undefined
        ? patch.strategyDescription?.trim() || null
        : a.strategyDescription,
      patch.accountNumber !== undefined ? patch.accountNumber?.trim() || null : a.accountNumber,
      patch.initialCapital !== undefined ? patch.initialCapital : a.initialCapital,
      patch.currency !== undefined ? patch.currency : a.currency,
      patch.defaultRiskPct !== undefined ? patch.defaultRiskPct : a.defaultRiskPct,
      patch.breakevenThreshold !== undefined
        ? patch.breakevenThreshold
        : a.breakevenThreshold,
      patch.dailyLossLimitPct !== undefined
        ? patch.dailyLossLimitPct
        : a.dailyLossLimitPct,
      patch.timezoneOffsetHours !== undefined
        ? patch.timezoneOffsetHours
        : a.timezoneOffsetHours,
      new Date().toISOString(),
      ownerId,
      accountId,
    ]
  );
  return getAccount(ownerId, accountId);
}

/** Rotates the sync token. The previous token stops resolving immediately. */
export async function rotateAccountToken(
  ownerId: string,
  accountId: string
): Promise<JournalAccount | null> {
  const now = new Date().toISOString();
  await dbQuery(
    'UPDATE journal_accounts SET api_token = $1, token_rotated_at = $2, updated_at = $2 WHERE owner_id = $3 AND id = $4',
    [generateSyncToken(), now, ownerId, accountId]
  );
  return getAccount(ownerId, accountId);
}

/** Deletes the account, its trades and its import history. Scoped by owner. */
export async function deleteAccountRecord(
  ownerId: string,
  accountId: string
): Promise<boolean> {
  const account = await getAccount(ownerId, accountId);
  if (!account) return false;
  await dbQuery('DELETE FROM trades WHERE account_id = $1', [accountId]);
  await dbQuery('DELETE FROM import_batches WHERE account_id = $1', [accountId]);
  await dbQuery('DELETE FROM journal_accounts WHERE owner_id = $1 AND id = $2', [
    ownerId,
    accountId,
  ]);
  return true;
}

export async function listAccountSummaries(
  ownerId: string
): Promise<AccountSummary[]> {
  const accounts = await listAccounts(ownerId);
  if (accounts.length === 0) return [];
  const counts = await dbQuery<{
    account_id: string;
    total: number | string;
    open_count: number | string;
  }>(
    `SELECT account_id,
       COUNT(*) AS total,
       SUM(CASE WHEN exit_price IS NULL THEN 1 ELSE 0 END) AS open_count
     FROM trades WHERE account_id IN (${accounts.map((_, i) => `$${i + 1}`).join(',')})
     GROUP BY account_id`,
    accounts.map((a) => a.id)
  );
  const byId = new Map(
    counts.map((c) => [String(c.account_id), c] as const)
  );
  return accounts.map(({ apiToken: _token, ...rest }) => {
    const c = byId.get(rest.id);
    return {
      ...rest,
      tradeCount: Number(c?.total ?? 0),
      openTradeCount: Number(c?.open_count ?? 0),
    };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Trades — every function requires an accountId
// ─────────────────────────────────────────────────────────────────────────────

export async function listTradesByAccount(accountId: string): Promise<TradeRecord[]> {
  const rows = await dbQuery(
    'SELECT * FROM trades WHERE account_id = $1 ORDER BY entry_datetime ASC, sn ASC',
    [accountId]
  );
  return rows.map(mapTrade);
}

export async function getTradeForAccount(
  accountId: string,
  tradeId: string
): Promise<TradeRecord | null> {
  const rows = await dbQuery(
    'SELECT * FROM trades WHERE account_id = $1 AND id = $2 LIMIT 1',
    [accountId, tradeId]
  );
  return rows[0] ? mapTrade(rows[0]) : null;
}

async function getNextSn(accountId: string): Promise<number> {
  const rows = await dbQuery<{ max_sn: number | string | null }>(
    'SELECT MAX(sn) as max_sn FROM trades WHERE account_id = $1',
    [accountId]
  );
  return Number(rows[0]?.max_sn ?? 0) + 1;
}

export async function createTradeRecord(
  account: Pick<JournalAccount, 'id' | 'timezoneOffsetHours'>,
  input: TradeInput,
  options?: { importBatchId?: string | null; snOverride?: number }
): Promise<TradeRecord> {
  const id = crypto.randomUUID();
  const sn = options?.snOverride ?? (await getNextSn(account.id));
  const now = new Date().toISOString();
  const pair = normalizePair(input.pair);
  const entryTime =
    (input.entryTime || '12:00').length === 5
      ? `${input.entryTime}:00`
      : input.entryTime;
  const entryDatetime = `${input.entryDate} ${entryTime}`;
  const exitTime =
    input.exitDate && input.exitTime
      ? input.exitTime.length === 5
        ? `${input.exitTime}:00`
        : input.exitTime
      : input.exitDate
        ? '12:00:00'
        : null;
  const exitDatetime =
    input.exitDate && exitTime ? `${input.exitDate} ${exitTime}` : null;
  const dayOfWeek = getDayOfWeekFromDate(input.entryDate);
  const session = normalizeSession(
    input.session,
    entryTime,
    account.timezoneOffsetHours
  );
  const normSetup = normalizeSetup(
    input.customSetup ? input.customSetup : input.setup
  );
  const finalSetup =
    input.setup && input.setup !== 'Other' ? input.setup : normSetup.setup;
  const finalCustom =
    input.customSetup !== undefined ? input.customSetup : normSetup.customSetup;

  const fingerprint = buildTradeFingerprint({
    pair,
    position: input.position,
    entryDatetime,
    entryPrice: input.entryPrice,
    lots: input.lots,
  });

  await dbQuery(
    `INSERT INTO trades (
      id, account_id, sn, pair, position, setup, custom_setup,
      entry_date, entry_time, entry_datetime, day_of_week, session,
      lots, risk_amount, risk_pct, entry_price, stop_loss, take_profit,
      exit_price, exit_date, exit_time, exit_datetime, exit_reason,
      commission, swap, broker_pnl, followed_plan, market_condition,
      timeframe, emotion, broker_ticket, fingerprint, chart_url,
      before_screenshot, after_screenshot, mistakes, mae_pips, mfe_pips,
      notes, source, import_batch_id, created_at, updated_at
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,
      $19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,
      $35,$36,$37,$38,$39,$40,$41,$42,$43
    )`,
    [
      id,
      account.id,
      sn,
      pair,
      input.position,
      finalSetup,
      finalCustom,
      input.entryDate,
      entryTime,
      entryDatetime,
      dayOfWeek,
      session,
      input.lots,
      input.riskAmount ?? null,
      input.riskPct ?? null,
      input.entryPrice,
      input.stopLoss ?? null,
      input.takeProfit ?? null,
      input.exitPrice ?? null,
      input.exitDate ?? null,
      exitTime,
      exitDatetime,
      input.exitReason ?? null,
      input.commission ?? 0,
      input.swap ?? 0,
      input.brokerPnl ?? null,
      input.followedPlan ?? null,
      input.marketCondition ?? null,
      input.timeframe ?? null,
      input.emotion ?? null,
      input.brokerTicket ?? null,
      fingerprint,
      input.chartUrl ?? null,
      input.beforeScreenshot ?? null,
      input.afterScreenshot ?? null,
      input.mistakes ?? null,
      input.maePips ?? null,
      input.mfePips ?? null,
      input.notes ?? null,
      input.source ?? 'manual',
      options?.importBatchId ?? null,
      now,
      now,
    ]
  );

  const created = await getTradeForAccount(account.id, id);
  if (!created) throw new Error('Failed to insert trade.');
  return created;
}

/**
 * Inserts an imported trade unless this account already holds a trade with the
 * same fingerprint. Relies on the unique (account_id, fingerprint) index so two
 * concurrent imports cannot both insert the same row.
 */
export async function insertTradeIfNew(
  account: Pick<JournalAccount, 'id' | 'timezoneOffsetHours'>,
  input: TradeInput,
  options?: { importBatchId?: string | null }
): Promise<{ inserted: boolean; trade: TradeRecord | null }> {
  const now = new Date().toISOString();
  const pair = normalizePair(input.pair);
  const entryTime =
    (input.entryTime || '12:00').length === 5
      ? `${input.entryTime}:00`
      : input.entryTime;
  const entryDatetime = `${input.entryDate} ${entryTime}`;
  const fingerprint = buildTradeFingerprint({
    pair,
    position: input.position,
    entryDatetime,
    entryPrice: input.entryPrice,
    lots: input.lots,
  });
  const existing = await dbQuery<{ id: string }>(
    'SELECT id FROM trades WHERE account_id = $1 AND fingerprint = $2 LIMIT 1',
    [account.id, fingerprint]
  );
  if (existing[0]) {
    return { inserted: false, trade: await getTradeForAccount(account.id, existing[0].id) };
  }
  const trade = await createTradeRecord(account, input, options);
  void now;
  return { inserted: true, trade };
}

export async function updateTradeRecord(
  account: Pick<JournalAccount, 'id' | 'timezoneOffsetHours'>,
  tradeId: string,
  patch: Partial<TradeInput> & { importBatchId?: string | null }
): Promise<TradeRecord | null> {
  const cur = await getTradeForAccount(account.id, tradeId);
  if (!cur) return null;

  const pair = patch.pair !== undefined ? normalizePair(patch.pair) : cur.pair;
  const position = patch.position !== undefined ? patch.position : cur.position;
  const entryDate = patch.entryDate !== undefined ? patch.entryDate : cur.entryDate;
  const rawEntryTime =
    patch.entryTime !== undefined ? patch.entryTime : cur.entryTime;
  const entryTime = rawEntryTime.length === 5 ? `${rawEntryTime}:00` : rawEntryTime;
  const entryDatetime = `${entryDate} ${entryTime}`;
  const dayOfWeek = getDayOfWeekFromDate(entryDate);
  const session =
    patch.session !== undefined
      ? normalizeSession(patch.session, entryTime, account.timezoneOffsetHours)
      : cur.session;
  const entryPrice =
    patch.entryPrice !== undefined ? patch.entryPrice : cur.entryPrice;
  const lots = patch.lots !== undefined ? patch.lots : cur.lots;

  const exitDate = patch.exitDate !== undefined ? patch.exitDate : cur.exitDate;
  const rawExitTime = patch.exitTime !== undefined ? patch.exitTime : cur.exitTime;
  const exitTime =
    exitDate && rawExitTime
      ? rawExitTime.length === 5
        ? `${rawExitTime}:00`
        : rawExitTime
      : exitDate
        ? '12:00:00'
        : null;
  const exitDatetime = exitDate && exitTime ? `${exitDate} ${exitTime}` : null;

  const fingerprint = buildTradeFingerprint({
    pair,
    position,
    entryDatetime,
    entryPrice,
    lots,
  });

  await dbQuery(
    `UPDATE trades SET
      pair = $1, position = $2, setup = $3, custom_setup = $4,
      entry_date = $5, entry_time = $6, entry_datetime = $7, day_of_week = $8, session = $9,
      lots = $10, risk_amount = $11, risk_pct = $12, entry_price = $13, stop_loss = $14, take_profit = $15,
      exit_price = $16, exit_date = $17, exit_time = $18, exit_datetime = $19, exit_reason = $20,
      commission = $21, swap = $22, broker_pnl = $23, followed_plan = $24, market_condition = $25,
      timeframe = $26, emotion = $27, broker_ticket = $28, fingerprint = $29, chart_url = $30,
      before_screenshot = $31, after_screenshot = $32, mistakes = $33, mae_pips = $34, mfe_pips = $35,
      notes = $36, import_batch_id = $37, updated_at = $38
    WHERE account_id = $39 AND id = $40`,
    [
      pair,
      position,
      patch.setup !== undefined ? patch.setup : cur.setup,
      patch.customSetup !== undefined ? patch.customSetup : cur.customSetup,
      entryDate,
      entryTime,
      entryDatetime,
      dayOfWeek,
      session,
      lots,
      patch.riskAmount !== undefined ? patch.riskAmount : cur.riskAmount,
      patch.riskPct !== undefined ? patch.riskPct : cur.riskPct,
      entryPrice,
      patch.stopLoss !== undefined ? patch.stopLoss : cur.stopLoss,
      patch.takeProfit !== undefined ? patch.takeProfit : cur.takeProfit,
      patch.exitPrice !== undefined ? patch.exitPrice : cur.exitPrice,
      exitDate,
      exitTime,
      exitDatetime,
      patch.exitReason !== undefined ? patch.exitReason : cur.exitReason,
      patch.commission !== undefined ? patch.commission : cur.commission,
      patch.swap !== undefined ? patch.swap : cur.swap,
      patch.brokerPnl !== undefined ? patch.brokerPnl : cur.brokerPnl,
      patch.followedPlan !== undefined ? patch.followedPlan : cur.followedPlan,
      patch.marketCondition !== undefined
        ? patch.marketCondition
        : cur.marketCondition,
      patch.timeframe !== undefined ? patch.timeframe : cur.timeframe,
      patch.emotion !== undefined ? patch.emotion : cur.emotion,
      patch.brokerTicket !== undefined ? patch.brokerTicket : cur.brokerTicket,
      fingerprint,
      patch.chartUrl !== undefined ? patch.chartUrl : cur.chartUrl,
      patch.beforeScreenshot !== undefined
        ? patch.beforeScreenshot
        : cur.beforeScreenshot,
      patch.afterScreenshot !== undefined
        ? patch.afterScreenshot
        : cur.afterScreenshot,
      patch.mistakes !== undefined ? patch.mistakes : cur.mistakes,
      patch.maePips !== undefined ? patch.maePips : cur.maePips,
      patch.mfePips !== undefined ? patch.mfePips : cur.mfePips,
      patch.notes !== undefined ? patch.notes : cur.notes,
      patch.importBatchId !== undefined ? patch.importBatchId : cur.importBatchId,
      new Date().toISOString(),
      account.id,
      tradeId,
    ]
  );

  return getTradeForAccount(account.id, tradeId);
}

export async function deleteTradeRecord(
  accountId: string,
  tradeId: string
): Promise<boolean> {
  const existing = await getTradeForAccount(accountId, tradeId);
  if (!existing) return false;
  await dbQuery('DELETE FROM trades WHERE account_id = $1 AND id = $2', [
    accountId,
    tradeId,
  ]);
  return true;
}

/** Wipes trades for exactly one account. Never touches another account. */
export async function deleteTradesByAccount(
  accountId: string,
  onlyExamples = false
): Promise<number> {
  const where = onlyExamples
    ? `account_id = $1 AND (source = 'example' OR notes LIKE '%EXAMPLE%')`
    : 'account_id = $1';
  const existing = await dbQuery<{ cnt: number | string }>(
    `SELECT COUNT(*) as cnt FROM trades WHERE ${where}`,
    [accountId]
  );
  await dbQuery(`DELETE FROM trades WHERE ${where}`, [accountId]);
  return Number(existing[0]?.cnt ?? 0);
}

// ─────────────────────────────────────────────────────────────────────────────
// Import batches
// ─────────────────────────────────────────────────────────────────────────────

export async function createImportBatchRecord(input: {
  accountId: string;
  fileName: string;
  sourceType: string;
  totalParsed: number;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  reportTimezoneOffset: number;
}): Promise<ImportBatchRecord> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await dbQuery(
    `INSERT INTO import_batches (
      id, account_id, file_name, source_type, total_parsed,
      inserted_count, updated_count, skipped_count, report_timezone_offset, created_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      id,
      input.accountId,
      input.fileName,
      input.sourceType,
      input.totalParsed,
      input.insertedCount,
      input.updatedCount,
      input.skippedCount,
      input.reportTimezoneOffset,
      now,
    ]
  );
  const rows = await dbQuery('SELECT * FROM import_batches WHERE id = $1 LIMIT 1', [id]);
  return mapBatch(rows[0]);
}

export async function updateImportBatchCounts(
  accountId: string,
  batchId: string,
  counts: { insertedCount: number; updatedCount: number; skippedCount: number }
): Promise<void> {
  await dbQuery(
    `UPDATE import_batches SET inserted_count = $1, updated_count = $2, skipped_count = $3
     WHERE account_id = $4 AND id = $5`,
    [counts.insertedCount, counts.updatedCount, counts.skippedCount, accountId, batchId]
  );
}

export async function listImportBatchesByAccount(
  accountId: string,
  limit = 20
): Promise<ImportBatchRecord[]> {
  const rows = await dbQuery(
    'SELECT * FROM import_batches WHERE account_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2',
    [accountId, limit]
  );
  return rows.map(mapBatch);
}
