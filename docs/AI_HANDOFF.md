# Shoppinher AI Handoff

**Last updated:** 2026-12-20 (Asia/Manila)  
**Current phase:** Planning complete — vibe-coding environment documented; ready to start **MVP-0: Brand tokens + storefront landing page**.  
**Baseline:** `main` at the fresh start commit (see Git; the planning docs were added on top). The previous Vercel/Supabase implementation is archived on branch `archive/vercel-supabase-2026-12-20` / tag `archive-vercel-supabase-2026-12-20`. Recheck Git at the start of each session.

This is the living record of **what exists, what was verified, and what to do next**. [DESIGN.md](DESIGN.md) defines requirements and business rules. [MVP.md](MVP.md) scopes the minimum MVP. [STACK.md](STACK.md) lists frameworks (no Auth.js). [UI.md](UI.md) defines the brand/palette. [DEPLOYMENT.md](DEPLOYMENT.md) is the VM runbook. [AGENTS.md](../AGENTS.md) defines the session workflow. Update this file at the end of every session — never start a new handoff file.

## 1. Start every session here

1. Read this file and [AGENTS.md](../AGENTS.md). Open [docs/STACK.md](STACK.md) if you need library facts and [docs/UI.md](UI.md) for any UI work; then read only the relevant requirements in [DESIGN.md](DESIGN.md)/[MVP.md](MVP.md).
2. Check the current branch, working tree, and latest commit before editing. Treat the status table below as a dated snapshot, not proof of current configuration.
3. Take the **first actionable item in "Resume from here"** (one small slice). State the expected outcome and how you will verify it. Ask the owner only for missing business decisions or approval for live/VM changes.
4. Follow the Definition of Done in [AGENTS.md](../AGENTS.md), then update this file before finishing, even if blocked.

### If this handoff looks stale

