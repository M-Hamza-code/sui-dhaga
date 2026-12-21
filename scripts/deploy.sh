#!/usr/bin/env bash
#
# Deploy Sui Dhaga on the server (stichhub.co).
#
# Run it on the server, from the repo root:
#
#     ./scripts/deploy.sh
#
# What it does, in order, and why that order:
#
#   1. Preflight            fail before touching anything if the basics are
#                           wrong: wrong folder, dirty tree, missing .env,
#                           or a DATABASE_URL pointing at the test database.
#   2. Database backup      pg_dump BEFORE any migration. Migrations in this
#                           project are additive by convention, but
#                           "by convention" is not a backup.
#   3. git pull             the old commit is remembered, for rollback.
#   4. npm ci               exact lockfile install, never a resolver run.
#   5. prisma generate      the committed client can lag the schema.
#   6. prisma migrate deploy  `deploy`, never `dev` — dev can reset the
#                           database, which here is real customer data.
#   7. Stop the app         BEFORE building. A running server and a build
#                           share .next, and that corrupts the chunk
#                           manifest; this project has hit it more than once.
#   8. Build                the previous .next is kept as .next.prev.
#   9. Start + health check if the app does not answer, roll back.
#
# Any failure after step 3 restores the previous commit, the previous
# build, and restarts — a failed deploy leaves a working site rather than
# a broken one. The DATABASE is never auto-restored: an automatic restore
# over live data is more dangerous than the failure that triggered it, so
# the backup path and the exact pg_restore command are printed instead.
#
# The process manager is detected, not configured: pm2 if the app is
# registered there, else a systemd unit if one exists, else a plain
# background process owned by this script. Nothing about nginx/Caddy or
# TLS is touched — this only restarts the Node app behind the proxy.

set -Eeuo pipefail

# --- Configuration (override by exporting before running) -------------
APP_NAME="${APP_NAME:-sui-dhaga}"          # pm2 process / systemd unit name
PORT="${PORT:-3000}"                       # the port Next.js listens on
BRANCH="${BRANCH:-main}"
HEALTH_PATH="${HEALTH_PATH:-/login}"       # renders without a session
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-90}"     # seconds
KEEP_BACKUPS="${KEEP_BACKUPS:-10}"
KEEP_LOGS="${KEEP_LOGS:-20}"
SKIP_BACKUP="${SKIP_BACKUP:-0}"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="$ROOT/logs"
BACKUP_DIR="$ROOT/backups"
STAMP="$(date +%Y-%m-%d_%H-%M-%S)"
DEPLOY_LOG="$LOG_DIR/deploy-$STAMP.log"
SERVER_LOG="$LOG_DIR/server.log"

mkdir -p "$LOG_DIR" "$BACKUP_DIR"
cd "$ROOT"

# --- Output helpers ---------------------------------------------------
if [ -t 1 ]; then
  C_STEP=$'\033[1;36m'; C_OK=$'\033[0;32m'; C_WARN=$'\033[0;33m'
  C_ERR=$'\033[0;31m'; C_DIM=$'\033[0;90m'; C_OFF=$'\033[0m'
else
  C_STEP=""; C_OK=""; C_WARN=""; C_ERR=""; C_DIM=""; C_OFF=""
fi

step() { printf '\n%s==> %s%s\n' "$C_STEP" "$1" "$C_OFF"; }
ok()   { printf '    %sOK  %s%s\n' "$C_OK" "$1" "$C_OFF"; }
warn() { printf '    %s!   %s%s\n' "$C_WARN" "$1" "$C_OFF"; }
dim()  { printf '    %s%s%s\n' "$C_DIM" "$1" "$C_OFF"; }
die()  { printf '\n%sDEPLOY FAILED: %s%s\n' "$C_ERR" "$1" "$C_OFF" >&2; exit 1; }

# Run a command, echo it, tee everything to the deploy log, and abort the
# deploy if it fails. A failure weeks later is still diagnosable.
run() {
  dim "\$ $*"
  if ! "$@" 2>&1 | tee -a "$DEPLOY_LOG"; then
    die "'$1' failed. See $DEPLOY_LOG"
  fi
  # tee's exit status is not the command's — check the real one.
  local status="${PIPESTATUS[0]}"
  [ "$status" -eq 0 ] || die "'$1' exited $status. See $DEPLOY_LOG"
}

# --- Rollback state ---------------------------------------------------
PREVIOUS_COMMIT=""
NEXT_BACKED_UP=0
BACKUP_FILE=""
DEPLOY_OK=0

# --- Process management: detect, never assume -------------------------
PROC_MODE=""
detect_proc_mode() {
  if command -v pm2 >/dev/null 2>&1 && pm2 describe "$APP_NAME" >/dev/null 2>&1; then
    PROC_MODE="pm2"
  elif command -v systemctl >/dev/null 2>&1 \
       && grep -q "^${APP_NAME}\.service" <<<"$(systemctl list-unit-files 2>/dev/null)"; then
    PROC_MODE="systemd"
  else
    PROC_MODE="plain"
  fi
  ok "process manager: $PROC_MODE"
}

