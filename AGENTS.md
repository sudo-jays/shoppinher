<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# Shoppinher — project rules for AI coding agents

This file is the **canonical instruction file** for every AI session (any agent/tool). It is short on purpose — details live in the docs map below.

## Docs map — read what you need

| Doc | Answers | Who updates it |
|---|---|---|
| **[docs/AI_HANDOFF.md](docs/AI_HANDOFF.md)** | Where are we? What is the ONE next task? What was verified? | **Every session**, at the end |
| **[docs/DESIGN.md](docs/DESIGN.md)** | What to build: FR IDs, tables, workflows, rules, decisions | When the design changes (Decision Log + Change Log in the same edit) |
| **[docs/MVP.md](docs/MVP.md)** | What is in the minimum MVP and what to ignore until later | When MVP scope changes |
| **[docs/STACK.md](docs/STACK.md)** | Frameworks/libraries, installed vs planned, **no Auth.js** | When adding/changing a library |
| **[docs/UI.md](docs/UI.md)** | Brand palette from the logo, typography, UI patterns | When visual conventions change |
| **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)** | Fresh Debian 13 bootstrap, release layout, manual SSH deploy/rollback, Cloudflare Tunnel/Access, firewall/SSH, backups/restore/DR, systemd, troubleshooting | When infrastructure changes |
| **[docs/OPERATIONS.md](docs/OPERATIONS.md)** | Daily checks and emergency commands (`shoppinher-ops status/doctor/deploy/rollback/backup/restore/update/logs`) | When operator behavior or commands change |
| **[README.md](README.md)** | Local setup, commands, repo layout | When setup/commands change |

**Fresh start:** `main` was reset on 2026-12-20. The previous Vercel/Supabase implementation and its local-PostgreSQL rewrite are archived on branch/tag `archive/vercel-supabase-2026-12-20`. Build from `docs/DESIGN.md` (order in §16.2); consult the archive only for reference. Never restore Supabase, Vercel, Docker, ORM or hosted-platform assumptions.

## Session workflow (follow every time)

1. **Start:** read `docs/AI_HANDOFF.md` and this file. Check `git status` / branch / latest commit. Open only the DESIGN sections needed for the active task in the handoff. If the handoff looks stale, follow its "If this looks stale" steps before trusting it.
2. **Plan the slice:** state in one or two lines the expected outcome, the FR IDs/tables involved, and how it will be verified. Take **one small task/module per session**; do not start the next milestone just because this one is blocked.
3. **Build in order:** schema migration (`db/migrations/`) → apply with `npm run db:migrate` → pure domain logic in `src/lib/domain/*` + Vitest tests → server actions/data → UI. UI changes use [docs/UI.md](docs/UI.md) + shadcn/ui. Read the relevant `node_modules/next/dist/docs/` guide before using Next.js APIs.
4. **Verify (Definition of Done):**
   - [ ] `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` all pass.
   - [ ] Business rules have pure-function Vitest tests (or SQL function tests); totals recomputed server-side.
   - [ ] UI checked at 375 px phone width and desktop; tap targets ≥ 48 px on staff/customer mobile; loading/empty/error states exist.
   - [ ] No secrets, `.env.local` values, or customer data in code/docs/commits/logs.
   - [ ] No leftover debug code, TODOs without a handoff note, or unused dependencies.
5. **End:** update `docs/AI_HANDOFF.md` (date, status table, resume queue with the single next task, checks actually run + what was NOT run, one session-log row). Update DESIGN/STACK/UI/MVP if the change affected them. Commit with a focused message. Never leave uncommitted work without noting it in the handoff.

## Stack (see docs/STACK.md for the full list)

