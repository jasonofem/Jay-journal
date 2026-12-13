# Testing

```bash
npm run typecheck    # tsc --noEmit
npm test             # vitest run
npm run build        # next build (type-checks again, then bundles)
```

`vitest` runs two projects:

- **node** (`tests/*.test.ts`) — parsing, dedupe, math, validation, auth, design tokens, and a real
  SQLite end-to-end isolation suite.
- **ui** (`tests/ui/*.test.tsx`, jsdom + Testing Library) — the account bar, dashboard, trade log,
  analytics, trade modal and journal shell.

`fileParallelism` is off so the SQLite suites cannot contend for the database file. Each node test
points `JJ_SQLITE_PATH` at a fresh temp directory and calls `__resetDbForTests()`.

## What each suite proves

### `tests/journal.test.ts`

**Parsing**
- MT4 HTML statements: deposits, pending orders and section headers are ignored; tickets,
  commission, broker P&L and open positions survive.
- MT5 HTML reports: UTF-16LE with BOM, hidden filler cells, `1 000.00` space thousands separators.
- Headerless pasted MT5 rows (tab separated).
- ExcelJS `.xlsx` workbooks, including Excel serial dates via `excelSerialToDateTime`.
- Jay Journal JSON backups, including exit reasons and open positions.

**Dedupe**
- Ticket/fingerprint matching classifies rows as `NEW`, `UPDATE_CLOSE` or `SKIP_DUPLICATE`.
- Repeated identical rows inside a single batch are suppressed.

**Trading math**
- Net P&L, current equity, profit factor, today's P&L against the daily loss limit.
- A structurally impossible stop (stop on the wrong side for the direction) raises a quality flag.
- Trades without broker P&L are marked `pnlSource: 'estimated'`.

**Validation**
- Empty, whitespace-only, `undefined` and `null` strategy names are all rejected server-side.
- Non-positive starting balances and unsupported currencies are rejected.
- Password length and confirmation rules.

**Auth**
- scrypt hashing with a per-user salt; wrong passwords fail; the hash does not contain the password.
- Session tokens carry an expiry and reject tampering.
- Setup-key gating.
- Secret hardening: a production host with no `AUTH_SECRET` throws instead of inventing one, a
  short secret is rejected rather than strengthened, and a valid explicit secret is used verbatim
  (never derived from `DATABASE_URL`/`VERCEL_URL`).

**Account isolation (real SQLite)**
- Two accounts with different strategies/balances keep separate trades, including the *same
  broker ticket*.
- Cross-account read, update and delete are refused.
- Imports dedupe per account; re-importing into the same account is idempotent; the same report is
  new for the other account; import batches are per account.
- Webhook payloads resolve through the token, not the UI selection; repeated payloads are
  suppressed; rotation invalidates the old token immediately.
- SL/TP updates and open→close promotion only touch the matching account.
- Wipes, JSON restore and account deletion stay scoped; a second owner id cannot touch another
  owner's account.

### `tests/design.test.ts`

- The accent token is emerald (`#34d399`) and the reference product's gold (`#c8a55b`) is gone.
- The stylesheet speaks the Jay Journal vocabulary only; no reference-product class prefix survives.
- **Every** body-text/dark-surface pair computes to **≥ 4.5:1** WCAG AA contrast (the worst pair is
  5.94:1), and text on the solid accent is 9.89:1.
- Semantic colours stay visually distinguishable from each other, so P&L can never be signalled by
  hue alone.
- No reference-product branding exists in any shipped source file.

### `tests/ui/*.test.tsx`

- **Create account** — empty and whitespace-only strategies are blocked before any network call;
  server field errors are surfaced; a valid draft posts the right body and returns the new id.
- **Trade log** — empty state; two trades sharing a broker ticket render distinctly; status tabs
  and search filter correctly; rows activate from the keyboard; estimated P&L is labelled `est.`.
- **Analytics / dashboard** — every breakdown section renders for a populated account; the empty
  state contains no `NaN` or `Infinity`; the account name and strategy are shown; no firm branding.
- **Journal shell** — the selected account loads with its strategy; switching accounts drops the
  previous account's trades immediately (no stale data under a new header) and persists the choice
  to `localStorage`; a load failure shows a real error, not a blank page; nav is keyboard reachable.
- **Trade modal** — posts the correct `accountId`, allows open positions with blank exit fields,
  blocks an exit price without an exit date, and never renders firm branding.

## Manually verified against the running dev server

These were exercised with `curl` against `npm run dev`:

| Check | Result |
| --- | --- |
| Setup with a blank strategy | `400` + `fieldErrors.account.strategyName` |
| Setup with a valid draft | `201`, owner + first account |
| Repeat setup attempt | `409 already set up` |
| Two accounts, same broker ticket | both created, each visible only in its own account |
| Trade id from another account | `404 Trade not found in this account.` |
| Import preview / commit into A | `1 new`, then `1 duplicate` on re-preview |
| Same report previewed for B | `1 new` |
| Webhook with A's token while B selected | payload lands in A |
| Repeat webhook payload | `insertedCount: 0` |
| Rotate token | old `401`, new `200` |
| Unauthenticated `/api/accounts`, `/api/trades`, `/api/export/excel` | `401` |
| Mutation with a foreign `Origin` | `403` |
| Wipe without / with the wrong typed account name | `400` |
| Wipe with the correct name | deletes only that account's trades |
| Restore JSON into the wiped account | reports the source account/strategy |
| Excel export | `attachment; filename="JayJournal_….xlsx"`, valid workbook |
| Sign-in with a wrong password ×6 | `429`, and the correct password is refused while paused |
| Password change with a wrong current password | `400` |
| Deleting the only account | `400` |
| Sign-out then protected request | `401` |

## Not verified here

- **No real MetaTrader terminal.** The generated EA/Python watcher are inspected by tests
  (token header, account/strategy stamping, login guard) but have not run against MT5.
- **No PostgreSQL server** in this environment. The Postgres adapter is exercised only through
  code review and portable SQL; the running path was SQLite.
- **No real-device or screen-reader pass.** Responsive behaviour, focus order and contrast were
  reviewed in code and through jsdom only.
