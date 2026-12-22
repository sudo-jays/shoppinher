# Shoppinher — System Design Document

| | |
|---|---|
| **Product** | Shoppinher Storefront + Shop Management System (Orders, POS, Inventory, Delivery, Finance, Staff Portal) |
| **Business** | Shoppinher — floral crafts & personalized gifts, Roxas City, Capiz, PH |
| **Document status** | **v0.55 — Build in progress (D-78..D-83 complete; D-84 PayMongo parked; D-85 docs-only: Phase 4-2 staff productivity & maker attribution plan; next Phase 4-1 finance & analytics).** All design questions resolved (see [Decision Log](#17-decision-log)). |
| **Last updated** | 2026-12-22 |
| **Source inputs** | `notes.txt`, owner answers (2026-12-20), `References/Shoppinher_OrderingSys.accdb` (legacy MS Access), `References/Dec. 2026_Shoppinher_Sales Monitoring Report.xlsx` (Excel tracker) |

> **How to use this document.** This is the single source of truth for vibe coding. Every requirement has an ID (e.g. `FR-ORD-03`) — reference IDs in prompts ("implement FR-ORD-03 to FR-ORD-07 per §11.2"). When something changes: update the section, add/modify a row in the [Decision Log](#17-decision-log), and add a [Change Log](#19-change-log) entry. Items in [§18 Pre-Launch Inputs](#18-pre-launch-inputs-checklist) are *data to enter*, not design decisions — the system works with placeholders until they're provided.

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Review of the Notes & Legacy Systems](#2-review-of-the-notes--legacy-systems)
3. [Goals, Non-Goals & Success Metrics](#3-goals-non-goals--success-metrics)
4. [Users, Roles & Permissions](#4-users-roles--permissions)
5. [Branches](#5-branches)
6. [Scope & Module Map](#6-scope--module-map)
7. [Functional Requirements](#7-functional-requirements)
8. [Key Workflows](#8-key-workflows)
9. [Identifiers, QR Codes, Tags & Printouts](#9-identifiers-qr-codes-tags--printouts)
10. [Status Models & Gates](#10-status-models--gates)
11. [Data Model](#11-data-model)
12. [Architecture & Tech Stack](#12-architecture--tech-stack)
13. [Security, Privacy & Compliance](#13-security-privacy--compliance)
14. [Non-Functional Requirements](#14-non-functional-requirements)
15. [Delivery Roadmap](#15-delivery-roadmap)
16. [Vibe-Coding Playbook & Build Order](#16-vibe-coding-playbook--build-order)
17. [Decision Log](#17-decision-log)
18. [Pre-Launch Inputs Checklist](#18-pre-launch-inputs-checklist)
19. [Change Log](#19-change-log)
20. [Appendix A — Seed Data](#appendix-a--seed-data)
21. [Appendix B — Legacy Field Mapping](#appendix-b--legacy-field-mapping)
22. [Appendix C — Glossary](#appendix-c--glossary)

---

## 1. Executive Summary

Shoppinher runs today on a Facebook page (orders via chat), handwritten in-store records, a legacy MS Access order form, and a 34-tab monthly Excel workbook. This breaks down in peak seasons (Valentine's, Mother's Day, graduations, All Souls', Christmas) when hundreds of orders arrive within days.

We are building **one web application** with three faces:

1. **Back Office (desktop/tablet)** — unified orders for **Website, Facebook and Walk-in**, POS, payment verification, product catalog with **SKUs & QR codes**, materials inventory with recipes, finished-goods stock with **per-piece QR labels**, delivery & rider payments with **claim stubs**, cash drawer with **audited cash advances**, printouts (half-letter), and reports.
2. **Staff Mobile Portal (phone)** — big-button screens for non-technical staff: **scan QR** to open orders or sell products, record in-store sales, update order status, and a **daily workflow checklist**.
3. **Storefront (public, phone-first)** — database-driven catalog, ordering (pre-made or custom-quoted), QR payments (GCash/Maribank/BDO) with reference submission, **email OTP** verification, **map pin** for delivery, and no-account **magic-link tracking**. *Provisioned now (landing + catalog-only mode), ordering goes live after Valentine's.*

Platform: **Next.js + local PostgreSQL + Nginx** running on the owner's Linux VM, published at `https://shoppinher.app` through Cloudflare Tunnel, Gmail SMTP, Leaflet/OpenStreetMap maps. **Multi-branch** from day one (a pop-up branch opens on Valentine's Day 2027).

> ⏱ **Timeline:** Valentine's Day 2027 is ~8 weeks away. Phase 1 (internal operations, both branches, mobile scanning, tags, delivery forms) must be live and rehearsed by **Feb 7, 2027**. See [§15](#15-delivery-roadmap).

---

## 2. Review of the Notes & Legacy Systems

### 2.1 Findings from the legacy MS Access system
Single flat table (32 columns, 0 rows), `Order Form`, `Delivery Form`, and a `Delivery Query` hard-coded to `2/14/2021` / `PROCESSING`. It reveals practices the notes didn't mention: **downpayments & balances**, **reservations for future dates**, **card/dedication messages**, **recipient ≠ buyer**, **add-ons** ("Additional Order 1–3", e.g. Chocolate), **design numbers**, **production batches**, **couriers & delivery control numbers**. All are covered in this design (mapping in [Appendix B](#appendix-b--legacy-field-mapping)).

### 2.2 Findings from the Excel tracker
| Finding | Evidence | Resolution in this design |
|---|---|---|
| Sold prices ≠ catalog prices | `Dried - Small (500)` sold at ₱300/350/500/550; one price typed as `1` | Per-line price override with mandatory reason (FR-ORD-04) |
| Products are size tiers / ranges; same-size items at different prices | `Assorted - Medium (1500-1900)`; Dried Small 500/650/850/1,000 | Product = **design**; variants = sizes; optional price range (FR-CAT-03) |
| Materials usage not linked to sales; fractional usage | Mums `0.29`, floral foam `0.25` | Recipes with quantities; fractional quantities (FR-CAT-04) |
| Negative stock (−71 roses, −₱16,704.50) | No beginning stock | Ledger with opening balances (FR-INV-04) |
| `#VALUE!` breaks totals | Text `sss` in a qty cell | Typed, validated inputs everywhere |
| Online = Website + FB; Walk-in assumed cash | Formulas | Channel and payment method tracked independently |
| Fixed overhead ÷ 26 days; cash drawer; owner draws | Day tabs | FIN module (FR-FIN-*) |
| Cakes, stuffed toys, balloons sold | Sales entry | Add-on products with counted stock (FR-CAT-08) |

### 2.3 Gaps in the original notes → how they're resolved
| # | Gap | Resolution |
|---|---|---|
| G1 | Downpayments | Pickup: min 50% downpayment; Delivery (website): 100% — [D-07](#17-decision-log) |
| G2 | Recipient, card message, time slot | Checkout fields + time slots (batches) |
| G3 | Add-ons | `is_addon` products, counted stock, no recipe |
| G4 | Material quantities | Recipes with quantities |
| G5 | Cost changes over time | Cost & price snapshots on order lines |
| G6 | Perishables | Wastage movements (materials and finished pieces) |
| G7 | Peak capacity | Slot capacity, batch colors, shelf codes, materials forecast, bulk printing |
| G8 | Expenses, cash, advances | FIN module with append-only audit |
| G9 | Static QR payment fraud | Exact amount + ref no. + screenshot + duplicate-ref check + manual verification |
| G10 | Unpaid orders hogging capacity | Auto-expiry (24 h; 6 h in Peak Mode) |
| G11 | Custom pricing | All custom orders are quoted by staff |
| G12 | Gmail limits | Outbox + retry + minimal-email Peak Mode + fallback SMTP account |
| G13 | Customer alias | Derived display name "First name + last initial" (no stored alias) |
| G14 | Tracking security | ≥128-bit token links; OTP-based "Find my orders" |
| G15 | BIR | Prints **Acknowledgement Receipts** only (shop is BIR-registered; official receipts issued separately) |
| G16 | Data Privacy Act | Consent at checkout, private file storage, retention purge |
| G17 | Local VM capacity & resilience | Single Linux VM runs app + PostgreSQL; HTTPS reverse proxy; off-machine backups; power/ISP risk and guardrails ([§12.6](#126-local-hosting-limits--guardrails)) |
| G18 | Internet outage | Mobile hotspot backup + printable paper fallback form |
| G19 | Customers live on Messenger | "Copy message" button produces Messenger-ready text with tracking link |
| G20 | Delivery fee rules | Staff sets fee per order (presets for speed); customer pays balance after |

---

## 3. Goals, Non-Goals & Success Metrics

### 3.1 Goals
1. Every order — website, Facebook, walk-in, any branch — lives in **one system** with one Order No.
2. Any order or product is found **in < 10 seconds** by scanning its QR or typing its code.
3. Non-technical staff can run the day from a **phone** using a checklist.
4. Customers can **browse, order, pay (QR), and track** without talking to staff (Phase 2).
5. Owner sees **sales, COGS, profit, cash, stock and staff cash advances** without spreadsheets.

### 3.2 Non-Goals (v1)
- Customer accounts/passwords, loyalty points.
- Automated payment gateway (Maya/PayMongo) — Phase 5; **parked** (PayMongo Hosted Checkout API feasibility documented in §7.16; manual QR + staff verification remains active, D-05/D-84).
- Offline POS.
- BIR-accredited invoicing (system prints acknowledgement receipts only).
- Facebook Messenger API integration (FB orders are encoded by staff).
- Per-branch pricing (prices are global).
- Migration of historical Excel/Access/FB data (only master data is seeded).

### 3.3 Success Metrics
| Metric | Target |
|---|---|
| Orders captured in system (all channels, both branches) | 100% from Feb 1, 2027 |
| Time to locate an order at pickup | < 10 s |
| Daily checklist completion | ≥ 90% of items per staff per day |
| Payment verification turnaround | < 2 h during store hours |
| Website share of orders | ≥ 30% within 3 months of ordering go-live |
| Excel tracker retired | End of Phase 4 |
| Unacknowledged cash advances older than 24 h | 0 |

---

## 4. Users, Roles & Permissions

A staff user can hold **multiple roles** (e.g., Cashier + Florist); permissions are the **union** of roles. Each staff user is assigned to one or more **branches**.

| Role | Typical person | Purpose |
|---|---|---|
| **Owner** | Business owner | Everything: catalog & prices, costs & profit, settings, users, approvals, overrides, refunds |
| **Cashier / Store Staff** | Counter staff | POS, orders, payment verification, delivery fees, dispatch, rider payments, cash drawer, expenses, cash-advance logging, printing |
| **Florist** | Production | Production queue, set *In Production* / *Ready*, produce display pieces & print QR labels, log material usage & wastage |
| **Customer** (no login) | Public | Storefront, checkout, tracker via magic link / email OTP |
| **Rider** (no login) | Delivery riders | Registry record only; carries printed delivery form & claim stub |

### 4.1 Permission matrix

| Capability | Owner | Cashier | Florist |
|---|:-:|:-:|:-:|
| View orders & production queue | ✓ | ✓ | ✓ (no prices) |
| Create/edit orders, POS sales (desktop & mobile) | ✓ | ✓ | – |
| Price override on a line (with reason) | ✓ | ✓ | – |
| Set status *In Production* / *Ready* | ✓ | ✓ | ✓ |
| Set *Out for Delivery* / *Completed* | ✓ | ✓ | – |
| Record & verify payments | ✓ | ✓ | – |
| Set delivery fee, request balance payment | ✓ | ✓ | – |
| Override payment gates (with reason) | ✓ | ✓ | – |
| Cancel order **without** verified payments | ✓ | ✓ | – |
| Cancel/refund order **with** verified payments | ✓ | – | – |
| Assign riders, print delivery forms, pay riders | ✓ | ✓ | – |
| Produce display pieces (unit QR), log wastage | ✓ | ✓ | ✓ |
| Materials: restock, transfers, counts | ✓ | ✓ | view + usage/wastage |
| Products: create/edit, set prices, recipes | ✓ | – | – |
| Products: toggle sold-out, edit **lead time** | ✓ | ✓ | – |
| See costs, margins, profit reports | ✓ | – | – |
| Cash drawer open/close, expenses, cash-advance logging | ✓ | ✓ | – |
| Manage checklist templates & items (Admin portal) | ✓ | ✓ | – |
| Acknowledge cash advances (as the counter-party) | ✓ | ✓ (own) | ✓ (own) |
| Void a cash entry (with reason) | ✓ | – | – |
| Settings, users, branches, payment QR codes | ✓ | – | – |
| Audit log | ✓ | – | – |

---

## 5. Branches

- `branches`: **MAIN** (Roxas City store) and pop-up branches (e.g., **POP1** for Valentine's Day) with `active_from`/`active_to`.
- **Global**: products, prices, materials master, customers, riders, order numbering.
- **Per branch**: orders (fulfilling branch), material stock, finished-goods stock & display pieces, cash sessions & cash movements, expenses, checklists, shelf codes, capacity.
- **Working branch**: after login, staff choose the branch they're working at (default from profile, remembered on the device). Everything they create is stamped with that branch; header always shows it (e.g., "📍 POP1 – Robinsons").
- **Stock transfers** (materials or finished pieces) move stock between branches with a transfer slip (e.g., MAIN prepares 80 bouquets → transfer to POP1; unit QR labels stay the same).
- **Storefront**: customers choose a pickup branch among active branches with `accepts_online_pickup = true`; deliveries are fulfilled by MAIN unless staff reassigns.
- Reports filter by branch or "All branches".

---

## 6. Scope & Module Map

```mermaid
flowchart LR
  subgraph Public["Storefront (public)"]
    CAT[Catalog] --> CART[Cart / Custom request]
    CART --> CHK[Checkout + Email OTP + Map pin]
    CHK --> PAY[QR Payment + Ref No.]
    PAY --> TRK[Order Tracker]
  end
  subgraph Staff["Staff Mobile Portal"]
    SCN[Scan QR]
    MPOS[Mobile Sale]
    CHKL[Daily Checklist]
    PROD[Production]
  end
  subgraph Back["Back Office"]
    ORD[Orders]
    POS[POS]
    PV[Payment Verification]
    PRD[Products, SKUs, QR]
    INV[Materials & Finished Stock]
    DLV[Delivery & Rider Pay]
    FIN[Cash Drawer, Expenses, Cash Advances]
    RPT[Reports]
    PRN[Printing]
    SET[Settings, Branches, Users]
  end
  CHK --> ORD
  PAY --> PV
  POS --> ORD
  MPOS --> ORD
  SCN --> ORD
  SCN --> INV
  ORD --> PRN
  ORD --> DLV
  ORD --> INV
  PRD --> CAT
  INV --> PRD
  ORD --> RPT
  FIN --> RPT
  ORD --> EMAIL[(Gmail SMTP)]
  PV --> EMAIL
```

| Module | Code | Phase |
|---|---|---|
| Settings, Branches, Users, Audit | `SET` | 0–1A |
| Catalog (Products, Variants, SKUs, QR, Add-ons) | `CAT` | 1A |
| Materials & Finished-goods Inventory | `INV` | 1A (core) / 1B (units, transfers, forecast) / 4 (counts, valuation) |
| Orders (unified) | `ORD` | 1A |
| POS (desktop + mobile scan) | `POS` | 1A |
| Payments (manual + QR methods) | `PAY` | 1A |
| Printing | `PRN` | 1A |
| QR Scanning | `SCN` | 1A |
| Delivery & Rider Payments | `DLV` | 1B |
| Staff Mobile Portal & Checklist | `STF` | 1B |
| Cash Drawer, Expenses (quick), Cash Advances | `FIN` | 1B |
| Reports (daily) | `RPT` | 1B (daily) / 4 (P&L, analytics) |
| Storefront (landing + catalog-only) | `WEB` | 0 / 1A |
| Storefront ordering, OTP, map pin, tracker, email | `WEB`/`TRK`/`EML` | 2 |
| Custom orders & Quotes | `CUS` | 3 |
| Payment gateway, SMS | — | 5 |

---

## 7. Functional Requirements

Priority: **M** = Must, **S** = Should, **C** = Could. Phase shown in brackets.

### 7.1 Catalog — `CAT`

| ID | Requirement | Pri |
|---|---|---|
| FR-CAT-01 | Owner manages **categories**: 2-letter **code** (unique, e.g. `FF`, `DF`; codes `SH`, `DL`, `PU`, `PY`, `CA`, `TR` are reserved), name, slug, description, image, sort order, `is_visible_online`. [1A] | M |
| FR-CAT-02 | Owner manages **products** (= a design): category (**required**), name, slug, short & long description, images (one primary), tags (e.g. "Valentine's"), `is_visible_online`, `is_available_in_pos`, `is_customizable`, `is_addon`, `lead_time_hours`, availability window (`available_from`/`available_to`), status (`draft`/`active`/`archived`). [1A] | M |
| FR-CAT-03 | Each product has ≥ 1 **variant** (size). Variant: auto **SKU** (see [§9.1](#91-identifier-formats)), name (e.g. "1 doz", "Small"), price, optional `price_max` (display "₱1,500–₱1,900"), `misc_cost`, active flag, sort order. A product without sizes has one variant named "Standard". [1A] | M |
| FR-CAT-04 | **Recipe** per variant (**required unless the product is an add-on**): materials with quantity (fractional allowed, stock unit). Computed **unit cost** = Σ(qty × material cost) + `misc_cost`; editor shows cost, **margin %** and markup live while setting the price. [1A] | M |
| FR-CAT-05 | Owner workflow: *Add product → category → variants → tick materials + quantities → see cost → set price → Save*. Active + visible products appear on the storefront and POS immediately. [1A] | M |
| FR-CAT-06 | Every variant has a **QR code** (encodes its SKU URL). Owner/Cashier can print **variant SKU labels** and generate **generic tracked SKU labels** (`SL-…`): generic labels can be printed in batches before products exist, then a florist scans one and assigns the product/variant to add that unit to inventory (D-65: assigning consumes the recipe materials atomically and creates the serialized `PU-…` unit); assigned labels are used for orders. D-67: generic label generation/batches live in **Staff → Production → Labels** (`/staff/production/labels`); Catalog is product definitions only. Labels print tiled on selectable paper (half-letter 5.5×8.5, Letter 8.5×11, Folio 8.5×13, A4) with a dashed **cutout outline** around each QR code. [1A / D-65 / D-67] | M |
| FR-CAT-07 | Product **cards** (storefront & POS) show primary image, name, short description, price or range, badges ("Sold out", "Add-on", "Customizable", "Pre-order"). [1A] | M |
| FR-CAT-08 | **Add-on products** (`is_addon`, e.g. cakes, stuffed toys, chocolates, balloons, cards — made in-house or bought) need **no recipe**; they use `manual_unit_cost` and **counted stock** per branch. Add-ons can be attached to a bouquet line or sold on their own. [1A] | M |
| FR-CAT-09 | Owner/Cashier can toggle **Sold out** and edit **lead time** without editing anything else. [1A] | M |
| FR-CAT-10 | **Low-margin warning** when a variant's margin falls below `low_margin_threshold_pct` (default 40%) after material cost changes; list on owner dashboard. [4] | S |
| FR-CAT-11 | Price changes are audited (old/new price, who, when). [1A] | M |

### 7.2 Materials & Finished-Goods Inventory — `INV`

| ID | Requirement | Pri |
|---|---|---|
| FR-INV-01 | Owner manages **material categories** and **materials**: name, category, stock unit (stem/pc/bunch/sheet/block/roll/meter), purchase unit + `units_per_purchase`, unit cost (moving average per stock unit), reorder level, `is_perishable`, supplier, active. [1A] | M |
| FR-INV-02 | **Material ledger** per branch: `opening`, `purchase`, `consumption`, `wastage`, `adjustment`, `transfer_in`, `transfer_out`, `return`. On-hand = Σ movements. No direct editing of quantities. [1A] | M |
| FR-INV-03 | **Opening stock** entry screen (one-time per branch, also usable at any physical count). [1A] | M |
| FR-INV-04 | **Restock/purchase**: material lines (qty in purchase unit, line cost), supplier, branch, paid-from account → updates **moving-average cost**; cash-paid purchases post a cash-out to the open cash session. Implemented at `/admin/purchases` with atomic `record_purchase` SQL (D-63). [1B / D-63] | M |
| FR-INV-05 | **Consumption**: made-to-order items consume their recipe when set to *Ready*; the florist may adjust actual quantities first (pre-filled from recipe). [1A] | M |
| FR-INV-06 | **Display pieces (serialized finished goods)**: D-67 production is via generic tracked SKU labels — scan an unassigned `SL-…` label, pick an active non-add-on variant with a recipe; the system consumes recipe materials ×1 (checks branch on-hand), creates a serialized unit (`PU-…`) and links the label. Unit status: `in_stock` → `sold` / `wasted` / (`in_transit` during transfer). The separate “Make display pieces” form (print-fresh `PU` labels) is retired from the UI; `produce_units` SQL remains for historical/legacy batches and `/print/unit-labels` still reprints existing units. Production hub `/staff/production` + stock `/staff/production/stock` + add-ons `/staff/production/addons` + labels `/staff/production/labels`. [1B / D-65 / D-67] | M |
| FR-INV-07 | **Counted stock (add-ons)**: receive/produce qty, sell, waste, adjust per branch; scanning the SKU QR sells one. D-65: recorded through `finished_movements` (`received`/`produced`/`wasted`/`adjusted`/`returned`/`sold`) via `record_counted_stock_movement`; sales/Ready orders deduct counted add-ons and reject insufficient stock; UI on `/staff/display`. [1A / D-65] | M |
| FR-INV-08 | **Wastage**: materials (e.g. wilted roses) and display pieces (wilted bouquet) with reason; valued at cost. [1A] | M |
| FR-INV-09 | **Transfers** between branches (materials, counted add-ons, display units by scanning). Transfer slip printable; receiving branch confirms receipt. [1B] | M |
| FR-INV-10 | **Low-stock list** (materials ≤ reorder level) per branch on dashboard. [1A] | M |
| FR-INV-11 | **Materials forecast**: for a date range + branch, sum recipe needs of confirmed made-to-order items not yet Ready → required vs on-hand → shortfall to buy. Printable. Implemented at `/admin/materials/forecast` + `/print/materials-forecast` (D-63). [1B / D-63] | M |
| FR-INV-12 | **Physical count** (materials, counted add-ons, display units by scan) → adjustments + variance value. [4] | S |
| FR-INV-13 | Inventory valuation by branch/category. [4] | S |

> Small consumables that are not tracked individually (e.g., the Excel "Other Supply") are **not** inventory: purchases go to expense category *Misc. Supplies*, and costing uses each variant's `misc_cost` (default from setting `default_misc_cost`).

### 7.3 Orders (Unified) — `ORD`

| ID | Requirement | Pri |
|---|---|---|
| FR-ORD-01 | One order model for all **sources**: `website`, `facebook`, `walk_in`, `phone`, `other`; stamped with **branch**. [1A] | M |
| FR-ORD-02 | Immutable **Order No.** (`SH-YYMMDD-NNN`, [§9.1](#91-identifier-formats)) + internal UUID. [1A] | M |
| FR-ORD-03 | Order fields: buyer (name, mobile; email optional for staff-encoded; FB name/link optional), fulfillment type (`pickup`/`delivery`), branch, fulfillment date, **time slot** (= batch), recipient name & mobile (delivery), address (street, barangay, municipality, landmark) + **map pin** (lat/lng, optional), card message, special instructions, reference images, line items, add-ons, delivery fee + fee status, other charges, discount, totals, payment status, order status, internal notes. [1A] | M |
| FR-ORD-04 | **Price override** per line with required reason (`discount`, `promo`, `regular_customer`, `damaged`, `negotiated`, `other` + note). Catalog price kept for reporting. Validation: price > 0 and ≤ 10× catalog price. [1A] | M |
| FR-ORD-05 | **Order list** (desktop) with filters (date ordered/fulfillment, branch, source, status, payment status, type, slot, rider) and search (order no., shelf code, customer/recipient name, mobile). Saved views: *Today – Pickups*, *Today – Deliveries*, *Awaiting verification*, *Balance due*, *Delivery fee pending*, *Quotes pending*, *Tag outdated*. [1A] | M |
| FR-ORD-06 | **Order detail**: customer & recipient, delivery info + map, source, branch, order no., shelf code, line items & customizations, reference images, payments & proofs, timeline, and actions: **Print Receipt / Order Form / Tag(s) / Delivery Form**, change status, record payment, set delivery fee, **Request balance payment**, assign rider, fulfill item from stock (scan unit), cancel/refund, resend email, **Copy tracking link**, **Copy Messenger message**. [1A] | M |
| FR-ORD-07 | **Staff-encoded orders** (Facebook/phone) use the POS order form with source selector. [1A] | M |
| FR-ORD-08 | **Lead time**: earliest fulfillment = now + max(`lead_time_hours`) in cart. **No cut-off time.** Staff can override for staff-encoded orders. [1A] | M |
| FR-ORD-09 | **Slot capacity** (optional, per branch/date/slot `max_orders`); enforced on storefront; staff see "over capacity" warning but can proceed. Off unless set. Admin `/admin/capacity` + staff warnings implemented (D-64); storefront enforcement remains Phase 2. [1B / D-64] | M |
| FR-ORD-10 | **Shelf code** (`{slot letter}-{NN}`, e.g. `B-17`) assigned per branch + fulfillment date when the order is confirmed; reassigned (and order flagged **Tag outdated**) if branch/date/slot changes. [1A] | M |
| FR-ORD-11 | **Customers** auto-matched by normalized mobile (primary) then email. Staff see order history and total spend (owner). [1A] | M |
| FR-ORD-12 | Edits after confirmation allowed for Owner/Cashier; all changes audited; totals recalculated; if paid amount exceeds new total → "Refund due" flag. D-68: owner/cashier can add items while confirmed/in_production/ready (search available stock units or products/variants, or scan SKU/PU/SL with an in-dialog portable scanner; adding to a Ready order reopens it to In production and reverses Ready consumption first), remove items while confirmed/in_production (soft-void `order_items.voided_at`, restores from-stock units, excludes from totals/reports/prints), and undo a from-stock unit fulfillment back to made-to-order. [1A / D-68] | M |
| FR-ORD-13 | **Cancel/refund** per permission matrix; refunds are negative payments; consumed stock is not restored automatically (staff may log a `return` movement). [1A] | M |
| FR-ORD-14 | **Fulfill from stock**: on a line, scan a display unit (`PU-…`) of the same variant → line is fulfilled by that unit (no recipe consumption; COGS = unit cost). [1B] | M |
| FR-ORD-15 | **Scan lookup**: scanning an order tag opens the **Order Quick View** (mobile & desktop) with status buttons allowed for the user's role and gates ([§10.2](#102-transition-rules--gates)). [1A] | M |
| FR-ORD-16 | **Production queue** (florist): confirmed orders by date → slot → shelf code; per-item recipe & customizations; buttons *Start* / *Ready*. D-67/D-68 hub `/staff/production` with Cash-style mini dashboard/function cards, scrollable pending cards showing buyer/mobile, fulfillment date/slot, item count, item status + materials checklist, and Start production / Mark Ready actions directly in each card. [1A / D-67 / D-68] | M |
| FR-ORD-17 | **Duplicate hint**: same mobile + same fulfillment date + overlapping items within 30 min → warning before save. [1B] | S |

### 7.4 POS — `POS`

| ID | Requirement | Pri |
|---|---|---|
| FR-POS-01 | **Desktop POS**: category → product → variant grid, search by name/SKU, scan box (USB scanner or camera). [1A] | M |
| FR-POS-02 | **Mobile Sale** (phone): open camera → scan unit QR / SKU QR repeatedly → cart → customer (optional for take-away) → payment → done. Unit scanned twice is rejected; unit not in this branch or not `in_stock` is rejected with reason. [1A SKU / 1B units] | M |
| FR-POS-03 | Cart: qty, add-ons, line price override (reason), order discount, fulfillment (take-away now / pickup later / delivery). [1A] | M |
| FR-POS-04 | Payment: Cash (tendered → change), GCash, Maribank, BDO, split, downpayment. Only **Take away** requires full payment at checkout; **Pickup later** and **Delivery** may be saved with a partial payment or no payment and the balance collected later (D-59). Non-cash payments cannot exceed the total; cash overpayment returns change. [1A] | M |
| FR-POS-05 | **Complete sale** (take-away now): order created as `walk_in` and set `completed` in one action; prints Acknowledgement Receipt (optional on mobile). Pickup later/delivery → `confirmed` + tag print; checkout may record a partial or zero payment and the remaining balance is collected later (D-59). [1A] | M |
| FR-POS-06 | Cash payments require an **open cash session** in the working branch (prompt to open one). [1B] | M |

### 7.5 Payments — `PAY`

| ID | Requirement | Pri |
|---|---|---|
| FR-PAY-01 | Multiple payments per order. Payment: payment no., method, amount, reference no., proof images, paid_at, status (`submitted`/`verified`/`rejected`), submitted_by (customer/staff), verified_by/at, rejection reason, branch, cash session. [1A] | M |
| FR-PAY-02 | **Payment methods** configured by Owner: Cash, **GCash, Maribank, BDO** (seeded). Each: name, account name, masked account no., **QR image upload**, instructions, `available_online`, `available_in_store`, sort order, active. [1A] | M |
| FR-PAY-03 | **Payment rules** (see [D-07](#17-decision-log), updated D-71): online orders (pickup **and** delivery) and staff New Order require a **minimum downpayment** = `min_downpayment_amount` (default ₱500, owner-configurable), capped at the order total; partial/downpayment payments are allowed and the order stays `awaiting_payment` until staff-verified payments reach the minimum (then it auto-confirms with shelf code). **Minimum downpayment is a hard confirmation guard (D-80):** no override can confirm an `awaiting_payment` order below the minimum; enforced in `set_order_status` and an `orders` trigger (cash-on-pickup preference creates no payment and cannot bypass it). [1A rules / 2 storefront] | M |
| FR-PAY-04 | **Verification queue** (Owner/Cashier): proof preview, amount vs due, method, ref no.; **duplicate reference warning** across all payments; Verify / Reject (reason). [1A] | M |
| FR-PAY-05 | Payment status derived from verified payments vs total: `unpaid`, `partially_paid`, `paid`, `overpaid`, `refunded`. [1A] | M |
| FR-PAY-06 | Staff-recorded cash payments are auto-verified; staff-recorded e-wallet/bank payments are verified on save by the recording staff (they confirm they checked the app). [1A] | M |
| FR-PAY-07 | Unpaid website orders **auto-expire** after `unpaid_expiry_hours` (24; Peak Mode 6) → `expired`, capacity released, email. Orders with a pending *balance request* never auto-expire. [2] | M |
| FR-PAY-08 | Customer pays (initial or balance) from the **payment page / tracker**: choose method → QR + exact amount + Order No. → upload screenshot + ref no. [2] | M |
| FR-PAY-09 | **Customer payment preference on tracker**: in addition to online methods, the tracker offers **Cash on Delivery** (delivery orders) or **Cash on Pickup** (pickup orders) — stored on `orders.payment_intent` (+ timestamp/event) with no payment row, reference or screenshot required. The preference is informational and may be left unspecified; staff/rider can still confirm cash later. Online submission updates the preference to `online`; pickup↔delivery conversion converts cash preferences accordingly. **D-81 guard:** while an `awaiting_payment` order still needs its minimum downpayment verified (`amount_paid < min_payment_required`), the customer must pay the downpayment via QR (upload reference) or pay directly at the store for staff to record — the cash preference is hidden/blocked in UI, server action and DB trigger; cash on pickup/delivery remains available for the remaining balance after the downpayment confirms the order. | M |
| FR-PAY-11 | **[PARKED — Phase 5] Online payment gateway — PayMongo Hosted Checkout API (planned, not implemented)**: optional hosted-checkout flow to pay a downpayment/balance online with webhook confirmation while keeping manual QR + staff verification as fallback. Design, guards and open owner decisions documented in [§7.16](#716-future-payment-gateway--paymongo-hosted-checkout-api-parked--phase-5). Do not start without owner approval. [D-84] | S (parked) |
| FR-PAY-10 | **Confirm cash on scan / order view**: Owner/Cashier can confirm a full-balance cash payment from `/q/SH-…` (scanning the order QR), `/staff/orders/[id]`, or staff Record payment. Confirmation uses `confirm_cash_payment` / `record_staff_payment`: creates an auto-verified Cash payment, links an open cash session and writes the cash-movement hook when present, recalculates order totals, updates `payment_intent` to cash, and logs events/scan. For delivery orders, cash confirmation is blocked while the rider holds unremitted COD (verify the rider remittance first). Pickup orders that are Ready and settled show a **Complete pickup** action on the scan quick view. | M |

### 7.6 Custom Orders & Quotes — `CUS` [Phase 3]

| ID | Requirement | Pri |
|---|---|---|
| FR-CUS-01 | Customer starts from a **pre-made product** ("Customize this") or **Build your own** (choose size tier). | M |
| FR-CUS-02 | **Option groups** configured by Owner (Main flower, Flower color, Wrapper type, Wrapper color, Ribbon, Fillers, Add-ons). Customer picks options, uploads reference photos, writes notes. **No price shown; every custom order requires a quote.** | M |
| FR-CUS-03 | Order created as `quote_pending`; staff open it, adjust recipe & items, set **final price and delivery fee (if delivery)**, message, expiry (`quote_expiry_hours`, 24) → **Send Quote** (email + tracker). | M |
| FR-CUS-04 | Customer on tracker: **Accept** → `awaiting_payment` (payment rules FR-PAY-03 apply) / **Request changes** (note → back to `quote_pending`) / **Decline** → `cancelled`. Expired quote → `cancelled`. | M |
| FR-CUS-05 | Quotes are versioned (v1, v2…); accepted version locks the lines. | M |
| FR-CUS-06 | Staff can also create quotes for FB customers (same flow; send link via Messenger). | S |
| FR-CUS-07 | Owner can **enable/disable the entire custom order request & quote feature** (`custom_orders_enabled`, default on). When off, the storefront Custom builder/nav links/product customize prompt and staff “Save as custom quote” creation are hidden/blocked at app + DB level; existing quote-stage orders can still be quoted/answered so nothing is stranded. [D-80] | M |

**Implementation (D-78):** public `/customize` starts from a premade customizable product ("Customize this" on the product page) or **Build your own** with size tiers (`Small`/`Medium`/`Large`/`Extra Large`); no prices are shown. Owner-configured option groups/options live at `/admin/storefront/options` (seeded with Main flower, Flower color, Wrapper type, Wrapper color, Ribbon, Fillers, Add-ons). Contacts, fulfillment, branch/date/slot, map pin, notes and reference photos follow the same checkout validation/OTP/capacity rules; `place_custom_request` creates a `quote_pending` order with unpriced draft lines, options snapshot, reference attachments and recipe prefill. Staff adjust lines/recipe/prices in the order view's **Custom quote** editor (add/remove items, set delivery fee, message, expiry), then **Send Quote** creates versioned `quotes` rows with a locked snapshot (`items_snapshot`), sets delivery fee/total/expiry, and queues the `quote_sent` email. Customers respond on the tracker (Accept → `awaiting_payment` with FR-PAY-03 minimum downpayment and unpaid expiry; Request changes → `quote_pending`; Decline → `cancelled`). Accepting locks the accepted version's order lines and recipe materials (`order_items.locked_by_quote_id`, `orders.accepted_quote_id`); payments are blocked while `quote_pending`/`quoted`; `expire_quotes()` (15-min timer) expires past-due sent quotes → `cancelled`. Staff can create FB quotes via New Order's **Save as custom quote** option and copy the quote tracking link/message. SQL assertions: `db/tests/20261225000024_custom_orders_quotes.sql`.

**D-80 customization UX/config/payment guards:** Owner `/admin/storefront` has **Enable custom order requests & quotes** (`custom_orders_enabled`, default true); when off, StoreHeader Custom nav, product customize prompt, `/customize` builder, `placeCustomRequestAction`, New Order save-as-quote and any new `quote_pending` order insert are blocked (existing quote-stage orders remain manageable). On product pages the customization option groups are no longer shown inline in the normal cart flow: ordinary purchases only show add-ons/notes; a **Customize this design — request a quote** button opens a prompt with a clear warning that customizations may have a different price, no payment is taken now, staff review/quote is required, plus a visual 5-step workflow (also shown on `/customize` and tracker custom-progress panel with current step). `/admin/storefront/options` existing option groups are collapsible `<details>` cards, and `/customize` option groups are collapsible too. Minimum-downpayment confirmation is now a hard guard (owner/cashier override removed) in SQL `set_order_status` + `trg_orders_confirm_minimum_guard` + `statusGates` UI; cash-on-pickup preference cannot let staff confirm without verified payments ≥ minimum. SQL assertions `db/tests/20261225000028_custom_config_payment_guard.sql`; D71 test updated.

### 7.7 Delivery & Rider Payments — `DLV`

| ID | Requirement | Pri |
|---|---|---|
| FR-DLV-01 | **Riders**: full name, mobile, motorcycle plate no., photo (optional), default rider fee, active. [1B] | M |
| FR-DLV-02 | **Delivery fee is set by staff** per order (fee status `pending` → `set`). Staff-created delivery orders (New Order/Sale/POS) require an explicit customer delivery fee at creation, saved with status `set` and included in the order total/payment; blank or negative input is rejected (explicit `0` is allowed only for intentional free delivery). Setting/changing the fee later rejects blank input and recalculates balance. Quick-pick **fee presets** (name, customer fee, rider fee) from settings. [1A / D-55] | M |
| FR-DLV-03 | **Request balance payment** button (Owner/Cashier): sends balance email (if email exists) and shows "Balance due" on tracker; also copies a Messenger message. Logged on timeline. [1A button / 2 email] | M |
| FR-DLV-04 | **Dispatch board**: deliveries by date → slot (batch color) → branch; assign rider or third-party courier (name, booking ref, fee); bulk print delivery forms. [1B] | M |
| FR-DLV-05 | **Delivery record**: control no. (`DL-…`, assigned on first rider/courier assignment), carrier type (`rider`/`courier`), address + pin, status, `cod_amount` (normally ₱0 — non-zero only via gate override), rider/courier fee, **rider pay status** (`unpaid`/`paid`), payout ref, delivered_at, received by, proof photo (optional). [1B] | M |
| FR-DLV-06 | **Delivery form** (half-letter) with **Rider Claim Stub** ([§9.6](#96-delivery-form-with-rider-claim-stub-half-letter)). [1B] | M |
| FR-DLV-07 | **Pay rider on the spot**: from the delivery (or by scanning the stub QR) → *Pay now* → payout of one delivery from the cash drawer. [1B] | M |
| FR-DLV-08 | **End-of-day rider payout**: choose rider → list of unpaid deliveries → scan/tick stubs → *Pay selected* → one payout record, cash-out from drawer, payout slip printable. [1B] | M |
| FR-DLV-09 | Scanning an already-paid stub shows **"PAID on <date> by <staff>"** in red — prevents double payment. [1B] | M |
| FR-DLV-10 | Rider statements per period (deliveries, fees, payouts). [4] | S |
| FR-DLV-11 | **Map pin**: Leaflet/OpenStreetMap map to drop/drag a pin, "Use my location" button; used in storefront checkout [2] and staff order form [1B]. Delivery form prints a **Google Maps link QR** for the rider. | M |
| FR-DLV-12 | **Rider portal** at `rider.shoppinher.app`: no staff accounts — the rider selects their name and enters a 4–6 digit PIN. First-time PIN setup requires the last 4 digits of the mobile on the rider record; wrong attempts lock the PIN for 15 minutes; the owner can reset a rider's PIN from `/admin/riders` (clears PIN and signs out devices). Riders see active deliveries, cash to collect, cash to remit, fees owed, delivery proof photos, remittances and payout history. | M |
| FR-DLV-13 | **Rider delivery workflow**: rider scans an order (`SH-…`) or delivery stub (`DL-…`) QR in the rider portal. Pickup orders are hard-blocked; third-party courier deliveries are blocked; deliveries assigned to another rider or with no rider can be claimed only after an explicit "confirm with staff" caution checkbox (logged event). Assigned rider can start a ready delivery (`out_for_delivery`, COD snapshot synced) and mark it delivered with at least one proof photo, received-by name and actual cash collected (`collected_amount`); delivery completion still keeps the order balance unpaid until remittance is verified. | M |
| FR-DLV-14 | **Rider remittance workflow**: a rider submits a remittance (`RM-…`) for one or more delivered orders with `collected_amount > 0` from one branch. Cash requires selecting the owner/cashier staff member who received the cash; transfer requires a payment method, reference no. and proof screenshot. Staff verify in the payments queue: cash remittance is verified only by the selected recipient or an owner; verification creates one verified `payments` row per delivery (marked rider-submitted), recalculates order totals, records a cash-in `cash_movements` row for cash when an open cash session exists, and links the remittance. Rejections require a reason and free the deliveries for resubmission. No automatic netting with rider fees: fees are paid separately, and a rider with unremitted COD cannot be paid a rider fee. | M |
| FR-DLV-15 | **Rider fee agreement**: staff may set the customer delivery fee and leave the rider fee blank (or set/change it later). The delivery has `rider_fee_status` (`pending`/`accepted`/`change_requested`) and optional `rider_fee_proposed`/`rider_fee_note`; rider fee is a shop cost and never changes the customer total once the customer fee is `set`. Before pickup, the assigned rider must accept the staff-set fee, or enter/request a different fee; pickup (`rider_start_delivery`) and rider payout (`pay_riders`) require `accepted`. Staff approve rider-requested fees (or set a counter fee, which resets to `pending`) in dispatch/order view. If the customer delivery fee is still `pending` when staff approve a rider-requested fee, the approved amount becomes the customer delivery fee (`delivery_fee_status = 'set'`), totals are recalculated, `refund_due` is raised when already overpaid, and a `delivery_fee_set` event is logged (D-55). If the customer fee is already `set`, approving changes only `deliveries.rider_fee`. Third-party courier fees are accepted directly by staff. | M |
| FR-DLV-16 | **Rider-collected COD settlement status**: when a rider marks a delivery delivered with cash collected, that amount is credited to customer settlement immediately (`orders.rider_collect_due`, `orders.balance` reduced; tracker shows Settled/Paid and hides balance payment). `orders.payment_status` becomes `to_collect_from_rider` while the shop has not yet verified the remittance; staff order/list/dispatch views show **To collect from rider** and the amount. Remittance verification clears `rider_collect_due` and turns status `paid`/`partially_paid`; staff cannot record additional payments above the customer's remaining balance while rider cash is pending. | M |

### 7.8 Storefront — `WEB`

| ID | Requirement | Pri |
|---|---|---|
| FR-WEB-01 | `storefront_mode` setting: `coming_soon` (landing: brand, about, location map, hours, FB/Messenger links) → `catalog_only` (browse products; "Order via Messenger" buttons) → `ordering` (full checkout). [0 / 1A / 2] | M |
| FR-WEB-02 | Pages: Home (hero, featured, seasonal), Shop (by category; filters: price, occasion tag), Product detail, Cart, Checkout, Payment, Tracker, Find my orders, About, Contact/Location, FAQs, Policies (delivery, refund, substitution, privacy). [2] | M |
| FR-WEB-03 | **Checkout steps**: (1) Cart & add-ons → (2) Pickup (branch) or Delivery → date & slot (lead time, capacity) → (3) Buyer: name, mobile, **email + OTP verification** → (4) Delivery: recipient, address, **map pin**, card message → (5) Review: totals (delivery fee shown as "To be confirmed by staff"), policies, privacy consent → **Place order** → Payment page showing amount due now. [2] | M |
| FR-WEB-04 | **Email OTP**: 6-digit code, 10-min expiry, max 5 attempts, resend after 60 s, max 5 codes/hour per email and per IP. Verified device remembered 30 days (signed cookie). Setting `require_email_otp` (default on). [2] | M |
| FR-WEB-05 | Spam protection: Cloudflare Turnstile on checkout/OTP/upload; rate limiting. [2] | M |
| FR-WEB-06 | Mobile-first; Open Graph tags per product for good Facebook link previews. [1A] | M |
| FR-WEB-07 | Announcement banner & Peak Mode messaging. [2] | S |

### 7.9 Order Tracking — `TRK` [Phase 2]

| ID | Requirement | Pri |
|---|---|---|
| FR-TRK-01 | Secret short tracking URL: 12-character Crockford Base32 token (~60 bits, e.g. `7KQ4M2X9P3RT`) issued by a shared SQL/TS helper with uniqueness retry. Canonical host `tracker.shoppinher.app/<token>`; main `shoppinher.app/t/<token>` stays as an alias and `/pay/<token>` opens the payment section. The **code itself** (not only a URL/QR) is shown after checkout on the tracker header + tracking-code panel (copy code/link + QR), on Find my orders result cards, staff Orders cards/search, staff order view and quick view, printed receipt, and every order email (`{{tracking_code}}` + `{{tracking_url}}`); copyable by staff. Public lookups/tracker are rate-limited and PII is masked (D-69, D-73). | M |
| FR-TRK-02 | Mini dashboard: order no., **tracking code**, status timeline, items & customizations, branch & fulfillment date/slot, delivery status, **payment summary** (total, delivery fee or "pending", paid, balance), each payment's status, **Pay balance** (when due), quote Accept/Request changes/Decline. | M |
| FR-TRK-03 | Privacy: masked mobile/address; customer greeted by display name. | M |
| FR-TRK-04 | **Find my orders**: enter email → OTP → list of that email's orders (last 12 months) with tracker links. | M |
| FR-TRK-05 | Staff can rotate an order's token. | C |

### 7.10 Email — `EML`

| ID | Trigger | Auto/Staff | Pri |
|---|---|---|---|
| FR-EML-01 | OTP code | Auto | M [2] |
| FR-EML-02 | Order received (+ amount due now, payment instructions, tracker link) | Auto | M [2] |
| FR-EML-03 | Payment verified / rejected (reason) | Auto | M [1A for staff-encoded with email] |
| FR-EML-04 | **Balance payment request** (delivery fee added or balance due) | **Staff button** | M [1A] |
| FR-EML-05 | Quote sent | Staff action | M [3] |
| FR-EML-06 | Ready for pickup / Out for delivery | Auto (off in Peak Mode minimal-email) | S [2] |
| FR-EML-07 | Cancelled / Expired | Auto | S [2] |

All sends go through `email_outbox` (queued → sent / failed; retries every 5 min up to 6 times). Templates editable with placeholders (`{{order_no}}`, `{{display_name}}`, `{{amount_due}}`, `{{tracking_url}}`, `{{branch_name}}`). Peak Mode "minimal emails" keeps only FR-EML-01..05.

### 7.11 Cash Drawer, Expenses & Cash Advances — `FIN`

| ID | Requirement | Pri |
|---|---|---|
| FR-FIN-01 | **Cash sessions** per branch: open (counted opening cash; suggestion = last closing), automatic cash-ins (cash payments), cash-outs (expenses, purchases, rider payouts, advances), close (counted cash) → expected vs counted → **variance** with required note if ≠ 0. One open session per branch. [1B] | M |
| FR-FIN-02 | **Quick expense** entry (mobile friendly): category, amount, paid-from (cash drawer / GCash / Maribank / BDO / owner's pocket), note, receipt photo. [1B] | M |
| FR-FIN-03 | **Cash advances & withdrawals** — types: `owner_withdrawal` (owner takes cash), `owner_cash_in` (owner adds cash/change fund), `staff_advance` (staff borrows cash), `staff_advance_repayment` (repaid or salary-deducted). Fields: entry no. (`CA-…`), branch, cash session, amount, purpose, **counter-party** (the owner or staff member receiving/giving cash), **recorded_by**, status. [1B] | M |
| FR-FIN-04 | **Two-party acknowledgement**: entry is `recorded` by one person and must be **acknowledged** by the counter-party in the app (e.g., staff logs owner withdrawal → owner taps *Acknowledge*; owner logs staff advance → staff acknowledges). Counter-party can **Dispute** with a note. Unacknowledged entries > 24 h appear on the owner dashboard. [1B] | M |
| FR-FIN-05 | **Immutability**: cash entries, advances, payments and expenses cannot be edited or deleted. Corrections = **Void** (owner, reason) which creates a reversing entry. Every action is in the audit log. [1B] | M |
| FR-FIN-06 | Staff advance **balances** per staff (advances − repayments) visible to owner and to the staff themself. [1B] | M |
| FR-FIN-07 | **Recurring fixed costs** per month (Salary, Internet, Water, Electricity, Rent) with working days (default 26) for P&L pro-rating. [4] | M |
| FR-FIN-08 | **Money accounts** (Cash drawer per branch, GCash, Maribank, BDO) with derived balances and transfers (e.g., cash deposit to BDO). [4] | S |

### 7.12 Staff Mobile Portal & Daily Checklist — `STF` [Phase 1B]

| ID | Requirement | Pri |
|---|---|---|
| FR-STF-01 | `/staff` mobile home (after login): working branch & date; **big buttons** (≥ 56 px, icon + 1–2 words): **Scan**, **New Sale**, **Today's Orders**, **Checklist** (progress ring), **Production** (florists), **Cash** (cashiers). Bottom tab bar with same items. | M |
| FR-STF-02 | Plain-language UI: short English labels, one primary action per screen, confirmation screens with large ✓ / ✗, no tables on mobile (cards only), high contrast, large text. | M |
| FR-STF-03 | **Checklist templates** (Owner or Admin-portal cashier, D-61): per role (and optionally per branch), sections **Opening / During the day / Closing**; items: title, short help text, optional link to the screen that does it, optional **auto-check rule**, optional **photo required**. Templates/items are manageable in `/admin/checklists` (create/edit/delete/activate); template name/role/branch can be edited; deleting a template/item already used by runs is blocked (deactivate instead). | M |
| FR-STF-04 | Each day, a staff member's checklist is generated on first login for the working branch from templates matching their roles (D-61: multi-role staff get one run per matching active template — e.g. cashier + florist both appear and progress combines all items; branch-specific and global templates are additive). Items are ticked manually or auto-ticked by rules; each tick stores time and user. | M |
| FR-STF-05 | **Auto-check rules** (v1): `cash_session_opened`, `cash_session_closed`, `no_pending_verifications`, `todays_tags_printed`, `riders_paid_today`, `no_unacknowledged_advances`, `wastage_logged_today`. | M |
| FR-STF-06 | Owner **Checklist board**: per branch/date, each staff's completion % and unticked items; history. | M |
| FR-STF-07 | **Today's Orders** (mobile): tabs Pickups / Deliveries / Production; cards colored by batch; tap → Order Quick View. | M |

Seed checklist: see [Appendix A.5](#a5-checklist-templates).

### 7.13 QR & Scanning — `SCN`

| ID | Requirement | Pri |
|---|---|---|
| FR-SCN-01 | All QR codes encode `https://<site>/q/<CODE>` so they work with any phone camera. [1A] | M |
| FR-SCN-02 | `/q/<CODE>` routing: **staff signed in** → open the object (order quick view, delivery/stub, unit, variant); **public** → SKU/unit → product page; order/delivery/payment codes → neutral "Shoppinher – for store use" page (no data). [1A] | M |
| FR-SCN-03 | In-app **Scan** screen: continuous camera scanning, torch toggle, beep/vibrate on read, manual code entry fallback; action depends on context (Scan screen → open; Mobile Sale → add to cart; Rider payout → tick stub; Transfer → add unit). [1A] | M |
| FR-SCN-04 | Any search box accepts **USB/Bluetooth scanner** input (keyboard wedge) and recognizes codes by format. [1A] | M |
| FR-SCN-05 | Every scan that changes data is logged (who, what, where). [1A] | M |

### 7.14 Reports — `RPT`

| ID | Report | Pri |
|---|---|---|
| FR-RPT-01 | **Dashboard**: per branch — orders by status, today's pickups/deliveries by batch, awaiting verification, delivery fees pending, balance due, low stock, unpaid riders, unacknowledged advances, gate overrides today, checklist completion. Implemented at `/admin` (D-62) with owner-only today's sales KPI linking to `/admin/reports?preset=today`. [1B / D-62] | M |
| FR-RPT-02 | **Sales report & analytics** (per branch/all, date range presets or custom, owner-only at `/admin/reports`): sales by source, by payment method, by category; discounts/overrides; refunds; profit summary and product/category margins; CSV export of completed orders (D-56). [1B / D-56] | M |
| FR-RPT-03 | **Cash Session Report**: opening, cash-ins, cash-outs by type, expected, counted, variance. Implemented at `/staff/cash/history/[id]` with grouped movement totals + link from cash history (D-62). [1B / D-62] | M |
| FR-RPT-04 | **Daily & Monthly P&L** (replaces Excel): sales by channel, COGS (materials consumed + unit/add-on costs), gross profit & margin, variable expenses, pro-rated fixed overhead, net operating profit & margin, wastage cost; Excel/CSV export. Daily sales + product/category gross margin + CSV export are available now in the owner reports page (D-56); recurring costs, expenses, overhead and net P&L remain Phase 4. [4] | M |
| FR-RPT-05 | **Sales analysis**: top products/variants, average order value, sales by slot/day/branch, YoY peak dates. Top products/variants by sales/margin, average order value and daily/branch views are available now in the owner reports page (D-56); slot and YoY analytics remain later. [4] | S |
| FR-RPT-06 | **Inventory**: on-hand & value, usage, wastage, display pieces aging (days in stock). [4] | S |
| FR-RPT-07 | **Staff advances** and **rider payouts** statements. [4] | S |
| FR-RPT-08 | **[PLANNED — Phase 4-2] Maker attribution per bouquet/item**: record who crafted each made-to-order order item (`order_items.made_by`, `made_at`) at Mark Ready (with explicit maker selection when staff mark on behalf of a florist), while retaining encoder attribution (`orders.created_by`), status actor events (`order_events.actor_user_id`), display-unit maker (`product_units.produced_by`) and generic-label assigner (`sku_labels.assigned_by`). No fake/guessed backfill for historical rows; unattributed legacy rows shown separately. [D-85] | S (planned) |
| FR-RPT-09 | **[PLANNED — Phase 4-2] Owner Staff productivity page** (`/admin/productivity`, owner-only): date-range presets/custom (Asia/Manila), branch and staff filters; KPI cards (bouquets crafted, orders encoded, display units produced, average production turnaround, on-time Ready %, rework/undo Ready count); per-staff cards/table with role/branch, metrics, last activity; unattributed bucket; CSV export. [D-85] | S (planned) |
| FR-RPT-10 | **[PLANNED — Phase 4-2, optional/gimmick] Opt-in “Crafted by <first name + last initial>”** customer-facing attribution on tracker after Ready/Completed and optionally receipt/handoff card, controlled by owner setting `show_maker_on_tracker` (default off), first name only, never exposing productivity metrics. [D-85] | C (planned) |

### 7.15 Settings, Users & Audit — `SET`

| ID | Requirement | Pri |
|---|---|---|
| FR-SET-01 | Shop profile: name, logo, contact, FB page & Messenger links, store hours. [0] | M |
| FR-SET-02 | **Branches** CRUD (code, name, address, contact, pop-up dates, accepts online pickup). [1A] | M |
| FR-SET-03 | **Staff users**: invite by email, roles (multi), branches, activate/deactivate; owners can create single-use password reset links for any active staff member (48 h token, older unused links invalidated, password change signs out all sessions). Root-only `shoppinher-ops glassbreak [email] [full name] [--branch CODE]` creates/resets a glassbreak owner superuser (owner role, all active branches) with a generated password printed once. [0 / D-77] | M |
| FR-SET-04 | **Time slots** (letter, label, start/end, color, sort). [1A] | M |
| FR-SET-05 | Business rules ([§11.4](#114-settings-keys--defaults)), Peak Mode toggle, payment methods & QR images, delivery fee presets, email templates, checklist templates. [1A–1B] | M |
| FR-SET-06 | **Audit log viewer** (owner): filter by table, user, date, record. [1A] | M |

### 7.16 Future payment gateway — PayMongo Hosted Checkout API (PARKED — Phase 5)

**Status: PARKED (D-84). Not implemented, not scheduled, and no dependency/env keys/migration installed yet.** Manual QR payment methods with customer reference + staff verification (FR-PAY-02/04/08) remain the production flow (D-05). Documented here so the option is understood and ready if the owner later approves it.

**What PayMongo Hosted Checkout API would give us**
- PayMongo creates a hosted checkout page/session; customers pay via supported methods (e.g. cards, GCash, Maya, QR Ph, GrabPay — exact list confirmed at implementation/merchant onboarding) without card data touching our server (reduces PCI scope).
- We create a Checkout Session server-side via PayMongo REST API (no SDK required; server-only `fetch` using a secret key) and redirect the customer to the returned `checkout_url`.
- PayMongo sends signed webhook events; we verify the signature and record a verified payment through a dedicated SQL function, letting the existing payment trigger recalculate totals, auto-confirm at minimum downpayment, and queue the existing `payment_verified` email.

**Planned flow (if unparked)**
1. Customer chooses “Pay online (PayMongo)” on the tracker for the minimum downpayment or full/remaining balance; server action enforces all existing rules (verified/unpaid balances, minimum downpayment, quote stage blocks, expiry, branch access, rate limits/Turnstile).
2. Server creates a persisted checkout session row (planned `payment_checkout_sessions` or equivalent: order_id, provider, provider_session_id, purpose `downpayment|balance|full`, amount in centavos, currency PHP, status `pending|paid|expired|failed|cancelled`, checkout_url, expires_at, raw metadata snapshot, created_by) with `audit_trigger` and immutable guards; amount is recomputed from the order server-side and sent to PayMongo as **integer centavos** (PHP).
3. Server redirects to PayMongo `checkout_url` with `success_url`/`cancel_url` back to the canonical customer tracker (`/t/<token>?payment=success|cancelled`) and metadata containing only order id/session id/purpose (no customer PII). Client never receives the secret key.
4. Public `POST /api/webhooks/paymongo` route receives raw body, verifies `Paymongo-Signature` HMAC using `PAYMONGO_WEBHOOK_SECRET` in constant time, rejects stale/replayed timestamps, and handles `checkout_session.payment.paid` / payment paid/expired events idempotently. It re-fetches/validates the checkout session/payment from PayMongo with the secret key and compares amount/currency/order reference before recording anything (never trust webhook payload amounts alone).
5. Payment recording calls a new SQL function that inserts one verified `payments` row per paid checkout session with a deterministic idempotency key/provider reference, links the payment to the order/branch, logs an order event/audit row, marks the session paid, and recalculates totals → existing trigger auto-confirms/queues email exactly like a staff-verified payment. Duplicate webhooks are no-ops.
6. A cron job/reconciliation endpoint expires stale pending sessions and reconciles sessions whose webhook was missed (poll PayMongo by session id); admin Payments page/mobile shows gateway payments distinctly (`provider`/reference), with manual refunds still via existing negative payment flow (provider refund API can be a later enhancement); manual QR upload/verify remains available as fallback.
7. Planned env/settings (not added yet): `PAYMONGO_SECRET_KEY`, `PAYMONGO_WEBHOOK_SECRET`, optional `PAYMONGO_PUBLIC_KEY`; settings `paymongo_enabled` (default false) and maybe `paymongo_checkout_methods`/expiry. Storefront/tracker button only shows when enabled + configured. Test/sandbox keys must be verified before production live keys; webhook endpoint must be reachable and documented in DEPLOYMENT/OPERATIONS.

**Security/compliance guardrails for implementation**
- Secret key and webhook secret only in server env (`/etc/shoppinher/app.env`), never in client bundles/logs/docs/commits; redact in audit/log output.
- No amount/currency/order id trusted from client; revalidate all server-side and compare signed provider data + API fetch before marking paid.
- Webhook signature verification uses raw request body (not parsed JSON), constant-time compare, timestamp tolerance, idempotency by provider event/session/payment id.
- Rate-limit checkout creation and webhook handling; keep Turnstile/rate limits on public initiation; CSRF/cookie rules unchanged; no card data stored; customer PII not placed in provider metadata; receipts remain **Acknowledgement Receipt / not an official BIR receipt**.
- Payment rules must remain identical: minimum downpayment hard guard, quote-stage payment block, cash-pickup guard, auto-confirm only when verified net payments ≥ min, refunds/reversals only via owner rules.

**Open owner decisions before unparking (I-16)**
- PayMongo merchant account/KYC completed; business/document requirements; test vs live keys; supported payment methods to enable and their MDR/fees; whether gateway is allowed for downpayment only, balance/full, or both; how gateway fees are recorded (expense vs net); refund/cancellation policy and whether provider refund API is required in v1; webhook endpoint/Cloudflare exposure confirmation; email/SMS receipt wording; cutover/fallback behavior if PayMongo is down.

**Deliberately not done now:** no PayMongo/Maya SDK or package installed; no API keys added to `.env.example`/production env; no schema migration; no checkout/webhook/cron code; no UI button. Leave parked until owner explicitly approves Phase 5 work.

### 7.17 Planned Phase 4-2 — Staff productivity & bouquet maker attribution (PLANNED — not implemented)

**Status: PLANNED (D-85). No code/migration/UI exists yet; this is the agreed design/brainstorm for Phase 4-2 (after Phase 4-1 finance & analytics).** Existing data already partially captures attribution: `orders.created_by` = staff who encoded the order, `order_events.actor_user_id` = who clicked status transitions (Start production / Mark Ready / undo / complete), `product_units.produced_by` = who produced display units, `sku_labels.assigned_by` = who assigned generic labels, `material_movements.created_by` = who logged stock movements, checklist run item actor = who completed checklist items. The missing core piece is **per-bouquet maker attribution for made-to-order items**.

**Owner request / idea (2026-12-22)**
- For each bouquet made, record **who made it** (the florist/craftsman), in addition to who **encoded** the order (cashier/owner).
- Purpose: auditing/traceability and staff productivity tracking (owner admin side), filterable by date range/branch; later used by the owner for productivity review.
- Optional gimmick: customer-facing “Crafted by hand by our florist <Name>” on tracker/receipt/handoff/tag/social shoutout.

**Brainstormed use cases**
1. **Operational accountability/audit** — when a customer reports a quality/design issue, the owner knows who made the item, who encoded it, who started/finished production, and who fulfilled it.
2. **Productivity & workload balance** — bouquets made per florist per day/week/month; compare workload during Valentine's/peak and rebalance assignment; spot bottlenecks (e.g. long Ready turnaround).
3. **Quality/rework insight** — count Undo Ready/rework events and on-time Ready percentage per staff/team; use constructively, not as an automatic punitive score.
4. **Sales/encoding activity** — orders encoded and value by cashier/owner (not purely florist output; keep separate metrics so roles are compared fairly).
5. **Production planning & training** — average confirmed/start→Ready duration by product/variant and maker; identify where training/time is needed; support forecast/staffing.
6. **Recognition/marketing** — top crafters, “Crafted by” provenance card, thank-you/Instagram features, customer trust (“handcrafted by <florist>”); internal team shoutouts.
7. **Inventory/consumption accountability** — cross-reference materials consumed/wastage logged by staff with products made (existing ledger actor columns).

**Phase 4-2 implementation plan (slices)**
- **4-2a — Attribution capture (schema + workflow + tests):**
  - Migration (planned filename `YYYYMMDDHHMMSS_staff_productivity_maker.sql`): add `order_items.made_by uuid references staff_profiles(user_id) on delete set null`, `made_at timestamptz`, optional `made_by_name_snap text` if staff records can change; indexes on `(made_by, made_at)`; audit triggers already cover `order_items` (verify) + `order_events` rows for attribution changes. No destructive changes.
  - Capture on Mark Ready: `set_order_status` (or a dedicated SQL function called inside it) sets `made_by`/`made_at` for active made-to-order items when transitioning to `ready` if not already attributed; record `order_events` `item_made`/existing status event actor (who clicked vs who made); explicit maker selection in Mark Ready dialog: default current logged-in staff, owner/cashier may choose another active florist/branch staff when marking on another's behalf; florist defaults to self. Undo Ready does not erase the audited event history; redo/remake rules documented (v1 keeps latest `made_by`/`made_at`, event log retains all clicks).
  - Backfill: only derive historical made_by where unambiguous from existing `order_events` `status_changed` → `ready` actor for active made-to-order items (single actor); otherwise leave null → “Unattributed” bucket. Never guess.
  - Other attribution surfaces already present: `orders.created_by` (encoder), `product_units.produced_by`, `sku_labels.assigned_by`, `material_movements.created_by`, `order_events.actor_user_id`; no duplicate tables.
  - Tests: SQL assertions (ready sets made_by/made_at, explicit florist selection, undo/redo event behavior, inactive/I-beam branch checks, legacy null stays null, no cross-branch staff selection), pure domain maker-selection validation + Vitest.
- **4-2b — Owner Productivity page (`/admin/productivity`):**
  - Owner-only (`requireOwner`), Admin nav + dashboard overview card; no access for cashier/florist (or optional later “my stats” if owner approves).
  - Filters: date range presets (`Today`, `Last 7 days`, `This month`, `Last month`, `Custom from/to`), branch selector (All branches/one branch), optional staff/role filter; dates in Asia/Manila.
  - KPI cards: bouquets crafted (made_to_order item qty where made_by not null), orders encoded (orders.created_by in range), display units produced (`product_units.produced_by`), generic labels assigned (`sku_labels.assigned_by`), average production turnaround (first Start production/confirmed → first Ready), on-time Ready % (ready_at before fulfillment date slot end; define exact rule), rework count (Ready→In production/remove item events).
  - Per-staff cards/table: staff name/roles/branches/active, orders encoded (count/value), bouquets made (lines/qty), units produced, labels assigned, avg turnaround, on-time %, last attributed activity; include **Unattributed** bucket for legacy/missing maker rows; never hide zero-activity staff (filterable).
  - CSV export (`/admin/productivity/export`) with same filters and metric definitions disclosed on page.
  - Performance: single parametrized SQL/data loader with indexes; avoid N+1 per staff; timezone-safe date bucketing; voided items excluded; add-ons listed separately from crafted bouquets; amounts are order value for reference only (not a performance rank).
- **4-2c — Optional customer “Crafted by” gimmick (owner opt-in):**
  - Setting `show_maker_on_tracker` (default false) + optional wording setting; display “Crafted by hand by <First name + last initial>” only when `made_by` is set and order is Ready/Completed (not before production), first name + last initial only (privacy), no productivity stats; optional receipt/order form/handoff card line; no tag printing change (tags are printed before maker assignment; could add later to receipt/handoff card).
  - Consent/privacy consideration and copy; owner can toggle off.
- **Verification plan:** local lint/typecheck/test/build; SQL assertions; seeded scratch DB with attributed orders across 2 branches/dates; productivity numbers cross-checked against SQL; headless Edge checks for filters/cards/export; production deploy + doctor/health; physical phone visual.

**Open owner decisions before implementation**
1. When owner/cashier marks Ready on behalf of a florist, should the dialog require choosing a maker vs default to self? (Recommended: explicit maker selector with self default; owner/cashier can pick another branch staff.)
2. One maker per order item line vs split quantities among multiple florists (recommended v1: single maker per line; add-ons/counted items listed separately).
3. Which metrics matter most for “productivity”: bouquets made/qty, average production time, on-time readiness, rework count, orders encoded? (Recommended: all shown separately, no single composite score initially.)
4. Should encoded-order sales value appear for cashiers/owners? (Recommended: display as context, not compared against florist output.)
5. On-time definition cutoff (slot end time on fulfillment date vs end of day) — recommended slot end time Asia/Manila.
6. Whether customer-facing “Crafted by” is enabled (default off) and whether first name + last initial is acceptable.
7. Owner-only vs staff can see their own productivity (recommended owner-only in v1; optional self view later).

---

## 8. Key Workflows

### 8.1 Website delivery order (pre-made) — fee set later [Phase 2]

```mermaid
sequenceDiagram
  actor C as Customer
  participant W as Web app
  participant S as Staff
  participant E as Email
  C->>W: Checkout - delivery, slot, map pin, email OTP
  W-->>C: Payment page - items total due now, delivery fee pending
  W->>E: Order received + tracking link
  C->>W: Pay via GCash/Maribank/BDO QR, submit ref no. + screenshot
  S->>W: Verify payment - order confirmed, shelf code assigned
  W->>E: Payment verified
  S->>W: Set delivery fee - balance = fee
  S->>W: Request balance payment
  W->>E: Balance request + tracking link
  C->>W: Pay balance on tracker
  S->>W: Verify - balance 0
  S->>W: Assign rider, print delivery form, Out for delivery
```

If staff set the fee **before** the customer pays, the payment page simply shows items + fee as one amount.

### 8.2 Website pickup order [Phase 2]
Checkout (pickup branch, date/slot) → pay ≥ 50% (or full) → verified → `confirmed` → florist *Ready* → customer arrives → scan tag → collect balance → *Completed*.

### 8.3 Custom order [Phase 3]
Customize/Build your own → checkout details → `quote_pending` → staff set lines, price, delivery fee → *Send Quote* → customer Accept → payment rules → normal flow.

### 8.4 Facebook / phone order [Phase 1A]
Staff → New Order (source Facebook) → items, buyer, recipient, date/slot, address (+pin), card message → record payment from Messenger screenshot (verify) → set delivery fee → *Copy Messenger message* (summary + balance + tracker link) → paste in Messenger.

### 8.5 Walk-in sale on a phone [Phase 1A/1B]
Staff → **New Sale** → scan bouquet unit QR / add-on SKU QR → (optional customer) → Cash/GCash/Maribank/BDO → **Complete** → unit marked sold, stock updated, sale in cash session.

### 8.6 Making display bouquets [Phase 1B]
Florist → Production → **Make for display** → variant + qty → confirm/adjust materials → system creates units → **print unit labels** → stick on each piece → place on display.

### 8.7 Production & fulfillment [Phase 1A]
Production queue (date → slot color → shelf code) → *Start* → *Ready* (consumes materials or scan display unit to fulfill) → print/attach tag (one per item) → shelf by batch color → pickup: scan → collect balance → *Completed*; delivery: dispatch → *Out for delivery* → signed delivery copy returns → *Completed*.

### 8.8 Rider payment [Phase 1B]
- **On the spot**: rider returns → staff scans stub → *Pay now* → cash-out → stub stamped "PAID".
- **End of day**: Rider Payouts → rider → scan all stubs → *Pay selected* → payout slip printed, rider signs.

### 8.9 Cash advance [Phase 1B]
Owner asks for ₱2,000 from the drawer → cashier logs `owner_withdrawal` (purpose) → cash session expected cash drops → owner receives notification on dashboard → **Acknowledge**. Staff asks for ₱500 advance → owner (or cashier) logs `staff_advance` → staff acknowledges on phone → balance tracked until `staff_advance_repayment`.

### 8.10 Daily routine [Phase 1B]
Login → choose branch → checklist (Opening) → work via Scan/New Sale/Today's Orders → checklist (Closing) → close cash session → owner reviews checklist board & cash report.

### 8.11 Valentine's Day with a pop-up branch [Phase 1B]
1. Owner creates branch **POP1** (active Feb 12–15), assigns staff, enables **Peak Mode**, sets slot capacities.
2. Materials forecast for Feb 13–14 → purchase list → restock.
3. MAIN produces display bouquets (unit labels) → **transfer** to POP1 by scanning.
4. POP1 opens its own cash session; sells via Mobile Sale; takes pickup orders at POP1.
5. Pre-orders: production by batch color, tags printed per batch, dispatch by slot.
6. Close: POP1 cash session closed; remaining units transferred back; wastage logged.

---

## 9. Identifiers, QR Codes, Tags & Printouts

### 9.1 Identifier formats

| Object | Format | Example | Counter scope |
|---|---|---|---|
| Order | `SH-YYMMDD-NNN` (date = creation, Asia/Manila; 3 digits, grows to 4 after 999) | `SH-270210-042` | per day, all branches & sources |
| Shelf code (on tag) | `{slot letter}-{NN}` | `B-17` | per branch + fulfillment date |
| Variant SKU | `{CAT}-{PPPP}-{VV}` | `DF-0007-02` | product no. per category; variant no. per product |
| Display unit | `PU-YYMMDD-NNNN` | `PU-270212-0031` | per day |
| Delivery control | `DL-YYMMDD-NNN` (date of first dispatch assignment) | `DL-270214-017` | per day |
| Payment | `PY-YYMMDD-NNNN` | `PY-270210-0108` | per day |
| Cash advance | `CA-YYMMDD-NNN` | `CA-270214-003` | per day |
| Transfer | `TR-YYMMDD-NNN` | `TR-270213-002` | per day |
| Generic SKU label | `SL-YYMMDD-NNNN` | `SL-270210-0031` | per day |
| Rider payout | `RP-YYMMDD-NNN` | `RP-270214-003` | per day |
| Rider remittance | `RM-YYMMDD-NNN` | `RM-270214-004` | per day |

All counters come from a single Postgres function `next_code(scope, key)` using a row-locked `counters` table — no duplicates under load. Codes are uppercase, digits only after the prefix, recognized by regex:
`^(SH|DL|PU|PY|CA|TR|SL|RP|RM)-\d{6}-\d{n,}$` where *n* is the minimum width above (sequence grows beyond it, never truncates), and SKU `^[A-Z]{2}-\d{4}-\d{2}$` (category codes `SH`, `DL`, `PU`, `PY`, `CA`, `TR`, `SL`, `RP`, `RM` reserved). Implemented in `src/lib/domain/codes.ts` (format/parse) and SQL `next_code()` (issue).

**Why the batch is not in the Order No. (answer to "should we include a batch number?")**: the Order No. must never change, but an order's date/slot (its batch) can be rescheduled. Instead the **tag** carries the batch (color + letter) and a short **shelf code** (`B-17`) that is unique for that branch and day and is reassigned — with a "Tag outdated → reprint" flag — if the order is rescheduled.

### 9.2 In-store lookup system (batch colors + shelf codes)

- **Batch = fulfillment date + time slot.** Each slot has a letter and color (defaults, editable):

| Slot | Time | Color |
|---|---|---|
| **A** | 8:00–11:00 AM | 🔵 Blue `#2563EB` |
| **B** | 11:00 AM–2:00 PM | 🟡 Yellow `#FACC15` |
| **C** | 2:00–5:00 PM | 🟢 Green `#16A34A` |
| **D** | 5:00–8:00 PM | 🩷 Pink `#EC4899` |
| **O** | Open time (flexible) — default selection | ⚪ Neutral `#6B5B63` |

- **Open time** is seeded with `sort_order = 0` so it is the first/default delivery/pickup time in New Order, Sale/POS and rescheduling forms.
- **Shelving**: one shelf/bin zone per color; within a zone, tags sorted by shelf number. Pickup/delivery orders share the zone; tag shows **PICKUP** or **DELIVERY** in a black box.
- **Finding an order**: scan the customer's tracker QR/Order No., or ask the name → system shows `B-17` → go to the yellow zone, item 17.
- Works without a color printer: the big letter is always printed; color is a bonus.

### 9.3 Print media & approach

- **All documents: half-letter 5.5 × 8.5 in, portrait.** Labels: half-letter **sticker paper**, printed as a grid. Any inkjet/laser printer that takes half-letter (color inkjet recommended for batch colors).
- **Label paper exception (D-39):** SKU/unit label sheets may be printed on a user-selected standard paper size — half-letter 5.5×8.5 in, Letter 8.5×11 in, Folio 8.5×13 in, or A4 210×297 mm. The same fixed-size labels are **tiled** to fill the printable area of the chosen sheet. Every label has a dashed cut border and every QR code has a dashed **cutout outline** so labels/QRs can be trimmed cleanly.
- Print from dedicated routes (`/print/...`) with CSS `@page { size: 5.5in 8.5in; margin: 0.25in }`; bulk print = one sheet after another. Label grids support **"start at position N"** to reuse partly used sticker sheets.
- QR codes ≥ 0.8 in, error correction level M, with the code printed in text below.
- Every print is logged (who, what, copies); reprints marked "REPRINT".
- **Bulk print entry points (D-72):** Production hub `/staff/production` has a **Print by batch** section per branch/date/time slot with **Print tags** (`/print/tags?date=…&slot=…`, all non-cancelled orders with shelf codes) and **Order forms** (`/print/order-form?date=…&slot=…`, all active fulfillment orders `confirmed`/`in_production`/`ready`/`out_for_delivery`, one half-letter sheet each). Dispatch **Day schedule** bulk-prints delivery forms (`/print/delivery-form?date=…&slot=…`). `/print` is the print center linking these entry points.

| Document | Layout | Trigger |
|---|---|---|
| Order tag | 8 per sheet (2 × 4), 2.5 × 2.0 in each | Confirm / reprint / bulk by batch |
| Unit label (display piece) | 18 per sheet (3 × 6) | Make for display |
| SKU label | 18 per sheet (3 × 6) | Product page / bulk |
| Acknowledgement Receipt | 1 per page | Payment / sale |
| Order form (production) | 1 per page | Order detail / bulk by batch |
| Delivery form + rider claim stub | 1 per page | Dispatch |
| Batch production sheet | list | Production queue |
| Rider payout slip | 1 per page | Payout |
| Transfer slip | 1 per page | Transfer |
| Paper fallback order form | blank form | Outage kit |

### 9.4 Order tag (2.5 × 2.0 in, one per item)

```
┌──────────────────────────────────┐
│███ B  11AM–2PM ███████  FEB 14 ███│ ← batch color band, letter, slot, date
│  B-17                  ┌───────┐ │ ← shelf code (very large)
│  SH-270210-042         │  QR   │ │ ← order no. + QR (/q/SH-270210-042)
│  [DELIVERY]  MAIN      │       │ │ ← type + branch
│  Maria S. → Juan D.    └───────┘ │ ← buyer display name → recipient
│  Item 1/2  L.Rose 1 doz          │
│  BAL ₱0.00                       │ ← balance due at print time
└──────────────────────────────────┘
```

### 9.5 Acknowledgement Receipt (half-letter)

Shop logo, branch address & contact · **"ACKNOWLEDGEMENT RECEIPT — This is not an official receipt."** · Order No., date/time, cashier, source · items (qty × price; overrides shown as discount with reason) · subtotal, delivery fee, discount, total · payments (method, ref no., amount) · balance · fulfillment (branch, date, slot, type) · tracker QR · policies footer.

### 9.6 Delivery form with rider claim stub (half-letter)

```
┌──────────── DELIVERY COPY (return to shop) ─────────────┐
│ Shoppinher • MAIN         DL-270214-017   [QR DL code]   │
│ Order SH-270210-042  Batch B 11AM–2PM  FEB 14  [B-17]    │
│ RECIPIENT: Juan Dela Cruz   0917 123 4567                │
│ ADDRESS: 12 Rizal St., Brgy. Baybay, Roxas City          │
│ LANDMARK: near chapel                [QR Google Maps]    │
│ ITEMS: 1× L.Rose 1 doz • 1× Chocolate (add-on)           │
│ CARD MESSAGE: attached                                    │
│ COLLECT FROM RECIPIENT: ₱0.00                            │
│ RIDER: R. Santos • ABC-1234 • 0918 xxx xxxx              │
│ Received by: ______________ Time: _____ Sign: _______    │
├ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ✂ cut here ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┤
│ RIDER CLAIM STUB            DL-270214-017  [QR DL code]  │
│ Date: FEB 14   Rider: R. Santos   Plate: ABC-1234        │
│ Delivery fee due to rider: ₱60.00                        │
│ PAID ☐  Date: ______ Paid by: ______ Rider sign: _______ │
└──────────────────────────────────────────────────────────┘
```

- Rider keeps the stub until paid; staff scan the stub QR to pay. The system is the source of truth for paid/unpaid (FR-DLV-09).
- Scanning an already-paid stub blocks payment and shows **“PAID on <date> by <staff>” in red**; the SQL payout function also rejects double payment.
- The rider portal scan accepts order QR (`SH-…`) and DL stub QR (`DL-…`), blocks pickup orders, and requires confirmation-with-staff before claiming an unassigned/other rider's delivery (FR-DLV-12/13).
- No map pin → Google Maps QR omitted.

### 9.7 Order form (production copy, half-letter)
Order No., shelf code, batch color band, fulfillment date/slot/type, items with variant, **recipe quantities**, customizations, reference image thumbnails, card message (full text, to be written/printed on the card), special instructions, florist sign-off. **No prices.**

### 9.8 Unit & SKU labels
- **Variant SKU label:** QR (`/q/<SKU>`), product + variant name, price, SKU. Printed from the catalog for shelves, binders and counted add-ons.
- **Generic tracked SKU label:** QR (`/q/SL-…`) with the `SL-…` code only. Owner/Cashier generate a batch of labels (`SL-YYMMDD-NNNN`, tracked in `sku_labels` as `unassigned` → `assigned`/`void`) inside Catalog & labels and print them in advance. When a florist finishes making a bouquet, they scan an unassigned label in the staff portal, pick an active non-add-on product/variant with a recipe, and the system atomically consumes recipe materials from the branch stock, creates a serialized `product_units` entry (with a `PU-…` unit code and `finished_movements` `produced` row), and assigns the label as the item's inventory QR (D-65). Scanning an assigned label can then add/identify that variant/unit when encoding orders (POS/mobile sale) or open its quick view.
- **Unit label:** QR (`/q/PU-…`), product + variant name, price, unit code, produced date.
- Label sheets are tiled on the selected paper size (half-letter, Letter, Folio or A4) with a dashed cut outline around each label and around each QR code (D-39).

---

## 10. Status Models & Gates

### 10.1 Order status

```mermaid
stateDiagram-v2
  [*] --> quote_pending: website custom
  [*] --> awaiting_payment: website pre-made
  [*] --> confirmed: staff-encoded or POS
  quote_pending --> quoted: staff sends quote
  quoted --> quote_pending: customer requests changes
  quoted --> awaiting_payment: customer accepts
  quoted --> cancelled: declined or expired
  awaiting_payment --> confirmed: minimum verified or staff confirms
  awaiting_payment --> expired: unpaid past expiry
  confirmed --> in_production
  confirmed --> ready
  in_production --> ready
  ready --> in_production: undo Ready
  ready --> out_for_delivery: gate passed
  ready --> completed: pickup, gate passed
  out_for_delivery --> completed: delivered
  out_for_delivery --> ready: failed delivery
  confirmed --> cancelled
  in_production --> cancelled
  ready --> cancelled
  completed --> [*]
  cancelled --> [*]
  expired --> [*]
```

POS take-away sales go `confirmed → completed` in one action.

### 10.2 Transition rules & gates

| Transition | Allowed roles | Gate (must be true) | Side effects |
|---|---|---|---|
| → `confirmed` (website) | auto / Owner, Cashier | Delivery: verified ≥ items total. Pickup: verified ≥ 50% of total — or staff confirms with reason | Shelf code assigned; email |
| → `in_production` | Owner, Cashier, Florist | — | — |
| → `ready` | Owner, Cashier, Florist | Every made-to-order item has materials confirmed (pre-filled) or is fulfilled from a unit | Materials + counted add-ons consumed (per pending item); tag reprint flag if outdated; optional email; UI confirmation dialog required |
| `ready` → `in_production` (Undo Ready) | Owner, Cashier, Florist | No dispatch/completion yet | Reverses recipe + counted add-on consumption via `reverse_order_consumption` (`return`/`returned` rows, items back to pending, `ready_at` cleared); confirmation dialog required |
| `ready` → `out_for_delivery` | Owner, Cashier | Delivery fee status = `set` **and** rider/courier assigned (balance may remain → becomes COD) | Control no. assigned if missing; `cod_amount` = remaining balance; email; confirmation dialog required |
| `ready` → `completed` (pickup) | Owner, Cashier | **Hard guard:** balance = 0 (record payment first; no override) | `completed_at` set; confirmation dialog required |
| `ready` → `out_for_delivery` (rider pickup) | Assigned rider (rider portal) | Delivery fee set; delivery assigned to this rider | Control no. if missing; `cod_amount` = balance; event actor rider |
| `out_for_delivery` → `completed` | Owner, Cashier | — (collect COD from recipient; record payment afterwards) | `completed_at`, delivered_at; COD snapshot retained |
| `out_for_delivery` → `completed` (rider delivery) | Assigned rider (rider portal) | ≥1 delivery proof photo; `collected_amount` 0..balance | `collected_amount`, received_by; order balance remains until remittance verification |
| → `cancelled` | Cashier (no verified payments) / Owner (any) | Reason required | Capacity released; "Refund due" if paid; confirmation dialog required |
| `out_for_delivery` → `completed` | Owner, Cashier | — | `completed_at`/delivered; confirmation dialog required |
| **Gate override** | Owner, Cashier | Reason required (not allowed for pickup balance guard) | Logged in `gate_overrides` + audit; on owner dashboard |

### 10.3 Other status models
- **Payment** (record): `submitted` → `verified` | `rejected`. **Order payment status** (derived): `unpaid` → `partially_paid` → `paid` (`overpaid`), `refunded`.
- **Delivery fee status**: `not_applicable` (pickup) | `pending` → `set`.
- **Delivery**: `pending` → `assigned` → `out_for_delivery` → `delivered` | `failed` (→ `assigned`).
- **Rider pay status**: `unpaid` → `paid` (via payout).
- **Quote**: `draft` → `sent` → `accepted` | `changes_requested` | `declined` | `expired` | `superseded`.
- **Product unit**: `in_stock` → `sold` | `wasted` | `in_transit` (→ `in_stock` at receiving branch).
- **Cash advance**: `recorded` → `acknowledged` | `disputed` (→ `acknowledged` after resolution) ; any → `voided` (owner, reversing entry).
- **Cash session**: `open` → `closed`.

---

## 11. Data Model

PostgreSQL (local service on the Linux VM). Conventions: `id uuid pk default gen_random_uuid()`; `created_at`, `updated_at`, `created_by` on every table; money `numeric(12,2)` (PHP); quantities `numeric(12,3)`; `timestamptz`; business dates computed in **Asia/Manila**; enums as Postgres enums or `text` + check; soft delete via `archived_at` (master data only — transactional rows are never deleted).

### 11.1 Entity-relationship overview

```mermaid
erDiagram
  branches ||--o{ orders : fulfills
  branches ||--o{ cash_sessions : has
  branches ||--o{ product_units : stocks
  categories ||--o{ products : has
  products ||--|{ product_variants : has
  product_variants ||--o{ recipe_items : bom
  materials ||--o{ recipe_items : used_in
  materials ||--o{ material_movements : ledger
  product_variants ||--o{ product_units : produced_as
  product_variants ||--o{ finished_movements : ledger
  customers ||--o{ orders : places
  time_slots ||--o{ orders : batch
  orders ||--|{ order_items : contains
  order_items |o--o| product_units : fulfilled_by
  orders ||--o{ payments : receives
  payment_methods ||--o{ payments : via
  orders ||--o| deliveries : may_have
  riders ||--o{ deliveries : delivers
  rider_payouts ||--o{ deliveries : pays
  orders ||--o{ quotes : may_have
  cash_sessions ||--o{ cash_movements : has
  cash_sessions ||--o{ cash_advances : records
  checklist_templates ||--|{ checklist_items : has
  checklist_runs ||--|{ checklist_run_items : has
```

### 11.2 Tables

#### Platform & organization
| Table | Columns |
|---|---|
| `branches` | code (unique), name, address, phone, is_pop_up, active_from, active_to, accepts_online_pickup, is_active |
| `staff_profiles` | user_id (uuid pk), email (unique, case-insensitive), password_hash (scrypt, null until invite accepted), full_name, mobile, default_branch_id, is_active |
| `staff_roles` | user_id, role (`owner`/`cashier`/`florist`) — PK (user_id, role) |
| `staff_branches` | user_id, branch_id — PK (user_id, branch_id) |
| `staff_sessions` | token_hash (pk, sha-256 of opaque cookie token), user_id, expires_at, created_at |
| `staff_invites` | id, user_id, token_hash (unique), expires_at, used_at, created_at, created_by |
| `settings` | key (pk), value jsonb |
| `counters` | scope, scope_key, last_value — PK (scope, scope_key) |
| `sku_labels` | id, code (`SL-YYMMDD-NNNN`, unique), batch_id, status (`unassigned`/`assigned`/`void`), variant_id (nullable), product_unit_id (nullable), branch_id (nullable), assigned_at, assigned_by, created_at, created_by — generic pre-printed labels tracked from generation through assignment |
| `audit_log` | id bigserial, at, actor_user_id, actor_rider_id (rider actor), actor_kind (`staff`/`customer`/`system`/`rider`), branch_id, table_name, row_id, action, old_data jsonb, new_data jsonb, reason — **insert-only**; `pin_hash`/`password_hash`/`token_hash` redacted |
| `print_log` | document, object_type, object_id, copies, is_reprint, printed_by, branch_id |
| `scan_log` | code, context, result, user_id (staff), rider_id (rider), branch_id |
| `email_templates` | key, name, subject, body, is_active — editable customer email templates with placeholders (`{{order_no}}`, `{{display_name}}`, `{{amount_due}}`, `{{tracking_url}}`, `{{branch_name}}`, `{{code}}`, `{{reason}}`, …) |
| `email_outbox` | to_email, template, payload jsonb, status (`queued`/`sent`/`failed`), attempts, last_error, sent_at, order_id, smtp_account |
| `email_verifications` | email, code_hash (HMAC-SHA256), purpose (`checkout`/`find_orders`), expires_at, attempts, verified_at, ip, user_agent |
| `rate_limits` | bucket, window_start, count — fixed-window DB rate limiting for OTP/lookups/tracker/payment submissions (`hit_rate_limit`) |

#### Catalog
| Table | Columns |
|---|---|
| `categories` | code (2 letters, unique), name, slug, description, image_path, sort_order, is_visible_online, archived_at |
| `products` | category_id (not null), product_no (int, unique per category), name, slug (unique), short_desc, description, is_visible_online, is_available_in_pos, is_customizable, is_addon, is_featured_online, lead_time_hours, available_from, available_to, status, tags text[], is_sold_out |
| `product_images` | product_id, path_full, path_thumb, alt, sort_order, is_primary |
| `product_variants` | product_id, variant_no, sku (unique), name, price, price_max, misc_cost, manual_unit_cost (add-ons), sort_order, is_active |
| `recipe_items` | variant_id, material_id, quantity |
| `option_groups` | name, input_type (`single`/`multi`), is_required, applies_to_category_id (nullable), sort_order, is_active |
| `options` | group_id, name, swatch_hex, image_path, material_id (nullable), sort_order, is_active |
| `time_slots` | letter (unique), label, start_time, end_time, color_hex, color_name, sort_order, is_active |

#### Inventory
| Table | Columns |
|---|---|
| `material_categories` | name, sort_order |
| `materials` | category_id, name, stock_unit, purchase_unit, units_per_purchase, unit_cost, reorder_level, is_perishable, supplier_id, is_active |
| `suppliers` | name, contact, notes |
| `material_movements` | branch_id, material_id, type, qty (±), unit_cost, ref_type, ref_id, reason, occurred_at |
| `purchases`, `purchase_lines` | branch_id, supplier_id, purchased_at, paid_from_account, total, receipt_path, cash_session_id, notes; material_id, qty_purchase_unit, line_cost (append-only, written by `record_purchase`) |
| `product_units` | unit_code (unique), variant_id, branch_id, status, unit_cost, produced_at, produced_by, sold_order_item_id, wasted_reason |
| `finished_movements` | branch_id, variant_id, product_unit_id (nullable), type (`produced`/`received`/`sold`/`wasted`/`adjusted`/`transfer_in`/`transfer_out`/`returned`), qty (±), unit_cost, ref_type, ref_id |
| `stock_transfers`, `stock_transfer_lines` | transfer_no, from_branch_id, to_branch_id, status (`sent`/`received`), sent_by/at, received_by/at; line: material_id / variant_id / product_unit_id, qty |
| `stock_counts`, `stock_count_lines` | branch_id, kind, counted_at, counted_by; item ref, system_qty, counted_qty |

Views: `v_material_stock(branch_id, material_id, qty, value)`, `v_counted_stock(branch_id, variant_id, qty)`, `v_units_in_stock`.

#### Customers & orders
| Table | Columns |
|---|---|
| `customers` | full_name, mobile (normalized `+639…`, unique when present), email (lower, indexed), email_verified_at, fb_name, fb_profile_url, notes, privacy_consent_at |
| `orders` | order_no (unique), branch_id, source (`website`/`facebook`/`walk_in`/`phone`/`other`), customer_id, status, payment_status (`unpaid`/`partially_paid`/`paid`/`overpaid`/`refunded`/`to_collect_from_rider`), fulfillment_type, fulfillment_date, slot_id, shelf_no, tag_printed_at, tag_outdated, recipient_name, recipient_mobile, card_message, special_instructions, subtotal, discount_total, delivery_fee, delivery_fee_status, other_charges, total, amount_paid, balance, rider_collect_due, min_payment_required, tracking_token (unique; 12-char Crockford Base32, checked), expires_at, confirmed_at, ready_at, completed_at, cancelled_at, cancel_reason, refund_due, fb_conversation_url, internal_notes, payment_intent (`unspecified`/`online`/`cash_on_delivery`/`cash_on_pickup`), payment_intent_at, accepted_quote_id |
| `order_items` | order_id, variant_id, product_name_snap, variant_name_snap, sku_snap, qty, catalog_price, unit_price (0 allowed only while `quote_pending`), override_reason, override_note, line_total, unit_cost_snap, fulfillment_mode (`made_to_order`/`from_unit`/`counted`), product_unit_id, is_custom, customization_notes, item_status, locked_by_quote_id |
| `order_item_addons` | order_item_id, addon_variant_id, qty, unit_price, unit_cost_snap |
| `order_item_options` | order_item_id, option_id, option_name_snap |
| `order_item_materials` | order_item_id, material_id, qty (actual; pre-filled from recipe) |
| `attachments` | owner_type, owner_id, path, kind (`reference`/`payment_proof`/`delivery_proof`/`rider_remittance_proof`/`expense_receipt`/`checklist_photo`), uploaded_by (staff), uploaded_by_rider_id (rider)
| `quotes` | order_id, version, items_total, delivery_fee, total, message, status (`draft`/`sent`/`accepted`/`changes_requested`/`declined`/`expired`/`superseded`), items_snapshot jsonb, sent_at, expires_at, responded_at, response_note, created_by; immutable after send except guarded status/response fields |
| `order_events` | order_id, type, from_value, to_value, note, actor_kind (`staff`/`customer`/`system`/`rider`), actor_user_id, actor_rider_id, at |
| `gate_overrides` | order_id, gate, reason, user_id, at |
| `capacity_rules` | branch_id, date, slot_id, max_orders |

#### Payments
| Table | Columns |
|---|---|
| `payment_methods` | code (`cash`/`gcash`/`maribank`/`bdo`), name, account_name, account_no_masked, qr_image_path, instructions, available_online, available_in_store, sort_order, is_active |
| `payments` | payment_no, order_id, branch_id, method_id, kind (`payment`/`refund`), amount, reference_no (indexed), paid_at, status, submitted_by_kind (`staff`/`customer`/`rider`), submitted_by_user_id, submitted_by_rider_id, rider_remittance_id, verified_by, verified_at, rejection_reason, cash_session_id |

#### Delivery
| Table | Columns |
|---|---|
| `riders` | full_name, mobile, plate_no, photo_path, default_fee, is_active, pin_hash (scrypt), pin_set_at, pin_failed_attempts, pin_locked_until |
| `rider_sessions` | token_hash (pk, SHA-256 of opaque rider cookie), rider_id, expires_at, created_at, last_seen_at |
| `delivery_fee_presets` | name, customer_fee, rider_fee, sort_order, is_active |
| `deliveries` | order_id (unique), control_no (unique, nullable until dispatch), carrier_type (internal column; UI says Courier), rider_id, courier_name, courier_ref, address_line, barangay, municipality, landmark, lat, lng, status, cod_amount, rider_fee, rider_fee_status (`pending`/`accepted`/`change_requested`), rider_fee_proposed, rider_fee_note, rider_fee_accepted_at, rider_pay_status, rider_payout_id, dispatched_at, delivered_at, received_by, proof_path, collected_amount (actual COD cash collected by rider) |
| `rider_payouts` | payout_no, rider_id, branch_id, mode (`on_the_spot`/`end_of_day`), total, paid_at, paid_by, cash_session_id |
| `rider_remittances` | remittance_no (`RM-…`), rider_id, branch_id, method_id, recipient_staff_id (required for cash), amount, reference_no, notes, status (`submitted`/`verified`/`rejected`), submitted_at, verified_by, verified_at, rejection_reason, cash_session_id |
| `rider_remittance_items` | remittance_id, delivery_id, amount — one full `collected_amount` per selected delivered order; append-only |

#### Finance
| Table | Columns |
|---|---|
| `money_accounts` | name, kind (`cash_drawer`/`ewallet`/`bank`/`owner`), branch_id (cash drawers), payment_method_id |
| `cash_sessions` | branch_id, status, opened_at, opened_by, opening_cash, closed_at, closed_by, counted_cash, expected_cash, variance, variance_note |
| `cash_movements` | session_id, type (`sale`/`refund`/`expense`/`purchase`/`rider_payout`/`owner_withdrawal`/`owner_cash_in`/`staff_advance`/`staff_advance_repayment`/`adjustment`/`void`), amount (±), ref_type, ref_id, created_by |
| `expense_categories` | name, kind (`variable`/`fixed`), sort_order |
| `expenses` | branch_id, category_id, amount, incurred_on, paid_from_account_id, note, receipt_path, cash_session_id, voided_by_id |
| `recurring_costs` | category_id, month, amount, working_days |
| `cash_advances` | entry_no, type, branch_id, cash_session_id, amount, purpose, counterparty_user_id, recorded_by, status, acknowledged_at, dispute_note, voided_by, void_reason, reverses_id |

#### Staff portal
| Table | Columns |
|---|---|
| `checklist_templates` | name, role, branch_id (nullable = all), is_active |
| `checklist_items` | template_id, section (`opening`/`during`/`closing`), title, help_text, link_path, auto_rule, photo_required, sort_order |
| `checklist_runs` | run_date, branch_id, user_id, template_id, completed_pct — unique (run_date, branch_id, user_id, template_id) |
| `checklist_run_items` | run_id, item_id, checked_at, checked_by, auto_checked, note, photo_path |

### 11.3 Business rules & formulas

- `line_total = qty × unit_price + Σ addon (qty × unit_price)`
- `subtotal = Σ line_total`; `total = subtotal − discount_total + (delivery_fee if set else 0) + other_charges`
- `amount_paid = Σ verified payments − Σ verified refunds`; `rider_collect_due` = collected rider COD not yet verified in shop payments; **customer paid = `amount_paid + rider_collect_due`**; `balance = total − customer paid`. `payment_status` is `to_collect_from_rider` when customer paid ≥ total while `rider_collect_due > 0`; otherwise existing unpaid/partially_paid/paid/overpaid/refunded rules apply.
- **Amount due now (website / New Order, D-71)**: minimum downpayment = `min(total, min_downpayment_amount)` (default ₱500); customer may pay more up to the total. Delivery fee remains pending and excluded until staff set it. `recalc_order_totals` maintains `min_payment_required` centrally; payment verification auto-confirms any `awaiting_payment` order once verified net paid ≥ minimum (assigns shelf code, clears expiry, queues payment email).
- **Variant cost** = Σ(recipe qty × material.unit_cost) + misc_cost; add-on cost = manual_unit_cost + misc_cost.
- **COGS per item**: made_to_order → Σ(order_item_materials.qty × material cost at consumption) + misc_cost; from_unit → unit.unit_cost; counted → manual_unit_cost snapshot.
- **Moving-average cost** on purchase: `new = (on_hand × old + qty × cost_per_stock_unit) / (on_hand + qty)`; if on_hand ≤ 0 → purchase cost. Material cost is global (not per branch); D-63 clarifies `on_hand` = total on-hand across all branches before the purchase line, and `qty`/`cost_per_stock_unit` = purchase qty × `units_per_purchase` and line cost ÷ stock qty. Each purchase line appends a `material_movements` `purchase` row (stock qty, cost per stock unit).
- **Order editing, unit undo & reversible Ready (D-68):** `order_items` has soft-removal columns (`voided_at`/`voided_by`/`void_reason`); `recalc_order_totals`, reports, forecasts, production/order/print/tracker/rider queries exclude voided items. Owner/Cashier can add items in `confirmed`/`in_production`/`ready` via `AddOrderItems` (search available stock units or products/variants, or scan SKU/PU/SL with embedded auto-start `ScanCamera`; price overrides validated; totals/min-payment/refund_due/event recalculated; adding to a Ready order first calls `set_order_status` to In production so Ready consumption is reversed). `remove_order_item` soft-voids a line while confirmed/in_production, restores any linked display unit with a `returned` movement, recalculates totals and logs `item_removed`; blocked once Ready. `undo_order_item_unit` returns a `from_unit` display unit to stock and converts the line back to made-to-order with restored recipe materials/cost snapshot + event. `reverse_order_consumption` reverses made-to-order material and counted add-on consumption when Ready is undone; `consume_order_materials` consumes per pending item (no double consumption on Ready→In production→Ready). High-impact UI actions (Mark Ready, Undo Ready, Out for delivery, Complete pickup/Mark delivered, Cancel order, gate overrides, item removal/unit undo) open native confirmation dialogs; cancellations/overrides still require a reason. Actor attribution events (`item_added`, `item_removed`, `status_changed`, `unit_fulfillment_undone`) support the future low-priority performance KPI use case.
- **Production hub & scanner (D-67):** Staff `Production` (`/staff/production`) follows the Cash-hub pattern: mini dashboard (pending production, due today, display stock/counted add-ons, labels ready), function buttons (Scan production label, Stock & available units, Counted add-on stock, Labels & batches for owner/cashier), then scrollable pending-production cards with Start/Mark Ready actions. Generic label generation/batches moved out of Admin Catalog into Staff Production Labels; Catalog is owner-only definitions. Scanner camera auto-starts when a scan view opens; `/q/<code>` quick views are dynamic per code type (order: pipeline, buyer/recipient, schedule, items, totals/balance, context quick actions + print links; variant SKU: stock availability/codes + recipe/on-hand + sell/order/stock actions; unit/label: codes, status, cost, produced/assigned by/at, sold order, sell/print/view stock actions; delivery stub: items + print delivery form). Future low-priority use case (documented, not implemented): staff performance KPIs from attribution data already captured (`orders.created_by`, `order_events.actor_user_id`, `product_units.produced_by`, `sku_labels.assigned_by`, `material_movements.created_by`).
- **Production, labels & counted stock (D-65):** generic SKU label assignment and make-for-display share `consume_recipe_for_production` (branch on-hand check, `material_movements` `consumption` rows, unit cost = Σ recipe qty × material avg cost + misc cost). `assign_sku_label_production` atomically consumes the recipe for 1 unit, creates the `product_units` row (`PU-…`), logs `finished_movements` `produced`, and assigns the `SL-…` label (add-ons, insufficient stock, duplicate labels rejected). `produce_units` and label assignment enforce branch staff roles. Counted add-ons use `finished_movements` with `product_unit_id is null`; `record_counted_stock_movement` handles receive/produce/waste/return/adjust (no negative stock; wastage/adjust need reason); `consume_order_materials` checks branch material/counted on-hand and deducts both made-to-order recipe materials and counted add-ons idempotently when an order becomes Ready/completed (POS take-away included).
- **Slot capacity (D-64):** a `capacity_rules` row per `(branch_id, date, slot_id)` sets `max_orders`; absence = no limit (blank/removed). Current booked count = orders for that branch/date/slot with status not in `cancelled`/`expired` (including completed). A slot is at/over capacity when `current ≥ max_orders` (including an explicit 0 limit); staff see a warning but can still create/reschedule an order (proceed allowed). Storefront enforcement is Phase 2.
- **Materials forecast (D-63):** for a branch + fulfillment-date range, required = Σ `order_item_materials.qty` over `order_items` (`made_to_order`, `item_status <> 'ready'`) of orders in `confirmed`/`in_production`; on-hand = branch `material_movements` sum; shortfall = max(0, required − on-hand); suggested buy = ceil(shortfall ÷ `units_per_purchase`).
- **Revenue recognition**: P&L by `completed_at` date; cash reports by `paid_at`.
- **Sales report & profit (D-56):** `/admin/reports` (owner-only) counts revenue by completed orders' `completed_at` date in Asia/Manila. Gross sales = Σ `orders.total`; verified refunds = Σ verified `payments.kind='refund'` by `paid_at`; net sales = gross sales − refunds; COGS = Σ (`order_items.unit_cost_snap × qty`) for completed orders (line cost snapshot: recipe cost for made-to-order, manual cost for add-ons/counted, unit cost for display units); gross profit = net sales − COGS; gross margin % = gross profit ÷ net sales; average order value = net sales ÷ completed orders. Payments collected by method = verified payments/refunds by `paid_at`. Product/category margins use item line sales (`line_total`) before order-level discounts and delivery fees. Courier/rider fees are shown separately as delivery cost and are not deducted from product gross profit.
- **Rider fee & collected COD (D-54):** rider fee changes never alter the customer total once the customer delivery fee is `set`; `rider_start_delivery` and `pay_riders` require `rider_fee_status = 'accepted'`. `rider_mark_delivered` sets `rider_collect_due = collected_amount` and calls `recalc_order_totals` so the customer side is settled and the order shows `to_collect_from_rider`; `verify_rider_remittance` reduces `rider_collect_due` by each verified item and recalculates again. Staff payments are blocked when they exceed the remaining customer balance while `rider_collect_due > 0`.
- **Delivery fee guard & pending-fee promotion (D-55):** staff-created delivery orders (New Order, Sale/POS) and `setDeliveryFeeAction` require an explicit customer delivery fee (blank/negative rejected; explicit `0` allowed for free delivery), saved as `delivery_fee_status = 'set'` and included in totals/payment. `staff_approve_rider_fee` promotes the approved rider fee to `orders.delivery_fee` only when `orders.delivery_fee_status = 'pending'`, recalculates totals, sets `refund_due` when `amount_paid > total` and logs `delivery_fee_set`; if the customer fee is already `set`, only `deliveries.rider_fee` changes.
- **Cash on delivery / pickup (D-53):** `orders.payment_intent` records the customer’s declared preference but never creates a payment. Staff `confirm_cash_payment` pays the full remaining balance as a verified Cash payment via `record_staff_payment` (same staff entry used by Record payment and POS), which links an open cash session and writes a `cash_movements` row (`sale` positive, `refund` negative) for Cash. Delivery cash confirmation is blocked when the rider already has unremitted COD; rider remittance verification closes the order instead. Partial/no preference can always be overridden by staff/rider cash confirmation.
- **Rider cash custody (D-52):** `collected_amount` = actual COD cash a rider collected on a delivered order. Rider-to-shop amount still to remit = Σ `collected_amount` for the rider's delivered deliveries with no `submitted`/`verified` remittance item. `rider_remittance.amount = Σ item.amount` (each item is one delivery's full `collected_amount`). Verifying a remittance creates one verified `payments` row per item (method = remittance method; `submitted_by_kind='rider'`), recalculates order totals, and for cash inserts a `cash_movements` `sale` row when the branch has an open cash session. Rejected remittances release items for resubmission. Rider fee payouts are separate and blocked while the rider has unremitted COD (`pay_riders` guard); no automatic offset/netting between fees and remittances.
- **Daily fixed overhead** = Σ monthly fixed ÷ working_days; monthly P&L uses full amounts.
- **Expected cash** = opening + Σ cash_movements in session.
- **Staff advance balance** = Σ staff_advance − Σ staff_advance_repayment (excluding voided).
- **Cash drawer UI simplification & guard closure (D-58):** `/staff/cash` is a hub with a small dashboard (drawer status/expected cash or personal pending count + advance balance; owner >24 h alert) and big action cards filtered by role and state — owner/cashier: **Open cash drawer** or **Count & close drawer** (state-dependent primary), **Record expense**, **Cash advances**, **My advances**, **History**; florist: **My advances** only. Each action opens a focused page: `/staff/cash/drawer` (open form, or open-session summary + movements + close form), `/staff/cash/expense` (form + recent expenses with owner Void), `/staff/cash/advance` (plain-language choices Owner takes cash / Owner adds cash / Staff borrows cash / Staff pays back + recent advances with owner Void), `/staff/cash/my-advances` (balance, pending Acknowledge/Dispute, recent entries), `/staff/cash/history` (closed sessions with expected/counted/variance + owner staff balances). All cash-moving database paths now require an open branch cash session: `record_staff_payment` (staff cash payments/refunds, FR-POS-06), `verify_payment` when the submitted payment method is Cash (links session + writes sale/refund movement), `verify_rider_remittance` when the remittance method is Cash (links session + writes cash-in movement), `pay_riders` (rider fee payouts always write a cash-out movement), `record_expense` for cash-drawer accounts, and `record_cash_advance`. Non-cash methods (GCash/Maribank/BDO, owner's pocket) do not touch the drawer. Payouts/payments UI link to open the cash drawer; cash remittances show a note to open it first.
- **Cash drawer, expenses & advances (D-57):** one open `cash_sessions` row per branch; opening cash count is suggested from the last closed session's `counted_cash`. Closing computes expected = opening + Σ session `cash_movements`, variance = counted − expected, and requires a non-empty `variance_note` when variance ≠ 0. Cash-drawer expenses and all four cash-advance types require an open session and write a matching `cash_movements` row (expense −; owner_withdrawal −; owner_cash_in +; staff_advance −; staff_advance_repayment +); non-cash paid-from accounts (GCash, Maribank, BDO, owner's pocket) record expenses without a drawer movement. Expenses and cash advances are immutable (no UPDATE/DELETE except through SQL functions); owner void marks the original `voided` with reason and posts a reversing `cash_movements` row (`type='void'`, opposite amount) in the same **open** session — entries whose session is already closed cannot be voided. Voiding a cash advance also inserts a reversal `cash_advances` row (`reverses_id`, status `voided`) for the audit trail. Advances use two-party acknowledgement: the counter-party must be a different staff member (owner for `owner_*`, any branch staff for `staff_*`), can Acknowledge or Dispute with a note while status `recorded`; only owners void. Unacknowledged entries older than 24 h show on the owner `/admin` dashboard. FR-POS-06 is enforced in `record_staff_payment`: staff Cash payments and refunds require an open cash session for the order's branch (blocked with a prompt to open the drawer); e-wallet/bank payments work without one. `money_accounts` is seeded minimally now (cash drawer per branch, GCash, Maribank, BDO, owner's pocket) for expense paid-from; derived balances/transfers remain Phase 4 FR-FIN-08. Variable expense categories from Appendix A.4 are seeded; fixed categories/recurring costs remain Phase 4 FR-FIN-07.
- **Order shelf codes & tag printing (D-70):** every order entering `confirmed`/`in_production`/`ready`/`out_for_delivery` receives a shelf code via the `orders` trigger (and existing active orders were backfilled by migration `0021`). Single-order tag printing (`/print/tags?order=<id>`) no longer 404s when a legacy order lacks a shelf code — it assigns one on demand and enforces staff branch access; bulk date tag printing still requires shelf codes. Home featured products are not capped at 4: all featured products load into a horizontally scrollable snap rail on the storefront (swipe/scroll), while `/admin/storefront` featured checkboxes scroll inside a bounded panel.
- **Rider pickup, undo, and payment labels (D-71):** rider pickup must be explicitly confirmed on the delivery page (dialogs + server token `confirm_pickup=yes`; scan/claim never auto-start); `rider_start_delivery` rejects incomplete delivery addresses (street, barangay, municipality) and missing accepted fee; `rider_claim_delivery` rejects unconfirmed orders; `rider_undo_pickup` reverts `out_for_delivery` → `ready` / delivery `assigned`, clears `dispatched_at`, and is blocked once delivery proof, collected cash, or remittance exists. Rider-collected COD payments store `customer_method_label = 'Cash on delivery'` for customer-facing tracker display while `payments.method_id` stays the shop remittance method. Orders page is the comprehensive all-states portal (counts, filters, search, awaiting-payment details, closed audit); Dispatch has an Active pipeline view across all dates plus Day schedule; payment verification/rejection and balance-request actions enforce staff branch access.
- **Custom orders & quotes (D-78/D-80):** `place_custom_request()` atomically creates a `quote_pending` order (unpriced draft line, options snapshot, reference attachments, recipe prefill, delivery row pending) from `/customize` (product customization or Build your own size tier). `send_quote()` requires owner/cashier branch role, `quote_pending`, ≥1 active line all priced > 0, explicit delivery fee for delivery (0 allowed), expiry hours from `quote_expiry_hours` (24 default), recalculates totals, supersedes older open quotes, inserts an immutable versioned `quotes` row with `items_snapshot`, sets status `quoted` + expiry, logs an event and queues `quote_sent`. `respond_quote()` handles customer responses: Accept locks active order lines/recipe materials and moves `quoted → awaiting_payment` with unpaid expiry and FR-PAY-03 minimum downpayment; Request changes requires a note and returns to `quote_pending`; Decline cancels; an expired sent quote cancels automatically. `expire_quotes()` + `/api/cron/expire-quotes` + 15-min timer cancel past-due quotes. Guardrails: payments blocked while `quote_pending`/`quoted` (trigger + actions), direct staff `set_order_status` transitions for quote stages removed (staff can only cancel), accepted lines/materials cannot be edited/voided, quote rows immutable after send, delivery fee locked after acceptance, balance request/reschedule shelf assignment guarded, quote requests excluded from dashboard pending-fee/balance-due counts. Staff order view shows reference photos, quote editor (lines, recipe materials, prices, delivery fee, message, expiry) and quote history; tracker shows quote/accept/request-changes/decline; New Order adds **Save as custom quote** for FB/phone customers; admin `/admin/storefront/options` manages option groups/options (groups are collapsible; public builder groups collapsible too). D-80 adds `custom_orders_enabled` feature toggle (owner Storefront settings; off hides/blocks custom nav/product prompt/builder/new quote inserts while existing quote-stage orders continue), removes customization option groups from the regular product cart (customize button + price/quote warning prompt + visual 5-step workflow; workflow active step also on tracker), and makes the minimum downpayment a hard confirmation guard (no override; DB trigger + `set_order_status` + UI domain) so cash-on-pickup preference cannot confirm an under-deposit order. D-81 closes the remaining Cash on Pickup/Delivery loophole on the tracker: while an `awaiting_payment` order has `min_payment_required > amount_paid`, the cash preference card is hidden/forced to QR downpayment, the server action rejects cash preference with a clear message, and `orders_cash_intent_guard` trigger blocks direct updates; the tracker prominently tells customers to pay at least ₱500 downpayment via QR or pay at the store (staff will record and update/confirm shortly); cash preference becomes available for the remaining balance once confirmed.
- **Storefront ordering, tracking & emails (D-69):** `storefront_mode` supports `coming_soon` / `catalog_only` / `ordering`; owner `/admin/storefront` controls publishing, pickup/delivery toggles, `require_email_otp`, announcement, hero/About/policies copy, FAQs, featured products (`products.is_featured_online`, mirrored in Catalog) and customer email templates. Checkout re-validates cart prices/availability/lead time/capacity in pure `src/lib/domain/checkout.ts` and then calls atomic SQL `place_online_order(jsonb)`, which uses only catalog prices, expands add-ons into counted order lines (+ `order_item_addons` snapshot), snapshots options, creates/matches the customer, issues a short tracking token, sets `source='website'`, `status='awaiting_payment'`, `min_payment_required` (pickup = `ceil(total × pickup_min_downpayment_pct / 100)`, delivery = items total; delivery fee stays `pending`/excluded until staff set it), `expires_at` (24h or 6h in Peak Mode), delivery row (address + pin) and the `order_received` outbox email. Storefront capacity is strict (slot at/over `capacity_rules.max_orders` is rejected); staff flows still warn only. Payment verification (any path) runs through one trigger: it recalculates totals, confirms website `awaiting_payment` orders once verified net paid ≥ `min_payment_required` (assigns shelf code, clears expiry, system event), and queues `payment_verified` / `payment_rejected` emails. Order status changes queue `ready_for_pickup` (pickup), `out_for_delivery`, `order_cancelled` and `order_expired` emails (Peak Mode `peak_minimal_emails` skips these). `expire_unpaid_orders()` expires past-due `awaiting_payment` orders except those with `balance_requested_at`. Email OTP: 6-digit code, 10-min expiry, 5 attempts, 60s resend, max 5 codes/hour per email and per IP, HMAC-hashed code, signed 30-day verified-device cookie; OTP request fails clearly when SMTP is not configured (never faked). Public tracker/find-orders/payment actions are DB-rate-limited; Cloudflare Turnstile is verified only when keys are configured. Customer tracking shows items/options/notes, delivery status, masked contact, payment summary, pending delivery fee note, balance payment form with minimum-due enforcement, canonical tracker QR (“Show this at pickup”), expiry notice and find-orders options (tracking code, order no. + mobile, exact name + mobile, email + OTP over last 12 months). Staff scanning a tracker QR/token opens the staff order quick view; public `/q/<token>` redirects to the canonical tracker.
- All totals recomputed **server-side** in a DB function; client values are display-only.

### 11.4 Settings keys & defaults

| Key | Default |
|---|---|
| `min_downpayment_amount` | `500` (minimum downpayment for online orders and New Order, capped at total; replaces `pickup_min_downpayment_pct`) |
| `custom_orders_enabled` | `true` (owner toggle for custom request/quote feature; off blocks new requests/quotes) |
| `unpaid_expiry_hours` / peak | 24 / 6 |
| `quote_expiry_hours` | 24 |
| `peak_mode` | false |
| `peak_minimal_emails` | true (applies when peak_mode) |
| `require_email_otp` | true |
| `storefront_mode` | `coming_soon` |
| `default_misc_cost` | 0.00 |
| `low_margin_threshold_pct` | 40 |
| `working_days_per_month` | 26 |
| `proof_retention_months` | 12 |
| `timezone` / `currency` | Asia/Manila / PHP |
| `map_tile_url` | `https://tile.openstreetmap.org/{z}/{x}/{y}.png` |
| `storefront_pickup_enabled` / `storefront_delivery_enabled` | `true` / `true` |
| `storefront_announcement_active` / `storefront_announcement` | `true` / sample copy |
| `storefront_hero_eyebrow` / `storefront_hero_title` / `storefront_hero_subtitle` / `storefront_hero_cta` | sample copy |
| `storefront_about_title` / `storefront_about_body` / `storefront_contact_note` | sample copy |
| `storefront_faqs` | JSON array of `{question, answer}` (editable in `/admin/storefront`) |
| `policy_delivery` / `policy_refund` / `policy_substitution` / `policy_privacy` | generic policy templates (I-14) |

---

## 12. Architecture & Tech Stack

### 12.1 Decisions
- **One Next.js app, one repo, one database** for storefront, back office and staff portal (route groups + auth). Shared types/logic, one deploy.
- **Local PostgreSQL service** on the Linux VM; direct server-side `pg` connection. **App-owned staff auth** (email/password with scrypt, opaque sessions, invite tokens) — Auth for **staff only**.
- **Hosting**: the shop's Linux VM running PostgreSQL + Nginx reverse proxy + Next.js (`next start`), with systemd for restarts, published at `https://shoppinher.app` through Cloudflare Tunnel (`cloudflared`) — no inbound ports exposed. No Vercel, Supabase or other hosted platform.
- **Host-agnostic code**: no platform-specific features. Scheduled jobs run through systemd timers/cron calling secured app endpoints; files live on local disk (or MinIO/S3-compatible storage later).

#### 12.1.1 Environments & hosting

One Linux VM hosts PostgreSQL, Nginx, the Next.js app (`next start`) and the Cloudflare Tunnel connector (`cloudflared`). Nginx listens on `127.0.0.1:80` and proxies to Next.js on `127.0.0.1:3000`; `cloudflared` makes an outbound connection to Cloudflare and routes `https://shoppinher.app` to Nginx, so the VM needs **no inbound firewall ports, no static public IP and no port forwarding**. Cloudflare terminates public TLS; the tunnel is encrypted; Nginx only accepts loopback traffic. Configuration lives in `.env.local` on the VM (copied from `.env.example`); PostgreSQL stays bound to `localhost:5432`.

> **Current state:** the repository was reset for a clean build; the earlier Vercel/Supabase build (and its local-PostgreSQL rewrite) is archived on branch `archive/vercel-supabase-2026-12-20` / tag `archive-vercel-supabase-2026-12-20`. What exists now: docs, a minimal Next.js scaffold, an empty `db/migrations/`, a migration runner, and deployment tooling (`scripts/deploy.sh`, `scripts/backup.sh`, `deploy/` configs, [DEPLOYMENT.md](DEPLOYMENT.md)).

| Environment | Host | Database | Git branch | Who uses it | Data |
|---|---|---|---|---|---|
| **Local dev** | developer PC (`next dev`) | local PostgreSQL database `shoppinher_dev` | feature branches / `main` | developer | seed/test only |
| **Production** | shop Linux VM (`appserver` since 2026-12-24; old `shoppinher-vm` retired to local testing after cleanup): PostgreSQL + Nginx + `next start` + `cloudflared`, systemd; Cloudflare Access SSH via `ssh.shoppinher.app` | local PostgreSQL database `shoppinher` | `main` | staff, customers | real |
| **Backup** | off-machine copy (encrypted) | `pg_dump` from production | — | owner | backup only |

**Operational requirements:** a UPS/power backup for the VM, a stable ISP or failover (mobile hotspot), no inbound ports on the firewall (Cloudflare Tunnel is outbound-only), PostgreSQL not exposed, Cloudflare account managing DNS for `shoppinher.app` (plus `rider.`, `tracker.`, `ssh.`), UFW default-deny inbound with SSH only via Cloudflare Access (`ssh.shoppinher.app` → `ssh://127.0.0.1:22`) or trusted LAN CIDRs, security-only `unattended-upgrades`, and verified encrypted `pg_dump` backups (every 12 hours, 7 days / 14 files) plus separate off-site uploads copies. If the VM is down or the internet drops, the system is unavailable — keep the paper fallback order form (G18). Single-VM risks can later be reduced by moving PostgreSQL to a second machine or a managed host without changing the app layer.

**Release flow (manual only, D-74):** work on feature branches (or small direct changes on `main`) → develop and test locally against `shoppinher_dev` → merge to `main` → over SSH (preferably Cloudflare Access SSH) run `sudo shoppinher-ops deploy` (lock → pre-deploy verified DB backup, abort if it fails → build into a separate `/opt/shoppinher/releases/<sha>-<timestamp>` release → brief stop → `npm run db:migrate` → atomic `current` symlink switch → start → health check including DB connectivity → automatic rollback to the previous release and pre-deploy DB restore if migrations were applied on failure; keep newest 3 releases; record state/audit). **No polling auto-deploy timer and no failed-SHA retry service.** Migrations remain forward-only; prefer backward-compatible/expand-contract changes so code-only rollback works after live traffic (`rollback --restore-db` requires explicit `--confirm`). Host config changes (Nginx/systemd/cloudflared/firewall/SSH) are applied by idempotent `sudo shoppinher-ops bootstrap --no-deploy --no-backup`. See [docs/DEPLOYMENT.md](DEPLOYMENT.md) and [docs/OPERATIONS.md](OPERATIONS.md). The `release` branch is retired.

### 12.2 Stack

| Layer | Choice |
|---|---|
| Framework | **Next.js (latest stable), App Router, TypeScript** — Server Components, Server Actions, Route Handlers |
| UI | Tailwind CSS v4 + shadcn/ui (`base-nova` style on Base UI primitives, not Radix) + lucide icons; light-first brand system in [docs/UI.md](UI.md); mobile-first staff screens |
| Forms/validation | Zod v4 for all schemas (client + server where used); React Hook Form for complex/dynamic forms; native forms + Server Actions for simple ones |
| Tables | TanStack Table (desktop only) |
| DB | Local PostgreSQL service via `pg`; SQL migrations in `db/migrations/`; business logic in SQL functions where atomicity matters (numbering, totals, status transitions) |
| Auth | **App-owned, no Auth.js/NextAuth.** Staff email + password (Node `scrypt`), opaque session cookie (`shx_session`) stored hashed in `staff_sessions`, single-use invite tokens, roles from `staff_roles`; no public signup, no OAuth, no customer accounts |
| Storage | Local filesystem on the VM (e.g. `/var/lib/shoppinher/files`), with an S3-compatible/MinIO option later for proofs, references and receipts |
| Images | Client-side compression to WebP (`browser-image-compression`): full ≤ 1200 px, thumb 400 px; `next/image` with `unoptimized` |
| QR generation | `qrcode` (SVG) |
| QR scanning | `@yudiel/react-qr-scanner` (camera, HTTPS) + keyboard-wedge handler |
| Maps | Leaflet + `react-leaflet`, OpenStreetMap tiles (attribution shown), lazy-loaded; Google Maps deep links for riders |
| Email | Gmail **SMTP + App Password** via Nodemailer; optional fallback SMTP account |
| Scheduled jobs | **systemd timers** calling secured app endpoints `/api/cron/*` (or `psql` for SQL jobs); no `pg_cron`/`pg_net` |
| Reverse proxy | **Nginx** on `127.0.0.1:80` in front of Next.js (`127.0.0.1:3000`) |
| Public edge | **Cloudflare** DNS for `shoppinher.app` + **Cloudflare Tunnel** (`cloudflared`) → Nginx; outbound-only, no open ports |
| Deployment | `scripts/ops.sh` installed root-owned as `/usr/local/bin/shoppinher-ops` (manual deploy/rollback/backup/restore/status/doctor/update/logs/idempotent bootstrap); `/opt/shoppinher/releases/<id>` + atomic `current`/`previous` symlinks; `/etc/shoppinher/app.env` (secrets, 600) + `ops.env` (non-secret); runbooks [docs/DEPLOYMENT.md](DEPLOYMENT.md) and [docs/OPERATIONS.md](OPERATIONS.md) |
| Bot protection | Cloudflare Turnstile (free) |
| Charts / export | Recharts / `exceljs` |
| Testing | Vitest (domain logic), Playwright (critical flows) |
| Errors | Sentry free tier |
| Backups | `shoppinher-backup.timer` every 12 hours (00:00/12:00 Asia/Manila) running `shoppinher-ops backup`: atomic `pg_dump` + `pg_restore --list` verification + lock → optional GPG/rclone off-machine copy; 7 days / 14 files regular retention + separate pre-deploy retention (14 days / 5); daily `restore-test` timer restores latest dump into a scratch database only |

### 12.3 Architecture

```mermaid
flowchart TB
  subgraph Devices
    P1[Customer phone]
    P2[Staff phone - scan, sale, checklist]
    P3[Counter PC - POS, printing]
  end
  CF["Cloudflare edge - https://shoppinher.app"]
  subgraph Host["Shop Linux VM (outbound-only internet)"]
    T[cloudflared tunnel]
    RP[Nginx - 127.0.0.1:80]
    N["Next.js app - 127.0.0.1:3000: storefront, staff, admin, print, q, api"]
    PG[(PostgreSQL service - localhost:5432)]
    ST[Local files - /var/lib/shoppinher/files]
  end
  GM[Gmail SMTP]
  OSM[OpenStreetMap tiles]
  BK[Off-machine encrypted backup]
  P1 --> CF
  P2 --> CF
  P3 --> CF
  CF --> T
  T --> RP
  RP --> N
  N --> PG
  N --> ST
  N --> GM
  P1 --> OSM
  P2 --> OSM
  PG --> BK
  BK -- nightly pg_dump --> PG
```

### 12.4 Scheduled jobs (systemd timers)
| Job | Every | Action |
|---|---|---|
| expire_unpaid_orders | 15 min | secured `/api/cron/expire-unpaid` → SQL `expire_unpaid_orders()`: past-due `awaiting_payment` orders (skipping pending balance requests) → `expired`; status trigger enqueues email |
| expire_quotes | 15 min | secured `/api/cron/expire-quotes` → SQL `expire_quotes()`: past-due `sent` quotes → `expired`, order `cancelled` (reason Quote expired) + event |
| email_outbox | 5 min | secured `/api/cron/email` sends queued outbox emails via Nodemailer (up to 6 attempts; skipped truthfully when SMTP is not configured) |
| purge_old_proofs | daily 03:00 | remove payment-proof files older than `proof_retention_months` |
| cleanup_otps | hourly | secured `/api/cron/cleanup-otps` → delete expired `email_verifications` and old rate-limit windows |
| backup | every 12 hours (00:00 & 12:00 Asia/Manila) | `shoppinher-ops backup` → atomic `pg_dump`, `pg_restore --list` verify, lock, optional GPG/rclone, retention 7 days / 14 files (pre-deploy backups kept separately) |
| backup_verify | daily 04:00 Asia/Manila | `shoppinher-ops restore-test` → restore latest backup into scratch DB `shoppinher_restore_test`, sanity table count, drop scratch DB (never live) |
| os_update (optional) | weekly Sun 05:00 Asia/Manila | `shoppinher-ops update` full package updates, reboot-required reporting/configurable policy (`ENABLE_UPDATE_TIMER=0` default; security-only `unattended-upgrades` always on) |

Each job is a systemd timer on the VM (`deploy/systemd/shoppinher-*.service|.timer`) calling `shoppinher-ops` (backup/restore-test/optional update) or a secured `/api/cron/*` endpoint with the `x-cron-secret` header (`CRON_SECRET` in `/etc/shoppinher/app.env`) or `psql`. No database extensions (`pg_cron`, `pg_net`) are required, and **no timer auto-deploys code** (deploys are manual SSH only). Implemented timers: backup, backup-verify, optional update, email, expire-unpaid, expire-quotes, cleanup-otps.

### 12.5 Routes

```
/                      storefront (coming soon / catalog / ordering home)
/shop                  catalog with search, category/price/tag filters & sort
/customize             custom design request (customize a product or Build your own, no prices)
/p/[slug]              product detail (gallery, variants, add-ons, options, Customize this CTA, OG metadata)
/cart /checkout        client cart + server-priced checkout wizard (OTP, map pin)
/about /contact /faqs /policies/[slug]  storefront supporting pages
/t/[token]             tracker alias on shoppinher.app (canonical: tracker.shoppinher.app/<token>) incl. quote Accept / Request changes / Decline
/pay/[token]           payment alias → tracker
/tracker host /        find my orders (/my-orders)
/my-orders             find my orders (code, order+mobile, name+mobile, email OTP)
/q/[code]              universal QR resolver (staff quick view; public tracker redirects)
/staff                 staff portal (all roles): scan, sale, orders (+ full order view), dispatch, rider payouts, payments, production, display, transfers, checklist, cash, etc.
/admin                 Admin portal: catalog, SKU labels, materials, riders, staff & access, settings, audit (administrative only)
/admin/storefront/options  Owner customization option groups/options for /customize
/rider/*               rider portal (also mapped from rider.shoppinher.app/*): login (name + PIN), home, deliveries, scan, remit, history
/print/[doc]           tag, unit-labels, sku-labels, receipt, order-form, delivery-form, batch-sheet, payout-slip, transfer-slip, paper-form
/api/cron/*            secured job endpoints
/api/rider/files/*     rider-authenticated own delivery/remittance proof files (staff use /api/files/*)
```

### 12.6 Local hosting limits & guardrails

| Component | Limits / risks | Guardrail | Upgrade/handoff trigger |
|---|---|---|---|
| **Linux VM** | Single point of failure; power/ISP outages; disk failure | UPS, HTTPS proxy, systemd restart, health check, paper fallback form | Move DB to second VM or managed host if uptime worsens |
| **Local PostgreSQL** | Disk, RAM and backup responsibility on the VM | Bound to localhost; 12-hour atomic verified `pg_dump` (7 days / 14 files) + daily scratch restore-test + optional encrypted off-machine copy; uploads synced off-site separately | Disk > 70% or backup restore-test failing/untested for 30 days |
| **Gmail** | ~500 recipients/day (regular account) | Outbox + retry; Peak minimal emails; fallback SMTP account | Sustained > 300/day → Google Workspace or transactional provider |
| **OSM tiles** | Fair-use policy, attribution required | Map lazy-loads only on delivery steps | Switch `map_tile_url` to a free-key provider (MapTiler/Stadia) |
| **Cloudflare Tunnel + Nginx** | Tunnel connector down or Nginx misconfiguration | `cloudflared` + Nginx run under systemd with automatic restart; tunnel status in Cloudflare dashboard; health check `/login` | Tunnel unstable or DNS/domain issue unresolved |

### 12.7 Repository structure

```
shoppinher/
├─ docs/
│  ├─ DESIGN.md              ← source of truth (what to build + decisions)
│  ├─ STACK.md               ← frameworks/libraries, installed vs planned, why
│  ├─ UI.md                  ← brand palette from the logo, typography, UI patterns
│  ├─ MVP.md                 ← minimum MVP scope and milestone order
│  ├─ DEPLOYMENT.md          ← VM, Nginx, Cloudflare Tunnel, backups runbook
│  └─ AI_HANDOFF.md          ← current status, next task, session log
├─ db/
│  └─ migrations/            ← schema, functions, triggers (YYYYMMDDHHMMSS_name.sql)
├─ deploy/
│  ├─ nginx/shoppinher.app.conf
│  ├─ cloudflared/config.yml
│  └─ systemd/shoppinher.service, shoppinher-backup.{service,timer}
├─ scripts/
│  ├─ db-migrate.mjs         ← applies pending migrations
│  ├─ deploy.sh              ← pull, install, migrate, build, restart, health check
│  └─ backup.sh              ← pg_dump + retention
├─ src/
│  ├─ app/
│  │  ├─ (shop)/             ← /, /p, /cart, /checkout, /pay, /my-orders
│  │  ├─ t/[token]/
│  │  ├─ q/[code]/
│  │  ├─ staff/              ← mobile portal
│  │  ├─ admin/              ← back office
│  │  ├─ print/[doc]/
│  │  └─ api/cron/
│  ├─ components/            ← ui/, shop/, staff/, admin/, print/, scan/, map/
│  ├─ lib/
│  │  ├─ domain/             ← pricing, costing, codes, status gates, payment rules (pure + tested)
│  │  ├─ db/                 ← server-only pg pool, query/transaction helpers
│  │  ├─ auth/               ← password, sessions, invites, roles, working branch
│  │  ├─ email/              ← templates, outbox, smtp
│  │  └─ validation/         ← zod schemas
│  └─ proxy.ts               ← route guard (/admin, /staff) — named middleware.ts on older Next.js
├─ public/brand/             ← committed logo images (source logo stays in ignored References/)
├─ tests/
├─ .github/workflows/ci.yml
├─ .env.example
├─ AGENTS.md                 ← canonical rules for AI agents (docs map + workflow)
└─ .editorconfig
```

`.env.example`: `DATABASE_URL`, `NEXT_PUBLIC_SITE_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_FALLBACK_USER`, `SMTP_FALLBACK_PASS`, `CRON_SECRET`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `SENTRY_DSN`, `TRACKING_TOKEN_BYTES=24`, `FILES_DIR=/var/lib/shoppinher/files`, `BACKUP_DIR=/var/backups/shoppinher`.

---

## 13. Security, Privacy & Compliance

### 13.1 Access control
- Staff auth is app-owned email + password (Node `scrypt`), opaque session cookies (`shx_session`) stored hashed in `staff_sessions`; invite tokens are single-use and expiring. Owner accounts should use strong passwords. Owners can issue a single-use password reset link from `/admin/staff/[userId]` for any active staff member (reusing the invite token flow; setting the new password revokes all sessions). For owner lockout, root-only `sudo shoppinher-ops glassbreak` creates/resets the glassbreak owner account and prints a generated password once.
- Authorization is enforced in server components/actions/data layers and SQL functions (owner checks, branch checks, permissions); the browser never receives database credentials.
- Florist-visible views exclude prices and costs; cashier views exclude costs and margins.
- Customer actions (checkout, OTP, payment upload, quote response, tracker) run in **server handlers** using the server-only DB connection after validating token/OTP/Turnstile; no database credentials reach the browser.
- **Rider portal auth (D-52):** riders never get staff accounts. `rider.shoppinher.app` maps to `/rider/*` in Nginx; its pages/actions are under `/rider/*` and `/api/rider/files/*` (staff routes stay on `shoppinher.app`) rider signs in by selecting their active rider name + 4–6 digit PIN (scrypt hash in `riders.pin_hash`, 5 wrong attempts → 15-minute lock, non-trivial PINs enforced). First-time PIN setup requires the last 4 digits of the mobile on the rider record; owner can reset the PIN and revoke devices at `/admin/riders`. Rider sessions use a separate opaque `shx_rider` cookie stored hashed in `rider_sessions` (30 days); inactive/expired riders are rejected. Rider actions enforce ownership/assignment in SQL (`rider_claim_delivery`, `rider_start_delivery`, `rider_mark_delivered`, `submit_rider_remittance`), and rider proof files are served only from the rider's own folder via `/api/rider/files/*` (staff use `/api/files/*`).

### 13.2 Audit trail
- Postgres **triggers** write `audit_log` rows (old/new JSON, actor, branch) for: orders, order_items, payments, deliveries, rider_payouts, rider_remittances, rider_remittance_items, cash_sessions, cash_movements, cash_advances, expenses, product_variants (price/cost), recipe_items, material_movements, finished_movements, product_units, riders, settings, staff_roles. Audit actor_kind includes `rider` with `actor_rider_id`; `pin_hash`, `password_hash`, `token_hash` are redacted.
- `audit_log`, `cash_movements`, `cash_advances`, `payments`, `rider_remittances`, `rider_remittance_items`: **no UPDATE/DELETE** in app data paths (corrections by void/reversal only; status fields updated only through `SECURITY DEFINER` SQL functions that also audit). `rider_remittances` status changes are guarded by a trigger and only allowed inside verify/reject functions.

### 13.3 Data protection
- Tracking tokens ≥ 128-bit, URL-safe; OTP codes stored hashed; signed cookies for verified-email devices.
- Private files on the VM disk (`FILES_DIR`, default `/var/lib/shoppinher/files`), served only through authenticated server/route handlers — never a public directory; no public URLs for proofs, references, receipts or checklist photos.
- Masked mobile/address on public pages; full details only for staff and printouts.
- Upload validation: jpg/png/webp/heic/pdf, ≤ 5 MB before compression.
- Rate limits on OTP, checkout, upload, tracker lookups.

### 13.4 Philippine compliance
- **Data Privacy Act (RA 10173)**: privacy notice + consent checkbox at checkout; minimum data; payment proofs purged after 12 months; customer data deletion on request (owner action anonymizes customer, keeps order financials).
- **BIR**: the shop is BIR-registered; the system prints **Acknowledgement Receipts** labeled *"This is not an official receipt."* Official receipts/invoices continue to be issued through the shop's registered process.
- **Consumer clarity**: delivery, refund, and flower-substitution policies shown at checkout and on the receipt footer.

---

## 14. Non-Functional Requirements

| ID | Requirement |
|---|---|
| NFR-01 | Storefront LCP < 2.5 s on mid-range Android over 4G; staff screens interactive < 2 s. |
| NFR-02 | Scan-to-open (order quick view) < 1.5 s on 4G. |
| NFR-03 | Peak: 500+ orders/day, 50 concurrent users, zero duplicate codes. |
| NFR-04 | Staff portal usable one-handed on a 6" phone; tap targets ≥ 48 px; font ≥ 16 px. |
| NFR-05 | Printouts exact at half-letter on common inkjet/laser drivers (Chrome print, margins 0.25 in). |
| NFR-06 | Daily backups (30-day retention); restore procedure documented and tested once before Feb 7. |
| NFR-07 | Outage fallback: printable paper order form + encode later; mobile hotspot. |
| NFR-08 | Timezone Asia/Manila for all business dates; PHP currency, 2 decimals. |
| NFR-09 | Storefront WCAG 2.1 AA basics. |
| NFR-10 | Business logic unit-tested (≥ 90% coverage of `lib/domain`); DB changes only via migrations. |

---

## 15. Delivery Roadmap

| Phase | Dates | Scope (FR IDs) | Exit criteria |
|---|---|---|---|
| **0 — Foundations** | Dec 21 – Jan 3 | Repo reset + minimal Next.js scaffold, local PostgreSQL on Linux VM, Nginx + Cloudflare Tunnel (`shoppinher.app`), deploy/backup scripts, CI, app-owned staff auth & roles, branches, working-branch picker, settings, audit triggers, counters/`next_code`, seed data, storefront `coming_soon` landing (FR-SET-01/03, FR-WEB-01) | Staff can log in, choose a branch; landing page live at `shoppinher.app` |
| **1A — Core operations** | Jan 4 – Jan 24 | Catalog + SKU + QR + labels (FR-CAT-01..09, 11), materials core + opening stock + consumption + wastage + low stock (FR-INV-01..03, 05, 07, 08, 10), orders (FR-ORD-01..08, 10..13, 15, 16), desktop POS + mobile sale with SKU scan (FR-POS-01..05), payments & QR methods & verification (FR-PAY-01..06), delivery fee + balance request (FR-DLV-02/03), scanning (FR-SCN-*), printing: tags, receipt, order form, SKU labels, storefront `catalog_only` (FR-WEB-01, 06), audit viewer | Encode 50 test orders end-to-end on phone & PC; print & scan tags |
| **1B — Peak readiness** | Jan 25 – Feb 7 | Display units & unit labels & fulfill-from-unit (FR-INV-06, FR-ORD-14, FR-POS-02 units), purchases & transfers & forecast (FR-INV-04, 09, 11), riders, dispatch, delivery form + stub, rider payouts (FR-DLV-01, 04..09, 11 staff side), slot capacity (FR-ORD-09), duplicate hint, cash sessions, quick expenses, cash advances with acknowledgement (FR-FIN-01..06), staff portal & checklists (FR-STF-*), dashboard & daily reports (FR-RPT-01..03) | **Valentine's rehearsal**: 200 seeded orders across 2 branches & 4 batches; bulk print; dispatch; pay riders both ways; transfer units to POP1; close both cash sessions with 0 unexplained variance |
| **Go-live & peak** | Feb 8 – Feb 15 | Staff training, POP1 setup, Peak Mode, hypercare | Valentine's handled in system |
| **2 — Storefront ordering** | Feb 22 – Apr 11 | Checkout, OTP, map pin, payment page & uploads, tracker, find my orders, emails & outbox, expiry jobs (FR-WEB-02..05, 07, FR-TRK-*, FR-EML-*, FR-PAY-07/08, FR-DLV-11) | Live before Mother's Day (May 9, 2027) |
| **3 — Custom orders & quotes** | Apr 12 – May 2 | FR-CUS-* | Customers submit & accept quotes online |
| **4 — Finance, analytics & staff productivity** | May 16 – Jun 30 | Split: **4-1 Finance & analytics** — recurring costs, money accounts, P&L, analytics, stock counts, valuation, statements (FR-FIN-07/08, FR-RPT-04..07, FR-INV-12/13, FR-CAT-10, FR-DLV-10); **4-2 Staff productivity & maker attribution** (planned, D-85) — per-bouquet maker attribution + owner productivity page with date/branch filters + optional opt-in “Crafted by” display (FR-RPT-08/09/10) | Excel tracker retired; owner can review staff productivity/provenance with filters |
| **5 — Enhancements** | H2 2027 | Payment gateway (Maya/PayMongo) — **parked**, PayMongo Hosted Checkout API design documented in §7.16; SMS, discount codes, PWA install; **low priority** staff performance KPIs (orders encoded, production started/finished, labels assigned — attribution data captured in existing actor columns/events) | — |

> **Revised sequence (owner directive 2026-12-21):** continue beyond MVP go-live directly through **Phase 2 storefront ordering → Phase 3 custom orders & quotes → Phase 4 finance & analytics → Phase 5 enhancements**. Step 17 is split into three small slices: **17a** dashboard + daily sales + cash session report, **17b** purchases/restock + materials forecast, **17c** slot capacity; then **18** Valentine's rehearsal, go-live, Phase 2, Phase 3, Phase 4, Phase 5.

> **Rehearsal status (2026-12-24, D-72):** Step 18 passed on a fresh scratch database restored from the VM backup with `scripts/seed-valentine-rehearsal.mjs` (`npm run rehearsal:valentine -- --confirm [--rollback]`): 200 orders across MAIN + POP1 and 4 batches (date + slots A–D), online + staff payment auto-confirm, production consumption, dispatch/rider fees, delivery proof + COD cash/transfer remittances, rider payouts on-the-spot + end-of-day, MAIN→POP1 material/counted/unit transfer, expenses, both cash sessions closed with 0.00 variance, and authenticated bulk print checks (tags, order forms, delivery forms). Live VM remained untouched (open cash/session data unchanged); scratch DB dropped after checks.

---

## 16. Vibe-Coding Playbook & Build Order

### 16.1 Rules
1. Start every session with [docs/AI_HANDOFF.md](AI_HANDOFF.md) and [AGENTS.md](../AGENTS.md); then read the relevant FR IDs and table names here and only the docs you need ([STACK.md](STACK.md), [UI.md](UI.md), [MVP.md](MVP.md)). Cite FR IDs and table names exactly in prompts.
2. **Schema first**: migration in `db/migrations/` (tables + triggers + functions) → `npm run db:migrate` → domain functions + tests → server actions → UI.
3. Pure business logic lives in `src/lib/domain/*` with Vitest tests: `codes.ts`, `pricing.ts`, `costing.ts`, `paymentRules.ts`, `statusGates.ts`, `shelf.ts`.
4. Atomic operations are **SQL functions** called from server-only code (`select * from fn(...)`): `next_code`, `confirm_order`, `set_order_status`, `record_staff_payment`, `confirm_cash_payment`, `verify_payment`, `produce_units`, `complete_sale`, `assign_delivery_carrier`, `pay_riders`, `record_cash_advance`, `void_entry`.
5. Never trust client totals; recompute server-side.
6. One module per session; finish with tests + a manual check on a phone.
7. Keep names from the [Glossary](#appendix-c--glossary).
8. UI follows [docs/UI.md](UI.md) (brand palette from the logo, minimalist ecommerce, mobile-first staff screens) and is built with shadcn/ui components on Base UI — never add Radix or another component library without updating the design.
9. Follow the session workflow and Definition of Done in [AGENTS.md](../AGENTS.md); end every session by updating [docs/AI_HANDOFF.md](AI_HANDOFF.md).

### 16.2 Build order (each step = one vibe-coding session)
1. Project scaffold + VM deployment tooling *(pre-provisioned by the reset)*: verify local PostgreSQL and `npm run db:migrate`, Nginx + Cloudflare Tunnel + systemd on the VM, and CI (lint, typecheck, test).
2. **Brand tokens + storefront `coming_soon` landing page** (FR-WEB-01): apply the [UI guide](UI.md) palette/typography in `globals.css`, use `public/brand/` logo, mobile-first minimalist landing at `/`. *(MVP-0 — start here)*
3. Phase 0 foundation migration: `branches`, `staff_profiles` (with `password_hash`), `staff_roles`, `staff_branches`, `staff_sessions`, `staff_invites`, `settings`, `counters`, `audit_log`; functions `next_code`/`next_counter`, `audit_trigger`, `updated_at`, last-active-owner guards; seed `MAIN` + settings.
4. App-owned auth (`src/lib/auth/*`), `scripts/create-owner.mjs`, working-branch picker, route guard (`src/proxy.ts`), base layouts (admin desktop, staff mobile).
5. `settings`, `counters` + `next_code`, `audit_log` triggers, audit viewer.
6. Catalog tables + admin CRUD + recipe editor with live cost/margin + SKU generation + QR + SKU label print.
7. Materials + material ledger + opening stock + low stock.
8. Customers + orders + items + totals function + order form (desktop) + order list/detail.
9. Payment methods (QR upload) + payments + verification queue + payment rules.
10. Status gates + production queue + consumption on Ready + shelf codes + tag printing + receipt + order form print.
11. `/q/[code]` resolver + Scan screen + order quick view + mobile sale (SKU).
12. Delivery fee presets + set fee + request balance + Copy Messenger message.
13. Display units + unit labels + fulfill from unit + mobile sale (units) + transfers.
14. Riders + dispatch board + delivery form/stub + rider payouts (spot & EOD) + rider portal on `rider.shoppinher.app` (name+PIN access, scan/claim/deliver with proof photos, COD collection and cash/transfer remittance with staff verification) (D-52) + tracker Cash on Delivery/Pickup preference and scan/order cash confirmation (D-53).
15. Cash sessions + quick expenses + cash advances (acknowledge/dispute/void).
16. Checklists (templates, runs, auto rules) + staff home + owner board.
17. **Step 17a** — Dashboard + daily sales + cash session report (FR-RPT-01..03; reuse D-56 report helpers; dashboard operational tiles + today's sales link + cash session detail report).
17b. **Step 17b** — Purchases/restock + materials forecast (FR-INV-04/11; purchases/purchase_lines migration + moving-average update + cash-paid purchase cash-out; printable forecast required vs on-hand vs shortfall). Implemented D-63.
17c. **Step 17c** — Slot capacity (FR-ORD-09; capacity_rules admin + staff over-capacity warning; storefront enforcement later in Phase 2). Implemented D-64.
18. Valentine's rehearsal seed script + fixes. **Implemented D-72:** `scripts/seed-valentine-rehearsal.mjs` (guarded, `--confirm`/`--rollback`, scratch DB workflow rehearsal) + Production hub **Print by batch** (tags + production order forms by date/slot), `/print/order-form` bulk date/slot mode, `/print` print center links; no schema migration needed.

See [docs/MVP.md](MVP.md) for how these steps map to the minimum MVP milestones.

### 16.3 Example prompt
> "Read docs/DESIGN.md §9.1, §11.2 (Platform: `counters`) and FR-ORD-02. Create a SQL migration in `db/migrations/` with `counters` and a SECURITY DEFINER function `next_code(scope text, key text, prefix text, width int)` that atomically increments and returns e.g. `SH-270210-042` using Asia/Manila dates. Add `src/lib/domain/codes.ts` with format/parse/regex helpers for all identifier formats in §9.1 and Vitest tests."

---

## 17. Decision Log

| ID | Decision | Source |
|---|---|---|
| D-85 | **Planned Phase 4-2: per-bouquet maker attribution + owner staff productivity page + optional “Crafted by” (2026-12-22, plan only)**: owner asked to record who made each bouquet (and who encoded the order) for auditing/productivity, with an owner admin productivity page filterable by date range/branch, and brainstormed a customer “Crafted by our florist” gimmick. Plan in §7.17 / FR-RPT-08/09/10: Phase 4 split into **4-1 finance & analytics** then **4-2 staff productivity & maker attribution** (4-2a schema/`order_items.made_by`+`made_at` capture at Mark Ready with explicit maker selector, keep existing encoder/event/unit/label actor columns; no guessed backfill; 4-2b owner-only `/admin/productivity` with date presets/custom + branch/staff filters, KPI cards, per-staff card/table, unattributed bucket, CSV; 4-2c optional opt-in `show_maker_on_tracker` first-name-only display). Recommendation: implement 4-2 after 4-1, ideally make 4-2a capture the first slice so attribution starts accumulating early. No code/migration/UI implemented yet; owner decisions listed in §7.17. | Owner idea/brainstorm request 2026-12-22 |
| D-84 | **PayMongo Hosted Checkout API evaluated and parked for Phase 5 (2026-12-22, docs-only)**: documented the proposed integration in §7.16 / FR-PAY-11 (parked): PayMongo Hosted Checkout sessions created server-side (REST fetch, no SDK), amount in integer PHP centavos recomputed server-side, hosted checkout URL redirect, signed webhook `POST /api/webhooks/paymongo` with raw-body HMAC verification + API re-fetch/amount/currency check + idempotent verified-payment SQL insert, planned checkout-session persistence, reconciliation cron and admin display, manual QR fallback; open prerequisites recorded as I-16 (merchant KYC/keys/methods/fees/refunds/webhook/hosting). Nothing implemented: no dependency, env keys, migration, route or UI added; manual QR/staff verification remains production flow (D-05). | Owner request to document possibility only; parked |
| D-83 | **Tracker submitted-payment collapse/reopen + order quick view customer insights/theme buttons + quick view refactor (2026-12-22)**: when a customer has submitted payment(s) awaiting verification, the tracker `Pay` section renders collapsed with the submitted confirmation message and pending payment details (amount/method/reference) instead of reopening the method form; a **Pay remaining balance / make another payment** button (also on the immediate success panel) opens the form with default amount set to the full balance so customers can pay in full; staff verification remains separate. Order quick view extracted to `src/app/q/[code]/order-quick-view.tsx` (maintainable unit), promotes customer insights (buyer name, mobile/email, recipient for delivery, source/fulfillment/order status) to the header, uses shared `buttonVariants` theme styles with icons (primary Open order + Confirm cash; outline Print tag/Scan another), and removes the order-form print link. Added `/q` and `/print/*` contextual back labels. No schema migration. | Owner tracker/quick-view feedback 2026-12-22 |
| D-82 | **Context-aware Back navigation + Payment verification customer insights/View order + tracker copy cleanup (2026-12-22)**: global `BackNavigationTracker` (root layout) records the previous internal path on ordinary in-app link clicks in per-destination sessionStorage keys; shared `BackButton` (client) validates the stored internal path (`safeInternalPath`) and renders the previous destination + readable route label (e.g. Payments → Order shows “Payments” and returns to `/staff/payments`) with hard-coded href/label fallback for direct visits; applies automatically across the system with no per-link changes. `/staff/payments` payment rows now join/display customer insights (buyer name/mobile/email, recipient, fulfillment/source/order status) on waiting payment cards and recent payments lists/table; explicit **View order** buttons/links added on waiting payment cards, rider remittance order items, and recent payments (mobile cards + desktop table); remittance item query includes buyer name/mobile. Tracker payment section no longer repeats the paid-at-store notice in two places (single concise note remains inside the downpayment warning form). Pure navigation helpers + Vitest tests (`safeInternalPath`, `backLabelForPath`, storage keys). No schema migration/libraries. | Owner payment verification/back navigation feedback 2026-12-22 |
| D-81 | **Tracker downpayment-first cash preference guard (2026-12-22)**: Cash on Pickup/Delivery no longer selectable by customers on an `awaiting_payment` order until the minimum downpayment is verified. Root guards: UI `TrackerPaymentForm` hides/disables cash cards and forces online QR downpayment with a clear notice (including “paid directly at the store → staff will record and update shortly”); server action `submitCustomerPaymentAction` rejects cash preference with the same explanation; DB trigger `trg_orders_cash_intent_guard` rejects direct `payment_intent` cash updates/inserts while awaiting with verified payments < min. Cash preference remains available for remaining balance after auto-confirm; existing payment preference summary explains this. Tracker page adds `requiresDownpaymentFirst` via pure `requiresMinimumDownpaymentBeforeCash` helper + Vitest tests; migration `20261225000029_cash_intent_downpayment_guard.sql` + SQL assertions `db/tests/20261225000029_cash_intent_guard.sql`; D80 test updated. | Owner tracker observation 2026-12-22 |
| D-80 | **Customization UX, feature toggle & hard minimum downpayment guard (2026-12-22)**: owner-configurable `custom_orders_enabled` setting (`/admin/storefront`, default true) blocks new custom requests (`place_custom_request`/quote_pending inserts via trigger), hides storefront Custom nav/product prompt/`/customize` form and staff New Order save-as-quote when off while keeping existing quote-stage orders sendable/answerable. Option groups on `/admin/storefront/options` and public `/customize` are collapsible `<details>` groups. Product ordering pages no longer present custom option groups inline; only a **Customize this design — request a quote** button opens a prompt explaining customizations may change price, no payment now, staff review/quote required, with a visual 5-step customized-order workflow (same workflow on `/customize` and tracker quote progress). Minimum downpayment is now a hard confirmation guard: removed owner/cashier override for `payment_minimum` in SQL `set_order_status` and `statusGates`, added `orders_confirm_minimum_guard` trigger (any `awaiting_payment`/non-confirmed → `confirmed` with min>0 requires verified net payments ≥ min) so Cash on Pickup preference cannot let staff confirm without ≥ ₱500 verified; POS direct-confirmed walk-in pickup rule unchanged. Migration `20261225000028_custom_config_payment_guard.sql`; SQL assertions `db/tests/20261225000028_custom_config_payment_guard.sql`; updated D71 test + domain tests; no new libraries. | Owner UX/payment observation 2026-12-22 |
| D-79 | **Server sleep/suspend + tunnel supervision hardening (2026-12-22)**: production `appserver` is a Debian GNOME desktop machine on Wi-Fi; GNOME's default 15-minute idle setting suspended the whole server at 19:27:28 and cut the Cloudflare tunnel (HTTP 530/1033, SSH Access websocket failure) until manual/network wake at 19:47:17. Root-cause hardening in `shoppinher-ops bootstrap` (`configure_server_power_hardening` + updated `install_systemd_units`): mask `sleep.target`/`suspend.target`/`hibernate.target`/`hybrid-sleep.target`; write `/etc/systemd/sleep.conf.d/10-shoppinher-no-sleep.conf` (`AllowSuspend=no`, `AllowHibernation=no`, `AllowSuspendThenHibernate=no`, `AllowHybridSleep=no`); write `/etc/systemd/logind.conf.d/10-shoppinher-server.conf` (ignore lid switch/internal/external/docked, suspend/hibernate/power keys, `IdleAction=ignore`) and reload logind; install GNOME system dconf policy + locks (`sleep-inactive-ac/battery-timeout=0`, `sleep-inactive-ac/battery-type='nothing'`, `idle-dim=false`) + `dconf update`; disable NetworkManager Wi-Fi power save (`wifi.powersave = 2`) + reload; harden cloudflared drop-in (`StartLimitIntervalSec=0`, `TimeoutStartSec=120`, `Restart=always`, `RestartSec=5s`). `shoppinher-ops doctor` checks sleep targets masked, sleep.conf/logind/GNOME/NetworkManager configs and cloudflared `Restart=always`; DEPLOYMENT/OPERATIONS troubleshooting documents the outage signature. Ops shell tests cover the dry-run hardening. No app schema migration; no new libraries. | Production outage 2026-12-22 |
| D-78 | **Phase 3 custom orders & quotes (FR-CUS-01..06, 2026-12-25)**: public `/customize` (premade product "Customize this" or Build your own size tier, option groups/selections, notes, up to 4 reference photos, pickup/delivery + branch/date/slot + map pin, buyer details + email OTP, Turnstile/rate limits, no prices shown) calls atomic `place_custom_request` to create `quote_pending` orders with unpriced draft lines (Qty/price guarded: 0 allowed only while `quote_pending`), option snapshots, recipe prefill, reference attachments and pending delivery fee. Owner configures option groups/options (seeded standard groups: Main flower, Flower color, Wrapper type, Wrapper color, Ribbon, Fillers, Add-ons) at `/admin/storefront/options`. Staff order view adds reference-photo thumbnails, quote link/message copy, and a **Custom quote** editor (line qty/price/notes, recipe materials with cost recalculation, add/remove items via item actions, optional draft save) → **Send Quote** calls `send_quote` (owner/cashier branch role, all active lines priced >0, explicit delivery fee for delivery, expiry from `quote_expiry_hours`, versioned immutable `quotes` row with `items_snapshot`, supersedes older open quotes, sets `quoted` + expiry, queues `quote_sent` email); resend email action; quote history. Tracker shows quote panel for `quoted` and customer `respond_quote`: Accept → `awaiting_payment` with FR-PAY-03 minimum downpayment and unpaid expiry (accepted version locks lines/recipe via `orders.accepted_quote_id` + `order_items.locked_by_quote_id` + triggers); Request changes (required note) → `quote_pending`; Decline → `cancelled`; expired sent quotes cancel automatically via `expire_quotes()` + `/api/cron/expire-quotes` + 15-min systemd timer. Guardrails/loopholes: payments blocked while quote stages (DB trigger + customer/staff actions), direct `set_order_status` quote transitions removed (cancel-only), quote rows immutable after send, accepted lines/materials locked, delivery fee locked after acceptance, balance request/reschedule shelf assignment guarded, dashboard excludes quotes from pending fee/balance-due counts, quick view/payment UI hidden during quote stages. New Order adds **Save as custom quote** (quote_pending, no payment) + Messenger quote copy for FB/phone customers (FR-CUS-06). Migrations `20261225000024`–`20261225000027` (0025 Build-your-own event record fix, 0026 quote-pending `unpaid` fix, 0027 recipe-material lock trigger fix); SQL assertions `db/tests/20261225000024_custom_orders_quotes.sql`; pure rules/tests `src/lib/domain/custom.ts` + `quotes.ts`; UI `src/app/(shop)/customize/*`, `src/components/order/quote-editor.tsx`, tracker quote response, admin option page; print order form includes options + reference thumbnails. | Phase 3 implementation 2026-12-25 |
| D-77 | **Staff password reset + glassbreak owner command (2026-12-24)**: owners can create a single-use password reset link for any active staff member from `/admin/staff/[userId]` (reuses the 48 h `staff_invites` token flow; earlier unused links for that user are expired; setting the new password signs out all sessions); `/invite/[token]` shows invite vs reset wording and `/login` points forgotten-password users to an owner. New root-only `shoppinher-ops glassbreak [email] [full name] [--branch CODE]` creates or resets the glassbreak owner superuser (owner role, all active branches via `scripts/create-owner.mjs --all-branches`) and prints a generated password once; dry-run supported; ops shell tests cover it. No new libraries or migration. Production fresh start confirmed by owner (no old data restore); existing guarded `seed:demo` used for sample data (7 demo products/15 variants/7 images + add-on stock) plus 5 marked sample orders, and the production glassbreak owner account was created; SMTP is disabled for now (production `SMTP_*` removed and `require_email_otp=false` for pre-SMTP testing). Also fixed release-hardening root cause exposed on `appserver`: Next.js Cache Components writes response cache under `.next/server/route-cache`, which was read-only under `ProtectSystem=strict` (ENOENT logs/500 risk); deploy now pre-creates app-owned `.next/cache` + `.next/server/route-cache` in each release (`ensure_release_cache_dirs`, including rollback/bootstrap) and `shoppinher.service` adds `.next/server/route-cache` to `ReadWritePaths`. Also fixed invite/reset page client crash: the client form imported `PASSWORD_MIN_LENGTH` from the Node-crypto server module; password policy/constants now live in pure `src/lib/auth/password-policy.ts` (server `password.ts` re-exports them). | Owner request 2026-12-24 |
| D-76 | **Production baseline, temporary accounts and old-VM cleanup (2026-12-24)**: `appserver` deployed latest `main` `2cfc8de` via `shoppinher-ops deploy` (release `2cfc8de68693-20261222-182014`, `previous` `04c12f61dc7a-20261222-165156`, doctor 0 fail/0 warning, public health 200). Temporary production accounts: one temporary owner/admin and one combined `cashier+florist` staff account on MAIN (no separate cashier/florist accounts); credentials stored only in root-only `/root/shoppinher-temp-accounts.txt` on `appserver` — remove/rotate before go-live; rotate the SMTP provider password because the old VM previously held the same `SMTP_PASS`. Production DB remains fresh (0 orders/0 products) pending owner decision: old VM data is test/demo only (4 test staff, 20 test orders, 11 demo products, POP1 test branch) and fresh start is recommended; do not restore or scrub old VM DB/files/backups without explicit owner approval. Old VM `shoppinher-vm` cleaned as non-production local-test hardware: removed `/etc/cloudflared` and `/home/jbunda/.cloudflared` config/credentials, removed custom cloudflared units/timer, stopped/disabled cloudflared; disabled production backup/backup-verify/email/expire-unpaid/cleanup-otps timers; removed shared SMTP_* credentials and tunnel ID from `app.env`; rotated `CRON_SECRET`/`OTP_SECRET`; verified isolation (LAN-only SSH, no tunnel, production listeners blocked, public DNS still `appserver`); local DB/files/backups preserved pending owner approval. | Owner directive 2026-12-24 |
| D-75 | **Production server replacement + two-VM transition (2026-12-24)**: the production site now runs on a fresh Debian 13 VM (`appserver`) with a recreated Cloudflare Tunnel (`shoppinher`, new tunnel ID) and the D-74 release layout; the old production VM (`shoppinher-vm`) is retained only temporarily, will be cleaned up and repurposed for local testing after go-live, and must not serve production traffic. `openssh-server` is installed/enabled by bootstrap (fix `ea6ee5c`) because the `ssh.shoppinher.app` tunnel ingress needs local sshd; Cloudflare Access protects `ssh.shoppinher.app` and admin SSH works via `cloudflared access ssh` (`ssh shoppinher-access`). When replacing a tunnel, existing DNS records cause Cloudflare `1003 record with that host already exists`; route with `cloudflared tunnel route dns --overwrite-dns` or edit DNS records. New production DB is currently fresh (0 staff/0 orders/0 products, migrations through 0023) — data restore vs fresh start is an owner decision before go-live. Temporary accounts on production: create a single combined cashier+florist staff account (no separate cashier/florist accounts) plus owner/admin as needed; remove/rotate temporary accounts before go-live. | Owner directive 2026-12-24 |
| D-74 | **Deployment/operations overhaul (2026-12-24)**: one canonical root-owned CLI `scripts/ops.sh` installed as `/usr/local/bin/shoppinher-ops` with `bootstrap`, **manual-only** `deploy`, `rollback`, `backup`, `backups list`, `restore <file>`, `restore-test`, `status`, `doctor`, `update`, `logs` (thin wrappers kept for `bootstrap.sh`/`deploy.sh`/`backup.sh`/`provision.sh`/`cloudflare-tunnel.sh`, no duplicate logic). Fresh Debian 13 entrypoint `scripts/bootstrap.sh` installs git/curl/ca-certificates, clones/updates `/opt/shoppinher/repo`, runs idempotent `bootstrap` (packages, Node 24, PostgreSQL role/db, Nginx, cloudflared, systemd units/timers, users/dirs, app.env/ops.env generation preserving existing secrets/DB/files, firewall, SSH key-only, unattended-upgrades, first deploy, first backup/restore-test, smoke checks, manual next steps). Release layout `/opt/shoppinher/releases/<sha>-<timestamp>` + atomic `current`/`previous` symlinks; `/etc/shoppinher/ops.env` non-secret ops config + `/etc/shoppinher/app.env` (600) app secrets; persistent `/var/lib/shoppinher/files` + `/var/backups/shoppinher`; root-owned code/ops, `shoppinher` runtime user (nologin) only writes uploads/cache. **No auto-deploy timer** or failed-SHA retry service; periodic automation limited to 12-hour backups (00:00/12:00 Asia/Manila), daily scratch `restore-test`, app cron timers and optional weekly OS update. Backup: atomic dump to temp + `pg_restore --list` verify + atomic rename + lock; retention 7 days / 14 files regular, separate pre-deploy retention (14 days / 5), optional GPG/rclone. Deploy safety: lock, mandatory pre-deploy backup (abort on failure), build separate release, brief stop/cutover, forward-only migrations, atomic symlink switch, restart, `/api/health` now verifies DB connectivity and reports version/commit/release; automatic rollback to previous release on failure + automatic pre-deploy DB restore if migrations were applied; keep newest 3 releases; deploy/rollback state + audit log. Security: UFW default-deny inbound, SSH only via trusted LAN `SSH_ALLOWED_CIDRS` + cloudflared loopback, no public 22/80/443/5432/3000; `ssh.shoppinher.app` → `ssh://127.0.0.1:22` with Cloudflare Access as recommended remote SSH; SSH key-only; loopback binds; security-only unattended-upgrades; `ops update` full package updates with reboot-required reporting + `UPDATE_REBOOT_POLICY=never|auto`; hardened systemd units; privileged audit log. Nginx stays exclusively shop app/rider/tracker; `dev.shoppinher.app` + loopback ops service + Cloudflare Access documented as next optional phase only. Docs: rewritten DEPLOYMENT.md, new OPERATIONS.md, AGENTS/README/STACK/MVP handoff updates; no new libraries. | Owner directive 2026-12-24 |
| D-01 | One Next.js app for storefront, staff portal and back office | Notes + review |
| D-02 | **Local Linux VM hosting**: locally installed PostgreSQL + Next.js behind Nginx, systemd; no Supabase/Vercel; app-owned staff auth/sessions; local files (optional MinIO later); off-machine `pg_dump` backups; see §12.1.1 and §12.6 | Owner: prefer free tiers (Q-12); owner hosting decision 2026-12-20 (local VM) |
| D-03 | Order No. `SH-YYMMDD-NNN`; **no batch in the ID**; batch color + shelf code on the tag | Owner question on batch |
| D-04 | No customer accounts; token tracking links + OTP "Find my orders" | Notes |
| D-05 | Manual QR payment verification; gateway in Phase 5 | Notes |
| D-06 | Product = design; variants = sizes; SKU per variant with QR | Owner (Q-17, SKU) |
| D-07 | Website delivery orders: items 100% before confirmation; **delivery fee set later by staff**, balance requested by staff and paid before dispatch. Website pickup: min 50% downpayment; staff may confirm with less. Staff-encoded: no minimum | Owner (Q-01, Q-04) |
| D-08 | Payment methods seeded: Cash, GCash, Maribank, BDO; QR images configurable by owner | Owner (Q-02) |
| D-09 | No stored alias; display name = first name + last initial | Owner (Q-03: "you decide") |
| D-10 | Rider fee per delivery; pay on the spot or end of day; rider pay status per delivery; stub QR prevents double pay | Owner (Q-05) |
| D-11 | All printouts half-letter 5.5×8.5 portrait; labels on half-letter sticker sheets | Owner (Q-06) |
| D-12 | Roles: Owner, Cashier/Store Staff, Florist; users can hold multiple roles; florists can set Ready | Owner (Q-07) |
| D-13 | All custom orders are quoted (no auto-pricing in v1) | Owner (Q-08) |
| D-14 | Cakes/toys/etc. made in-house are **add-on products**: counted stock, manual unit cost, no recipe | Owner (Q-09) |
| D-15 | Multi-branch from Phase 0; pop-up branch for Valentine's 2027 | Owner (Q-10) |
| D-16 | System prints Acknowledgement Receipts only ("not an official receipt") | Owner (Q-13) |
| D-17 | No cut-off time; lead time per product set by staff | Owner (Q-14) |
| D-18 | Internal operations first (Phase 1 by Feb 7); storefront provisioned (landing/catalog-only) and ordering in Phase 2 | Owner (Q-15) |
| D-19 | No historical data migration; seed master data only | Owner (Q-16) |
| D-20 | Small unlabeled supplies are expenses (Misc. Supplies), costed via `misc_cost` | Owner (Q-18) |
| D-21 | Display pieces get unique unit QR (serialized finished goods); materials consumed at production | Owner (staff portal / QR) |
| D-22 | Batch = date + time slot (A–D with colors); shelf code per branch/day | Owner (tag classification) |
| D-23 | Email OTP for storefront checkout & find-my-orders (Phase 2) | Owner (customer) |
| D-24 | Maps: Leaflet + OpenStreetMap pin; Google Maps link QR for riders; no paid map API | Owner (delivery) |
| D-25 | Cash advances: four types, two-party acknowledgement, immutable with void/reversal, full audit | Owner (cash advances) |
| D-26 | Staff mobile portal with daily checklists and auto-check rules | Owner (staff portal) |
| D-27 | Stock consumed when item set Ready (made-to-order) or at unit production | Review |
| D-28 | Moving-average material cost (global) | Review |
| D-29 | Revenue on completion date; cash on payment date | Review |
| D-30 | Gmail SMTP (App Password) with outbox, retries, fallback account | Notes + limits |
| D-31 | Gate overrides allowed for Owner and Cashier with mandatory reason, shown on owner dashboard | Review (peak practicality) |
| D-32 | Scheduled jobs via systemd timers/cron calling secured app endpoints or local SQL | Local VM design |
| D-33 | **Cloudflare edge + Tunnel + Nginx**: domain `shoppinher.app` on Cloudflare DNS, published through Cloudflare Tunnel (`cloudflared`) outbound to Nginx on the VM, which proxies to Next.js; no inbound ports or static IP needed | Owner decision 2026-12-20 |
| D-34 | **Scripted deployment**: `scripts/deploy.sh` runs pull → `npm ci` → `db:migrate` → `build` → systemd restart → health check; `scripts/backup.sh` + systemd timer for nightly `pg_dump`; runbook in `docs/DEPLOYMENT.md` | Owner requirement 2026-12-20 |
| D-35 | **Fresh start**: the Vercel/Supabase build is archived (`archive/vercel-supabase-2026-12-20` branch/tag) and `main` restarts from docs + minimal scaffold + deployment tooling | Owner decision 2026-12-20 |
| D-36 | **Auth is app-owned — no Auth.js/NextAuth, no OAuth, no public signup**: Node `scrypt` password hashes, opaque `shx_session` cookie stored SHA-256-hashed in `staff_sessions`, single-use invite tokens, roles/branches in SQL; customers never log in (tracking links + OTP only) | Owner planning session 2026-12-20 |
| D-37 | **UI/UX direction**: modern minimalist e-commerce, light-first white/soft-neutral surfaces with the logo's magenta–purple gradient as the restrained accent (`#D81B7F` primary, `#E8127E`/`#B8349A` gradient, `#9B2C8F` text accent); Tailwind v4 + shadcn/ui on Base UI; full palette and usage rules in [docs/UI.md](UI.md) | Owner planning session 2026-12-20 (logo in `References/`) |
| D-38 | **Generic tracked SKU labels (`SL-YYMMDD-NNNN`)**: labels are generated in batches (owner/cashier) and tracked in `sku_labels` before assignment; a florist scans an unassigned label, assigns product/variant and adds the unit to inventory (serialized unit + produced movement), and assigned labels are reused for orders/quick view. `SL` is reserved and handled by `next_code` like other transactional codes | Owner design change 2026-12-21 |
| D-39 | **Label print paper exception**: SKU/unit label sheets print tiled on a user-selected paper size — half-letter 5.5×8.5 in, Letter 8.5×11 in, Folio 8.5×13 in, or A4 — overriding the half-letter-only default (D-11) for labels. Every label and every QR code gets a dashed cutout outline | Owner design change 2026-12-21 |
| D-40 | **Staff portal first + permission-based modules + installable mobile app**: after login, cashier and florist land on the mobile staff portal (`/staff`) with modules filtered by their roles/permissions; the working branch is shown subtly in the top bar only (not a hero card). The app is installable to phone homescreen via web app manifest, icons and a minimal service worker (no offline mode in MVP) | Owner design change 2026-12-21 |
| D-41 | **Mobile-first unified shell (owner-confirmed preferred style)**: staff portal and back office share one visual language — same header (logo, subtle branch chip/user, sign out), card style and bottom tab bar on phones; desktop adds the back-office sidebar for POS, materials and administrative work. Opening a back-office module from the staff portal is a seamless transition, not a separate basic website. Keep this style for all future UI | Owner design change 2026-12-21 |
| D-42 | **Scan pipeline root-cause fix**: QR payloads are full URLs (`/q/<CODE>`), so scanner input is parsed through a single `extractScanCode()` helper (handles full URLs, raw wedge-scanner codes and manual entry) and in-app scanning uses continuous camera scanning with torch/torch toggle + manual/wedge fallback. Every data-changing scan is logged in `scan_log` | Owner design change 2026-12-21 |
| D-43 | **Payment method QR configuration**: owner can configure payment methods (name, account name, masked no., instructions, online/in-store availability, active, sort) and upload a QR image (JPG/PNG/WebP ≤ 5 MB to `FILES_DIR/payment-qr`); until uploaded, a clearly marked placeholder QR is generated on the fly. QR is served at `/api/payment-methods/<code>/qr` | Owner design change 2026-12-21 |
| D-49 | **Balance guards & delivery COD (owner review 2026-12-21)**: pickup completion is hard-guarded — `ready → completed` raises an error while `balance ≠ 0` and gate override is not offered (UI shows a guard notice + link to payments). Delivery dispatch no longer blocks on balance: `ready → out_for_delivery` requires only delivery fee set + carrier assigned, and any remaining balance automatically becomes `deliveries.cod_amount` (printed as collect-from-recipient charges); `recalc_order_totals` keeps `cod_amount` synced to the outstanding balance until delivered. Delivery completion has no balance gate; staff records the collected COD payment afterwards. Implemented in SQL migration `20261221000008_delivery_cod_and_pickup_guard.sql` and mirrored in pure `statusGates` | Owner review 2026-12-21 |
| D-50 | **Sale/POS delivery fulfillment**: the unified Sale/POS terminal supports Take away, Pickup later and **Delivery**. Delivery requires recipient name/mobile + street/barangay/municipality (landmark optional) in the checkout panel, creates a confirmed `walk_in` delivery order with the chosen fulfillment date + slot, assigns the shelf code, saves the delivery record and leaves delivery fee as `pending` (set later on the order); payment now covers the items total and follows the same auto-verified staff payment rules. Delivery orders then follow the normal Production → Out for delivery (COD balance) → Delivered workflow | Owner review 2026-12-21 |
| D-48 | **Order intake & fulfillment editing (owner review 2026-12-21)**: the New Order form is a responsive, controlled 4-step intake (Source & buyer → Fulfillment → Items & pricing → Messages & notes) with a sticky summary beside it on desktop and stacked cards on phones; validation errors return inline state ("useActionState") so the entered draft is never cleared, and errors highlight the exact problem. Delivery orders require recipient name/mobile, street, barangay and municipality (landmark optional) and persist them on `deliveries`; fulfillment dates must be real calendar dates not in the past; discount cannot exceed items subtotal; Facebook conversation link is validated and stored on `orders.fb_conversation_url`. After confirmation, Owner/Cashier can change fulfillment type (pickup ↔ delivery) while the order is confirmed/in production/ready (locked after dispatch/completion): delivery conversion requires address details and resets fee to pending; pickup conversion clears delivery fee/details; both recalculate totals/minimum/refund-due, mark tags outdated (type is printed on tags) and write `fulfillment_changed` order events. Order lines can be fulfilled from available stock via a dialog that supports camera/wedge QR scanning or searching in-stock units for the same variant (no cross-variant substitution); add-on products are encoded as separate order lines in v1. Staff refunds cannot exceed net verified payments | Owner review 2026-12-21 |
| D-47 | **Order workflow consolidation + customer payment proofs (owner review 2026-12-21)**: Production card becomes the single **Production & fulfillment** workflow card containing the production actions, type-aware next fulfillment action (pickup completion vs delivery dispatch/delivered/return), and Cancel order with reason dialog; all top-card action buttons are removed. Action filtering is type-aware in the domain layer (pickup never offers dispatch, delivery never offers pickup completion before dispatch). The pipeline stepper is a fluid grid (`minmax(0,1fr)`) that adapts to 4 pickup or 5 delivery stages without clipping/bleeding on phones. Public tracker `/t/<token>` (and `/pay/<token>` alias) accepts customer payment submissions with method, amount, reference no. and **screenshot upload** → `payments(status=submitted)` + `attachments(payment_proof)`; staff verification queue shows the proof image, amount vs order due and duplicate-reference warning. Order Payments card adds clickable Payment History with a details dialog including the reference screenshot. Standard visible `BackButton` replaces text back links; layout/overflow audit adds `min-w-0` grid/flex fixes | Owner review 2026-12-21 |
| D-46 | **Order view & sale polish (owner review 2026-12-21)**: one single adaptive order-stage pill (`OrderStatusBadge`, labels depend on pickup vs delivery) replaces the duplicated status/production pills; payment state has distinct icon/color pill (`PaymentStatusBadge`) plus separate Balance-requested / Tag-outdated pills. Production progress uses a modern connected stepper with stages adapting to pickup (4) vs delivery (5). Customer & fulfillment details sit above the Production card; fulfillment actions move to a top action group, with Cancel order (and gate overrides) opening an accessible dialog requiring a reason. Public order tracking is implemented at `/t/<token>` (masked contact, payment summary, 4/5-stage flow, balance QR payment methods, Messenger reference instructions) and receipts QR to it. Sale search only shows results after typing, with a **View all products** dialog grid. Navigation uses high-contrast active pills/tabs | Owner review 2026-12-21 |
| D-45 | **Single staff portal + dedicated Admin portal (no duplicated back office)**: every staff role lands on the adaptive staff portal (`/staff`) — operational work (Scan, Sale/POS, Orders including full order view, Payments, Production, Make display, Transfers) lives only there, with one unified Sale screen (no separate POS route). `/admin` becomes the **Admin portal** holding only administrative functions (Catalog, SKU labels, Materials/materials ledger, Staff & access, Settings, Audit log) and is reached from the staff portal; old `/admin/orders*`, `/admin/payments`, `/admin/pos` URLs redirect to their staff routes. The full order view and quick view are unified into one responsive `/staff/orders/[id]` page with organized cards, a visible production status pill + pipeline, and production actions in their own card. Sign-out moves into a user-name dropdown (with branch/user info and switch-branch link) instead of a standalone header button | Owner review 2026-12-21 |
| D-44 | **Adaptive staff portal + persistent camera permission**: the staff portal is not a phone layout stretched on desktop — phones keep the bottom tab bar and single-column cards, while `lg` desktop uses a wide container, horizontal section nav, multi-column module/card grids and side-by-side sale terminal. Camera scanning checks the Permissions API before opening the camera: granted permission auto-starts without a prompt; otherwise the user explicitly taps Start camera once, avoiding repeat permission prompts on every mount/navigation | Owner design change 2026-12-21 |
| D-71 | **Rider pickup guards/undo, remittance-vs-customer payment labels, comprehensive Orders/Dispatch visibility, configurable ₱500 downpayment, locked navs, branch guards (owner workflow review 2026-12-24)**: rider pickup is never auto-started by scan/claim; the delivery page opens an explicit confirm-pickup dialog; `rider_undo_pickup` reverses an accidental out-for-delivery pickup back to Ready/assigned before proof/cash/remittance; `rider_start_delivery` rejects incomplete delivery addresses (address_line/barangay/municipality) and `rider_claim_delivery` blocks unconfirmed orders (`awaiting_payment`/quotes). Rider-collected payments record `payments.customer_method_label = 'Cash on delivery'` while `payments.method_id` remains the shop remittance method (Maribank/etc) for accounting; tracker displays the customer-facing label; existing rider payments backfilled. Minimum downpayment becomes one owner-configurable setting `min_downpayment_amount` default ₱500 (replaces `pickup_min_downpayment_pct`), capped at order total and enforced centrally in `recalc_order_totals`/`calculate_min_payment` for both online storefront and staff New Order (New Order accepts optional downpayment received/method/reference; order starts `awaiting_payment` until verified payments reach the minimum; payment trigger auto-confirms any awaiting order at minimum; `set_order_status` confirmation gate applies to all sources, override with reason still allowed). Orders page redesigned as a comprehensive portal: status counts and filters (Open, Awaiting payment, In progress, Ready, Out for delivery, Completed, Closed/audit, All), search (order/shelf/buyer/recipient/mobile/DL), fulfillment/source filters, awaiting-payment breakdown/min/balance/expiry/submitted payment count, closed-order audit timestamps. Dispatch board adds default **Active pipeline** view across all dates grouped into Awaiting payment/confirmation, Assigned/in production, Ready, Out for delivery, Delivered (last 30 days), plus Day schedule for batch printing; fixes delivery orders assigned to riders under production or on future dates being invisible (e.g. completed/assigned `SH-261222-002`). Payments page and verify/reject/request-balance actions enforce staff branch access (loopholes closed). Mobile navigation locked to viewport bottom across staff/rider/admin (admin bar now fixed bottom; admin sidebar/staff desktop nav sticky; safe-area padding); UI inspected at 375/768/1440. Migration `20261223000022`; SQL assertions `20261223000022_d71_downpayment_rider_workflow.sql`. | Owner workflow review 2026-12-24 |
| D-73 | **Tracking code visibility on every customer/staff surface (owner comment 2026-12-24)**: the short 12-char tracking token is a first-class value, not just a URL slug/QR. Public tracker now shows the tracking code in the order summary and a shared tracking-code panel (large code, copy code + copy link, tracker URL, pickup QR); Find my orders result cards show the code; staff Orders cards show the code and can search by tracking code; staff order view has a Customer tracking code panel (copy code/link) and the Messenger message includes the code; `/q/SH-…` quick view shows the code; the acknowledgement receipt prints the code + tracker URL; migration `20261224000023` adds `tracking_code` to `order_email_payload`, updates all order email templates to include `Tracking code: {{tracking_code}}` + `{{tracking_url}}` (OTP unchanged), and the admin Storefront template legend lists `{{tracking_code}}`. Shared UI component `src/components/tracking/tracking-code.tsx`; pure email context helper `buildEmailContext` + Vitest tests; SQL assertions `db/tests/20261224000023_tracking_code_visibility.sql`. | Owner comment 2026-12-24 |
| D-72 | **Valentine's rehearsal seed + bulk batch printing (Step 18, 2026-12-24)**: `scripts/seed-valentine-rehearsal.mjs` deterministically seeds 200 orders across MAIN + POP1 and 4 batches (date + slots A–D) on a scratch database restored from backup, then runs the real SQL workflow end to end: website `place_online_order` + customer submitted payment verification/auto-confirm, staff cash/e-wallet downpayments/full payments, production consumption (materials + counted add-ons), dispatch/rider fee acceptance, rider pickup/delivery proof/COD collection + verified cash and transfer remittances, rider payouts both ways (on-the-spot + end-of-day), stock transfer MAIN→POP1 (material + counted add-on + serialized unit), cash expenses, and closing both cash sessions with 0.00 variance; guarded by `--confirm` and `--rollback`, refusing duplicate rehearsal markers. Rehearsal exposed missing batch production order-form printing/UI links: `/print/order-form` now supports bulk `?date=YYYY-MM-DD[&slot=A]` (active fulfillment orders only, one half-letter sheet per order, per-order print log/reprint flags) and Production hub `/staff/production` adds a **Print by batch** section with **Print tags (N)** + **Order forms (N)** links per branch/date/slot (Dispatch Day schedule keeps bulk delivery forms); `/print` becomes a print center linking these workflows. No schema migration; no new libraries. | Step 18 rehearsal 2026-12-24 |
| D-70 | **Order shelf-code guard + single-order tag print repair + scrollable featured lists (owner bug report 2026-12-23)**: active-pipeline orders (`confirmed`/`in_production`/`ready`/`out_for_delivery`) must always have a shelf code; migration `20261223000021` adds the `trg_orders_ensure_shelf_code` AFTER INSERT/UPDATE OF status trigger calling `assign_shelf_code()` and backfills existing active orders with NULL shelf code (fixing `SH-261221-015` tags 404). The tags printer now allows a single-order lookup without an existing shelf code (assigns one defensively) and enforces staff branch access for single-order tag printing; bulk date tags still require shelf codes. Storefront home now loads all featured products and renders them in a horizontal snap-scroll rail (so long featured lists scroll instead of being capped at 4); the admin Storefront featured-products checklist scrolls inside a bounded panel when the catalog grows. | Owner bug report 2026-12-23 |
| D-69 | **Phase 2 storefront ordering + customer tracking + tracker host (owner directive 2026-12-23)**: `storefront_mode` adds `ordering`; owner `/admin/storefront` configures publishing/online toggles, announcement, hero/About/policies/FAQs, featured products (`products.is_featured_online`) and editable `email_templates`; public storefront pages (home, shop, product, cart drawer/page, checkout wizard, About/Contact/FAQs/Policies) are mobile-first with desktop polish, localStorage cart (display-only; server recomputes), Leaflet/OSM map pin picker (`Use my location` + manual fallback), Turnstile when keys configured and DB rate limits always. Migration `20261223000020` adds `email_templates`, `email_outbox`, `email_verifications`, `rate_limits`, `products.is_featured_online`, short **12-char Crockford Base32 tracking tokens** (existing order tokens regenerated + format check; FR-TRK-01 updated), `place_online_order` (atomic server-priced order with add-ons/options/customer match/delivery row/expiry/minimum), payment-status trigger (auto-confirms website order at minimum, shelf code, payment verified/rejected emails), order-status email trigger (ready/out_for_delivery/cancel/expired with Peak minimal-email suppression), `expire_unpaid_orders()` (skips pending balance requests), `cleanup_expired_verifications()`, `hit_rate_limit()`, and `enqueue_email()`/templates. `tracker.shoppinher.app` is served by the same app (Nginx + Cloudflare Tunnel ingress + Next proxy host routing): root = Find my orders, `/<token>` = tracker, `/pay/<token>` alias, main `/t/<token>` remains an alias; tracker shows canonical QR (“Show this at pickup”), payment minimum/expiry, pending delivery fee note and lookup options (tracking code, order+mobile, exact name+mobile, email+OTP last 12 months). Scanner parses tracker URLs/tokens; staff `/q/<token>` opens the order quick view; public `/q/<token>` redirects to tracker. Email outbox sender + secured cron endpoints/timers (`/api/cron/email`, `/api/cron/expire-unpaid`, `/api/cron/cleanup-otps`); SMTP missing is surfaced clearly and never faked, OTP can be toggled off by the owner for pre-SMTP testing. Guarded demo seed `scripts/seed-demo-storefront.mjs` copies sample images into `FILES_DIR` and creates 5 demo products + 2 add-ons without overwriting existing slugs. | Owner directive 2026-12-23 |
| D-68 | **Production hub polish + editable order items + unit undo + reversible Ready + confirmations (owner workflow review 2026-12-22)**: Production hub mini dashboard restyled like Cash (2 insight cards: Pending production with confirmed/in-progress/due-today details; Stock & labels with display units/counted add-ons/unassigned labels), neutral equal-weight function cards (removed highlighted primary Scan production label card), and richer scrollable pending-production cards showing shelf/status/order no/source/buyer+mobile/fulfillment date+slot/item count+status/materials checklist with Start production & Mark Ready (confirmation-dialog `OrderStatusForms`) and Order form directly on the card. Orders can add items while confirmed/in_production/ready via `AddOrderItems` dialog: embedded portable auto-start scanner (`ScanCamera`), manual code entry, search across available stock units (SL/PU) and product/variant lists, quantity/price override rules, server-side `addOrderItemAction` validation + unit reservation (`from_unit` marks unit sold + finished movement) or made-to-order/counted line, totals/min-payment/refund_due/event recalculation; adding to Ready reopens to In production and reverses Ready consumption first. Migration `20261221000019`: `order_items` soft-delete columns (`voided_at/by/reason`), `recalc_order_totals` excludes voided lines, `consume_order_materials` per-item-status + stock checks, `reverse_order_consumption`, `set_order_status` adds Ready→In production with reversal and clears `ready_at`, `remove_order_item` (restores from-unit unit, soft-void, totals/event), `undo_order_item_unit` (returns unit + restored made-to-order recipe/cost snapshot). UI `OrderItemActions` dialogs for Undo unit fulfillment / Remove item before Ready; all high-impact status transitions (Mark Ready, Undo Ready, Out for delivery, Complete pickup/Mark delivered, Cancel, overrides) require confirmation dialog; Order/Production/Print/Tracker/finance queries exclude voided items. SQL assertions `db/tests/20261221000019_d68_order_edits.sql`; statusGates tests updated. D-68 UI follow-up (owner review 2026-12-23): AddOrderItems uses one unified search/code field (filters stock units/variants live; Enter looks up an exact SKU/PU/SL code; scanner adds directly) and mounts the embedded ScanCamera only while the dialog is open (its own Stop/Start camera control replaces the redundant outer Hide camera toggle); Production hub adds the Cash-style BackButton to `/staff` and removes the fixed-height nested scroll container so all pending-production cards render at full height in normal page scroll. | Owner workflow review 2026-12-22 |
| D-67 | **Production hub restructure + retire make-display + auto-start scanner + enriched scan quick views (owner workflow review 2026-12-22)**: Staff Production `/staff/production` is now a hub matching the Cash pattern — mini dashboard KPIs, role-filtered function cards (Scan production label, Stock & available units, Counted add-on stock, Labels & batches for owner/cashier), and scrollable pending production cards at the bottom with Start/Mark Ready/order form actions. “Make display pieces” (`/staff/display` form/produceUnitsAction) is retired; `/staff/display` redirects to `/staff/production/stock`, product units are made via generic label assignment (auto recipe consumption), historical `produce_units` SQL/`/print/unit-labels` stay for existing batches. Stock page `/staff/production/stock` (search, available unit codes, recent production) and counted add-ons page `/staff/production/addons` are focused subpages; generic label generation/recent batches moved from Admin Catalog to `/staff/production/labels`; Admin Catalog returns to owner-only definitions (old `/admin/products/sku-labels` redirects to production labels; print back-link updated). `ScanCamera` auto-starts camera on mount when permission is not denied/unsupported (still stop/restart button + manual fallback). `/q/<code>` quick views enriched dynamically: order (pipeline, buyer/recipient, schedule/shelf, items, totals/balance/rider due, Confirm cash / Complete pickup / Start production / Mark Ready, order form/tag links), variant SKU (branch in-stock/on-hand count, available unit codes, recipe with on-hand, sell/order/scan production label/stock actions), serialized unit & assigned label (shared UnitQuickView: code badges, status, price/cost, produced/assigned by/at, sold order, sell/order/print unit label/view stock/scan), delivery stub (items + print delivery form). Documented low-priority future Performance KPI use case: attribute who encoded order, started/finished production, assigned generic label; existing actor columns/events already capture this, report deferred to Phase 5. | Owner workflow review 2026-12-22 |
| D-66 | **Production & stock visibility + Sale availability/stock search (owner visual/workflow review 2026-12-22)**: fixed production inventory row mapping bug where snake_case query rows were treated as camelCase (`unitCode` undefined → `/q/undefined`, blank/NaN rows, empty available unit codes; D-66). `/staff/display` now has a GET stock search across product name, variant, SKU, `PU-…` and `SL-…` codes; Stock-by-product cards show in-stock quantity and every available serialized unit code (SL label and/or PU code, plain full-page links to `/q/<PU>`); recent units are clearly explained as one physical item per row (PU permanent code + optional SL sticker label); add-on quantities remain counted. `/staff/sale` loads branch availability: every product/variant shows `in stock` (serialized units) or `on hand` (counted add-ons); search matches product name/SKU/PU code/SL label; matching available stock units list lets the cashier add an exact unit; tapping a non-addon variant with in-stock units sells the next available serialized unit (marks that unit sold, uses its cost) instead of making a new made-to-order line; add-ons with zero counted stock are blocked in UI; cart shows the unit/label codes. | Owner review 2026-12-22 |
| D-65 | **Production/label/counted-stock inventory root-cause fixes + Catalog consolidation (owner review 2026-12-22)**: generic SKU label assignment previously created a `product_units` row without consuming recipe materials or checking stock, and add-on counted stock had no production/receipt ledger or sales deduction. Migration `20261221000018` centralizes `consume_recipe_for_production` (on-hand check + `material_movements` consumption + unit cost), enforces branch-staff authorization in `produce_units` and new atomic `assign_sku_label_production` (label → consumed recipe → `PU-…` unit → `finished_movements` produced → assigned `SL-…`; rejects add-ons/insufficient stock/duplicate labels; unique label-per-unit index), adds `record_counted_stock_movement` for add-ons (receive/produce/waste/return/adjust, no negative stock), and replaces `consume_order_materials` to check branch material/counted on-hand and deduct counted add-ons idempotently. UI: `/staff/display` is now **Production & stock** with KPIs (display units in stock, made today, counted add-ons, unassigned labels), make display form (disabled on shortfall), generic-label steps, counted add-on ledger form/list, stock-by-product cards (in stock/made today/made total/sold/wasted/on hand), and recent units with PU/assigned SL codes; `/admin/products` is **Catalog & labels** with stock columns (in stock/made total or counted on hand), generic label batch generation/recent batches in one place, old `/admin/products/sku-labels` redirects there, Admin nav/overview SKU-labels item merged into Catalog; product detail shows per-variant branch stock; `/q/SL-…` assignment filters to non-add-on variants with recipes and explains recipe consumption. Domain/inventory SQL assertions `db/tests/20261221000018_d65_production_inventory.sql`; live simulation created dummy products `Dummy Rose Bouquet` (Standard/Large recipes) and `Dummy Chocolate Box` (counted add-on), non-cash GCash restock, 2 make-display units + 1 generic-label unit + 10 counted add-ons (notes in handoff). | Owner review 2026-12-22 |
| D-64 | **Slot capacity admin + staff warnings (MVP-3 step 17c, FR-ORD-09)**: owner-only Admin portal page `/admin/capacity` (Admin nav + overview card + Settings link) selects branch + date and shows active time slots with current booked order count, optional `max_orders` (blank removes the rule/no limit, explicit 0 allowed), and at/over status; saves via upsert into existing `capacity_rules` (updated_at trigger already present). Staff create/reschedule forms load a branch capacity map (`src/lib/capacity/data.ts`) and show an at/over-capacity warning while still allowing the order: New Order form (date/slot selection), Sale terminal (Pickup/Delivery date/slot) and order view reschedule form (`ScheduleForm` client component). Pure `evaluateSlotCapacity`/`slotCapacityWarning`/`slotCapacityKey` helpers in `src/lib/domain/capacity.ts` with Vitest tests. Storefront enforcement stays Phase 2. | MVP-3 step 17c implementation 2026-12-22 |
| D-63 | **Purchases/restock + materials forecast (MVP-3 step 17b, FR-INV-04/11)**: migration `20261221000017_purchases_materials_forecast.sql` adds append-only `purchases` + `purchase_lines` (audit triggers, ledger mutation guard) and atomic SQL `record_purchase`: validates owner/cashier branch role, optional supplier, active paid-from account; a cash-drawer purchase requires the branch's open cash session (and writes one negative `cash_movements` `purchase` row); converts each line to stock units (`qty_purchase_unit × units_per_purchase`), appends a `material_movements` `purchase` row (cost per stock unit), and updates global `materials.unit_cost` moving average using total on-hand across branches; non-cash accounts leave the drawer untouched. `/admin/purchases` records multi-line purchases (date, branch, supplier, dynamic material lines with purchase qty + line cost, paid-from, notes, optional receipt upload saved under `FILES_DIR/purchases`), adds suppliers and lists recent purchases. `/admin/materials/forecast` (+ printable `/print/materials-forecast`) lists confirmed/in-production made-to-order items not yet Ready in a branch/date range: required vs on-hand vs shortfall vs suggested purchase units. Admin nav/overview add Purchases & restock; material create/edit accepts optional default supplier; domain helpers `forecastShortfall`/`purchaseUnitsForShortfall` + tests; SQL assertions `db/tests/20261221000017_d63_purchases.sql`. | MVP-3 step 17b implementation 2026-12-22 |
| D-62 | **Owner dashboard + daily sales link + cash session report (MVP-3 step 17a, FR-RPT-01..03)**: `/admin` now opens with a branch dashboard for the working branch — orders by active pipeline status, today's pickups/deliveries grouped by batch/color, awaiting verification (submitted customer payments + rider remittances), delivery fees pending, balance due count/amount, active low-stock materials, unpaid rider fees (riders/deliveries/amount), unacknowledged advances (branch count/overdue plus owner all-branch >24 h alert), gate overrides today, checklist completion (items + staff started/progress), and (owner-only) today's net sales/gross profit/orders KPI linking to `/admin/reports?preset=today&branch=<id>`. Data is loaded server-side per working branch in `src/lib/dashboard/data.ts`; reports reuse `loadReportSummary` from `src/lib/reports/data.ts` (same D-56 formulas). Cash session detail report at `/staff/cash/history/[id]` shows opening, cash-in/cash-out totals, expected, counted, variance/note, cash-ins and cash-outs grouped by movement type, and all movements; linked via **View session report** from `/staff/cash/history`. Pure helpers `summarizeCashMovements` + `describeCashMovement` in `src/lib/domain/cash.ts` with Vitest tests; drawer page reuses them. No migration needed. | MVP-3 step 17a implementation 2026-12-21 |
| D-61 | **Checklist customization & multi-role behavior (owner follow-up 2026-12-21)**: checklist templates/items are manageable by owners **and** cashiers with Admin portal access (`canManageChecklists`), while the `/admin/checklists/board` remains owner-only. Template metadata (name, role, branch) can be edited in addition to items/toggle/delete; deleting a template/item referenced by runs stays blocked (deactivate/edit instead). A staff member with multiple roles (e.g. cashier + florist) receives **one checklist run per matching active template** for the working branch/date — both templates appear as separate cards on `/staff/checklist`, staff-home progress combines all items across runs, owner board lists both runs under that staff member; auto rules evaluate per run for the same branch/date/user. Tests: `src/lib/domain/access.test.ts` (`canManageChecklists`), D-60 SQL assertions include a cashier+florist temp user (2 runs, 16 items, combined 12.5%). | Owner follow-up 2026-12-21 |
| D-60 | **Daily checklists (MVP-3 step 16, FR-STF-03..06)**: tables `checklist_templates`, `checklist_items`, `checklist_runs` (completed_pct 0–100, unique `run_date/branch_id/user_id/template_id`), `checklist_run_items` (unique `run_id/item_id`), with updated_at + audit triggers and delete-blocking triggers on runs/items. SQL functions: `checklist_auto_rule_state` (7 v1 rules against live data — `cash_session_opened`/`cash_session_closed`, `no_pending_verifications` including submitted rider remittances, `todays_tags_printed` via `print_log.document='tag'`, `riders_paid_today`, `no_unacknowledged_advances`, `wastage_logged_today` via `material_movements.occurred_at`), `checklist_recalc_run`, `sync_checklist_run` (auto-tick/untick without overwriting manual ticks), `ensure_checklist_runs` (idempotent daily runs/items for active templates matching roles + branch/null), and `toggle_checklist_run_item` (own run only, photo-required enforcement, auto-checked items cannot be manually unticked, untick clears note/photo). Appendix A.5 templates seeded: Cashier/Store Staff (10 items), Florist (6 incl. photo-required workstation), Owner (3). Staff `/staff/checklist` shows runs grouped Opening/During/Closing with progress %, auto/manual states, safe internal link buttons, photo upload saved under `FILES_DIR/checklists` + `checklist_photo` attachment; staff home Checklist card shows progress ring (and generates runs on first login). Owner-only `/admin/checklists` manages templates and items (create/edit/delete/activate, auto rule, photo required, link, sort) and `/admin/checklists/board` shows per-branch/date staff runs, completion %, and unticked items; Admin nav/overview adds Checklists. SQL assertions `db/tests/20261221000016_d60_checklists.sql`. | MVP-3 step 16 implementation 2026-12-21 |
| D-59 | **Sale checkout payment rule (owner directive 2026-12-21; implemented)**: Only **Take away** requires full payment at checkout. **Pickup later** and **Delivery** created in Sale may be saved with partial payment or no payment at checkout (FR-PAY-03: staff-encoded orders have no minimum); the order becomes `confirmed` with `payment_status`/`balance` calculated from the amount actually received, and the balance is collected later (order view Record payment / scan cash confirm / Pickup completion gate / Delivery COD on dispatch). If the received amount is blank or 0, no payment row is created. At checkout record only the actual amount received (not the full total); change is computed only when received exceeds total (cash). Loopholes traced in current Sale checkout code to fix with this rule: (1) `completeSaleAction` rejects `received < total` for all fulfillment types; (2) it always records payment = full `total` instead of the actual amount received, which would overstate paid/balance; (3) validation always requires payment amount > 0, so zero-payment pickup/delivery is impossible; (4) `SaleTerminal` defaults Amount received to total and shows Change/“Complete sale · total” for pickup/delivery — needs per-type defaults, optional amount, Paid/Balance preview, no negative change, and success screen “Order saved” with balance + tag print; (5) non-cash overpayment currently shows change like cash — define/reject non-cash overpay (or cap); (6) receipt/acknowledgement and `sale_completed`/order event note omit paid/balance for partial payments; (7) cash partial payment still requires open drawer via `record_staff_payment` (correct) while zero/non-cash payment should not require a drawer; (8) verify delivery dispatch sets `cod_amount = remaining balance`, pickup completion remains blocked when balance ≠ 0, and partial payments/refunds/cancel flows do not regress; (9) single method/downpayment at checkout only — split payments remain via later Record payment. Implemented in `src/lib/domain/saleCheckout.ts` (`resolveSaleCheckoutPayment`, + `saleCheckout.test.ts`), `completeSaleAction`, `SaleTerminal`, and verified with `db/tests/20261221000016_d59_sale_partial_workflow.sql`: takeaway partial rejected; non-cash overpay rejected; pickup partial records only received and shows/returns Paid/Balance; delivery zero payment creates no payment row with `cod_amount = balance`; delivery dispatch snapshots COD and pickup Ready→Complete stays hard-blocked while balance ≠ 0 (override cannot bypass); success screen shows Paid/Balance + order form/tag links for pickup/delivery; order event notes total/paid/balance. | Owner directive 2026-12-21 |
| D-58 | **Simplified Cash module hub + closed cash-drawer guard loopholes**: `/staff/cash` becomes a minimal dashboard + big action cards like the staff home, showing only what the role/state needs (owner/cashier: drawer open/close primary action, Record expense, Cash advances, My advances, History; florist: My advances only). Each task is its own focused page (`/staff/cash/drawer`, `/expense`, `/advance`, `/my-advances`, `/history`); recent lists move off the hub; advance types use plain labels (Owner takes cash / Owner adds cash / Staff borrows cash / Staff pays back) with a single type-picker form. Loop holes closed in migration `20261221000015_cash_guard_holes.sql`: `verify_payment` requires an open session and writes the cash movement/session link when the submitted payment method is Cash; `verify_rider_remittance` requires an open session for Cash remittances; `pay_riders` requires an open session before paying rider fees. Payouts/payments pages link to the drawer to open it. Non-cash sales/QR/bank payments stay outside the Cash page (Sale/Orders/Payments/Reports). | Owner review 2026-12-21 |
| D-57 | **Cash drawer sessions, quick expenses & cash advances (MVP-3 step 15)**: staff portal `/staff/cash` (owner/cashier: open/close session with suggested opening from last closing count, live expected cash and movement list, quick expense form with category/amount/paid-from/date/note/receipt photo, owner cash and staff advance forms, recent expenses/advances with owner Void; all staff: personal cash advances awaiting acknowledgement with Acknowledge/Dispute and own advance balance; owner: staff advance balances; florists see the personal acknowledgement view). One open session per branch; cash-drawer expenses and all advances require an open session and post `cash_movements`; non-cash accounts do not touch the drawer. Close requires a variance note when counted ≠ expected. Immutable expenses/advances with owner-only void + reversing `cash_movements` (`type='void'`); advance void also writes a reversal `cash_advances` row (`reverses_id`). Closed-session cash entries cannot be voided. Two-party acknowledgement requires a distinct counter-party (owner for owner entries, branch staff for staff entries) and supports Dispute with note. Staff Cash payments/refunds via `record_staff_payment` (POS, Record payment, scan confirm cash) require an open branch cash session (FR-POS-06); non-cash methods unaffected. Owner `/admin` overview shows unacknowledged >24 h count. Minimal `money_accounts` (cash drawer per branch + GCash/Maribank/BDO/Owner's pocket) and Appendix A.4 variable `expense_categories` seeded; FR-FIN-07/08 remaining Phase 4. Migration `20261221000014_cash_sessions_expenses_advances.sql`; SQL assertions `db/tests/20261221000014_d57_cash.sql`; tests `src/lib/domain/cash.test.ts`. | MVP-3 step 15 implementation 2026-12-21 |
| D-56 | **Owner sales reports & profit analytics (owner request 2026-12-21)**: owner-only `/admin/reports` page in the Admin portal with date-range filters (Today, Last 7 days, This month, Last month, Custom from/to), branch filter (All branches or one assigned branch), and CSV export of completed order rows for the selected range. Shows net sales, gross profit, gross margin %, average order value, discounts, delivery fees and courier/rider fees; daily sales table with refunds/COGS/profit/margin; product & variant profit margins (top 50 by item sales); sales by source; payments collected by method; sales by category with margin; price overrides/discounts with reason and difference vs catalog. Revenue recognized by completed order `completed_at` (Asia/Manila), refunds by verified refund `paid_at`, COGS from order-line `unit_cost_snap × qty`; product/category margins use item line sales before order discounts/delivery fees. Implemented in `src/lib/domain/reports.ts` (+ tests), `src/lib/reports/data.ts`, `src/app/admin/reports/page.tsx`, `src/app/admin/reports/export/route.ts`; no migration needed. | Owner request 2026-12-21 |
| D-55 | **Delivery-fee creation guard + pending customer-fee update on rider-fee approval (owner review 2026-12-21)**: customer delivery fee must be explicitly provided when staff create a delivery order (New Order form, Sale/POS checkout) and when setting it later; blank or negative input is rejected and explicit `0` is allowed only for intentional free delivery, validated by pure `parseCustomerDeliveryFee` in `src/lib/domain/delivery.ts` with Vitest tests. Creation persists `delivery_fee` + `delivery_fee_status = 'set'` and the POS payment must cover the total including the fee. `staff_approve_rider_fee` promotes the approved amount to `orders.delivery_fee` + status `set`, recalculates totals, sets `refund_due` if already overpaid and logs a `delivery_fee_set` event when the customer fee was still `pending`; when already `set`, the rider fee remains a shop cost and the customer total is unchanged. Migration `20261221000013_delivery_fee_guard_and_pending_promotion.sql`; SQL assertions in `db/tests/20261221000013_d55_delivery_fee.sql`. | Owner review 2026-12-21 |
| D-54 | **Rider-collected COD status + rider-fee agreement + Open time + Courier wording (owner review 2026-12-21)**: rider-collected COD now immediately settles the customer side — `orders.rider_collect_due` reduces customer `balance`, tracker shows Paid/Settled, and `orders.payment_status` becomes `to_collect_from_rider` until remittance verification; staff views show “To collect from rider” and block double-collecting cash. Rider fee is decoupled from customer delivery fee and gains an agreement workflow: staff can leave rider fee blank/change it (`pending`), rider accepts (`accepted`) or requests/enters a different fee (`change_requested`), staff approve in dispatch/order view (or set counter fee back to pending), and pickup/payout require accepted fee. Add seeded **Open time** slot (letter `O`, sort 0) as default delivery/pickup time in order/sale/reschedule forms. Replace user-facing “carrier” labels with **Courier** (internal `carrier_type` column retained). Migration `20261221000012_rider_collect_status_fee_acceptance_open_time.sql`. | Owner review 2026-12-21 |
| D-53 | **Payment preference + cash confirmation + upload limit (owner review 2026-12-21)**: customer tracker includes **Cash on Delivery / Cash on Pickup** as a payment preference alongside online methods (`orders.payment_intent`, no payment row/proof required; may be left unspecified and overridden later). Staff can confirm cash on pickup/delivery from scanning the order QR (`/q/SH-…`) or order view (`confirm_cash_payment`, full remaining balance via `record_staff_payment`); pickup Ready + balance 0 shows Complete pickup on the scan quick view; delivery cash confirmation is blocked while unremitted rider COD exists (verify remittance instead). `record_staff_payment` centralizes staff/POS/scan payments and writes cash-session + `cash_movements` hooks for Cash (sale/refund). Confirming a delivery on the rider portal with >1 MB of proof photos failed with Next’s 1 MB Server Action body limit (digest 1138553911); fixed by setting `experimental.serverActions.bodySizeLimit = 25mb` and aligning Nginx `client_max_body_size 25m`. Migration `20261221000011_payment_intent_and_cash_confirm.sql` | Owner review 2026-12-21 |
| D-52 | **Rider portal & COD remittance (owner request 2026-12-21)**: `rider.shoppinher.app` is a separate host mapped to `/rider/*`; riders select their active name + 4–6 digit PIN (no staff account). First-time PIN setup requires the last 4 digits of the rider's registered mobile to prevent name-claim takeover; wrong attempts lock 15 minutes; owner reset clears PIN and rider sessions. Riders can scan an order/DL QR: pickup orders are hard-blocked, courier deliveries blocked, and unassigned/other-rider deliveries require an explicit confirm-with-staff caution before `rider_claim_delivery` assigns the rider (DL issued, event logged). Assigned rider can start ready deliveries (`rider_start_delivery`, fee must be set, COD snapshot synced) and mark delivered (`rider_mark_delivered`) only with ≥1 proof photo and actual `collected_amount` ≤ balance; order becomes completed but balance stays until remittance verified. Riders submit one-branch remittances (`RM-YYMMDD-NNN`) for delivered orders with collected cash: cash requires choosing the owner/cashier recipient (verification restricted to that recipient or an owner), transfer requires method + reference + proof; staff verify/reject in `/staff/payments`. Verification creates one verified rider-submitted payment per item, recalcs order totals, records cash-in `cash_movements` for cash in an open session, and rejects double remittance/immutable remittance rows; rejected remittances free deliveries for resubmission. Rider portal shows active jobs, to collect, to remit, pending remittances, fees owed, proofs, remittances and payout history. Rider fee payouts are separate (no netting) and `pay_riders` blocks paying fees while the rider holds unremitted COD. Migration `20261221000010_rider_portal_remittances.sql`; tests in `src/lib/domain/rider.test.ts`; UI in `src/app/rider/*` | Owner request 2026-12-21 |
| D-51 | **Riders, dispatch, delivery forms & rider payouts (MVP-3 step 14)**: rider registry is owner-managed in the Admin portal at `/admin/riders` (name, mobile, plate, optional photo, default fee, active) and riders never log in. The working-branch dispatch board at `/staff/dispatch` groups delivery orders for a date by slot/color and assigns an in-house rider or third-party courier (name, booking ref, fee) through the atomic SQL function `assign_delivery_carrier`, which issues the `DL-YYMMDD-NNN` control number on first assignment and blocks changes after completion or payout. Delivery forms at `/print/delivery-form` (single order or bulk by date/slot) print the delivery copy plus perforated rider claim stub with the DL QR, COD amount, and a Google Maps QR when a lat/lng pin was captured in the order form or fulfillment editor (`Use my location` / manual coordinates; the Leaflet drag-pin UI remains optional enhancement). Rider payouts use `rider_payouts` with new code `RP-YYMMDD-NNN` and atomic SQL `pay_riders`: one delivery on the spot or several end-of-day deliveries for the same rider/branch, only after the delivery is marked delivered; the function marks deliveries paid and rejects double payment (`PAID on <date> by <staff>`), and scans of paid stubs at `/q/DL-…` or `/staff/payouts` show that warning in red with no pay action. Payout action is linked to the branch's open cash session (created in migration `0009` with `cash_movements` append-only guard) and records a negative `rider_payout` movement when a session is open; full cash-session UI/expenses/advances remain step 15. Printable payout slip at `/print/payout-slip` | MVP-3 step 14 implementation 2026-12-21 |

---

## 18. Pre-Launch Inputs Checklist

*Data to collect/enter — not design decisions. The system runs with placeholders until provided.*

| # | Input | Needed by | Placeholder until then |
|---|---|---|---|
| I-01 | Domain name — planned `shoppinher.app` on Cloudflare | Phase 0 (buy/point DNS) | `http://<vm-host>` / Tunnel hostname |
| I-02 | Gmail account + App Password (+ optional fallback account) | Phase 1A (FB emails) | Emails queued, not sent |
| I-03 | GCash, Maribank, BDO QR images, account names, masked numbers | Phase 1A | Methods inactive online |
| I-04 | Staff list: names, emails, roles, branches | Phase 0 | Owner account only |
| I-05 | POP1 details (name, address, dates) | Jan 25 | — |
| I-06 | Riders: names, mobiles, plate nos., default fees | Jan 25 | — |
| I-07 | Delivery fee presets (area, customer fee, rider fee) | Jan 4 | Manual fee entry |
| I-08 | Slot times/colors (defaults in §9.2) | Jan 4 | Defaults |
| I-09 | Product designs: photos, names, sizes, prices, recipes | Jan 10 | Seed from Appendix A |
| I-10 | Material units & purchase conversions; opening stock per branch | Jan 24 | Seed units in Appendix A |
| I-11 | `default_misc_cost` | Jan 10 | ₱0.00 |
| I-12 | Printer (half-letter capable; color inkjet recommended), half-letter plain & sticker paper | Jan 20 | — |
| I-13 | Checklist wording (seed in A.5) | Jan 25 | Seed |
| I-14 | Policies text: delivery, refund, substitution, privacy | Phase 2 | Generic templates |
| I-15 | Official Facebook page URL (landing CTA and later links) | Phase 0 (landing) | `https://www.facebook.com/shoppinher` placeholder in `src/lib/site.ts` |
| I-16 | **Parked/optional:** PayMongo merchant account/KYC + live/test keys, webhook secret, enabled payment methods/fees, refund policy (only needed if PayMongo Hosted Checkout is approved for Phase 5 — see §7.16) | Phase 5 (only if unparked) | Gateway disabled; manual QR verification remains active |

---

## 19. Change Log

| Version | Date | Changes |
|---|---|---|
| 0.55 | 2026-12-22 | D-85 docs-only planned Phase 4-2 staff productivity & bouquet maker attribution: per-item made_by/made_at capture at Mark Ready, existing encoder/event/unit/label attribution, owner `/admin/productivity` with date-range/branch/staff filters + CSV + unattributed bucket, optional opt-in “Crafted by” customer display; Phase 4 split into 4-1 finance/analytics and 4-2 productivity; implementation slices, tests, open owner decisions documented |
| 0.54 | 2026-12-22 | D-84 docs-only: document PayMongo Hosted Checkout API as parked Phase 5 option (FR-PAY-11 / §7.16 flow, amount/webhook/idempotency/security guards, planned env/settings/schema, open owner decisions I-16); STACK/MVP/AI_HANDOFF next plans updated; no code/dependency/migration/deploy |
| 0.53 | 2026-12-22 | D-83 tracker pending-submission collapsed payment panel with reopen/pay-full action; order quick view extracted/refactored with prominent customer insights, themed actions and removal of order-form printing; contextual back labels for quick view/print routes |
| 0.52 | 2026-12-22 | D-82 context-aware global BackButton (in-app click origin tracking + safe internal fallback + route labels), Payment verification customer insights + explicit View order actions (waiting payments, remittance items, recent payments), deduplicated tracker paid-at-store notice; navigation helper tests |
| 0.51 | 2026-12-22 | D-81 tracker downpayment-first Cash on Pickup/Delivery guard: hide/block cash preference while awaiting minimum downpayment in UI, server action and DB trigger; clear QR-vs-in-store messaging; pure helper + Vitest + SQL assertions (migration 0029) |
| 0.50 | 2026-12-22 | D-80 custom orders feature toggle (`custom_orders_enabled` admin setting + DB insert guard), collapsible option groups (admin + public builder), product ordering customization prompt + visual 5-step workflow (no inline option groups in normal cart; tracker workflow step), hard minimum-downpayment confirmation guard (no override; SQL trigger + `set_order_status` + domain/UI) closing cash-on-pickup confirmation loophole; migration 0028 + SQL assertions + docs |
| 0.49 | 2026-12-22 | D-79 server sleep/suspend + tunnel hardening: bootstrap masks systemd sleep targets, disables logind lid/idle suspend, locks GNOME idle-suspend policy + dconf, disables NetworkManager Wi-Fi power save, cloudflared `Restart=always`/no start-limit; doctor checks + ops dry-run test + DEPLOYMENT/OPERATIONS outage troubleshooting (root cause: GNOME idle suspend on `appserver` caused ~20 minute 530/1033 outage) |
| 0.48 | 2026-12-25 | D-78 Phase 3 custom orders & quotes: `/customize` builder (product customization + Build your own size tier, owner option groups `/admin/storefront/options`, no prices, reference photos, OTP/map/capacity), `quote_pending` intake (`place_custom_request`), staff quote editor + versioned `send_quote`/`resend_quote` + `quote_sent` email, tracker quote response (`respond_quote` accept/request changes/decline), accepted-quote line/recipe locking, payment/delivery-fee/status guardrails, `expire_quotes` cron + timer, staff FB save-as-quote, print/order-view custom details, SQL/Vitest coverage |
| 0.47 | 2026-12-24 | D-77 staff password reset links (owner-created single-use/reset page wording/login guidance), `shoppinher-ops glassbreak` owner superuser command (generated password, all active branches, dry-run + ops tests), fresh-start confirmation + sample demo data + SMTP disabled on production |
| 0.46 | 2026-12-24 | D-76 production baseline: latest `main` deployed on `appserver` (`2cfc8de`, previous release set, doctor clean), temporary owner + combined cashier+florist production accounts (credentials root-only in `/root/shoppinher-temp-accounts.txt` on VM, remove/rotate before go-live), old VM cleanup/isolation (cloudflared config/credentials/units removed, production timers disabled, shared SMTP credentials/tunnel ID removed, CRON/OTP rotated, DB/files/backups pending owner decision); no restore/scrub yet |
| 0.45 | 2026-12-24 | D-75 production VM replacement/cutover to `appserver` + new Cloudflare Tunnel, `openssh-server` bootstrap fix (`ea6ee5c`), Cloudflare Access SSH verification/testing, DNS overwrite (`1003`)/file-config guidance, passwordless sudo setup documented, old VM cleanup/local-test handoff, fresh production DB and temporary combined cashier/florist account plan |
| 0.44 | 2026-12-24 | D-74 deployment/operations overhaul: canonical `shoppinher-ops` CLI + fresh Debian 13 `bootstrap.sh`, release layout/symlink switch/auto-rollback + pre-deploy DB restore, 12-hour atomic verified PostgreSQL backups (7d/14 + separate pre-deploy retention) + daily scratch restore-test, health endpoint DB/commit check, UFW/SSH key-only/Cloudflare Access SSH (`ssh.shoppinher.app`), security-only unattended-upgrades + optional `ops update`, hardened systemd units, rewritten DEPLOYMENT.md + new OPERATIONS.md, ops shell test harness/CI, no new libraries; no auto-deploy timer, dev portal deferred |
| 0.43 | 2026-12-24 | D-73 tracking code visibility: tracking code shown as usable value on tracker header + panel, Find my orders cards, staff Orders cards/search, staff order view/quick view, receipt, and all order emails (`{{tracking_code}}` + `{{tracking_url}}`); migration `20261224000023` + email context helper/tests + SQL assertions |
| 0.42 | 2026-12-24 | D-72 Valentine's rehearsal seed + workflow checks (200 orders / 2 branches / 4 batches, bulk print, dispatch, rider payouts spot+EOD, transfer to POP1, both cash sessions closed 0 variance) on scratch DB; Production hub **Print by batch** links for tags and production order forms, bulk `/print/order-form?date=&slot=`, `/print` print center; guarded `--confirm`/`--rollback` rehearsal script documented |
| 0.41 | 2026-12-24 | D-71 rider pickup confirmation/undo/address+claim guards, remittance vs customer payment labels (`customer_method_label`), configurable `min_downpayment_amount` (default ₱500) across online + New Order, comprehensive Orders portal with closed audit and awaiting-payment visibility, Dispatch Active pipeline + Day schedule views, payment branch-access guards, fixed bottom navigation across staff/rider/admin; migration `0022` + SQL/Vitest tests + UI live verification |
| 0.40 | 2026-12-23 | D-70 shelf-code guard + tag print 404 fix + featured list scrolling: migration `20261223000021` trigger/backfill ensures active orders always have shelf codes; single-order `/print/tags` works for legacy orders without shelf code and checks branch access; storefront featured row is an all-featured horizontal snap-scroll rail; admin featured checklist is scrollable; SQL assertions + docs/handoff updated |
| 0.39 | 2026-12-23 | Phase 2 storefront ordering + customer tracking (D-69): `storefront_mode=ordering`, `/admin/storefront` configuration (hero/announcement/featured products/FAQs/policies/email templates/online toggles), public storefront pages + cart/checkout wizard with Leaflet map pin + Turnstile/rate limits, atomic `place_online_order`, short 12-char Crockford tracking tokens (FR-TRK-01 updated) with token regeneration, `tracker.shoppinher.app` host routing + tracker QR + find-my-orders options, email outbox/OTP/templates + payment/status triggers, unpaid expiry + cleanup cron endpoints/timers, guarded demo product seed, deployment/Nginx/Tunnel updates, SQL assertions + Vitest tests/doc updates |
| 0.1 | 2026-12-20 | Initial draft from notes, legacy Access DB and Excel review |
| 0.2 | 2026-12-20 | Incorporated owner answers: payment rules (delivery 100% + staff-set delivery fee + balance request; pickup downpayment), GCash/Maribank/BDO configurable QR, multi-role users, multi-branch (Valentine's pop-up), half-letter printing, all-custom-quoted, add-on products without recipes, SKU + QR for variants, unit QR for display pieces, mobile sale by scanning, QR order tags with batch colors & shelf codes, email OTP, map pin (Leaflet/OSM), rider pay status (spot/EOD), audited cash advances with two-party acknowledgement, staff mobile portal & daily checklist, free-tier hosting (Netlify + Supabase), revised roadmap; open questions closed into Decision Log; added Pre-Launch Inputs |
| 0.3 | 2026-12-20 | Hosting split: Vercel Hobby for dev/previews (`main`), Netlify Free for production (`release`), Vercel Pro as upgrade path; added §12.1.1 Environments & hosting with rationale, release flow and migration trigger; host-agnostic rule; updated D-02, §12.3, §12.6, Phase 0 and build step 1 |
| 0.4 | 2026-12-20 | Owner decision: Vercel Hobby for previews **and** production until upgrading to Vercel Pro (recommended before Feb 8, 2027); Netlify Free demoted to standby; rewrote §12.1.1 (env-scoped Supabase projects, accepted risk & mitigations, upgrade triggers); updated §1, G17, D-02, §12.3, §12.6, Phase 0, build step 1; I-01 placeholder domain now `*.vercel.app` |
| 0.5 | 2026-12-20 | Phase 0 started: single Supabase project as dev until prod is created before go-live (§12.1.1); code regex generalized to "minimum width, grows" (§9.1) |
| 0.6 | 2026-12-20 | Owner decision after Vercel deployment check: `main` is the Vercel Production branch; `release` retired; feature branches/PRs deploy Preview; updated D-02, §12.1.1, §15 Phase 0 and §16.2 build step 1 |
| 0.7 | 2026-12-20 | Owner decision: remove Supabase and Vercel; run on local Linux VM with locally installed PostgreSQL and app-owned staff auth/sessions/invites; local files + systemd/cron + off-machine pg_dump backups; updated overview, G17, §11, §12.1–12.7, §13, §15, §16, D-02, D-32, I-01 |
| 0.8 | 2026-12-20 | Fresh start after archiving the Vercel/Supabase build (archive branch/tag `archive-vercel-supabase-2026-12-20`): hosting fixed to local Linux VM (PostgreSQL + Nginx + Next.js under systemd) published at `shoppinher.app` through Cloudflare Tunnel (outbound-only, no open ports); scheduling via systemd timers (no `pg_cron`/`pg_net`); files on local disk (no buckets/signed URLs); deploy/backup scripts and VM runbook added; repo reset to docs + minimal scaffold + tooling; updated §1, §12.1–12.7, §13.3, §15, §16, D-02, D-33–D-35, I-01 |
| 0.9 | 2026-12-20 | Vibe-coding docs finalized before build: added [STACK.md](STACK.md) (frameworks, installed vs planned, no Auth.js), [UI.md](UI.md) (palette from logo, minimalist ecommerce direction), [MVP.md](MVP.md) (MVP-0 landing → MVP-3 peak readiness); clarified stack rows (Base UI/shadcn, Zod + RHF, app-owned auth), added D-36 (app-owned auth, no Auth.js/NextAuth) and D-37 (UI direction), inserted landing page as build order step 2 and renumbered, added docs map/session workflow to AGENTS.md |
| 0.10 | 2026-12-20 | MVP-0 implemented (FR-WEB-01 `coming_soon`): brand tokens in `globals.css`, minimalist landing at `/` with logo badge + Facebook CTA, site copy in `src/lib/site.ts`; added I-15 (official Facebook page URL) with a placeholder; documented the Docker evaluation (not adopted for MVP) in DEPLOYMENT.md and Debian 13 setup notes; Docker remains out of scope unless the owner overrides |
| 0.11 | 2026-12-21 | Owner design change: added generic tracked SKU labels (`SL-YYMMDD-NNNN`, `sku_labels`, scan-to-assign to inventory, D-38), label print paper exception with Letter/Folio/A4 tiled sheets and QR/label cutout outlines (D-39), and staff portal landing/permission-filtered modules/subtle branch + installable homescreen app manifest/SW (D-40). Updated FR-CAT-06, §9.1, §9.3, §9.8, §11.2 |
| 0.12 | 2026-12-21 | Owner UI direction confirmed as preferred style (D-41 unified mobile-first shell for staff portal + back office). Added scanner URL extraction + camera scanning (D-42), payment method configuration with uploads/placeholder QR (D-43), status-gate production workflow, printing (tags/receipt/order form), mobile sale/POS, delivery fee/balance/Messenger copy, and catalog-only storefront |
| 0.13 | 2026-12-21 | Adaptive desktop staff portal + persistent camera-permission handling (D-44); MVP-3 step 13 implemented: make-for-display (`produce_units` SQL, per-unit labels `/print/unit-labels`), fulfill-from-unit on order lines, stock transfers (materials/counted add-ons/display units) with receiving and printable transfer slip |
| 0.16 | 2026-12-21 | Owner review fixes (D-47): unified Production & fulfillment workflow card (type-aware actions + cancel; removed top action group), fluid stepper fix (no clipping/overflow), customer payment screenshot upload on tracker/payment page with `submitted` payments + proof attachments, staff verification queue proof previews + duplicate-ref warning, order payment history dialog with reference image, consistent BackButton, mobile overflow/min-width fixes |
| 0.18 | 2026-12-21 | Balance guards + COD & POS delivery (D-49/D-50): pickup completion hard-guarded by balance (UI notice + SQL no-override), delivery dispatch removes balance gate and syncs remaining balance to `cod_amount` (recalc + dispatch), Sale/POS adds Delivery fulfillment with address capture and confirmed delivery order workflow, tests/docs updated |
| 0.17 | 2026-12-21 | New-order workflow refinement (D-48): responsive controlled 4-step order form + sticky summary, draft preserved on validation errors, delivery address/recipient/mobile validation stored on deliveries, date/discount/FB-link validation, fulfillment type change pickup↔delivery with fee reset/tag-outdated/refund-due/audit, Fulfill-from-stock dialog with QR camera/wedge scan + in-stock search, refund ceiling validation |
| 0.15 | 2026-12-21 | Owner bug fixes/improvements (D-46): single dynamic status pill (no duplicate ProductionStatusBadge), distinct payment/balance/tag pills, modern connected production stepper adapted to pickup/delivery, customer card above production, top action group with cancel/override reason dialogs (removed separate Fulfillment actions card), public tracker `/t/<token>` implemented + receipt tracker QR, sale search-only results + View-all-products dialog, stronger active navigation states |
| 0.14 | 2026-12-21 | Owner UI/architecture review implemented (D-45): single operational staff portal for all roles; `/admin` reduced to Admin portal (Catalog, SKU labels, Materials, Staff, Settings, Audit only); removed duplicate POS vs New Sale route (unified `/staff/sale`); unified quick view + full order details into one responsive `/staff/orders/[id]` with organized cards, production status pill/pipeline, separate Production card and clearer Start/Mark Ready workflow; prominent production/status pills; user-name dropdown with sign-out; redirects for old back-office URLs; `/staff` landing for owners too |
| 0.19 | 2026-12-21 | MVP-3 step 14 (D-51): rider registry (`/admin/riders`), dispatch board (`/staff/dispatch`) with rider/courier assignment and bulk delivery forms, `/print/delivery-form` with rider claim stub + DL/Google Maps QRs, rider payouts (`/staff/payouts`, on-the-spot + end-of-day) using atomic SQL `pay_riders`, payout slip, paid-stub QR protection in `/q/DL-…` and scanner, new `RP-YYMMDD-NNN` payout code, migration `20261221000009` (`rider_payouts`, `cash_sessions`/`cash_movements` payout hook, `assign_delivery_carrier`/`pay_riders`), optional map pin lat/lng capture on delivery orders |
| 0.20 | 2026-12-21 | Rider portal + COD remittance (D-52): `rider.shoppinher.app` host routing; rider name + PIN auth with first-time mobile-last4 check, lockout and owner reset; rider claim/scan guards (pickup/courier blocked, unassigned/other-rider requires confirm-with-staff); rider pickup (`rider_start_delivery`) and delivered-with-proof + actual collected cash (`rider_mark_delivered`); proof attachments; `rider_remittances`/`rider_remittance_items` (`RM-YYMMDD-NNN`) with cash recipient staff selection and transfer proof, staff verify/reject in payments queue, verified payments + cash-movement hook + order recalculation, no double remittance, fee-payout unremitted-cash guard; rider home/deliveries/scan/remit/history UI; migration `20261221000010` |
| 0.21 | 2026-12-21 | Payment preference & cash confirmation (D-53): tracker Cash on Delivery/Cash on Pickup preference (`orders.payment_intent`); `record_staff_payment` centralized staff cash/e-wallet recording with cash-session/movement hooks (used by Record payment, POS and scan); `confirm_cash_payment` one-tap full-balance cash confirmation on `/q/SH-…` and order view with delivery unremitted-rider-COD guard; pickup scan quick view Complete pickup; fulfillment conversion updates cash preference; rider/customer preference display; Next/Nginx upload limit 25 MB fixing rider delivery photo error 1138553911; migration `20261221000011` |
| 0.22 | 2026-12-21 | Rider-collected COD settlement + rider-fee agreement + Open time + Courier wording (D-54): `orders.rider_collect_due` / `to_collect_from_rider` status (customer tracker settled, staff to collect from rider), rider fee `pending`/`accepted`/`change_requested` workflow with rider accept/request and staff approve/counter in dispatch/order view, payout requires accepted fee, staff double-collection guard, Open time slot default, all UI carrier labels changed to Courier; migration `20261221000012` |
| 0.38 | 2026-12-22 | D-68 Production hub polish + editable orders + reversible Ready: Cash-style dashboard/function cards, richer pending cards with visible Start/Mark Ready actions; add items dialog (stock unit search/product variant + portable scanner), remove item soft-void + unit restore, undo unit fulfillment, undo Ready reversing material/counted consumption; confirmation dialogs for Mark Ready/Undo Ready/Out for delivery/Complete/Cancel/overrides; migration `20261221000019` + SQL assertions + status tests; voided item filters across totals/reports/prints/tracker |
| 0.37 | 2026-12-22 | D-67 Production hub restructure (mini dashboard + function cards + scrollable pending cards), retire Make display (`/staff/display` redirect, labels-only production), move generic label batches to Staff Production Labels and return Catalog to definitions; auto-start scanner camera; dynamic enriched `/q/<code>` quick views for order/SKU/unit/label/delivery; document low-priority staff performance KPI attribution use case (Phase 5) |
| 0.36 | 2026-12-22 | D-66 production stock visibility + Sale availability/stock search: fixed snake_case unit row mapping (Open unit `/q/undefined`/blank recent units bug), Production & stock stock search across product/SKU/PU/SL codes, available unit codes on product cards, plain `/q/<PU>` links, clearer recent-production copy; Sale loads per-branch availability counts + serialized stock units, shows in-stock/on-hand counts in product picker/dialog, searches PU/SL codes, lists matching stock units, sells available serialized units by default, blocks zero-stock add-ons |
| 0.35 | 2026-12-22 | D-65 production/label/counted-stock inventory root-cause fixes: migration `20261221000018` (`consume_recipe_for_production`, authorized `produce_units`, atomic `assign_sku_label_production`, counted add-on ledger `record_counted_stock_movement`, order consumption stock checks + counted add-on deduction); `/staff/display` Production & stock (stock counts, add-on ledger, recent PU/SL units); Catalog & labels consolidated (`/admin/products#labels`, legacy SKU labels redirect, nav/overview merged, stock columns, product variant stock); `/q/SL-…` assignment only producible non-add-on variants; SQL assertions; dummy products/restock/production simulation |
| 0.34 | 2026-12-22 | MVP-3 step 17c (D-64): admin `/admin/capacity` branch/date slot limits using existing `capacity_rules` (blank = off, 0 allowed), booked count excluding cancelled/expired; New Order, Sale and order reschedule show at/over-capacity warnings while allowing proceed; pure capacity helpers + tests; Admin nav/overview/settings links |
| 0.33 | 2026-12-22 | MVP-3 step 17b (D-63): append-only `purchases`/`purchase_lines` + atomic `record_purchase` with global moving-average material cost, purchase-unit conversion and cash-session purchase cash-out; `/admin/purchases` multi-line restock form + supplier add + recent purchases + receipt upload; `/admin/materials/forecast` + printable forecast (required vs on-hand vs shortfall vs suggested buy); material supplier field; domain forecast helpers + tests; SQL assertions; migration `20261221000017` |
| 0.32 | 2026-12-21 | MVP-3 step 17a (D-62): owner `/admin` operational dashboard for the working branch (orders by status, today's pickups/deliveries by batch, awaiting verification, delivery fees pending, balance due, low stock, unpaid riders, unacknowledged advances, gate overrides today, checklist completion, owner today's sales KPI linking to `/admin/reports?preset=today`); `/staff/cash/history/[id]` cash session report (opening, cash-ins/cash-outs grouped by type, expected, counted, variance/note, movements) linked from cash history; pure cash movement summary/description helpers + tests; reuses D-56 report summary helpers; no migration |
| 0.31 | 2026-12-21 | Revised delivery sequence (owner directive): split step 17 into 17a dashboard/daily sales/cash session report, 17b purchases/forecast, 17c capacity; then step 18 rehearsal, go-live, and continue immediately through Phase 2 storefront ordering → Phase 3 custom orders & quotes → Phase 4 finance & analytics → Phase 5 enhancements |
| 0.30 | 2026-12-21 | Checklist customization & multi-role behavior (D-61): templates/items manageable by owner + Admin-portal cashier; template name/role/branch edit form; board remains owner-only; multi-role staff get one run per matching template (combined progress, separate cards); access helper/test + D-60 SQL multi-role assertion |
| 0.29 | 2026-12-21 | Daily checklists (D-60): checklist tables + atomic SQL functions (daily idempotent run generation, v1 auto-check rules, manual toggle with photo enforcement, completion %), Appendix A.5 seeds, staff `/staff/checklist` page + home progress-ring card, owner `/admin/checklists` template editor and `/admin/checklists/board`, admin nav/card, migration `20261221000016`, domain tests + SQL auto-rule assertions |
| 0.28 | 2026-12-21 | Sale checkout partial-payment rule (D-59) implemented: pure `resolveSaleCheckoutPayment` rules + Vitest tests; `completeSaleAction` allows partial/zero payment for Pickup/Delivery, records only actual received, skips payment row at zero, rejects non-cash overpay, returns Paid/Balance/paymentStatus; `SaleTerminal` per-type amount UI, Paid/Balance preview, inline validation, saved-order success with Paid/Balance + order form/tag print links; order event paid/balance note; SQL workflow assertions for pickup balance gate and delivery COD sync |
| 0.27 | 2026-12-21 | Cash drawer mobile polish (D-58): fixed History summary tile clipping at narrow widths (stacked label/value rows on phones, 3-column tiles at `sm+`), zero cash-out no longer shows `−₱0.00`, responsive hub action cards below 360 px, min-width/wrap guards on cash cards/forms/notes/fields, safe-area bottom padding for staff layout/bottom nav. Sale checkout payment rule directive recorded as D-59 (full payment only for Take away; pickup/delivery partial/zero allowed) with traced loopholes queued as the next implementation slice |
| 0.26 | 2026-12-21 | Simplified Cash module (D-58): hub `/staff/cash` mini dashboard + role/state-filtered action cards, focused subpages drawer/expense/advance/my-advances/history, plain-language advance type picker, recent lists and owner staff balances moved to their task/history pages; migration `20261221000015` closes cash guard loopholes (`verify_payment` cash, `verify_rider_remittance` cash, `pay_riders` require an open cash session and always post movements), payout/payment UI links to open the drawer; tests + SQL assertions updated |
| 0.25 | 2026-12-21 | MVP-3 step 15 (D-57): cash drawer sessions (open/close, suggested opening, expected cash, variance note), quick expenses with receipt upload and paid-from accounts, cash advances/withdrawals with two-party acknowledge/dispute/void and balances, minimal `money_accounts` + variable expense categories seed, immutability guards and atomic SQL functions, `/staff/cash` UI + nav + owner >24 h alert, migration `20261221000014`, domain tests and SQL assertions |
| 0.24 | 2026-12-21 | Owner sales & analytics report (D-56): owner-only `/admin/reports` with date-range/branch filters, net sales/gross profit/margin/AOV summary, daily sales, product/variant profit margins, source/category/payment-method breakdowns, price overrides, and CSV export; pure report formulas/range/CSV helpers with Vitest tests; DESIGN/UI/handoff updated |
| 0.23 | 2026-12-21 | Delivery-fee creation guard + pending customer-fee promotion (D-55): required explicit customer delivery fee on New Order and Sale/POS delivery checkout (blank/negative rejected, explicit 0 for free delivery) persisted with status `set` and included in POS payment total; `setDeliveryFeeAction` rejects blank input; `staff_approve_rider_fee` migration `20261221000013` promotes approved rider fee to pending customer `delivery_fee` with recalc/refund_due/`delivery_fee_set` event while preserving already-set customer fees; domain tests + SQL assertions (`db/tests/`) |

---

## Appendix A — Seed Data

> Day-1 Excel catalog prices; confirm during I-09. Dried and Assorted price points are seeded as **separate designs** (products) to be renamed with real design names and photos.

### A.1 Categories
| Code | Category | Add-on? |
|---|---|---|
| FF | Fresh Flowers | – |
| DF | Dried Flowers | – |
| AF | Assorted Flowers | – |
| BL | Balloons | – |
| CK | Cakes | ✓ |
| ST | Stuffed Toys | ✓ |
| AO | Other Add-ons (chocolates, cards) | ✓ |

### A.2 Products & variants (₱)
| Cat | Product (design) | Variants |
|---|---|---|
| FF | Local Rose Bouquet | Small 150 · 3 pcs 500 · 6 pcs 1,200 · 1 doz 1,700 · 1.5 doz 2,100 · 2 doz 2,800 · 3 doz 3,500 · 5 doz 5,500 |
| FF | Carnation Bouquet | 3 pcs 550 · 6 pcs 1,200 · 1 doz 1,900 |
| FF | China Rose Bouquet | 1 pc 550 · 3 pcs 1,000 · 5 pcs 1,900 · 10 pcs 3,800 · 18 pcs 6,500 · 20 pcs 6,900 |
| DF | Dried Design S1 / S2 / S3 / S4 | Small: 500 / 650 / 850 / 1,000 |
| DF | Dried Design M1 / M2 / M3 | Medium: 1,500 / 1,800 / 1,900 |
| DF | Dried Design ML1 … ML5 | Medium-Large: 2,000 / 2,100 / 2,300 / 2,500 / 2,900 |
| DF | Dried Design L1 / L2 | Large: 3,000 / 3,500 |
| DF | Dried Design XL | XL: 4,000 (range to 5,000) |
| DF | Dried Design XXL | XXL: 10,000 (from) |
| AF | Assorted Bouquet | Small 500–1,000 · Medium 1,500–1,900 · M-L 2,000–2,900 · Large 3,000–3,500 · XL/XXL 4,000+ |
| BL | Balloon Bouquet | Small 200 · Medium 350 · Large 500 |
| BL | Hot Air Balloon | Small 1,500 · Medium 1,800 · Large 2,500 |
| CK | Cake | Heart 500 · 7" 950 · Tulips 1,200 · 9" 1,800 · Custom 3,500 |
| ST | Stuffed Toy | Extra Small 150 · Small A 550 · Small B 800 · Medium A 1,000 · Medium B 1,500 · Large 2,500 |

### A.3 Materials (₱ per stock unit, seed units)
| Category | Material | Unit | Cost |
|---|---|---|---|
| Fresh Flowers | Local Rose | stem | 40 |
| Fresh Flowers | Carnations | stem | 70 |
| Fresh Flowers | Cluster Carnations | stem | 70 |
| Fresh Flowers | China Rose | stem | 150 |
| Fresh Flowers | Mums | bunch | 350 |
| Fresh Flowers | Lilies | stem | 500 |
| Fresh Flowers | Sunflower | stem | 350 |
| Fresh Flowers | Baby's Breath | bunch | 100 |
| Fresh Flowers | Gypsophila | bunch | 100 |
| Dried Flowers | Local Fillers | bunch | 50 |
| Dried Flowers | Wood Rose S / M / L | pc | 10 / 25 / 45 |
| Dried Flowers | Imported Fillers | bunch | 100 |
| Dried Flowers | Imported Single Stem Fillers | stem | 15 |
| Balloons | Transparent Balloon | pc | 50 |
| Balloons | Latex Balloon | pc | 5 |
| Balloons | Foil Balloon | pc | 25 |
| Balloons | Balloon Stick S / L | pc | 8 / 15 |
| Wrappers, Ribbons & Others | Floral Foam | block | 30 |
| Wrappers, Ribbons & Others | Plain / Printed / Butterfly Wrapper | sheet | 10 / 15 / 50 |
| Wrappers, Ribbons & Others | Ribbon Plain / Mesh / Printed | pc | 5 / 10 / 8 |
| Wrappers, Ribbons & Others | Glue Stick | pc | 3 |
| Wrappers, Ribbons & Others | Scotch Tape | roll | 25 |
| Wrappers, Ribbons & Others | Sticker S / M / L / XL | pc | 25 / 50 / 100 / 150 |

("Other Supply" from the Excel is not seeded — see D-20.)

### A.4 Expense categories, fixed costs, payment methods, slots
- **Expense categories (variable)**: Meals (Lunch/Snacks), Flowers (walk-in/misc), Fare/Delivery, Rider Fees, Parcel/Shipping, Drinking Water, Misc. Supplies, Marketing/Ads, Other.
- **Fixed**: Salary ₱9,100 · Internet ₱750 · Water ₱550 · Electricity ₱3,500 · Rent (if any) — 26 working days.
- **Payment methods**: Cash (store only), GCash, Maribank, BDO (store + online).
- **Time slots**: A Blue 8–11 AM, B Yellow 11 AM–2 PM, C Green 2–5 PM, D Pink 5–8 PM.
- **Branches**: MAIN (active). POP1 created in Phase 1B.

### A.5 Checklist templates

**Cashier / Store Staff**
| Section | Item | Auto rule |
|---|---|---|
| Opening | Open the cash drawer and count the starting cash | `cash_session_opened` |
| Opening | Check today's pickups and deliveries | — |
| Opening | Print tags for today's orders | `todays_tags_printed` |
| Opening | Check payments waiting for verification | `no_pending_verifications` |
| During | Verify new payments (every hour) | — |
| During | Record expenses right away | — |
| During | Update order status when orders leave the shop | — |
| Closing | Pay riders / collect claim stubs | `riders_paid_today` |
| Closing | Make sure all cash advances are acknowledged | `no_unacknowledged_advances` |
| Closing | Count cash and close the drawer | `cash_session_closed` |
| Closing | Put fresh flowers in the cooler; lock up | — |

**Florist**
| Section | Item | Auto rule |
|---|---|---|
| Opening | Check today's production list by batch color | — |
| Opening | Check flowers for wilting; log wastage | `wastage_logged_today` |
| During | Mark orders **Ready** as soon as they're done | — |
| During | Make display bouquets and stick QR labels | — |
| Closing | Check tomorrow's production & materials forecast | — |
| Closing | Clean the workstation (photo) | photo required |

**Owner**
| Section | Item | Auto rule |
|---|---|---|
| Closing | Review cash session reports & variances | — |
| Closing | Acknowledge your cash withdrawals | `no_unacknowledged_advances` |
| Closing | Review gate overrides & checklist board | — |

---

## Appendix B — Legacy Field Mapping

| Legacy Access field | New model |
|---|---|
| Customer Number | `customers.id` (humans use `orders.order_no`) |
| Customer Name / Contact Number | `customers.full_name` / `customers.mobile` |
| Product Name / Design Number / Qty | `order_items` (variant, `sku_snap`, qty) |
| Date of Order/Reservation | `orders.created_at` |
| Pick-up/Delivery Date, Date of Pick-up, Pickup Date | `orders.fulfillment_date` + `slot_id` |
| Delivery/Pick-up | `orders.fulfillment_type` |
| Delivery Location or N/A | `deliveries.address_line`, `barangay`, `municipality`, `landmark`, `lat`, `lng` |
| Delivery_Recipient / Delivery_Contact | `orders.recipient_name` / `orders.recipient_mobile` |
| Delivery_Courier / Courier | `deliveries.rider_id` or `courier_name` |
| Delivery Control Number | `deliveries.control_no` |
| Delivery Charge | `orders.delivery_fee` (customer) / `deliveries.rider_fee` (rider) |
| Additional Charge 1 | `orders.other_charges` |
| Amount Due 1 / Downpayment 1 / Balance 1 | `orders.total` / `payments` / `orders.balance` |
| Payment Status / Mode of Payment | `orders.payment_status` / `payments.method_id` |
| Order Status | `orders.status` |
| Batch Number | `orders.slot_id` (batch) + `orders.shelf_no` |
| Picture / Design Remarks / Additional Requests | `attachments` / `order_items.customization_notes` / `orders.special_instructions` |
| Additional Order 1–3 | `order_item_addons` or extra `order_items` |
| Dedication / Card | `orders.card_message` |

---

## Appendix C — Glossary

| Term | Meaning |
|---|---|
| **Order** | A purchase from any source/branch, identified by Order No. |
| **Source** | Website, Facebook, Walk-in, Phone, Other |
| **Branch** | A store location (MAIN, pop-ups) owning stock, cash and orders |
| **Working branch** | The branch a staff member is currently operating in |
| **Product / Design** | A sellable design (e.g., "Dried Design S2") |
| **Variant / SKU** | A size of a product with its own price, recipe and SKU QR |
| **Recipe** | Materials and quantities needed to make one variant |
| **Material** | Raw input (flowers, wrappers, ribbons, balloons) |
| **Add-on** | Product without recipe, counted stock (cakes, toys, chocolates) |
| **Display unit / Unit** | A finished piece made for display with its own unit QR (`PU-…`) |
| **Batch** | Fulfillment date + time slot (letter + color) |
| **Shelf code** | Short code on a tag (`B-17`) to find an order on the shelf |
| **Order tag** | Sticker on each finished item with QR, batch and shelf code |
| **Gate** | A rule that must pass before a status change (e.g., balance = 0) |
| **Override** | Staff bypass of a gate with a recorded reason |
| **Balance request** | Staff action asking the customer to pay remaining balance (e.g., delivery fee) |
| **Delivery control no.** | `DL-…` code on the delivery form and rider claim stub |
| **Rider claim stub** | Detachable part of the delivery form used to claim the rider fee |
| **Rider payout** | Payment of one or more rider fees (on the spot or end of day) |
| **Cash session** | A branch cash drawer from opening to closing count |
| **Cash advance** | Owner withdrawal, owner cash-in, staff advance or repayment — acknowledged by both parties |
| **Void** | Owner correction that creates a reversing entry (nothing is deleted) |
| **Checklist run** | A staff member's daily checklist for a branch |
| **Peak Mode** | Settings preset for high-volume seasons |
| **Acknowledgement Receipt** | System-printed proof of payment; not an official receipt |
