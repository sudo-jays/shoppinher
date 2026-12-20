# Shoppinher

Storefront and shop management system (orders, POS, inventory, delivery, finance, staff portal) for Shoppinher, a floral crafts shop in Roxas City, Capiz.

- **Design & requirements:** [docs/DESIGN.md](docs/DESIGN.md) — the source of truth
- **Rules for AI coding agents:** [AGENTS.md](AGENTS.md)
- **AI session handoff:** [docs/AI_HANDOFF.md](docs/AI_HANDOFF.md) — current status, next task, and session log
- Original notes: [notes.txt](notes.txt)

## Stack

Next.js 16 (App Router, TypeScript) · local PostgreSQL service (`pg`) · app-owned staff auth · Nodemailer SMTP · Tailwind CSS + shadcn/ui

## First-time setup

1. Install Node.js 22.12+ and PostgreSQL on the Linux VM (or dev machine).
2. Create the database and app role:
   ```bash
   sudo -u postgres psql -c "CREATE USER shoppinher WITH PASSWORD 'choose-a-strong-password';"
   sudo -u postgres psql -c "CREATE DATABASE shoppinher OWNER shoppinher;"
   ```
   Keep PostgreSQL listening on localhost only.
3. `npm install`
4. Copy `.env.example` to `.env.local` and set:
   - `DATABASE_URL=postgresql://shoppinher:choose-a-strong-password@localhost:5432/shoppinher`
   - `NEXT_PUBLIC_SITE_URL` (e.g. `http://localhost:3000` locally, or your HTTPS URL on the VM)
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (needed for staff invite emails; Gmail App Password works)
5. Apply database migrations:
   ```bash
   npm run db:migrate
   ```
6. Create the first owner account:
   ```bash
   npm run create-owner -- --email owner@example.com --name "Owner Name"
   ```
   It prompts for a password (min 8 chars). You can also set `OWNER_PASSWORD` in the environment for non-interactive use.
7. `npm run dev` → open http://localhost:3000/login

## Running on the Linux VM

- Build with `npm run build`, then run `npm run start` (keep it alive with a systemd service).
- Put Caddy or Nginx in front for HTTPS and expose only 80/443. Keep PostgreSQL on `localhost:5432`; do not expose it to the internet.
- Set `NEXT_PUBLIC_SITE_URL` to the public URL so staff invite links point to `<url>/accept-invite?token=...`.
- Back up regularly with `pg_dump` to an off-machine location.
- Staff invitations require working SMTP. Without SMTP, inviting a staff member fails visibly and no account is created.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run build` / `npm run start` | Production build / start the Node server |
| `npm run lint` / `npm run typecheck` / `npm test` | Quality checks (also run in GitHub Actions) |
| `npm run db:migrate` | Apply pending SQL migrations in `db/migrations/` |
| `npm run create-owner -- --email <email> --name "<name>"` | Create or reset the owner account |

## Branches

Develop on feature branches or `main`; deployment is done by pulling and restarting the app on the Linux VM. See [docs/DESIGN.md §12.1.1](docs/DESIGN.md#1211-environments--hosting).
