# Shoppinher — Stack Reference

**What we use, what's already installed, and why.** [DESIGN.md §12.2](DESIGN.md#122-stack) is the design source of truth; this file is the practical reference for agents and humans so nobody guesses or adds a competing library.

**Status legend:** ✅ installed in `package.json` · 🟡 decided, not installed yet · 🔒 locked decision (do not substitute without updating `DESIGN.md` Decision Log).

## Quick answers

| Question | Answer |
|---|---|
| App framework? | **Next.js 16 (App Router) + React 19 + TypeScript**, Cache Components enabled · ✅ 🔒 |
| UI library? | **shadcn/ui, `base-nova` style on Base UI primitives** (`@base-ui/react`) + **lucide-react** icons · ✅ 🔒 |
| CSS/styling? | **Tailwind CSS v4** (CSS-first config in `src/app/globals.css`, no `tailwind.config`), `tw-animate-css`, `cn` utility · ✅ 🔒 |
| Authentication? | **App-owned staff auth — NOT Auth.js / NextAuth.** Email + password hashed with Node `scrypt`, opaque `shx_session` cookie stored hashed in `staff_sessions`, single-use invite tokens, roles/branches in SQL. Separate **rider portal** auth: name + 4–6 digit PIN (scrypt) with locked attempts, first-time mobile-last4 check, opaque `shx_rider` session cookie in `rider_sessions`, owner PIN reset. No public signup, no OAuth, no customer accounts. · ✅ 🔒 |
| Database? | **Local PostgreSQL + `pg` (node-postgres)**, raw SQL, SQL functions for atomic operations; **no ORM** (no Prisma/Drizzle) · `pg` ✅ 🔒 |
| Validation? | **Zod v4** — shared schemas; Server Actions validate every input · ✅ 🔒 |
| Tests? | **Vitest** (unit/domain) · ✅ ; **Playwright** for critical flows · 🟡 |
| Email? | **Nodemailer + Gmail SMTP App Password** (outbox + retry; fallback account later; installed; SMTP credentials still required on the VM) · ✅ |
| Hosting? | **Single Linux VM**: PostgreSQL + Nginx + `next start` under systemd, published at `shoppinher.app` via **Cloudflare Tunnel** (also `rider.`/`tracker.`/`ssh.` hosts); no Docker/Supabase/Vercel (Docker evaluated 2026-12-20 — see [DEPLOYMENT.md §14](DEPLOYMENT.md#14-docker-evaluation-2026-12-20)) · ✅ tooling |
| Deployment? | Canonical root-owned CLI `/usr/local/bin/shoppinher-ops` (`scripts/ops.sh`): **manual SSH deploy** with lock, pre-deploy backup, separate releases `/opt/shoppinher/releases/<id>` + atomic `current`/`previous` symlinks, health/DB check, automatic rollback; `rollback`, `backup`, `restore-test`, `status`, `doctor`, `update`, `logs`, idempotent `bootstrap`. Fresh entrypoint `scripts/bootstrap.sh`. 12-hour backups (7 days/14 files) + daily scratch restore-test timer; no auto-deploy timer. Native UFW/cloudflared/Cloudflare Access SSH. See [DEPLOYMENT.md](DEPLOYMENT.md) and [OPERATIONS.md](OPERATIONS.md) · ✅ |
| Online payment gateway? | **Parked — PayMongo Hosted Checkout API (REST via server-side fetch; no SDK installed)**; manual QR + staff verification remains active. See DESIGN §7.16 (D-84). · 🟡 parked |
| CI? | GitHub Actions: `npm ci`, lint, typecheck, test, build · ✅ |

## Full stack table

| Concern | Choice | Status | Notes / why |
|---|---|---|---|
| Framework | Next.js `16.5.3`, React `19.3.1`, TypeScript 5 | ✅ 🔒 | App Router, Server Components, Server Actions, Route Handlers; Cache Components + Partial Prefetching in `next.config.ts`. Server Actions body limit `25mb` (`experimental.serverActions.bodySizeLimit`, D-53) aligned with Nginx `client_max_body_size 25m` for delivery/payment proof uploads. Read `node_modules/next/dist/docs/` before using Next APIs. |
| UI primitives | shadcn/ui (`base-nova` style) on `@base-ui/react` | ✅ 🔒 | Add components with `npx shadcn@latest add <name>` into `src/components/ui/`. Do **not** add Radix or another kit. |
| Styling | Tailwind CSS v4 + `@tailwindcss/turbopack`, `tw-animate-css` | ✅ 🔒 | Tokens live in `src/app/globals.css` (`@theme`); brand tokens and rules in [UI.md](UI.md). No CSS-in-JS. |
| Icons | `lucide-react` | ✅ | Keep icons consistent (one family). |
| Class utility | `cn` (`src/lib/utils.ts`) + `class-variance-authority` | ✅ | shadcn convention. |
| Fonts | Geist Sans + Geist Mono via `next/font/google` | ✅ 🔒 | Wired in `src/app/layout.tsx`; `--font-sans`, `--font-geist-mono`. |
| Validation | Zod v4 | ✅ 🔒 | Shared client/server schemas; never trust client totals. |
| Forms | Server Actions + native forms for simple cases; React Hook Form for complex/dynamic forms (order form, recipes, quotes) | 🟡 | Add `react-hook-form` only when the first complex form is built. |
| Tables | TanStack Table (desktop admin only) | 🟡 | Staff mobile screens use cards, not tables. |
| Database | PostgreSQL (local service) + `pg` | ✅ 🔒 | Server-only pool/helpers in `src/lib/db/server.ts`; never import DB code into Client Components. SQL migrations in `db/migrations/` applied with `npm run db:migrate`. |
| ORM | None — raw SQL + SQL functions | 🔒 | Atomic business operations live in SQL functions (`next_code`, `verify_payment`, etc., per DESIGN §16.1). |
| Auth | App-owned staff auth (Node `crypto.scrypt`, SHA-256 token hashes, `staff_sessions`, `staff_invites`) | 🟡 🔒 | See "Auth decision" below. Cookie name `shx_session`; no Auth.js/NextAuth. |
| File storage | Local disk under `FILES_DIR` (`/var/lib/shoppinher/files`), served only via authenticated handlers | 🟡 🔒 | No S3/MinIO for MVP; never a public directory. |
| Email | Nodemailer + Gmail SMTP App Password; `email_templates` + `email_outbox` with retries, Peak minimal emails, fallback SMTP | ✅ (code) / credentials owner input | `nodemailer` + `@types/nodemailer` installed for `/api/cron/email` outbox sender (D-69). Without SMTP env credentials the outbox stays queued and OTP request shows a clear unavailable message (never faked). |
| QR generation | `qrcode` (SVG) + `@types/qrcode` | ✅ | Installed for SKU labels (FR-CAT-06); tags/order QR follow in Phase 1A. |
| QR scanning | `@yudiel/react-qr-scanner` (camera, HTTPS) + keyboard-wedge handler | ✅ | Installed; camera scanning + `extractScanCode()` URL/wedge parsing (D-42). |
| Images (uploads) | `browser-image-compression` → WebP (full ≤ 1200 px, thumb 400 px); `next/image` with `unoptimized` | 🟡 | Phase 1A catalog admin. |
| Maps | Leaflet + `react-leaflet`, OpenStreetMap tiles (attribution), Google Maps deep links for riders | ✅ | `leaflet`, `react-leaflet`, `@types/leaflet` installed for the D-69 storefront checkout map pin picker (lazy client map, divIcon marker, click/drag pin, `Use my location` + manual lat/lng fallback, OSM attribution). Staff forms still have optional lat/lng + Google Maps QR. |
| Charts / export | Recharts, `exceljs` | 🟡 | Phase 1B/4 reports. |
| Bot protection | Cloudflare Turnstile (free) + DB rate limits | ✅ (rate limits) / optional Turnstile | `rate_limits` + `hit_rate_limit()` always protect OTP, lookups, tracker and payment submissions; Turnstile widget/siteverify activates only when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY` are configured (D-69). |
| Errors | Sentry free tier | 🟡 | Later; env placeholder in `.env.example`. |
| Scheduled jobs | systemd timers in `deploy/systemd/` calling `shoppinher-ops` (12-hour backup, daily restore-test, optional weekly OS update) or secured `/api/cron/*` endpoints / `psql` | ✅ 🔒 | No `pg_cron`/`pg_net`, no auto-deploy timer. |
| Testing | Vitest (domain logic, unit) + Playwright (critical flows) | Vitest ✅, Playwright 🟡 | Domain functions in `src/lib/domain/*` must have Vitest tests. |
| CI | GitHub Actions (`.github/workflows/ci.yml`) | ✅ | lint → typecheck → test → build. |
| Payment gateway | **Parked/future — PayMongo Hosted Checkout API** | 🟡 parked | Not installed and no env keys/migrations/routes yet. If unparked (Phase 5, owner approval + I-16): server-side REST `fetch` to create hosted checkout sessions (no PayMongo SDK required), signed webhook endpoint, idempotent verified payment via existing payment rules; manual QR/staff verification stays fallback. See DESIGN §7.16 / D-84. |
| Hosting/deploy | Linux VM, systemd, Nginx, Cloudflare Tunnel, `scripts/ops.sh` → `/usr/local/bin/shoppinher-ops` (manual deploy/rollback/backup/bootstrap) + thin wrappers; `openssh-server` + key-only SSH + Cloudflare Access `ssh.shoppinher.app`; two-VM transition (new production `appserver`, old VM cleanup/local testing pending) | ✅ tooling 🔒 | See [DEPLOYMENT.md](DEPLOYMENT.md) and [OPERATIONS.md](OPERATIONS.md). |

## Auth decision (explicit)

**We are not using Auth.js / NextAuth.** Why:

- Customers never log in — only staff (owner, cashier, florist) do, and accounts are created/invited by the owner (no public signup, no OAuth provider).
- Staff authorization needs app-specific concepts: multiple roles per user, multiple branches, a "working branch" chosen after login, and the last-owner protection rule. These live in SQL (`staff_roles`, `staff_branches`, `set_staff_access`, last-owner guards) rather than in an auth framework's session model.
- Keeping auth app-owned avoids an extra framework, gives full control over session revocation (deactivated staff stop working immediately), and keeps deployment simple on the VM (no external auth service).
- Implementation: `src/lib/auth` — `password.ts` (`scrypt` hash/verify), `session-token.ts` (random token + SHA-256 hash), opaque `shx_session` HttpOnly/Secure/SameSite=Lax cookie, `staff_sessions` table, `staff_invites` single-use expiring tokens, `src/proxy.ts` guard for `/admin`, `/staff`, `/select-branch`, `/print`, server-side authorization in data/actions.
- Rider portal (D-52): `src/lib/rider` — separate `shx_rider` cookie in `rider_sessions`, `riders.pin_hash` scrypt + lockout, `rider.shoppinher.app` mapped to `/rider/*` in Nginx (see `deploy/nginx/shoppinher.app.conf`); staff and rider sessions never mix.

## Explicitly not used

- Auth.js / NextAuth, Clerk, Lucia, Supabase Auth
- Supabase, Vercel, Netlify, hosted database CLIs
- Docker / Docker Compose
- Prisma, Drizzle, Kysely, or any ORM/query builder
- Radix UI, MUI, Chakra, Ant Design, Bootstrap, CSS-in-JS (styled-components/emotion)
- Tailwind v3 JS config (`tailwind.config.js`) — Tailwind v4 uses CSS `@theme`
- `pg_cron`, `pg_net` Postgres extensions
- Payment gateway SDKs/checkout code (PayMongo/Maya) for now — **parked** until owner approves Phase 5 (manual QR verification active; DESIGN §7.16)

## Adding a library (rules)

1. Check this file and DESIGN §12.2 first — don't add a second library for the same job.
2. Prefer built-in Next.js/React/Node capabilities and server-side code.
3. If the choice changes the design (new framework/category), update [DESIGN.md](DESIGN.md) Decision Log + Change Log and this file in the same change.
4. Update this table (installed vs planned) when a 🟡 dependency gets installed.

Last updated: 2026-12-22 (D-84: no new libraries; PayMongo Hosted Checkout API documented as parked/Phase 5 only).
