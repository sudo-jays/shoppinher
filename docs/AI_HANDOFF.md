# Shoppinher AI Handoff

**Last updated:** 2026-12-20 (Asia/Manila)  
**Current phase:** Repository reset complete — clean build starting from Phase 0 (docs, minimal Next.js scaffold, local PostgreSQL migration runner, VM deployment tooling ready).  
**Baseline:** `main` is a fresh history created 2026-12-20. The previous Vercel/Supabase implementation (and a local-PostgreSQL rewrite) is archived on branch `archive/vercel-supabase-2026-12-20` and tag `archive-vercel-supabase-2026-12-20`. Recheck Git at the start of each session.

This is the living record of **what exists, what was verified, and what to do next**. [DESIGN.md](DESIGN.md) defines requirements and business rules. [DEPLOYMENT.md](DEPLOYMENT.md) is the VM + Cloudflare Tunnel + Nginx runbook. [AGENTS.md](../AGENTS.md) defines coding rules. [README.md](../README.md) contains setup and commands. Update this file rather than starting a new handoff.

## 1. Start every session here

1. Read this file and [AGENTS.md](../AGENTS.md), then read only the relevant requirements in [DESIGN.md](DESIGN.md).
2. Check the current branch, working tree, and latest commit before editing. Treat live state below as a dated snapshot, not proof of current configuration.
3. Pick one small feature or fix following [DESIGN.md §16.2 build order](DESIGN.md#162-build-order-each-step--one-vibe-coding-session). State the expected outcome and how to verify it. Ask the owner only for missing business decisions or approval for live/VM changes.
4. Implement, verify, and update this handoff before ending the session, even if blocked. Do not start a later phase just because the current one is blocked.

## 2. Current state

| Area | Status | Evidence or limitation |
|---|---|---|
| Repository | **Reset to fresh `main`** | Old Vercel/Supabase build archived on branch/tag `archive-vercel-supabase-2026-12-20`. Nothing from the old implementation is on `main`. |
| Design docs | **Updated to v0.8** | Local Linux VM hosting: PostgreSQL + Nginx + Next.js under systemd, published at `shoppinher.app` via Cloudflare Tunnel; systemd timers instead of `pg_cron`/`pg_net`; local files instead of buckets; deploy/backup scripts documented. |
| App scaffold | **Minimal and runnable** | Next.js 16 + Tailwind/shadcn + `coming_soon` landing at `/`, health endpoint `/api/health`, `src/lib/env.ts`, `src/lib/db/server.ts` (server-only `pg` pool). No auth, staff, domain logic or SQL migrations yet. |
| Database | **Empty, migration runner ready** | `db/migrations/` is empty (`.gitkeep`); `npm run db:migrate` creates `schema_migrations` and applies `.sql` files in order. No schema exists yet. |
| Deployment tooling | **Created, not exercised on a VM** | `scripts/deploy.sh`, `scripts/backup.sh`, `deploy/nginx/shoppinher.app.conf`, `deploy/cloudflared/config.yml`, `deploy/systemd/*`, [DEPLOYMENT.md](DEPLOYMENT.md). |
| Code checks | **Passed locally after reset** | `npm run lint`, `npm run typecheck`, `npm test` (no tests yet; `passWithNoTests`), `npm run build` — see session log. |
| VM / shoppinher.app | **Not set up yet** | Owner still needs to buy/point `shoppinher.app` at Cloudflare and provision the Linux VM; follow [DEPLOYMENT.md](DEPLOYMENT.md). |

### Environment and release guardrails

- **Local Linux VM only.** PostgreSQL + Nginx + Next.js (`next start`) under systemd; public entry is Cloudflare Tunnel (`cloudflared`) for `shoppinher.app`. No Supabase, Vercel, Docker stack or hosted database CLI.
- Git workflow: develop on feature branches (or small direct changes) and merge to `main`. The VM deploys by running `bash scripts/deploy.sh` on the VM; there is no CI/CD auto-deploy.
- No live database or VM write actions without owner approval. Local lint, typecheck, tests and build are verification, not deployment.
- Use [.env.example](../.env.example) for variable names only. Never read or print secrets, or put credentials or customer data in chat, docs, logs, or commits.
- Migrations are forward-only; take a backup before schema changes on the VM (`bash scripts/backup.sh`).

## 3. Resume from here

| Priority | Task | Acceptance / dependency |
|---|---|---|
| P0 | Local verification (owner/dev machine) | `npm install` works; `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` pass. Optional: create a local `shoppinher_dev` database and confirm `npm run db:migrate` reports up to date. |
| P1 | Phase 0 schema (`DESIGN.md` §11.2 platform tables, §9.1, §11.4, §13.2) | First migration in `db/migrations/`: `branches`, `staff_profiles` (with `password_hash`), `staff_roles`, `staff_branches`, `staff_sessions`, `staff_invites`, `settings`, `counters`, `audit_log`; functions `next_code`/`next_counter`, `audit_trigger`, `updated_at` trigger, last-active-owner guards; seed `MAIN` + settings. |
| P2 | App-owned staff auth + roles + branch picker + route guard + base layouts (`DESIGN.md` §4, §5, §13.1, §16.2 steps 2–3) | `/login`, `/select-branch`, `/admin`, `/staff`, `src/proxy.ts` guard, scrypt password hashing, opaque `shx_session` cookie stored hashed in `staff_sessions`, invite tokens; `scripts/create-owner.mjs`; Vitest tests for auth/password/token/domain rules. |
| P3 | VM deployment smoke test | Owner provisions the VM per [DEPLOYMENT.md](DEPLOYMENT.md); verify `https://shoppinher.app/api/health` through Cloudflare Tunnel → Nginx → Next.js, systemd restart, and a backup + restore test. |
| Later | Catalog, materials, orders, POS, payments, printing, delivery, cash, checklists, storefront | Follow [the roadmap](DESIGN.md#15-delivery-roadmap) and build order in `DESIGN.md` §16.2. Track only the active slice in detail here. |

**Starting points for P1–P2:** `docs/DESIGN.md` §11 (data model), §12 (architecture), §13 (security), §16.2 (build order); `src/lib/db/server.ts` (query/transaction helpers); `scripts/db-migrate.mjs`. Do not copy from the archived branch wholesale — rebuild against the current DESIGN.

## 4. End every session by updating this file

- Refresh the date, phase, baseline, and current-state table. Distinguish **implemented**, **verified**, **deployed**, and **owner-reported**; they are not interchangeable.
- Update the queue: remove completed work, put the next actionable task first, and record blockers with the responsible person and next action.
- Record checks actually run and their outcomes. Say what was **not run**, especially authenticated, live or VM checks. For code, use the relevant `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` checks.
- Add one short entry below. Record the branch/commit if available, whether anything was pushed/deployed, and any owner actions still needed. Keep recent entries useful; Git is the long-term history.
- If a business rule changes, update the decision and change logs in [DESIGN.md](DESIGN.md). Do not duplicate the design here.

### Session log

| Date | Outcome | Verification / next action |
|---|---|---|
| 2026-12-20 | Archived the Vercel/Supabase build (plus its local-PostgreSQL rewrite) on branch/tag `archive-vercel-supabase-2026-12-20`; reset `main` to a fresh history with docs, minimal Next.js scaffold, empty migrations + runner, and deployment tooling (Nginx, Cloudflare Tunnel, systemd, deploy/backup scripts, DEPLOYMENT.md). Updated DESIGN.md to v0.8 (Cloudflare Tunnel, Nginx, `shoppinher.app`, systemd timers, local files, D-33–D-35). | `npm install`, `npm run lint`, `npm run typecheck`, `npm test` (no test files; `passWithNoTests`), and `npm run build` passed locally after the reset. No VM, Cloudflare, or database actions were taken; `db/migrations/` is still empty. Next: owner provisions the VM per DEPLOYMENT.md; agent starts Phase 0 schema (P1). |

### Prompt to paste into a new AI session

> Read `docs/AI_HANDOFF.md` and `AGENTS.md` first. Check Git and read the matching requirement in `docs/DESIGN.md`. Continue the first actionable item in the handoff, one small slice at a time. Verify it and update `docs/AI_HANDOFF.md` before finishing. Do not modify the production VM or database without my approval.