- **Next.js 16 App Router + TypeScript** with Cache Components (`next.config.ts`). Route guard lives in `src/proxy.ts` (not `middleware.ts`).
- **UI:** Tailwind CSS v4 + shadcn/ui (`base-nova` style, **Base UI primitives — not Radix**) + lucide-react. Styling tokens live in `src/app/globals.css`. Brand: magenta/purple accent from the logo on minimalist white/neutral surfaces ([docs/UI.md](docs/UI.md)). Add components with `npx shadcn@latest add <name>`.
- **Auth:** **app-owned staff auth, NOT Auth.js/NextAuth** — email/password with Node `scrypt`, opaque `shx_session` cookie stored hashed in `staff_sessions`, single-use invite tokens, no public signup, no OAuth, customers never log in. Implemented in `src/lib/auth/*`.
- **Database:** local PostgreSQL (Linux VM in production; direct server-side `pg` connection, no ORM). Migrations in `db/migrations/` applied with `npm run db:migrate`.
- **Validation:** Zod v4. **Tests:** Vitest (`npm test`).
- **Hosting:** single Linux VM — PostgreSQL (`localhost:5432`), Next.js (`127.0.0.1:3000`), Nginx (`127.0.0.1:80`), Cloudflare Tunnel (`cloudflared`) for `https://shoppinher.app` plus `rider.`/`tracker.`/`ssh.`. No Supabase, Vercel, Docker, or hosted DB CLI. Canonical ops CLI is root-owned `/usr/local/bin/shoppinher-ops` from `scripts/ops.sh`: **manual SSH deploy** (`sudo shoppinher-ops deploy`), `rollback`, `backup`, `restore`, `restore-test`, `status`, `doctor`, `update`, `logs`, idempotent `bootstrap`. Release layout `/opt/shoppinher/releases/<id>` + `current`/`previous` symlinks; secrets `/etc/shoppinher/app.env` (600), non-secret ops `/etc/shoppinher/ops.env`; data `/var/lib/shoppinher/files`, backups `/var/backups/shoppinher` (12-hour timer, 7 days / 14 files). No auto-deploy timer. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) and [docs/OPERATIONS.md](docs/OPERATIONS.md).

## Conventions

- **Source of truth:** `docs/DESIGN.md`. Reference requirement IDs (e.g. `FR-ORD-03`) and table names exactly as written there. If a change alters the design, update `docs/DESIGN.md` (Decision Log + Change Log) in the same change.
- **Root-cause fixes only (standing owner instruction, 2026-12-21):** never band-aid or layer hot patches over a broken foundation. Fix the source of the problem cleanly (domain rule/SQL/data model/architecture), keep code efficient, maintainable and consistent, and avoid duplicate/contradictory UI paths. Update `docs/DESIGN.md`, `docs/UI.md`, `docs/STACK.md` and `docs/AI_HANDOFF.md` whenever behavior/design/dependencies change, and verify with tests + manual checks.
- **Auth-gated routes** (`/admin`, `/staff`, `/select-branch`, `/print`): layouts call `requireWorkingBranch()` / `requireStaff()` from `src/lib/auth/session.ts` and export `export const instant = false`. Any other component that reads cookies/session must sit inside `<Suspense>` or in a segment with `instant = false`.
- **Database access:** use `src/lib/db/server.ts` (`pg` pool, `query`, `withTransaction`) only from server components, server actions, route handlers and server-only modules. Never expose `DATABASE_URL` or import DB code into client components. Authorization is enforced in server data/actions and SQL functions (no RLS).
- **Business logic** that must be correct (pricing, totals, costing, codes, status gates, payment rules) lives in pure functions in `src/lib/domain/*` with Vitest tests, or in SQL functions when atomicity matters. UI never re-implements it.
- **Never trust client totals:** recompute on the server/DB.
- **Database changes only via migrations** in `db/migrations/` (`YYYYMMDDHHMMSS_name.sql`). New business tables get an audit trigger `audit_trigger('<pk>')`, `updated_at` trigger where applicable, and FKs. Transactional rows are never deleted (void/reverse instead).
- **Local PostgreSQL only.** Keep PostgreSQL bound to `localhost` on the VM and the app behind Nginx + Cloudflare Tunnel.
- **Files:** uploads live under `FILES_DIR` (default `/var/lib/shoppinher/files`), never in public directories; serve them only through authenticated server/route handlers.
- **Corporate assets:** logo lives at `public/brand/shoppinher-logo.jpg` (source in ignored `References/`). Business/sales reference files in `References/` stay out of git.
- **Scheduled jobs:** systemd timers in `deploy/systemd/` calling `shoppinher-ops` (12-hour backups, daily backup restore-test, optional weekly OS update) or secured `/api/cron/*` endpoints (secret header) / `psql`. No `pg_cron`/`pg_net`, no auto-deploy timer.
- **Codes** (`SH-…`, `PU-…`, SKUs) are issued only by the SQL `next_code()` / `next_counter()` functions; `src/lib/domain/codes.ts` formats and parses them.
- **Dates:** business dates use `Asia/Manila`. Money is `numeric(12,2)` PHP.
- **Staff mobile screens:** big tap targets (≥ 48 px), one primary action per screen, cards not tables, plain short labels.
- **No new libraries** without checking `docs/STACK.md`; don't add a second library for the same job (no Radix, no ORM, no Auth.js, no CSS-in-JS).
- **Text encoding:** files are UTF-8, LF, 2-space indent (`.editorconfig`). PowerShell 5 `Set-Content` defaults to ANSI — avoid it for source files.

