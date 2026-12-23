#!/usr/bin/env bash
#
# Runs ON the VPS, invoked by .github/workflows/deploy.yml (or by hand,
# from the app directory, when you want to deploy without pushing).
#
# The order of the steps is the whole point of this file:
#
#   back up  →  install  →  migrate  →  build  →  restart
#
# The backup is first because it is the only step that can save you
# from the others. The restart is last because the old process keeps
# serving every shop until a new build actually exists — if the build
# fails, the deploy stops and the site stays up on the previous
# version rather than going down into a half-replaced state.
#
# Migrations run BEFORE the build and before the restart, with
# `migrate deploy` and never `migrate dev`: deploy applies committed
# migrations and nothing else. `migrate dev` can decide your production
# database has drifted and offer to reset it.
set -euo pipefail

cd "$(dirname "$0")/.."
BACKUP_DIR="${BACKUP_DIR:-$HOME/db-backups}"
KEEP_BACKUPS="${KEEP_BACKUPS:-14}"

log() { printf '\n\033[1m==> %s\033[0m\n' "$1"; }

# ── 0. Environment ───────────────────────────────────────────────────
# .env lives on the server only and is never in the repo. Sourced here
# so pg_dump below gets the same DATABASE_URL the app uses — a backup
# of a different database than the one about to be migrated is worse
# than no backup, because it looks like one.
if [[ ! -f .env ]]; then
  echo "No .env on the server. See docs/DEPLOYMENT.md." >&2
  exit 1
fi
set -a
# shellcheck disable=SC1091
source .env
set +a

: "${DATABASE_URL:?DATABASE_URL is not set in .env}"

# ── 1. Back up the database BEFORE anything touches it ───────────────
log "Backing up the database"
mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_FILE="$BACKUP_DIR/stitchhub-$STAMP.sql.gz"
# --clean --if-exists so the dump can be restored straight over an
# existing database without hand-dropping it first, at 3am, from a
# phone, which is when you will actually be doing this.
pg_dump --clean --if-exists --no-owner "$DATABASE_URL" | gzip > "$BACKUP_FILE"
echo "Wrote $BACKUP_FILE ($(du -h "$BACKUP_FILE" | cut -f1))"

# Keep a rolling window. Deleting by count, not by age: a server that
# sat untouched for two months should still have its last backups.
ls -1t "$BACKUP_DIR"/stitchhub-*.sql.gz 2>/dev/null | tail -n "+$((KEEP_BACKUPS + 1))" | xargs -r rm --

# ── 2. Source ────────────────────────────────────────────────────────
log "Fetching main"
git fetch --prune origin
# Hard reset, not pull: the server's checkout is a deploy target, not a
# place anyone edits. A merge conflict here would wedge every future
# deploy. .env and backups/ are gitignored, so nothing real is lost.
git reset --hard origin/main

log "Installing dependencies"
# `npm ci` not `npm install`: installs exactly the lockfile, and fails
# loudly if package.json and the lock have drifted apart.
npm ci

# ── 3. Database ──────────────────────────────────────────────────────
log "Generating the Prisma client"
npx prisma generate

log "Applying migrations"
npx prisma migrate deploy

# ── 4. Build ─────────────────────────────────────────────────────────
# `next build` needs roughly 1GB. Hostinger's smaller VPS plans ship
# with no swap at all, and the OOM killer takes the build out partway
# through — which surfaces as a deploy that simply stops, with no error
# that points at memory. Adding swap once is the standard fix.
if [[ -z "$(swapon --show 2>/dev/null)" ]] && [[ ! -f /swapfile ]]; then
  log "No swap found — creating 2GB at /swapfile (needs sudo)"
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
fi

log "Building"
NODE_ENV=production npm run build

# ── 5. Restart ───────────────────────────────────────────────────────
# Last, and only now: until this line every shop has been served
# uninterrupted by the previous build.
log "Restarting"
if pm2 describe stitchhub > /dev/null 2>&1; then
  pm2 reload stitchhub --update-env
else
  pm2 start ecosystem.config.cjs
  pm2 save
fi

log "Deployed"
pm2 status stitchhub
