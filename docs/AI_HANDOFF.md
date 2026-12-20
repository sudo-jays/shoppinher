# Shoppinher AI Handoff

**Last updated:** 2026-12-20 (Asia/Manila)  
**Current phase:** **MVP-0 complete** (brand tokens + `coming_soon` landing at `/`). Next: **MVP-1a — Phase 0 foundation migration**.  
**Baseline:** `main` synced with `origin/main` (owner pushed 2026-12-20; see `git log -1`). The previous Vercel/Supabase implementation is archived on branch `archive/vercel-supabase-2026-12-20` / tag `archive-vercel-supabase-2026-12-20`. Recheck Git at the start of each session.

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
| Repository | **Fresh `main` with MVP-0 + provisioning, synced to `origin/main`** | Old Vercel/Supabase build archived on branch/tag `archive-vercel-supabase-2026-12-20`. Nothing from the old implementation is on `main`. `origin/main` and local `main` are synced (see Git). |
| Planning docs | **Complete (DESIGN v0.10)** | [STACK.md](STACK.md) (frameworks, no Auth.js; Docker evaluation linked), [UI.md](UI.md) (logo palette + token implementation notes), [MVP.md](MVP.md) (MVP-0 ✅, MVP-1 next), docs map + session workflow + Definition of Done in [AGENTS.md](../AGENTS.md), `.editorconfig`. |
| App scaffold | **MVP-0 complete** | Brand tokens in `src/app/globals.css` (`--brand-*`, `--surface*`, shadcn semantic tokens, `bg-brand-gradient` utility); minimalist `coming_soon` landing at `/` using `public/brand/shoppinher-logo.jpg`; static copy + Facebook URL in `src/lib/site.ts`; shadcn `Button` in `src/components/ui/button.tsx` (accessible hover/focus); `/api/health`; `src/lib/env.ts`; `src/lib/db/server.ts`. |
| Database | **Empty, migration runner ready; VM database provisioned** | `db/migrations/` empty (`.gitkeep`); `npm run db:migrate` creates `schema_migrations` and applies `.sql` files. On the VM the `shoppinher` role/database exist with only `schema_migrations` (no app tables yet). |
| Deployment tooling | **`scripts/provision.sh` tested end-to-end on the Debian 13.8 VM** | `scripts/provision.sh` (idempotent fresh-VM setup + first deploy + backup test), `scripts/deploy.sh`, `scripts/backup.sh`, `deploy/nginx/shoppinher.app.conf`, `deploy/cloudflared/config.yml`, `deploy/systemd/*`, [DEPLOYMENT.md](DEPLOYMENT.md). Fixed `package-lock.json` (missing Linux optional packages broke `npm ci` on Linux) and `@next/env` default imports in `scripts/db-migrate.mjs`/`scripts/backup.sh` for Node 24. Docker evaluated (2026-12-20) and not adopted for MVP — rationale in DEPLOYMENT.md §14. |
| Code checks | **Passed locally (Node 22.24) and on the VM (Node 24.24)** | Local: `npm ci --dry-run`, `npm run lint`, `npm run typecheck`, `npm test` (no tests yet; `passWithNoTests`), `npm run build` passed. Landing verified at true 375 px (Edge CDP: `scrollWidth=375`, no overflow) and 1440 px. VM: provisioner ran `npm ci`, `db:migrate`, `next build`, systemd restart, app + Nginx health checks, backup + restore test. |
| VM / shoppinher.app | **Provisioned and running locally on Debian 13.8; public tunnel pending** | `ssh shoppinher-vm` (alias for `jbunda@192.168.254.198`, key auth + passwordless sudo) works. Node 24.24.0, PostgreSQL, Nginx and `cloudflared` installed; `shoppinher` user + `/opt/shoppinher` + dirs; `.env.local` 600 with generated DB password; `postgresql`, `nginx`, `shoppinher` and `shoppinher-backup.timer` active/enabled; listeners loopback-only (`127.0.0.1:80/3000/5432`); app + Nginx health checks and landing pass; backup dump restored into a scratch DB successfully. Cloudflare Tunnel/domain still pending (owner browser login; `shoppinher.app` does not resolve yet and `/etc/cloudflared` is not created). VM clone is at `b96b825`; later docs-only commits may lag until the next deploy. |

