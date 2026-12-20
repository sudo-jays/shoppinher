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

**Source of truth:** `docs/DESIGN.md`. Reference requirement IDs (e.g. `FR-ORD-03`) and table names exactly as written there. If a change alters the design, update `docs/DESIGN.md` (Decision Log + Change Log) in the same change.

**Fresh start:** `main` was reset on 2026-12-20. The previous Vercel/Supabase implementation and its local-PostgreSQL rewrite are archived on branch/tag `archive-vercel-supabase-2026-12-20`. Build from `docs/DESIGN.md` (order in §16.2); consult the archive only for reference. Do not restore Supabase, Vercel, Docker or hosted-platform assumptions.

**Session continuity:** Read [the AI handoff](docs/AI_HANDOFF.md) before working on the repo. At the end of each project session, update its status, remaining work, blockers, and verification evidence, even if no code shipped. Keep credentials and customer data out of it.

## Stack
- Next.js 16 App Router + TypeScript, **Cache Components enabled** (`next.config.ts`). Route guard lives in `src/proxy.ts` (not `middleware.ts`).
- PostgreSQL is a local service (Linux VM in production; direct server-side `pg` connection). Auth is app-owned staff email/password; customers never log in.
- Hosting: single Linux VM — PostgreSQL (`localhost:5432`), Next.js (`127.0.0.1:3000`), Nginx reverse proxy (`127.0.0.1:80`), Cloudflare Tunnel (`cloudflared`) for `https://shoppinher.app`. No Supabase, Vercel, Docker stack, or hosted database CLI.
- Tailwind v4 + shadcn/ui (`base-nova` style, Base UI primitives). Add components with `npx shadcn@latest add <name>`.
- Zod v4 for validation. Vitest for unit tests (`npm test`).
- Deployment/backup: `bash scripts/deploy.sh`, `bash scripts/backup.sh` + systemd timers; configs in `deploy/`; runbook in `docs/DEPLOYMENT.md`.

## Conventions
- **Auth-gated routes** (`/admin`, `/staff`, `/select-branch`, `/print`): layouts call `requireWorkingBranch()` / `requireStaff()` from `src/lib/auth/session.ts` and export `export const instant = false`. Any other component that reads cookies/session must sit inside `<Suspense>` or in a segment with `instant = false`.
- **Database access**: use `src/lib/db/server.ts` (`pg` pool, `query`, `withTransaction`) only from server components, server actions, route handlers and server-only modules. Never expose `DATABASE_URL` or import DB code into client components. Authorization is enforced in server data/actions and SQL functions (no RLS).
- **Business logic** that must be correct (pricing, totals, costing, codes, status gates, payment rules) lives in pure functions in `src/lib/domain/*` with Vitest tests, or in SQL functions when atomicity matters. UI never re-implements it.
- **Never trust client totals**: recompute on the server/DB.
- **Database changes only via migrations** in `db/migrations/` (`YYYYMMDDHHMMSS_name.sql`), applied with `npm run db:migrate` against `DATABASE_URL`. New tables get an audit trigger `audit_trigger('<pk>')` for business tables, `updated_at` trigger where applicable, and FKs. Transactional rows are never deleted (void/reverse instead).
- **Local PostgreSQL only.** Keep PostgreSQL bound to `localhost` on the VM and the app behind Nginx + Cloudflare Tunnel.
- **Files**: uploads live under `FILES_DIR` (default `/var/lib/shoppinher/files`), never in public directories; serve them only through authenticated server/route handlers.
- **Scheduled jobs**: systemd timers in `deploy/systemd/` calling secured `/api/cron/*` endpoints (secret header) or `psql`. No `pg_cron`/`pg_net`.
- **Codes** (`SH-…`, `PU-…`, SKUs) are issued only by the SQL `next_code()` / `next_counter()` functions; `src/lib/domain/codes.ts` formats and parses them.
- **Dates**: business dates use `Asia/Manila`. Money is `numeric(12,2)` PHP.
- **Staff mobile screens**: big tap targets (≥ 48 px), one primary action per screen, cards not tables, plain short labels.
- **Text encoding**: save files as UTF-8 (PowerShell 5 `Set-Content` defaults to ANSI — avoid it for source files).

## Commands
- `npm run dev` · `npm run lint` · `npm run typecheck` · `npm test` · `npm run build` · `npm run start`
- `npm run db:migrate` (apply pending `db/migrations/` SQL files)
- `bash scripts/deploy.sh` (VM: pull → `npm ci` → migrate → build → restart → health check; `--no-pull`, `--no-migrate`)
- `bash scripts/backup.sh` (VM: `pg_dump` + retention + optional GPG/rclone)
