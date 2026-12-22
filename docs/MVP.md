# Shoppinher — Minimum MVP

What "minimum viable" means for Shoppinher, so every vibe-coding session knows what to build now and what to ignore until later. Full requirements live in [DESIGN.md](DESIGN.md) (§7 FR IDs, §15 roadmap, §16.2 build order).

## Definition

**The MVP is what lets Shoppinher run real shop operations (Valentine's 2027) without spreadsheets**, plus a credible public landing page. It covers DESIGN **Phase 0 + Phase 1A + Phase 1B** (internal operations at MAIN and POP1, mobile scanning, tags/printing, delivery forms, cash, checklists, reports). **Storefront online ordering (Phase 2+), custom quotes (Phase 3), advanced finance/analytics (Phase 4), and enhancements (Phase 5) are post-MVP.**

Target dates from DESIGN §15: Phase 1 live and rehearsed by **Feb 7, 2027**; online ordering before Mother's Day (May 9, 2027) is post-MVP.

## Milestones (in order)

### MVP-0 — Brand + landing page  ✅ **done (2026-12-20)**
**Scope:** FR-WEB-01 (`coming_soon` storefront).
- Apply [UI.md](UI.md) brand tokens/palette in `src/app/globals.css` (logo magenta accent, light-first minimalist).
- Use the committed logo (`public/brand/shoppinher-logo.jpg`).
- Mobile-first landing at `/`: logo badge, brand name, tagline, "online ordering coming soon" note, Facebook contact CTA (staff login link only when auth exists).
- Keep `/api/health` and existing scaffold checks green.
- No database, no auth changes.

**Done when:** landing renders cleanly at 375 px and desktop, palette tokens are in `globals.css` (no ad-hoc hex in components), `lint`/`typecheck`/`test`/`build` pass.

### MVP-1 — Staff foundation (Phase 0)  ✅ **done (2026-12-21)**
**Scope:** FR-SET-01, FR-SET-02 (basic), FR-SET-03; DESIGN §16.2 steps 3–5.
- Foundation migration: `branches`, `staff_profiles` (with `password_hash`), `staff_roles`, `staff_branches`, `staff_sessions`, `staff_invites`, `settings`, `counters`, `audit_log`; functions `next_code`/`next_counter`, audit/updated_at triggers, last-active-owner guards; seed `MAIN` + default settings.
- App-owned staff auth (no Auth.js): login, logout, opaque `shx_session` cookie, `src/proxy.ts` guard, working-branch picker, base layouts (admin desktop, staff mobile).
- `scripts/create-owner.mjs`; owner can invite staff, assign roles/branches, activate/deactivate; audit triggers + audit viewer.

**Done when:** owner logs in → selects MAIN → `/admin`; signed-out users cannot reach `/admin`/`/staff`; deactivated staff sessions stop working; staff invite/accept works or fails visibly; last active owner protection holds; Vitest tests cover domain/auth rules.

### MVP-2 — Core operations (Phase 1A)
**Scope:** FR-CAT-01..09 + 11, FR-INV-01..03 + 05 + 07 + 08 + 10, FR-ORD-01..08 + 10..13 + 15 + 16, FR-POS-01..05, FR-PAY-01..06, FR-DLV-02/03, FR-SCN-*, printing (tags, receipt, order form, SKU labels), storefront `catalog_only` (FR-WEB-01 + FR-WEB-06), audit viewer; DESIGN §16.2 steps 6–12 (catalog, materials, orders, payments, status gates/production, scan/mobile sale, delivery fee/balance).

**Done when:** staff encode 50 test orders end-to-end on phone and PC; tags print and scan; payments verify; order totals recomputed server-side; catalog-only storefront shows products.

### MVP-3 — Peak readiness (Phase 1B)
**Scope:** FR-INV-04/06/09/11, FR-ORD-09/14, FR-POS-02 (units), FR-DLV-01/04..14 (staff + rider portal/remittance, D-52), FR-FIN-01..06, FR-STF-*, FR-RPT-01..03; DESIGN §16.2 steps 13–18 (display units/transfers, riders/dispatch/payouts/rider portal, cash sessions/advances, checklists, dashboard/forecast/capacity/purchases, rehearsal seed).

**Progress:** dashboard + daily sales link + cash session report (step 17a, D-62) done 2026-12-21; purchases/restock + materials forecast (17b, D-63) done 2026-12-22; slot capacity (17c, D-64) done 2026-12-22; Valentine's rehearsal (18, D-72) passed 2026-12-24 on scratch DB (200 orders / 2 branches / 4 batches, bulk print, dispatch, rider payouts both ways, transfer to POP1, both cash sessions closed with 0.00 variance). Phase 2 storefront online ordering + customer tracking (post-MVP) was implemented 2026-12-23 (D-69) per owner directive; owner workflow review fixes D-70/D-71 (shelf-code guard, rider pickup undo/guards, configurable ₱500 downpayment across online + New Order, comprehensive Orders/Dispatch, fixed bottom nav) deployed 2026-12-24. Operational hardening (D-74, 2026-12-24): single `shoppinher-ops` CLI, fresh Debian 13 bootstrap, manual release deploy/rollback, 12-hour verified backups + daily restore-test, UFW/SSH/Cloudflare Access hardening, and operator manuals.

**Done when:** Valentine's rehearsal passes in DESIGN §15 — 200 seeded orders across 2 branches and 4 batches, bulk print, dispatch, pay riders both ways, transfer units to POP1, close both cash sessions with 0 unexplained variance. **✅ Passed 2026-12-24 (D-72)** via `npm run rehearsal:valentine -- --confirm [--rollback]` on a scratch DB; Production hub batch print links + bulk order forms added. **Optional MVP-2 leftovers still open:** options UI, Appendix A.2 catalog seed, product image compression (delivery address fields already in place; mobile quick-view polish optional).

## Post-MVP (do not start early)
- **Phase 2:** online ordering checkout, email OTP, payment proof upload, map pin, tracker, find-my-orders, email outbox, expiry jobs (FR-WEB-02..05/07, FR-TRK-*, FR-EML-*, FR-PAY-07/08, FR-DLV-11). *Exception: `catalog_only` storefront is in MVP-2.* **Status: implemented 2026-12-23 (D-69)** — storefront pages/cart/checkout/OTP/map pin/tracker host + short tokens/find-my-orders/email outbox/expiry crons/admin storefront/demo seed; live email OTP/outbox sending still requires owner SMTP credentials, and `tracker.shoppinher.app` requires its Cloudflare DNS route.
- **Phase 3:** custom orders & quotes (FR-CUS-*). **Status: implemented 2026-12-25 (D-78)** — `/customize` builder (premade "Customize this" or Build your own size tier), owner option groups at `/admin/storefront/options`, quote_pending intake with reference photos/no prices, staff versioned quote editor + quote_sent email, tracker Accept / Request changes / Decline, accepted-quote line/recipe lock, payment/delivery-fee/payment-stage guardrails, quote expiry timer, FB save-as-quote flow; SQL + Vitest + production deploy verification. Follow-up UX/config/payment hardening (D-80..D-83) deployed and live-verified: feature toggle `custom_orders_enabled`, collapsible option groups, customize prompt + visual workflow, hard minimum-downpayment confirmation guard, tracker submitted-payment collapse/reopen, quick-view customer insights/theme buttons, context-aware BackButton.
- **Phase 4 (next implementation phase, split):** **4-1 Finance & analytics** — recurring costs, money accounts, full P&L, analytics, stock counts, valuation, statements (FR-FIN-07/08, FR-RPT-04..07, FR-INV-12/13, FR-CAT-10, FR-DLV-10); **4-2 Staff productivity & maker attribution (planned D-85)** — per-bouquet `made_by`/`made_at` attribution at Mark Ready, owner-only `/admin/productivity` with date-range/branch/staff filters and CSV, optional opt-in “Crafted by” customer display (FR-RPT-08/09/10; plan/brainstorm in DESIGN §7.17). Recommended order: 4-1 then 4-2, with 4-2a attribution capture as the first 4-2 slice.
- **Phase 5:** payment gateway — **parked** (PayMongo Hosted Checkout API feasibility documented in DESIGN §7.16 / FR-PAY-11; no dependency/keys/migration installed, manual QR + staff verification remains active), SMS, discount codes, PWA.

## Explicitly out of scope for the MVP
- Customer accounts/passwords, loyalty points (customers use tracking links + OTP, Phase 2)
- Automated payment gateways; BIR-accredited invoicing (acknowledgement receipts only)
- Offline POS; Facebook Messenger API; historical data migration (only master-data seed)
- Per-branch pricing; mobile app; multi-language
- Dark mode; custom design system beyond shadcn/ui + [UI.md](UI.md) tokens
- Docker, Supabase, Vercel, hosted platform integrations

## How a session picks work
1. Open [AI_HANDOFF.md](AI_HANDOFF.md) — its **Resume from here** table names the active milestone task.
2. Open [DESIGN.md §16.2](DESIGN.md#162-build-order-each-step--one-vibe-coding-session) — the step tells you the exact module.
3. Read the FR IDs and tables in DESIGN for that module only.
4. Follow [AGENTS.md](../AGENTS.md) workflow and Definition of Done; update the handoff when finished.

Last updated: 2026-12-22 (D-85: Phase 3 verified; PayMongo parked; Phase 4 split into 4-1 finance/analytics + planned 4-2 staff productivity/maker attribution).
