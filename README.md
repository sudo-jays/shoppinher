# Shoppinher

Storefront and shop management system (orders, POS, inventory, delivery, finance, staff portal) for Shoppinher, a floral crafts shop in Roxas City, Capiz.

## Documentation

| Doc | What it covers |
|---|---|
| [docs/DESIGN.md](docs/DESIGN.md) | **Source of truth** — requirements (FR IDs), data model, workflows, decisions, roadmap |
| [docs/AI_HANDOFF.md](docs/AI_HANDOFF.md) | **Start here for AI sessions** — current status, the next task, session log |
| [AGENTS.md](AGENTS.md) | Rules for AI coding agents — docs map, session workflow, Definition of Done, conventions |
| [docs/MVP.md](docs/MVP.md) | Minimum MVP scope (MVP-0 landing → MVP-3 peak readiness) and what's post-MVP |
| [docs/STACK.md](docs/STACK.md) | Frameworks/libraries, installed vs planned, why (no Auth.js) |
| [docs/UI.md](docs/UI.md) | Brand palette from the logo, typography, minimalist e-commerce direction |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Fresh Debian 13 bootstrap, release layout, manual SSH deploy/rollback, Cloudflare Tunnel/Access, firewall/SSH, backups/restore/DR, systemd, troubleshooting |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | Concise daily checks and emergency runbooks for the shop VM (`shoppinher-ops`) |
| [docs/STRESS_TEST_PEAK_2026-12-22.md](docs/STRESS_TEST_PEAK_2026-12-22.md) | Peak-season production stress test, capacity expectations, risks and pre-peak recommendations |
| [notes.txt](notes.txt) | Original business notes |

> **Fresh start (2026-12-20):** the earlier Vercel + Supabase implementation (and a local-PostgreSQL rewrite) is archived on branch `archive/vercel-supabase-2026-12-20` / tag `archive-vercel-supabase-2026-12-20`. `main` starts from docs, a minimal Next.js scaffold and deployment tooling.

## Stack (short version)

Next.js 16 (App Router, TypeScript) · Tailwind CSS v4 + shadcn/ui (Base UI) · **app-owned staff auth (no Auth.js)** · local PostgreSQL (`pg`, no ORM) · Nginx reverse proxy · Cloudflare Tunnel (`shoppinher.app`) · Nodemailer SMTP · systemd on a Linux VM. Details in [docs/STACK.md](docs/STACK.md).

```
Cloudflare edge (shoppinher.app) → cloudflared tunnel → Nginx 127.0.0.1:80 → Next.js 127.0.0.1:3000 → PostgreSQL 127.0.0.1:5432
```

## First-time setup (local dev)

1. Install Node.js 22.12+ (CI uses 24) and PostgreSQL on your dev machine.
2. Create the database and app role:
   ```bash
   sudo -u postgres psql -c "CREATE USER shoppinher WITH PASSWORD 'choose-a-strong-password';"
   sudo -u postgres psql -c "CREATE DATABASE shoppinher_dev OWNER shoppinher;"
   ```
   Keep PostgreSQL listening on localhost only.
3. `npm install`
4. Copy `.env.example` to `.env.local` and set `DATABASE_URL` (point at `shoppinher_dev` locally), `NEXT_PUBLIC_SITE_URL=http://localhost:3000`, and `SMTP_*` when email is needed.
5. Apply database migrations (and optionally seed demo storefront products):
   ```bash
   npm run db:migrate
   npm run seed:demo            # optional demo products; add -- --publish to switch to ordering mode
   ```
6. `npm run dev` → open http://localhost:3000

### Development notes

