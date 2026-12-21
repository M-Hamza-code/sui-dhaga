# Test infrastructure (Step 54)

The normal `npm run dev` server always uses `.env`'s `DATABASE_URL` — the
real Sui Dhaga development database (`sui_dhaga`). It is never touched by
anything in this folder.

Automated tests (`test-phase*.mjs`, `test-step*.mjs`) run as real HTTP
requests against a running server. Before Step 54, every test file's
`BASE` constant pointed at `http://localhost:3000` — the same server (and
therefore the same database) the admin uses. That was the entire root
cause of test data (`Step53 Edit Order Customer`, `Debug Cust`, etc.)
appearing in the real Dashboard/Order Board. Every test file's `BASE` now
reads `process.env.TEST_BASE_URL || "http://localhost:3001"` — a
different port, served by a completely separate process with its own
`DATABASE_URL` (`.env.test` → the `sui_dhaga_test` database).

## One-time setup

```
npm run test:db:setup
```

Creates `sui_dhaga_test` (if it doesn't already exist), applies every
existing Prisma migration to it, and seeds it with the same admin
account + placeholder Pocket/Patti design options `prisma/seed.ts`
already seeds the real database with. Safe to re-run any time.

## Running the test suite

```
node scripts/run-tests.mjs <path-to-test-file.mjs> [...more]
```

Starts the isolated test server (port 3001 by default), waits for it,
runs each given test file as a child process (so even a test's own
embedded direct-Prisma check inherits the test database's
`DATABASE_URL`, not just its HTTP calls), then always shuts the server
down. Exits non-zero if any test file failed.

To instead leave the isolated server running (e.g. for interactive use,
or running several test files by hand against it):

```
npm run test:server        # leaves it running on :3001
node test-phase6.mjs        # any test file, run directly — TEST_BASE_URL
                             # unset here, so it uses its own :3001 default
```

## Resetting test data

```
npm run test:db:reset
```

Wipes every Customer/Order/OrderItem/MeasurementSnapshot/Measurement row
from `sui_dhaga_test` — never the real database. Config rows
(User/DesignOption/ShopSettings) are left alone.

## The safety guard

Every script above calls `assertTestDatabase()`
(`scripts/lib/test-db-guard.mjs`) before opening any database
connection. It throws — aborting the script — unless `DATABASE_URL`
resolves to exactly `sui_dhaga_test`. It explicitly denylists the real
database name (`sui_dhaga`) too, so a misconfigured `.env.test` can never
silently fall through to acting on real data.

## deploy.sh — deploying to the server

The app is hosted (stichhub.co); the shop just opens it in a browser.
Run this **on the server**, from the repo root:

```bash
./scripts/deploy.sh
```

Configuration is by environment variable, all optional:

```bash
APP_NAME=sui-dhaga PORT=3000 BRANCH=main ./scripts/deploy.sh
SKIP_BACKUP=1 ./scripts/deploy.sh      # only if backed up elsewhere
```

Order: preflight (clean tree, tools, `.env`, and a refusal if
`DATABASE_URL` points at a `_test` database) → **pg_dump backup before
any migration** → `git pull --ff-only` → `npm ci` → `prisma generate` →
`prisma migrate deploy` → **stop the app** → build → start → health-check
`/login`.

Three things worth knowing:

- **The app is stopped before the build, not after.** A running server and
  a build share `.next`, which corrupts the chunk manifest — this project
  has hit that more than once.
- **The process manager is detected, not configured**: pm2 if the app is
  registered there, else a systemd unit of the same name, else a plain
  background process. Nothing touches nginx/Caddy or TLS.
- **Failure rolls back automatically** — previous commit, previous `.next`
  (kept as `.next.prev`), reinstall, restart, health-check. The *database*
  is never auto-restored; an automatic restore over live data is more
  dangerous than the failure that triggered it, so the backup path and the
  exact `pg_restore` command are printed for a human to run.

`migrate deploy` is used rather than `migrate dev` — `dev` can reset the
database, which here is real customer data.

Backups (last 10) go to `backups/`, logs (last 20 deploys) to `logs/`.
Both are gitignored; backups contain real customer data.

## print-bridge.mjs — thermal printing from a hosted app

The app is hosted at stichhub.co; the BC-86AC is plugged into the shop's
laptop. **A server cannot reach a USB printer on someone else's machine**
— asking it to is what produces "No printers are installed on this
machine", because on the server that is true.

So the bytes are sent to the counter machine instead. Run this **on the
shop's laptop**, from the project folder:

```bash
npm run print-bridge
```

Leave it running. The browser rasterises each Work Order slip to a
576-dot bitmap locally and posts it to `http://127.0.0.1:9123/print`;
the bridge encodes the ESC/POS job and hands it to the Windows spooler
as RAW. The same `escpos.ts` and `raw-printer.ts` the server route uses
are reused unchanged — only the transport moved.

Check it is healthy at any time:

```bash
curl http://127.0.0.1:9123/health
```

That reports the printer it will use and every queue it can see — which
is the fastest way to tell "bridge not started" apart from "bridge
started but pointing at the wrong queue".

### Configuration

| Variable | Default |
| --- | --- |
| `PRINT_BRIDGE_PORT` | `9123` |
| `PRINT_BRIDGE_ORIGINS` | `https://stichhub.co,http://localhost:3000` |

Only the listed origins may print — a bridge that accepted any origin
would let any website the shop happens to open drive the printer. The
listener is bound to `127.0.0.1`, never the network.

To point the app at a different port without rebuilding, in the
browser console on the shop laptop:

```js
localStorage.setItem("suiDhaga.printBridge", "http://127.0.0.1:9999")
```

### Starting it automatically at login (Windows)

```powershell
$action  = New-ScheduledTaskAction -Execute 'cmd.exe' `
             -Argument '/c npm run print-bridge' -WorkingDirectory 'C:\path\to\sui-dhaga'
$trigger = New-ScheduledTaskTrigger -AtLogOn
Register-ScheduledTask -TaskName 'SuiDhagaPrintBridge' -Action $action `
    -Trigger $trigger -RunLevel Highest -Force
```

### Why the browser is allowed to call localhost

Chrome treats `127.0.0.1` as a potentially-trustworthy origin, so an
`https://` page may call it without mixed-content blocking. Two things
still have to be answered correctly and both are: ordinary CORS, and
Private Network Access (Chrome requires a public → private request to be
granted explicitly, via `Access-Control-Allow-Private-Network`).

## print-test.mjs — prove the printer path before trusting it

```bash
npm run print-test          # print a self-test slip
npm run print-test -- --dry # build the job, send nothing
```

Run it **on the machine the printer is plugged into**. It involves no
browser, no app and no database — just a bitmap generated in the script,
the real encoder and the real transport. That isolation is the point:

- **If it prints**, the printer, driver, queue detection, RAW
  pass-through, raster command and cutter all work, and anything still
  wrong is in the browser rasterisation.
- **If it does not**, nothing about the app is implicated, and the output
  says which of those five is at fault.

The slip is drawn programmatically so it depends on nothing: a full-width
border (proves 72mm is really being used), a solid bar (proves bit
polarity), a dot ruler every 8 dots (proves 203dpi), 1/2/3-dot lines
(proves fine rules survive), a dithered grey ramp (predicts whether the
design photos will be legible) and a 1-dot checkerboard (catches
resolution halving). The command prints a checklist to hold against the
paper.
