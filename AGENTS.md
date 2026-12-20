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

**Session continuity:** Read [the AI handoff](docs/AI_HANDOFF.md) before working on the repo. At the end of each project session, update its status, remaining work, blockers, and verification evidence, even if no code shipped. Keep credentials and customer data out of it.

## Stack
- Next.js 16 App Router + TypeScript, **Cache Components enabled** (`next.config.ts`). Route guard lives in `src/proxy.ts` (not `middleware.ts`).
- Supabase (Postgres + Auth + Storage). Auth is for **staff only**; customers never log in.
- Tailwind v4 + shadcn/ui (`base-nova` style, Base UI primitives). Add components with `npx shadcn@latest add <name>`.
- Zod v4 for validation. Vitest for unit tests (`npm test`).

## Conventions
- **Auth-gated routes** (`/admin`, `/staff`, `/select-branch`, `/print`): layouts call `requireWorkingBranch()` / `requireStaff()` from `src/lib/auth/session.ts` and export `export const instant = false`. Any other component that reads cookies/session must sit inside `<Suspense>` or in a segment with `instant = false`.
- **Supabase clients**: `src/lib/db/server.ts` (user session, RLS applies) for staff features; `src/lib/db/admin.ts` (secret key, bypasses RLS) only for trusted server code such as customer-facing handlers and cron after validating input. Never import either into client components; use `src/lib/db/client.ts` in the browser.
- **Business logic** that must be correct (pricing, totals, costing, codes, status gates, payment rules) lives in pure functions in `src/lib/domain/*` with Vitest tests, or in SQL functions when atomicity matters. UI never re-implements it.
- **Never trust client totals**: recompute on the server/DB.
- **Database changes only via migrations** in `supabase/migrations/` (`YYYYMMDDHHMMSS_name.sql`). Every new table: RLS enabled, policies using `is_staff()`, `has_role()`, `is_owner()`, `in_branch()`; **explicit `grant ... to authenticated`** for the operations its policies allow (this project does not auto-grant; `service_role` is covered by default privileges, `anon` gets nothing unless a public view needs it); audit trigger `audit_trigger('<pk>')` for business tables; `updated_at` trigger where applicable. Transactional rows are never deleted (void/reverse instead).
- **No local Supabase/Docker.** Supabase CLI v3 targets a local stack by default — always pass `--remote` (use the npm `db:*` scripts).
- **Codes** (`SH-…`, `PU-…`, SKUs) are issued only by the SQL `next_code()` / `next_counter()` functions; `src/lib/domain/codes.ts` formats and parses them.
- **Dates**: business dates use `Asia/Manila`. Money is `numeric(12,2)` PHP.
- **Staff mobile screens**: big tap targets (≥ 48 px), one primary action per screen, cards not tables, plain short labels.
- **Text encoding**: save files as UTF-8 (PowerShell 5 `Set-Content` defaults to ANSI — avoid it for source files).

## Commands
- `npm run dev` · `npm run lint` · `npm run typecheck` · `npm test` · `npm run build`
- `npm run db:push:dry` / `npm run db:push` (preview/apply migrations on the hosted project) · `npm run db:types` (regenerate `src/lib/db/database.types.ts`)
