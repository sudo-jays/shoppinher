# Local PostgreSQL Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove Supabase cloud dependencies and run Shoppinher on a locally installed PostgreSQL service with app-owned staff authentication.

**Architecture:** The Next.js app talks directly to PostgreSQL through a server-only `pg` pool. Staff identity, password hashes, invite tokens and sessions live in plain SQL tables. Schema changes are plain SQL files applied by a Node migration runner. Authorization stays in server data/actions plus atomic SQL functions; no RLS or Supabase clients remain.

**Tech Stack:** Next.js 16, TypeScript, PostgreSQL (`pg`), Node `crypto` (scrypt password hashing, opaque session tokens), Nodemailer SMTP, Vitest.

**Spec:** `docs/DESIGN.md` with owner decision 2026-12-20 to use a locally installed Linux VM PostgreSQL service instead of Supabase/Vercel.

## Global Constraints
- No Supabase packages, clients, schema helpers (`auth.users`, `auth.uid()`), or CLI scripts.
- Database access only from server-only modules; never expose `DATABASE_URL` to the browser.
- Business/security rules remain in `src/lib/domain/*` with Vitest tests and mirrored in SQL where atomicity matters.
- Migrations only in `db/migrations/` with `YYYYMMDDHHMMSS_name.sql`.
- Keep tests/lint/typecheck/build passing before completion.

## Review Focus
- A signed-out or stale-cookie visitor must not reach protected routes or loop between `/login` and `/select-branch`.
- A deactivated staff member's existing session must stop working.
- Password hashes and session/invite tokens must never be stored in plaintext or exposed in logs/UI.
- Invite failure (missing SMTP, duplicate email, invalid/expired token) must be visible and must not leave half-created accounts.
- Last active owner cannot be removed/deactivated at both app and SQL boundaries.

---

### Task 1: Auth primitives

**Files:**
- Create: `src/lib/auth/password.ts`, `src/lib/auth/password.test.ts`, `src/lib/auth/session-token.ts`
- Test: `npm test -- src/lib/auth/password.test.ts`

- [ ] Write failing tests for scrypt hash/verify (round trip, wrong password, malformed hash, unique salts) and random token/hash helpers.
- [ ] Implement scrypt password hashing and SHA-256 token hashing with Node `crypto`.
- [ ] Run full tests and confirm green.

### Task 2: Plain PostgreSQL migrations and DB runner

**Files:**
- Create: `scripts/db-migrate.mjs`, `db/migrations/20261220120000_foundation.sql`, `scripts/create-owner.mjs`
- Modify: `src/lib/db/server.ts`, `src/lib/env.ts`
- Delete: `src/lib/db/admin.ts`, `src/lib/db/client.ts`, `src/lib/db/database.types.ts`, `supabase/`

- [ ] Add `pg` dependency and remove Supabase packages/scripts.
- [ ] Create schema without `auth.users`, RLS, `service_role`, or Supabase functions: `branches`, `staff_profiles` (with email/password hash), `staff_roles`, `staff_branches`, `staff_sessions`, `staff_invites`, `settings`, `counters`, `audit_log`; keep seed settings/MAIN, next_code, audit trigger, last-owner guards and `set_staff_access(actor_id, ...)`.
- [ ] Add migration runner tracking `schema_migrations`, and owner creation script using the same scrypt format.
- [ ] Update DB helper to one server-only `pg` pool, query helper and transaction/actor helper.
- [ ] Variant: run migration runner only when `DATABASE_URL` is available in the VM environment; local unit/build checks otherwise.

### Task 3: App-owned staff auth

**Files:**
- Modify: `src/lib/auth/session.ts`, `src/lib/auth/actions.ts`, `src/proxy.ts`, `src/app/login/page.tsx`
- Create: `src/lib/auth/session-store.ts`

- [ ] Replace Supabase claim lookup with opaque `shx_session` cookie + hashed DB session lookup.
- [ ] Implement sign-in with password verification, sign-out with session deletion, branch selection unchanged.
- [ ] Update proxy to only guard missing session cookie; avoid redirect loops on stale cookies.
- [ ] Ensure inactive profiles have invalid sessions and cannot sign in.

### Task 4: Staff management and invite acceptance

**Files:**
- Modify: `src/lib/admin/staff-data.ts`, `src/app/admin/staff/actions.ts`, `src/app/admin/staff/invite-staff-form.tsx`
- Replace: `src/app/accept-invite/page.tsx`, `src/app/accept-invite/accept-invite-form.tsx`
- Create: `src/app/accept-invite/actions.ts`, `src/lib/mail.ts`

- [ ] Rewrite staff list/update/invite against `pg` and `set_staff_access` with actor id.
- [ ] Generate hashed invite tokens, send invite via Nodemailer SMTP, roll back half-created account if sending fails.
- [ ] Replace Supabase invite acceptance with token-based server action that sets password, creates session and redirects to `/select-branch`.
- [ ] Keep last-owner validation behavior and visible errors.

### Task 5: Docs and cleanup

**Files:**
- Modify: `AGENTS.md`, `README.md`, `docs/DESIGN.md`, `docs/AI_HANDOFF.md`, `.env.example`
- Delete: `supabase/` directory

- [ ] Document local Linux PostgreSQL setup, `DATABASE_URL`, migrations, owner creation, SMTP and app process/backups.
- [ ] Update DESIGN architecture/hosting/stack/decision/changelog for local PostgreSQL and app auth.
- [ ] Update handoff with verification evidence and remaining VM deployment steps.
- [ ] Run `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.
