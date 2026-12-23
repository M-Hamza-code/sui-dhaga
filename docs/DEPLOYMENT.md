# Deploying Stitch Hub to the Hostinger VPS

Stitch Hub is the platform. Sui Dhaga is one shop on it — the first,
and currently the only one with real records. One server, one database,
every shop inside it.

One-time server setup, then deploy whenever you decide to — from the
Actions tab, or by running one script on the server. Deploys are never
triggered by a push: pushing code and migrating a live database should
not be the same keystroke.

| File | Runs where | Does what |
| --- | --- | --- |
| `.github/workflows/deploy.yml` | GitHub Actions | SSHes into the VPS and runs the deploy script |
| `scripts/deploy.sh` | the VPS | backup → pull → install → migrate → build → restart |
| `ecosystem.config.cjs` | the VPS | how PM2 keeps the app running |

**The database holds a real shop's records.** `scripts/deploy.sh` dumps
it before every single deploy, for that reason. Do not remove that step.

> The GitHub repository is still named `sui-dhaga` from before the
> platform existed. Only the remote URL below depends on that; nothing
> else does.

---

## 1. One-time server setup

SSH in as root the first time.

### A deploy user, not root

```bash
adduser --disabled-password --gecos "" deploy
usermod -aG sudo deploy
rsync --archive --chown=deploy:deploy ~/.ssh /home/deploy
```

Root over SSH from a CI system means a leaked Actions secret is a
rooted box. The deploy user needs sudo only for the one-off swapfile
step in `deploy.sh`.

### Node, PM2, Postgres, Nginx

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs postgresql nginx
sudo npm install -g pm2
```

Node 22, not 18. The codebase already hit Node 18 missing globals
(`File`, `crypto`) that only landed in 20, and `scripts/run-tests.mjs`
needs `process.loadEnvFile` (20.6+).

### The database

```bash
sudo -u postgres psql
```

```sql
CREATE DATABASE stitchhub;
CREATE USER stitchhub WITH PASSWORD 'generate-a-long-random-one';
GRANT ALL PRIVILEGES ON DATABASE stitchhub TO stitchhub;
\c stitchhub
GRANT ALL ON SCHEMA public TO stitchhub;
\q
```

One database for the whole platform — every shop's rows live in it,
separated by `shopId`. The local development database is still called
`sui_dhaga`; the name differing from production changes nothing, since
a dump carries its contents and not its database name.

Postgres stays bound to localhost (the default). Nothing outside the
box should be able to reach it.

### The code

```bash
sudo -u deploy -i
git clone git@github.com:M-Hamza-code/sui-dhaga.git stitchhub
cd stitchhub
mkdir -p logs
```

The clone needs a deploy key on the server, or make the repo public and
clone over HTTPS.

### The server's `.env`

This file exists **only on the server**. It is gitignored and is never
passed through GitHub Actions.

```bash
nano /home/deploy/stitchhub/.env
```

```ini
DATABASE_URL="postgresql://stitchhub:THE-PASSWORD@localhost:5432/stitchhub"
SESSION_SECRET="paste 64 random hex chars here"
```

Generate the secret with `openssl rand -hex 32`. Use a **new** one, not
the development value — anyone holding it can forge a session for any
shop on the platform.

Do **not** set `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` on the server.
Only `prisma/seed.ts` reads them, and you are not seeding production.
New shops and their admins are created from the platform panel.

### Move the existing data across

Sui Dhaga's records are in your local `sui_dhaga` database. On your
machine:

```bash
pg_dump --clean --if-exists --no-owner sui_dhaga | gzip > stitchhub.sql.gz
scp stitchhub.sql.gz deploy@YOUR_VPS_IP:~/
```

On the server:

```bash
gunzip -c ~/stitchhub.sql.gz | psql "$DATABASE_URL"
```

All 14 migrations are already applied to that dump, so the first
`prisma migrate deploy` will be a no-op. That is expected, not a
warning sign.

### First start

```bash
cd /home/deploy/stitchhub
npm ci && npx prisma generate && npm run build
pm2 start ecosystem.config.cjs && pm2 save
pm2 startup        # run the command it prints, as root
```

### Nginx and HTTPS

`/etc/nginx/sites-available/stitchhub`:

```nginx
server {
    listen 80;
    server_name your-domain.com;

    # 1MB. The logo uploader downscales to roughly 30KB before sending,
    # so this is a backstop, not a limit anyone meets. Nginx's 1MB
    # default would otherwise reject a large upload with a bare 413
    # before the app's own friendlier size check ever runs.
    client_max_body_size 1m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/stitchhub /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d your-domain.com
```

HTTPS is not optional: session cookies are set `secure` in production,
so over plain HTTP nobody can stay logged in.

Each shop then signs in at `https://your-domain.com/<shop-slug>` —
Sui Dhaga's is `/sui-dhaga`. The platform panel is at `/platform`.

---

## 2. GitHub secrets

Repository → Settings → Secrets and variables → Actions:

| Secret | Value |
| --- | --- |
| `VPS_HOST` | the server's IP or hostname |
| `VPS_USER` | `deploy` |
| `VPS_SSH_KEY` | the deploy user's **private** key, whole file including the `BEGIN`/`END` lines |
| `VPS_APP_DIR` | `/home/deploy/stitchhub` |

Generate a dedicated key rather than reusing your personal one:

```bash
ssh-keygen -t ed25519 -C "github-actions" -f ~/.ssh/deploy_key
ssh-copy-id -i ~/.ssh/deploy_key.pub deploy@YOUR_VPS_IP
cat ~/.ssh/deploy_key     # this is what goes in VPS_SSH_KEY
```

---

## 3. From then on

Deploys are manual. Actions tab → **Manual deploy** → "Run workflow", type
`deploy` in the confirm box. Or just run the script on the server.

```bash
pm2 logs stitchhub        # live logs
pm2 restart stitchhub     # restart without deploying
./scripts/deploy.sh       # deploy by hand, from the app directory
```

### Rolling back

Backups land in `/home/deploy/db-backups`, newest last, 14 kept.

```bash
# Code: deploy an earlier commit
git reset --hard <commit> && ./scripts/deploy.sh

# Database: restore a dump
gunzip -c ~/db-backups/stitchhub-TIMESTAMP.sql.gz | psql "$DATABASE_URL"
```

A migration that removes a column cannot be undone by deploying older
code — the data is gone and only the dump has it. That is the reason
the backup runs first.

---

## Not done yet

- **No off-server backups.** The dumps sit on the same disk as the
  database. A dead disk takes both. Copy them somewhere else on a
  schedule before there are months of records in there.
- **No health check.** The workflow reports success when PM2 restarts,
  not when the app actually serves a page.
- **Tenant scoping is application-enforced, not Postgres RLS.** A query
  written without a `shopId` filter would cross shops. It holds today;
  it is not enforced by the database. This matters more with every
  shop you add.