# The PID listening on $PORT, if any. Found by port rather than by name:
# other node processes may be running, and killing the wrong one is worse
# than killing none.
pid_on_port() {
  if command -v lsof >/dev/null 2>&1; then
    lsof -ti ":$PORT" -sTCP:LISTEN 2>/dev/null | head -n1
  elif command -v ss >/dev/null 2>&1; then
    ss -lptnH "sport = :$PORT" 2>/dev/null | grep -o 'pid=[0-9]*' | head -n1 | cut -d= -f2
  fi
}

stop_app() {
  case "$PROC_MODE" in
    pm2)     run pm2 stop "$APP_NAME" ;;
    systemd) run sudo systemctl stop "$APP_NAME" ;;
    plain)
      local pid; pid="$(pid_on_port || true)"
      if [ -z "$pid" ]; then ok "nothing listening on :$PORT"; return 0; fi
      dim "stopping PID $pid on :$PORT"
      kill "$pid" 2>/dev/null || true
      for _ in $(seq 1 20); do
        sleep 0.5
        [ -z "$(pid_on_port || true)" ] && { ok "app stopped"; return 0; }
      done
      warn "graceful stop timed out; sending SIGKILL"
      kill -9 "$pid" 2>/dev/null || true
      sleep 1
      [ -z "$(pid_on_port || true)" ] || die "Could not free port $PORT."
      ;;
  esac
  ok "app stopped"
}

start_app() {
  case "$PROC_MODE" in
    pm2)     run pm2 start "$APP_NAME" ;;
    systemd) run sudo systemctl start "$APP_NAME" ;;
    plain)
      dim "starting: npm run start (log: $SERVER_LOG)"
      # setsid so the app survives this script's shell exiting, including
      # when the deploy was run over SSH and the session closes.
      setsid nohup npm run start >>"$SERVER_LOG" 2>&1 < /dev/null &
      disown || true
      ;;
  esac
}

wait_healthy() {
  local deadline=$((SECONDS + HEALTH_TIMEOUT))
  while [ "$SECONDS" -lt "$deadline" ]; do
    local code
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 \
            "http://127.0.0.1:$PORT$HEALTH_PATH" 2>/dev/null || true)"
    # 2xx or 3xx both mean Next.js is serving: /login may redirect an
    # already-authenticated visitor, which is a healthy app, not a failure.
    case "$code" in 2??|3??) return 0 ;; esac
    sleep 2
  done
  return 1
}

# --- Rollback ---------------------------------------------------------
rollback() {
  [ -n "$PREVIOUS_COMMIT" ] || return 0
  step "Rolling back"
  stop_app || true
  git reset --hard "$PREVIOUS_COMMIT" >>"$DEPLOY_LOG" 2>&1 || warn "git reset failed"

  if [ "$NEXT_BACKED_UP" -eq 1 ] && [ -d "$ROOT/.next.prev" ]; then
    rm -rf "$ROOT/.next"
    mv "$ROOT/.next.prev" "$ROOT/.next"
    ok "previous build restored"
  fi

  # A failed `npm ci` may have left node_modules half-written.
  npm ci >>"$DEPLOY_LOG" 2>&1 || warn "npm ci during rollback failed"
  npx prisma generate >>"$DEPLOY_LOG" 2>&1 || warn "prisma generate during rollback failed"

  start_app || true
  if wait_healthy; then
    printf '\n%sRolled back to %s — the site is up again.%s\n' \
      "$C_WARN" "${PREVIOUS_COMMIT:0:8}" "$C_OFF"
  else
    printf '\n%sRolled back, but the site is NOT responding. Check %s%s\n' \
      "$C_ERR" "$SERVER_LOG" "$C_OFF"
  fi
}

on_exit() {
  local status=$?
  if [ "$DEPLOY_OK" -eq 0 ] && [ "$status" -ne 0 ]; then
    rollback
    if [ -n "$BACKUP_FILE" ]; then
      printf '\n%sIf the database needs restoring, do it deliberately:%s\n' "$C_WARN" "$C_OFF"
      dim "pg_restore --clean --if-exists --dbname \"\$DATABASE_URL\" \"$BACKUP_FILE\""
    fi
    dim "Deploy log: $DEPLOY_LOG"
  fi
}
trap on_exit EXIT

# ======================================================================
printf '%sSui Dhaga deploy — %s%s\n' "$C_STEP" "$STAMP" "$C_OFF"
echo "Root: $ROOT"

# --- 1. Preflight -----------------------------------------------------
step "Preflight"
[ -f "$ROOT/package.json" ] || die "No package.json in $ROOT — wrong folder?"
[ -f "$ROOT/.env" ]         || die "No .env in $ROOT."

