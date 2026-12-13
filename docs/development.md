# Local development

## Requirements

- Node.js **22 or newer** — the local database uses the built-in `node:sqlite` module.
- No database server and no `.env` file are required to run locally.

## First run

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. Because no owner exists yet, Jay Journal shows the
**Set up your journal** screen. It creates the owner and the first trading account in one
request:

- **Owner** — your name, an optional email and a password of at least 10 characters.
- **First trading account** — account label, a **required** strategy name, and a starting
  balance.

The strategy field is required on purpose. It is the one strategy being tested on that
account, and every trade, chart, export and sync token is attributed to it.

Local data is stored in `.data/jay-journal.db`. Delete that file to start from scratch.

## Environment

Nothing is required. Optional local variables:

```bash
# .env.local
JJ_SQLITE_PATH=/tmp/jay-journal-dev.db   # keep a scratch database somewhere else
JJ_INSECURE_COOKIES=1                    # only if serving over plain HTTP on a LAN host
JJ_REQUIRE_SETUP_KEY=1                   # exercise the production setup-key flow locally
SETUP_KEY=some-long-random-value
APP_URL=http://localhost:3000            # used in generated MT5 snippets
```

`AUTH_SECRET` may be left unset locally. In that case a development-only secret is written to
`.data/dev-auth-secret` (beside the database, or beside `JJ_SQLITE_PATH`) and reused, so
sessions survive restarts and are shared by every Next.js bundle. Production refuses to run
without an explicit `AUTH_SECRET`.

## Everyday workflow

```bash
npm run typecheck    # tsc --noEmit
npm test             # vitest: node + jsdom projects
npm run dev          # development server on 0.0.0.0:3000
npm run build        # production build
npm start            # serve the production build
```

## Trying the main flows

1. **Onboarding** — leave the strategy blank and submit; the form shows a field error and the
   server rejects the same draft if you post it directly.
2. **Two accounts** — create `Demo` with `Strategy A` and `Phase 1` with `Strategy B`. Log the
   same broker ticket in both; they remain separate trades.
3. **Import** — Import & Sync → drop an MT4/MT5 HTML statement → preview shows new rows →
   commit → preview the same file again and every row is a duplicate. Import the same file into
   the other account and the rows are new again.
4. **Webhook** — Settings → MT5 sync → reveal the token for `Demo`.
   `curl -H "x-jj-token: <token>" http://localhost:3000/api/ingest/webhook` returns the account
   and strategy that token belongs to, regardless of what the browser has selected.
5. **Rotation** — rotate the token; the old token returns `401`, the new one `200`.
6. **Destructive actions** — attempt a wipe without typing the account name; it is refused.

## Notes and gotchas

- Next.js compiles the page and each route handler as separate module instances. Anything that
  must be shared across them (a signing secret, a database handle) has to be persisted or
  memoised on `globalThis`, not kept in a plain module-level variable. This is why the dev
  secret lives on disk.
- The SQLite adapter is loaded through `eval('require')` and `pg` through a dynamic `import()`
  so neither is bundled into edge/client code. Do not convert them to static imports.
- Charts use `var(--jj-*)` inside inline SVG attributes. Tailwind arbitrary values cannot
  reliably hold CSS variables in every position, so prefer inline `style` for SVG paint.