## Commands

- `npm run dev` · `npm run lint` · `npm run typecheck` · `npm test` · `npm run build` · `npm run start`
- `npm run db:migrate` (apply pending `db/migrations/` SQL files against `DATABASE_URL`)
- `npm run rehearsal:valentine -- --confirm [--rollback]` (VALENTINE'S REHEARSAL: 200-order scratch-DB workflow check; **never against live data** — see DEPLOYMENT.md rehearsal section)
- `npm run test:ops` (shell harness for `scripts/ops.sh`: config parsing, locking, backup atomicity/retention, release switch/rollback, deploy dry-run; also runs in CI)
- `sudo bash scripts/bootstrap.sh` (fresh Debian 13 entrypoint: installs git/curl/ca-certificates, clones/updates `/opt/shoppinher/repo`, runs `ops.sh bootstrap`; `--no-deploy`, `--no-backup`, `--lan`, `--dry-run`)
- `sudo shoppinher-ops deploy [--no-pull] [--no-migrate] [--dry-run]` (manual SSH deploy: lock → pre-deploy DB backup → build separate release → migrate → atomic `current` switch → health incl. DB → automatic rollback on failure; wrappers `scripts/deploy.sh`/`scripts/provision.sh`/`scripts/backup.sh` remain thin)
- `sudo shoppinher-ops rollback [--to <release>] [--restore-db --confirm]` · `backup` · `backups list` · `restore <file> --confirm` · `restore-test` · `status` · `doctor` · `update` · `logs`
- `sudo bash scripts/cloudflare-tunnel.sh --tunnel-id <UUID> --credentials <path>` (thin wrapper: configure/refresh Cloudflare Tunnel including `ssh.shoppinher.app` → `ssh://127.0.0.1:22`; idempotent)

## Root files — what's tracked vs generated

Tracked and needed: source (`src/`), migrations (`db/`), deploy configs (`deploy/`), scripts (`scripts/`), docs, `public/brand/`, config (`package.json`, `package-lock.json`, `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `vitest.config.mts`, `components.json`, `.editorconfig`, `.gitignore`, `.gitattributes`, `.env.example`, `.github/`, `AGENTS.md`, `README.md`, `notes.txt`).

Generated / local only (gitignored — safe to delete, recreated automatically): `.next/`, `node_modules/`, `next-env.d.ts`, `tsconfig.tsbuildinfo`, `.env.local` (local secrets — **do not delete or commit**), `References/` (owner's business files; logo copy committed in `public/brand/`).