### Environment and release guardrails

- **Local Linux VM only.** PostgreSQL + Nginx + Next.js (`next start`) under systemd; public entry is Cloudflare Tunnel (`cloudflared`) for `shoppinher.app`. No Supabase, Vercel, Docker stack or hosted database CLI.
- Git workflow: develop on feature branches (or small direct changes) and merge to `main`. The VM deploys by running `bash scripts/deploy.sh` on the VM; there is no CI/CD auto-deploy.
- No live database or VM write actions without owner approval. Local lint, typecheck, tests and build are verification, not deployment.
- Use [.env.example](../.env.example) for variable names only. Never read or print secrets, or put credentials or customer data in chat, docs, logs, or commits.
- Migrations are forward-only; take a backup before schema changes on the VM (`bash scripts/backup.sh`).
- Local Windows dev note: the system `node` on this box was v18; Next.js 16 needs Node 22.12+. Use the bundled Node 22 (`/c/Users/JAYS/AppData/Local/pi-node/current`) or upgrade Node before running checks.
- Pending owner confirmations: official Facebook page URL (DESIGN I-15; placeholder in `src/lib/site.ts`) and whether Docker remains out of scope for the MVP (DEPLOYMENT.md §14 recommends keeping native systemd).

## 3. Resume from here

| Priority | Task | Acceptance / dependency |
|---|---|---|
| **P0 (next session)** | **MVP-1a: Phase 0 foundation migration** | One migration in `db/migrations/` creating `branches`, `staff_profiles` (with `password_hash`), `staff_roles`, `staff_branches`, `staff_sessions`, `staff_invites`, `settings`, `counters`, `audit_log`; functions `next_code`/`next_counter` (`Asia/Manila` dates), `audit_trigger`, `updated_at`, last-active-owner guards; seed `MAIN` + default settings; apply with `npm run db:migrate` against local PostgreSQL (the VM applies migrations on `scripts/deploy.sh`, but get owner approval before VM writes). Add pure `src/lib/domain/*` helpers + Vitest tests where logic must be correct (e.g. code format/parse). Verify `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`. Do not start auth in the same slice. |
| P1 | **MVP-1b: app-owned staff auth + base layouts** | `src/lib/auth/*` (`scrypt` hash/verify, opaque `shx_session` cookie stored SHA-256-hashed, single-use `staff_invites`), login/logout, working-branch picker, `src/proxy.ts` route guard for `/admin`, `/staff`, `/select-branch`, `/print`, admin desktop + staff mobile base layouts, `scripts/create-owner.mjs`; Vitest tests for auth/authorization rules. **No Auth.js.** |
| P2 | **Cloudflare Tunnel + public smoke test (owner-assisted)** | Owner: point `shoppinher.app` at Cloudflare, run `cloudflared tunnel login` / `create` / `route dns` (DEPLOYMENT.md §6). Then install the tunnel config/credentials on the VM, enable `cloudflared`, verify `https://shoppinher.app/api/health` through Cloudflare → Nginx → Next.js, and complete SSH/firewall hardening per DEPLOYMENT.md §13. |
| Later | MVP-2 (Phase 1A core operations) → MVP-3 (Phase 1B peak readiness) → post-MVP Phase 2 storefront ordering | Follow [DESIGN.md §15 roadmap](DESIGN.md#15-delivery-roadmap), [MVP.md](MVP.md), and the build order in DESIGN §16.2. Track only the active slice in detail here. |

**Starting points for P0:** `docs/DESIGN.md` §11 (data model), §13 (security), §16.2 step 3; `src/lib/db/server.ts`; `scripts/db-migrate.mjs`; [STACK.md](STACK.md) auth decision; Appendix A seed data. Do not copy from the archived branch wholesale — rebuild against the current DESIGN.

**Owner actions still needed:** confirm the official Facebook page URL (DESIGN I-15; placeholder in `src/lib/site.ts`); confirm Docker remains out of scope for the MVP (recommendation in DEPLOYMENT.md §14); point `shoppinher.app` at Cloudflare and authorize `cloudflared tunnel login`; optionally harden SSH/firewall per DEPLOYMENT.md §13.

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
| 2026-12-20 | **MVP-0 complete**: applied brand tokens in `src/app/globals.css` (palette, semantic tokens, `bg-brand-gradient`, accessible primary hover/focus); added shadcn `Button` in `src/components/ui/button.tsx`; rebuilt `/` as a minimalist `coming_soon` landing with logo badge, tagline, offerings, coming-soon note, Facebook CTA, footer; added `src/lib/site.ts` for storefront copy/Facebook URL. Docs: UI.md token implementation notes, DEPLOYMENT.md Debian 13 notes + Docker evaluation (§14), DESIGN v0.10 + I-15 (Facebook URL placeholder), MVP.md MVP-0 done, STACK.md/README.md notes, handoff updated. | Ran `npm ci` (Node 22.24), `npm run lint`, `npm run typecheck`, `npm test` (no tests yet; `passWithNoTests`), `npm run build` — all passed; `/api/health` returned 200 on local production server; Edge CDP verified 375 px (`scrollWidth=375`, no horizontal overflow) and 1440 px. Not run: DB migration (no schema/DB changes), VM/Cloudflare deploy, auth checks (not implemented). Owner actions: confirm Facebook URL (I-15) and Docker decision; finish Debian 13 VM; share SSH later. |
| 2026-12-20 | VM access verified: `ssh shoppinher-vm` → `jbunda@192.168.254.198`, Debian 13.8, key auth + passwordless sudo working. Read-only inventory only: 4 vCPU / 3.8 GiB RAM / 19G disk (13G free), GUI installed, no git/curl/Node/PostgreSQL/Nginx/cloudflared, no `shoppinher` user or dirs yet. | `ssh shoppinher-vm 'whoami && sudo -n whoami'` → `jbunda` / `root`. No VM write actions taken yet (no packages installed, no services changed). Next: owner go-ahead, then provision per DEPLOYMENT.md. |
| 2026-12-20 | Added `scripts/provision.sh` (idempotent fresh Debian 13 provisioning + first deploy + backup smoke test) and wired it into DEPLOYMENT.md, README.md, AGENTS.md. Fixed three deploy blockers found on the real VM: `package-lock.json` missing Linux optional platform packages; `@next/env` CommonJS named imports in `scripts/db-migrate.mjs`/`scripts/backup.sh` under Node 24; Nginx reload failing to rebind loopback until restart. Provisioned the VM (`/opt/shoppinher`, `shoppinher` DB/role, Nginx, systemd units/timer, sudoers, `.env.local` with generated password). | Provisioner run 1 (`--no-deploy --no-backup`) and full re-runs pass; VM health 200 on `127.0.0.1:3000` and via Nginx `127.0.0.1:80`; landing served through Nginx; app/Nginx/PostgreSQL/backup timer active+enabled; loopback-only listeners verified; backup dump created and restored into a scratch DB (1 public table) then dropped. Local `npm run lint`/`typecheck`/`test`/`build` + `npm ci --dry-run` passed. Not done: Cloudflare Tunnel/domain, SSH/firewall hardening, DB schema migrations (empty). Owner pushed `main` to GitHub; VM clone synced and health re-verified. |

### Prompt to paste into a new AI session

> Read `docs/AI_HANDOFF.md` and `AGENTS.md` first. Check Git and read the matching requirement in `docs/DESIGN.md` (and `docs/MVP.md` / `docs/UI.md` / `docs/STACK.md` as needed). Continue the first actionable item in the handoff, one small slice at a time. Verify it with the Definition of Done and update `docs/AI_HANDOFF.md` before finishing. Do not modify the production VM or database without my approval.