for tool in git node npm curl; do
  command -v "$tool" >/dev/null 2>&1 || die "$tool is not installed."
done
ok "git / node $(node -v) / npm $(npm -v)"

if [ -n "$(git status --porcelain)" ]; then
  git status --short
  die "Working tree has local changes. Commit, stash or discard them first."
fi
ok "working tree clean"

CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
[ "$CURRENT_BRANCH" = "$BRANCH" ] || warn "on branch '$CURRENT_BRANCH', deploying '$BRANCH'"
PREVIOUS_COMMIT="$(git rev-parse HEAD)"
ok "current commit ${PREVIOUS_COMMIT:0:8} on $CURRENT_BRANCH"

detect_proc_mode

# --- 2. Database backup -----------------------------------------------
step "Backing up the database"
if [ "$SKIP_BACKUP" = "1" ]; then
  warn "skipped by SKIP_BACKUP=1"
elif ! command -v pg_dump >/dev/null 2>&1; then
  die "pg_dump is not installed. Install postgresql-client, or re-run with SKIP_BACKUP=1 if the database is backed up elsewhere."
else
  # Read DATABASE_URL straight from .env — the single value the app
  # itself uses, so the backup cannot be of the wrong database.
  DB_URL="$(grep -E '^[[:space:]]*DATABASE_URL[[:space:]]*=' "$ROOT/.env" \
            | head -n1 | sed -E 's/^[^=]*=[[:space:]]*//; s/^["'"'"']//; s/["'"'"']$//')"
  [ -n "$DB_URL" ] || die "DATABASE_URL not found in .env"
  case "$DB_URL" in
    *_test\?*|*_test) die "DATABASE_URL points at a TEST database. Refusing to deploy against it." ;;
  esac

  BACKUP_FILE="$BACKUP_DIR/sui_dhaga-$STAMP.dump"
  # Custom format: compressed, and restorable selectively with pg_restore
  # rather than all-or-nothing.
  run pg_dump --format=custom --file "$BACKUP_FILE" "$DB_URL"
  ok "backup written: $BACKUP_FILE ($(du -h "$BACKUP_FILE" | cut -f1))"
fi

# --- 3. Pull ----------------------------------------------------------
step "Fetching latest code"
run git fetch origin "$BRANCH"
run git pull --ff-only origin "$BRANCH"
NEW_COMMIT="$(git rev-parse HEAD)"
if [ "$NEW_COMMIT" = "$PREVIOUS_COMMIT" ]; then
  ok "already up to date (${NEW_COMMIT:0:8}) — rebuilding anyway"
else
  ok "updated ${PREVIOUS_COMMIT:0:8} -> ${NEW_COMMIT:0:8}"
  git log --oneline "$PREVIOUS_COMMIT..$NEW_COMMIT" | sed 's/^/      /'
fi

# --- 4-6. Dependencies, client, migrations ----------------------------
step "Installing dependencies (npm ci)"
run npm ci

step "Regenerating the Prisma client"
run npx prisma generate

step "Applying database migrations"
run npx prisma migrate deploy

# --- 7. Stop BEFORE building ------------------------------------------
step "Stopping the app"
stop_app

# --- 8. Build ---------------------------------------------------------
step "Building"
if [ -d "$ROOT/.next" ]; then
  rm -rf "$ROOT/.next.prev"
  mv "$ROOT/.next" "$ROOT/.next.prev"
  NEXT_BACKED_UP=1
  ok "previous build kept as .next.prev"
fi
run npm run build
ok "build complete"

# --- 9. Start and verify ----------------------------------------------
step "Starting the app"
start_app
if ! wait_healthy; then
  die "App did not respond on http://127.0.0.1:$PORT$HEALTH_PATH within ${HEALTH_TIMEOUT}s. See $SERVER_LOG"
fi
ok "app is responding on 127.0.0.1:$PORT"

# --- Tidy -------------------------------------------------------------
# A server fills its disk eventually, and a full disk takes the site down.
# shellcheck disable=SC2012  # these filenames are generated by this script
# from a fixed timestamp pattern (no spaces or newlines), and `ls -1t` is
# the portable way to order by mtime — find's -printf is GNU-only.
ls -1t "$BACKUP_DIR"/*.dump 2>/dev/null | tail -n "+$((KEEP_BACKUPS + 1))" | xargs -r rm -f
# shellcheck disable=SC2012  # as above
ls -1t "$LOG_DIR"/deploy-*.log 2>/dev/null | tail -n "+$((KEEP_LOGS + 1))" | xargs -r rm -f
rm -rf "$ROOT/.next.prev"

DEPLOY_OK=1
printf '\n%sDeploy succeeded.%s\n' "$C_OK" "$C_OFF"
echo "  Commit:  $(git rev-parse --short HEAD)"
[ -n "$BACKUP_FILE" ] && echo "  Backup:  $BACKUP_FILE"
echo "  Logs:    $DEPLOY_LOG"