- Check `git log --oneline -10` and `git status`: newer commits may have completed the queued task without updating this file.
- Run the verification commands (`npm run lint`, `npm run typecheck`, `npm test`, `npm run build`) — don't trust the status table's "passed" claim without checking, and note what you actually ran.
- Compare the queue below against [MVP.md](MVP.md) and [DESIGN.md §16.2](DESIGN.md#162-build-order-each-step--one-vibe-coding-session). If a task is already implemented, verify it, update the tables, and move to the next one.
- If two docs disagree, `DESIGN.md` wins for business rules, `STACK.md` for library choices, `UI.md` for visuals; fix the stale doc in the same session. If still ambiguous, ask the owner in one plain question and record the answer in DESIGN's Decision Log.

## 2. Current state

| Area | Status | Evidence or limitation |
|---|---|---|
| Repository | **Reset to fresh `main`** | Old Vercel/Supabase build archived on branch/tag `archive-vercel-supabase-2026-12-20`. Nothing from the old implementation is on `main`. |
| Planning docs | **Complete (DESIGN v0.9)** | [STACK.md](STACK.md) (frameworks, no Auth.js), [UI.md](UI.md) (logo palette `#D81B7F` / `#E8127E` / `#B8349A`, minimalist ecommerce), [MVP.md](MVP.md) (MVP-0…3), docs map + session workflow + Definition of Done in [AGENTS.md](../AGENTS.md), `.editorconfig`. |
| App scaffold | **Minimal, not yet branded** | Next.js 16 + Tailwind/shadcn; `/` still uses the placeholder rose palette (no brand tokens yet); `/api/health`; `src/lib/env.ts`; `src/lib/db/server.ts`. Logo committed at `public/brand/shoppinher-logo.jpg`. |
| Database | **Empty, migration runner ready** | `db/migrations/` empty (`.gitkeep`); `npm run db:migrate` creates `schema_migrations` and applies `.sql` files. No schema yet. |
| Deployment tooling | **Created, not exercised on a VM** | `scripts/deploy.sh`, `scripts/backup.sh`, `deploy/nginx/shoppinher.app.conf`, `deploy/cloudflared/config.yml`, `deploy/systemd/*`, [DEPLOYMENT.md](DEPLOYMENT.md). |
| Code checks | **Passed locally before docs edit** | `npm run lint`, `npm run typecheck`, `npm test` (no tests yet; `passWithNoTests`), `npm run build` passed after the reset; re-run after doc-only changes if code changed. |
| VM / shoppinher.app | **Not set up yet** | Owner still needs to buy/point `shoppinher.app` at Cloudflare and provision the Linux VM per [DEPLOYMENT.md](DEPLOYMENT.md). |

### Environment and release guardrails

- **Local Linux VM only.** PostgreSQL + Nginx + Next.js (`next start`) under systemd; public entry is Cloudflare Tunnel (`cloudflared`) for `shoppinher.app`. No Supabase, Vercel, Docker stack or hosted database CLI.
- Git workflow: develop on feature branches (or small direct changes) and merge to `main`. The VM deploys by running `bash scripts/deploy.sh` on the VM; there is no CI/CD auto-deploy.
- No live database or VM write actions without owner approval. Local lint, typecheck, tests and build are verification, not deployment.
- Use [.env.example](../.env.example) for variable names only. Never read or print secrets, or put credentials or customer data in chat, docs, logs, or commits.
- Migrations are forward-only; take a backup before schema changes on the VM (`bash scripts/backup.sh`).

## 3. Resume from here

| Priority | Task | Acceptance / dependency |
|---|---|---|
| **P0 (next session)** | **MVP-0: Brand tokens + `coming_soon` landing page** (FR-WEB-01) | Apply [UI.md](UI.md) palette/tokens in `src/app/globals.css` (no ad-hoc hex in components); rebuild `/` as a modern minimalist landing using `public/brand/shoppinher-logo.jpg`; mobile-first; readable at 375 px and desktop; check loading/empty/error not applicable, keyboard/focus fine. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` pass. No DB/auth changes. |
| P1 | MVP-1: Phase 0 foundation migration + app-owned staff auth | See [MVP.md](MVP.md) MVP-1 and DESIGN §16.2 steps 3–5: platform tables (`branches`, `staff_profiles` with `password_hash`, `staff_roles`, `staff_branches`, `staff_sessions`, `staff_invites`, `settings`, `counters`, `audit_log`), functions (`next_code`/`next_counter`, `audit_trigger`, `updated_at`, last-active-owner guards), seed `MAIN` + settings; then `src/lib/auth/*` (scrypt, opaque `shx_session` cookie stored hashed, invites), `scripts/create-owner.mjs`, login/branch picker/route guard, admin + staff layouts. **No Auth.js.** |
| P2 | VM deployment smoke test (owner-assisted) | Owner provisions the VM per [DEPLOYMENT.md](DEPLOYMENT.md); verify `https://shoppinher.app/api/health` through Cloudflare Tunnel → Nginx → Next.js, systemd restart, backup + restore test. |
| Later | MVP-2 (Phase 1A core operations) → MVP-3 (Phase 1B peak readiness) → post-MVP Phase 2 storefront ordering | Follow [DESIGN.md §15 roadmap](DESIGN.md#15-delivery-roadmap), [MVP.md](MVP.md), and the build order in DESIGN §16.2. Track only the active slice in detail here. |

**Starting points for P1:** `docs/DESIGN.md` §11 (data model), §13 (security), §16.2; `src/lib/db/server.ts`; `scripts/db-migrate.mjs`; [STACK.md](STACK.md) auth decision. Do not copy from the archived branch wholesale — rebuild against the current DESIGN.

## 4. End every session by updating this file

- Refresh "Last updated", phase, baseline, and the current-state table. Distinguish **implemented**, **verified**, **deployed**, and **owner-reported**; they are not interchangeable.
- Update the queue: remove completed work, put the next actionable task first, and record blockers with the responsible person and next action.
- Record checks actually run and their outcomes. Say what was **not run**, especially authenticated, live or VM checks. For code, use the relevant `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` checks.
- Add one short entry below. Record the branch/commit if available, whether anything was pushed/deployed, and any owner actions still needed. Keep recent entries useful; Git is the long-term history.
- If a business rule changes, update the decision and change logs in [DESIGN.md](DESIGN.md). If a library choice changes, update [STACK.md](STACK.md). If visuals change, update [UI.md](UI.md). If MVP scope changes, update [MVP.md](MVP.md). Do not duplicate the design here.

### Session log

| Date | Outcome | Verification / next action |
|---|---|---|
| 2026-12-20 | Archived the Vercel/Supabase build (plus its local-PostgreSQL rewrite) on branch/tag `archive/vercel-supabase-2026-12-20`; reset `main` to a fresh history with docs, minimal Next.js scaffold, empty migrations + runner, and deployment tooling (Nginx, Cloudflare Tunnel, systemd, deploy/backup scripts, DEPLOYMENT.md). Updated DESIGN.md to v0.8 (Cloudflare Tunnel, Nginx, `shoppinher.app`, systemd timers, local files, D-33–D-35). | `npm install`, `npm run lint`, `npm run typecheck`, `npm test` (no test files; `passWithNoTests`), and `npm run build` passed locally after the reset. No VM, Cloudflare, or database actions were taken; `db/migrations/` is still empty. |
| 2026-12-20 | Vibe-coding environment planned & documented: added STACK.md (frameworks; app-owned auth, no Auth.js), UI.md (brand palette extracted from logo: `#E8127E`/`#D81B7F`/`#B8349A`/`#9B2C8F`; minimalist ecommerce direction), MVP.md (MVP-0 landing → MVP-3 peak readiness), DESIGN v0.9 (D-36 auth, D-37 UI, build order renumbered with landing at step 2), AGENTS.md docs map + session workflow + Definition of Done, `.editorconfig`, committed logo to `public/brand/shoppinher-logo.jpg`. | Docs/assets only — no app code changed. `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` all passed after the doc changes. Next session: **MVP-0 landing page** (P0); then update this handoff. |

### Prompt to paste into a new AI session

> Read `docs/AI_HANDOFF.md` and `AGENTS.md` first. Check Git and read the matching requirement in `docs/DESIGN.md` (and `docs/MVP.md` / `docs/UI.md` / `docs/STACK.md` as needed). Continue the first actionable item in the handoff, one small slice at a time. Verify it with the Definition of Done and update `docs/AI_HANDOFF.md` before finishing. Do not modify the production VM or database without my approval.
