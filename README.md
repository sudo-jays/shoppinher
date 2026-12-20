# Shoppinher

Storefront and shop management system (orders, POS, inventory, delivery, finance, staff portal) for Shoppinher, a floral crafts shop in Roxas City, Capiz.

- **Design & requirements:** [docs/DESIGN.md](docs/DESIGN.md) — the source of truth
- **Deployment runbook (Linux VM, Nginx, Cloudflare Tunnel):** [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- **Rules for AI coding agents:** [AGENTS.md](AGENTS.md)
- **AI session handoff:** [docs/AI_HANDOFF.md](docs/AI_HANDOFF.md) — current status, next task, and session log
- Original notes: [notes.txt](notes.txt)

> **Fresh start (2026-12-20):** the earlier Vercel + Supabase implementation (and a local-PostgreSQL rewrite) is archived on branch `archive/vercel-supabase-2026-12-20` / tag `archive-vercel-supabase-2026-12-20`. `main` starts from docs, a minimal Next.js scaffold and deployment tooling.

## Stack

Next.js 16 (App Router, TypeScript) · local PostgreSQL service (`pg`) · Nginx reverse proxy · Cloudflare Tunnel (`shoppinher.app`) · app-owned staff auth · Nodemailer SMTP · Tailwind CSS + shadcn/ui · systemd on a Linux VM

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
5. Apply database migrations:
   ```bash
   npm run db:migrate
   ```
6. `npm run dev` → open http://localhost:3000

## Production (Linux VM)

Follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). In short: PostgreSQL + Nginx + `next start` + `cloudflared` on one VM, `shoppinher.app` on Cloudflare DNS/Tunnel, no inbound ports. Deploy with:

```bash
bash scripts/deploy.sh
```

Nightly backups run via `shoppinher-backup.timer` (`scripts/backup.sh`).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run build` / `npm run start` | Production build / start the Node server |
| `npm run lint` / `npm run typecheck` / `npm test` | Quality checks (also run in GitHub Actions) |
| `npm run db:migrate` | Apply pending SQL migrations in `db/migrations/` |
| `bash scripts/deploy.sh` | VM deploy: pull, install, migrate, build, restart systemd, health check |
| `bash scripts/backup.sh` | `pg_dump` backup with retention (+ optional GPG/rclone) |

## Repository layout

- `docs/` — design, deployment runbook, AI handoff
- `db/migrations/` — SQL migrations (applied by `scripts/db-migrate.mjs`)
- `deploy/` — Nginx, Cloudflare Tunnel and systemd configs
- `scripts/` — migration, deploy and backup scripts
- `src/` — Next.js app (`app/`, `components/`, `lib/`)

See [docs/DESIGN.md §12.7](docs/DESIGN.md#127-repository-structure) for the planned full structure.