- Requires Node.js **22.12+** (CI uses 24). On Debian 13 use the NodeSource 24.x repo as shown in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
- Brand palette/tokens live in `src/app/globals.css` (rules in [docs/UI.md](docs/UI.md)); static storefront copy and the Facebook URL live in `src/lib/site.ts`. Add shadcn components with `npx shadcn@latest add <name>` (Base UI, not Radix).
- Docker is intentionally not used; the native Debian + PostgreSQL + Nginx + systemd layout is the deployment design (evaluation in [docs/DEPLOYMENT.md §14](docs/DEPLOYMENT.md#14-docker-evaluation-2026-12-20)).

## Production (Linux VM)

Follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for setup/recovery and [docs/OPERATIONS.md](docs/OPERATIONS.md) for daily/emergency commands. The target VM is Debian 13 (trixie). In short: PostgreSQL + Nginx + `next start` + `cloudflared` on one VM, `shoppinher.app` on Cloudflare DNS/Tunnel, no public inbound ports. The canonical ops CLI is root-owned `/usr/local/bin/shoppinher-ops` (from `scripts/ops.sh`); deploys are **manual only**.

Fresh Debian 13 bare-metal bootstrap (installs packages/Node 24/cloudflared/PostgreSQL/Nginx/systemd, generates `/etc/shoppinher/app.env` + `ops.env`, configures UFW/SSH/unattended-upgrades, deploys the first release, takes/verifies the first backup):

```bash
sudo apt-get update && sudo apt-get install -y git curl ca-certificates
sudo git clone --branch main https://github.com/sudo-jays/shoppinher.git /tmp/shoppinher
sudo bash /tmp/shoppinher/scripts/bootstrap.sh
```

For local network testing before Cloudflare has a domain, add `--lan` (Nginx also listens on the VM LAN IP; see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#local-lan-testing-before-cloudflare)). After that, complete Cloudflare Tunnel/DNS/Cloudflare Access SSH (see [docs/DEPLOYMENT.md §6](docs/DEPLOYMENT.md#6-cloudflare-tunnel)), create the owner account, and set SMTP credentials. Everyday deploys (over SSH / Cloudflare Access SSH):

```bash
sudo shoppinher-ops deploy --dry-run
sudo shoppinher-ops deploy
sudo shoppinher-ops rollback            # code rollback to previous release
sudo shoppinher-ops status && sudo shoppinher-ops doctor
```

Backups run via `shoppinher-backup.timer` every 12 hours (00:00/12:00 Asia/Manila), retained 7 days / 14 files; `shoppinher-backup-verify.timer` runs a scratch-database restore test daily. Release layout: `/opt/shoppinher/releases/<sha>-<timestamp>` with `current`/`previous` symlinks.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run build` / `npm run start` | Production build / start the Node server |
| `npm run lint` / `npm run typecheck` / `npm test` | Quality checks (also run in GitHub Actions) |
| `npm run db:migrate` | Apply pending SQL migrations in `db/migrations/` |
| `npm run seed:demo [-- --publish]` | Guarded idempotent demo products/add-ons/images seed (never overwrites existing product slugs; `--publish` switches storefront mode to ordering) |
| `npm run rehearsal:valentine -- --confirm [--rollback] [--date=2027-02-14]` | Guarded Valentine's rehearsal seed + SQL workflow checks (200 orders, MAIN/POP1, 4 batches, bulk print readiness, dispatch, rider payouts spot+EOD, transfer to POP1, both cash sessions closed 0 variance). **Run only against a fresh scratch database restored from backup** (`--rollback` wraps the run in a rolled-back transaction) |
| `npm run test:ops` | Shell test harness for `scripts/ops.sh` (config parsing, locking, backup atomicity/retention, release switch/rollback, deploy dry-run, timer calendar checks) |
| `sudo bash scripts/bootstrap.sh` | Fresh Debian 13 entrypoint: installs git/curl/ca-certificates, clones/updates `/opt/shoppinher/repo`, runs `ops.sh bootstrap` (`--no-deploy`, `--no-backup`, `--lan`, `--dry-run`) |
| `sudo shoppinher-ops deploy` | Manual SSH deploy (lock, pre-deploy DB backup, separate release build, migrate, atomic `current` switch, health incl. DB, auto-rollback on failure; `--no-pull`, `--no-migrate`, `--dry-run`) |
| `sudo shoppinher-ops rollback` | Roll back to previous release (or `--to <release>`); `--restore-db --confirm` restores pre-deploy DB backup too |
| `sudo shoppinher-ops backup` / `backups list` / `restore <file> --confirm` / `restore-test` | Atomic verified `pg_dump` + retention, list backups, restore live DB with confirmation, scratch-DB restore verification |
| `sudo shoppinher-ops status` / `doctor` / `glassbreak` / `update` / `logs` | Runtime status, full diagnostics, create/reset glassbreak owner superuser (generated password), OS package updates (reboot policy), and service/deploy logs |
| `sudo bash scripts/cloudflare-tunnel.sh --tunnel-id <UUID> --credentials <path>` | Thin wrapper: configure/refresh Cloudflare Tunnel ingress (incl. `ssh.shoppinher.app` → `ssh://127.0.0.1:22`) (idempotent) |
| `sudo bash scripts/provision.sh` | Thin compatibility wrapper around `sudo shoppinher-ops bootstrap` |

## Repository layout

- `docs/` — design, stack, UI, MVP, deployment runbook, AI handoff
- `db/migrations/` — SQL migrations (applied by `scripts/db-migrate.mjs`)
- `deploy/` — Nginx, Cloudflare Tunnel and systemd configs
- `scripts/` — ops CLI (`ops.sh`), fresh-VM `bootstrap.sh`, thin compatibility wrappers, migrations/seeds, `load-env.mjs`, and `tests/ops_test.sh`
- `src/` — Next.js app (`app/`, `components/`, `lib/`)
- `public/brand/` — committed logo (`shoppinher-logo.jpg`)

### Root files — tracked vs generated

| Path | Needed? | Notes |
|---|---|---|
| `src/`, `db/`, `deploy/`, `scripts/`, `docs/`, `public/` | ✅ Tracked | App code, migrations, infra configs, docs, brand assets |
| `package.json`, `package-lock.json` | ✅ Tracked | Dependencies + scripts |
| `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `vitest.config.mts`, `components.json`, `.editorconfig` | ✅ Tracked | Tool configs |
| `.env.example` | ✅ Tracked | Template for env vars (names only) |
| `.gitignore`, `.gitattributes`, `.github/workflows/ci.yml` | ✅ Tracked | Git hygiene + CI |
| `AGENTS.md`, `README.md`, `notes.txt` | ✅ Tracked | Agent rules, this file, original business notes |
| `.env.local` | ⚠️ Local only (ignored) | Your secrets — do not delete or commit |
| `.next/`, `node_modules/`, `next-env.d.ts`, `tsconfig.tsbuildinfo` | 🚫 Generated (ignored) | Safe to delete; recreated by `npm install` / `npm run dev` / `npm run build` |
| `References/` | 📁 Owner's local files (ignored) | Sales report, legacy Access DB, original logo — not runtime; logo copy is committed in `public/brand/` |

See [docs/DESIGN.md §12.7](docs/DESIGN.md#127-repository-structure) for the planned full structure.
