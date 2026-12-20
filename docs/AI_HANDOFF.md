# Shoppinher AI Handoff

**Last updated:** 2026-12-20 (Asia/Manila)  
**Current phase:** Phase 0 foundation deployed; owner-only staff management is implemented and its migration is applied on hosted Supabase, with live smoke testing next.  
**Baseline:** `main` is the Vercel production branch (latest commit at session start; see Git); `release` is retired at `fc08216`. Recheck Git at the start of each session.

This is the living record of **what exists, what was verified, and what to do next**. [DESIGN.md](DESIGN.md) defines requirements and business rules. [AGENTS.md](../AGENTS.md) defines coding rules. [README.md](../README.md) contains setup and commands. Update this file rather than starting a new handoff.

## 1. Start every session here

1. Read this file and [AGENTS.md](../AGENTS.md), then read only the relevant requirements in [DESIGN.md](DESIGN.md).
2. Check the current branch, working tree, and latest commit before editing. Treat live state below as a dated snapshot, not proof of current configuration.
3. Pick one small feature or fix. State the expected outcome and how to verify it. Ask the owner only for missing business decisions, necessary dashboard actions, or approval for live changes.
4. Implement, verify, and update this handoff before ending the session, even if blocked. Do not start a later phase just because the current one is blocked.

## 2. Current state

| Area | Status | Evidence or limitation |
|---|---|---|
| Vercel | **Production tracks `main`; docs aligned** | Pushing `main` updated production; `https://shoppinher.vercel.app/accept-invite` returns 200. Owner confirmed using `main` as production and retiring `release`; README, DESIGN and this handoff are updated. Feature branches remain Preview. |
| Hosted Supabase | **Foundation and staff migration applied** | All four tracked migrations in [supabase/migrations](../supabase/migrations/) are applied to the hosted project. The owner approved applying [20261220140000_staff_management.sql](../supabase/migrations/20261220140000_staff_management.sql); `npm run db:push:dry` afterward reported `upToDate: true`, and `npm run db:types` regenerated the typed `set_staff_access` RPC signature. |
| Staff authentication | **Implemented; live smoke test pending** | Staff login, role lookup, branch picker and branch cookie are in place. Owner account creation, public signup being disabled, and `/login` → `MAIN` → `/admin` are not yet confirmed on Vercel. |
| Staff management (`FR-SET-03`) | **Implemented and migration applied; live verification pending** | Owner-only `/admin/staff` lists staff, invites by email, edits names/mobile, assigns multiple roles and branches, and activates/deactivates accounts. Includes `/accept-invite` password setup, server-side owner checks in every action/data path, an atomic `set_staff_access` RPC, and database guards against removing or deactivating the last active owner. The migration is applied; authenticated UI and safe invitation/acceptance smoke tests remain. |
| Back office and mobile portal | **Shells only, plus staff admin** | `/admin` and `/staff` remain placeholder shells except for the new `/admin/staff` screen. Catalog, orders, POS, and other operational workflows are not implemented. |
| Code checks | **Passed locally this session** | `npm run lint`, `npm run typecheck`, `npm test` (21 tests), and `npm run build` passed. Live database, authenticated UI, and invite-email checks were not run. |

### Environment and release guardrails

- **Vercel only for deployment; hosted Supabase only.** No local app deployment or Docker stack is required. Local lint, typecheck, tests and build are verification, not deployment.
- Git workflow: develop on feature branches (or small direct changes) and merge to `main`; `main` auto-deploys Vercel Production. `release` is retired. Do not mutate the hosted database as part of routine verification.
- One Supabase project currently exists. Treat it as shared/live infrastructure: preview is **not** an isolated database if it points there. Do not use shared data for destructive tests, seed resets or test invites. Confirm an isolated environment or agree on a safe test plan before write-path testing. Verify the linked target and run `npm run db:push:dry` before any approved `npm run db:push`.
- Keep Hobby use to development/pre-launch evaluation; use a plan that permits commercial use before real shop operations. A reachable Vercel homepage is not approval to process real orders, payments, or POS activity.
- Use [.env.example](../.env.example) for names only. Never read or print secrets for a handoff, or put credentials or customer data in chat, docs, logs, or commits. The owner reported updating the variables; revocation of the previously exposed Supabase secret was not independently confirmed. Confirm revocation in the dashboard if still outstanding; do not ask for the replacement key.

## 3. Resume from here

| Priority | Task | Acceptance / dependency |
|---|---|---|
| P0 | Verify live owner access | Owner confirms public signup is off, the account exists, and sign-in on Vercel reaches `/admin` after selecting `MAIN`. A signed-out visitor cannot open `/admin`. If blocked, record the exact symptom without credentials and troubleshoot before changing auth behavior. |
| P1 | Live-test staff management (`FR-SET-03`) | Migration is applied on hosted Supabase, Auth redirect config is in place, and the code is live at `https://shoppinher.vercel.app`. Run a safe invitation/acceptance smoke test in an agreed environment: list staff, invite by email, assign multiple roles/branches, deactivate a non-owner, surface invite failures, confirm non-owners are denied at server/DB boundaries, and confirm the last active owner cannot be removed or deactivated. Do not test invites against shared live data without an agreed safe plan. |
| P2 | Branch management and time slots (`FR-SET-02`, `FR-SET-04`) | Owner can manage branches and slot letters, hours, and colors. Staff only operate within authorized branches. Check this before building branch-scoped orders and stock. |
| Later | Internal operations, then storefront | Follow [the roadmap](DESIGN.md#15-delivery-roadmap): 1A catalog, materials, orders, POS, payments and printing; 1B peak readiness, delivery, cash and staff checklists; Phase 2 online ordering; Phases 3–5 quotes, finance/analytics and enhancements. Track only the active slice in detail here. |

**P1 starting points:** [staff domain rules](../src/lib/domain/staff.ts), [staff data layer](../src/lib/admin/staff-data.ts), [staff actions](../src/app/admin/staff/actions.ts), [staff page](../src/app/admin/staff/page.tsx), [invite acceptance](../src/app/accept-invite/accept-invite-form.tsx), [session helpers](../src/lib/auth/session.ts), and the [staff migration](../supabase/migrations/20261220140000_staff_management.sql). Reuse the existing role and branch model. Do not rely on menu visibility or the branch cookie alone for authorization. If a change needs privileged Supabase Auth calls, authorize the caller server-side before using the server-only admin client. The staff migration is now applied; use the regenerated types in `src/lib/db/database.types.ts`.

## 4. End every session by updating this file

- Refresh the date, phase, baseline, and current-state table. Distinguish **implemented**, **verified**, **deployed**, and **owner-reported**; they are not interchangeable.
- Update the queue: remove completed work, put the next actionable task first, and record blockers with the responsible person and next action.
- Record checks actually run and their outcomes. Say what was **not run**, especially authenticated or live checks. For code, use the relevant `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` checks.
- Add one short entry below. Record the branch/commit if available, whether anything was pushed/deployed or applied to Supabase, and any owner actions still needed. Keep recent entries useful; Git is the long-term history.
- If a business rule changes, update the decision and change logs in [DESIGN.md](DESIGN.md). Do not duplicate the design here.

### Session log

| Date | Outcome | Verification / next action |
|---|---|---|
| 2026-12-20 | Initialized this handoff after the owner reported deploying the Phase 0 scaffold. | Public homepage reachable; no authenticated test in this session. Next: verify owner login and branch selection, then start `FR-SET-03`. No app or database changes in this session. |
| 2026-12-20 | Implemented owner-only staff management (`FR-SET-03`) locally on top of `1b85185`: staff list/edit/invite UI, server-authorized actions, `/accept-invite` password flow, staff-access domain rules, atomic `set_staff_access` RPC, and last-active-owner DB guards. | `npm run lint`, `npm run typecheck`, `npm test` (21 tests), and `npm run build` passed locally. No push, deploy, database migration, or authenticated/live test was run. Next: owner approves/applies `20261220140000_staff_management.sql` and confirms Auth redirect URL config; then perform the safe invite/acceptance smoke test. |
| 2026-12-20 | With owner approval, applied the pending staff migration to the hosted Supabase project and regenerated database types; adjusted RPC calls to the generated `p_mobile: string` signature. | `npm run db:push:dry` confirmed only `20261220140000_staff_management.sql` was pending; `npm run db:push -- --yes` reported success on project `lflrxbadwqbxlnguygwm` (production); follow-up dry run reported `upToDate: true`; `npm run db:types` succeeded. `npm run lint`, `npm run typecheck`, `npm test` (21 tests), and `npm run build` passed locally after the change. No push or deployment; authenticated/live tests and invite acceptance still not run. |
| 2026-12-20 | Committed staff management and documentation as `c8c15ce` and pushed `main` to `origin`. | `git push origin main` succeeded (`1b85185..c8c15ce`). `release` remains at `1b85185`; no production promotion or manual Vercel deploy was performed. Authenticated/live tests and invite acceptance still pending; next is checking the Vercel preview deployment and running the safe smoke test. |
| 2026-12-20 | With owner approval, promoted `release` to `main` (`fc08216`), after configuring the Supabase Auth redirect URL. | `git push origin main:release` succeeded, but production `https://shoppinher.vercel.app/accept-invite` still returned 404. Next: inspect Vercel Production Branch and Deployments (hash/status), then settle whether `main` or `release` is production. |
| 2026-12-20 | Recorded deployment blocker in docs; pushing `main` (`a9862fa`) triggered the production deployment. | `https://shoppinher.vercel.app/accept-invite` now returns 200. Evidence shows Vercel production tracks `main`, not `release`; docs still say `release`, so align docs or Vercel setting before further releases. Smoke test still pending. |
| 2026-12-20 | Owner confirmed `main` as the Vercel production branch and retired `release`; updated README, DESIGN (§12.1.1, Phase 0, build step 1, D-02, Change Log 0.6) and this handoff. | Documentation-only change; no code or database changes. Next: run the production staff-management smoke test at `https://shoppinher.vercel.app/admin/staff`. |

### Prompt to paste into a new AI session

> Read `docs/AI_HANDOFF.md` and `AGENTS.md` first. Check Git and read the matching requirement in `docs/DESIGN.md`. Continue the first actionable item in the handoff, one small slice at a time. Verify it and update `docs/AI_HANDOFF.md` before finishing. Do not modify the hosted database without my approval.
