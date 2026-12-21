# Shoppinher — UI & Brand Guide

How Shoppinher should look and feel. Decisions here are implemented as Tailwind v4 tokens in `src/app/globals.css` and components in `src/components/ui` (shadcn/ui on Base UI). If a change alters the visual direction, update this file and [DESIGN.md](DESIGN.md) (D-37, Change Log).

## 1. Brand identity

Source logo: `References/278646060_2421843301291116_3226540412024512668_n.jpg` (owner's file, gitignored). The committed copy for the app is **`public/brand/shoppinher-logo.jpg`**.

The logo is a white circular badge with a serif "S" in a hot-pink → magenta-purple gradient and a matching gradient rim. We keep the logo as-is (no recoloring) and borrow its gradient colors as the **accent** on a clean, modern-minimalist e-commerce canvas.

### Color palette (from the logo)

| Token | Hex | Where it comes from | Use |
|---|---|---|---|
| `--brand-pink` | `#E8127E` | logo hot pink | Decorative accents, gradient start, small flourishes; **not** for body text on white |
| `--brand` (primary) | `#D81B7F` | logo mid-tone | Primary buttons/CTAs, active states, links-as-buttons. White text passes WCAG AA (4.79:1) |
| `--brand-deep` | `#B8349A` | logo lower stroke | Gradient end, secondary decorative accents. White text passes AA (5.26:1) |
| `--brand-plum` | `#9B2C8F` | deeper logo tone | Text links, eyebrow labels, icons on white (6.67:1) |
| `--brand-plum-strong` | `#7A1F6E` | hover/deep | Link hover, pressed states (9.34:1) |
| `--brand-gradient` | `linear-gradient(135deg, #EC0D68 0%, #E8127E 40%, #B8349A 100%)` | logo rim/glyph | Logo badge, thin accent bars, hero flourishes — **≤ 10% of any surface**, never gradient body text |
| `--background` | `#FFFFFF` | — | Page background (light-first) |
| `--surface` | `#FAF7F8` | blush-tinted neutral | Alternate sections, cards on white |
| `--surface-strong` | `#F4EEF1` | — | Hover rows, subtle panels |
| `--border` | `#EADFE4` | warm neutral | 1px borders/dividers |
| `--ink` | `#1A1418` | plum-black | Headings and body text |
| `--muted-foreground` | `#6B5B63` | warm gray | Secondary text, captions |
| success | `#15803D` | — | Paid/verified/ready states |
| warning | `#B45309` | — | Pending/attention |
| destructive | `#B91C1C` | — | Errors, voids, cancel |
| info | `#1D4ED8` | — | Neutral info |

**Implementation mapping (shadcn tokens in `globals.css`):** `--primary: #D81B7F`, `--primary-foreground: #FFFFFF`, `--ring: #D81B7F`, `--foreground: #1A1418`, `--background: #FFFFFF`, `--card: #FFFFFF`, `--muted: #FAF7F8`, `--muted-foreground: #6B5B63`, `--border: #EADFE4`, `--input: #EADFE4`, `--secondary: #F4EEF1`, `--accent: #F4EEF1`, `--accent-foreground: #1A1418`. Keep the `.dark` block in place for shadcn compatibility, but **dark mode is not a requirement** — ship light-first.

**Contrast rules:** body text uses `--ink`/`--muted-foreground` on white; never put small pink text on white (use `--brand-plum`); white text is allowed on `--brand` and deeper only; focus rings always visible (2px `--brand` offset white).

**Implemented in `src/app/globals.css` (MVP-0, 2026-12-20):** the palette lives as `--brand-*`, `--surface*` and shadcn semantic tokens in `:root`; Tailwind utilities are exposed through `@theme inline` (`bg-brand`, `text-brand-plum`, `bg-surface`, `text-success`, etc.) plus the `bg-brand-gradient` utility. `--primary-hover` maps to `--brand-deep` so the primary button hover keeps AA contrast. The default `Button` focus ring is 2px `--ring` with a 2px offset. Static storefront copy and the Facebook page URL live in `src/lib/site.ts`; the `coming_soon` landing is `src/app/(shop)/page.tsx`.

**Balance guards, COD & POS delivery (D-49/D-50, 2026-12-21):** pickup completion is disabled when a balance remains, with a clear guard notice and a link to the Payments card (no override dialog); delivery dispatch shows the COD amount that will be collected from the recipient and allows dispatch once fee + carrier are set even with a balance; recording COD payment afterwards is part of the normal Payments flow. Sale/POS has three fulfillment modes (Take away / Pickup / Delivery); Delivery reveals recipient + address fields and requires the customer delivery fee (included in the total/payment; rider fee remains a shop cost set later on the order).

**Order intake & fulfillment editing (D-48, 2026-12-21):** New Order is a responsive 4-step form (Source & buyer, Fulfillment, Items & pricing, Messages & notes) with a sticky summary on desktop and stacked cards on phones; all fields are controlled so a server validation error preserves the draft inline. Fulfill-from-stock opens a dialog with QR camera/wedge scan plus in-stock unit search for the matching variant. Fulfillment type changes happen in Schedule & delivery with a clear explanation (fee reset, tag outdated, audit), locked after dispatch/completion.

**Workflow, payments & mobile safety (D-47, 2026-12-21):** the Production card is the single **Production & fulfillment** workflow card (production steps + type-aware next fulfillment action + Cancel with reason dialog); never put order status actions in the header/top card. Pipelines must be fluid (`minmax(0,1fr)`) and fit 4–5 stages on 320–375 px without clipping; any grid/flex column containing wide content needs `min-w-0`. Customer payment submission needs method, amount, reference no. and a screenshot; staff verification shows the screenshot and duplicate-reference warning; order Payment History rows open a dialog with full details + reference image. Use the shared `BackButton` for module navigation instead of plain text arrows.

**Order view & sale polish (D-46, 2026-12-21):** show only one order-stage pill per order (adapts to pickup vs delivery); use distinct colored/icon payment pills (Unpaid red, Partially paid amber, Paid green, Overpaid blue, Refunded plum) plus Balance requested / Tag outdated pills. Production progress is a modern connected stepper (no boxed checklist) with 4 pickup stages or 5 delivery stages. Customer & fulfillment details come before Production; workflow actions sit in a top action group and Cancel/override open a reason dialog. Sale search results only appear after typing, with a “View all products” dialog grid. Active navigation items use high-contrast filled pills (desktop) / highlighted tabs with indicator bar (mobile bottom bar).

**Navigation & order view (D-45, 2026-12-21):** one operational staff portal (`/staff`) for all roles and one administrative Admin portal (`/admin`, reached from the staff portal). No duplicate POS/New Sale screen and no separate full-order-details page — the order view is one responsive page with organized cards (Production, Payments, Schedule & delivery, Details, Timeline). Production/status pills must be clearly noticeable (e.g. Not started / In production / Ready), and production actions live in their own Production card with a visible pipeline. Sign-out lives in the user-name dropdown, never as a standalone header button.

**Cash drawer & advances (D-57, simplified D-58, 2026-12-21):** `/staff/cash` is a minimal **hub** like the staff home, not a long form page. Top: a small dashboard (for owner/cashier: Cash drawer status/Expected cash or last closing count, My advances pending count + balance; for florist: pending count + my balance; owner-only red alert when unacknowledged advances exceed 24 h). Below: 2-column action cards (lg 4-col) filtered by role/state — **Open cash drawer** or **Count & close drawer** (primary accent card, state-dependent), **Record expense**, **Cash advances**, **My advances**, **History**; florist sees only **My advances**. Each card opens one focused page with a BackButton to Cash: `/staff/cash/drawer` (open form, or open summary + movements + close form), `/staff/cash/expense` (Quick expense form + Recent expenses with owner inline Void), `/staff/cash/advance` (four plain-language radio cards: Owner takes cash / Owner adds cash / Staff borrows cash / Staff pays back, one dynamic counter-party selector, amount/purpose; recent advances with owner Void), `/staff/cash/my-advances` (balance card, pending cards with large primary **Acknowledge** + **Dispute…** note form, recent entries), `/staff/cash/history` (past closed drawers with Starting/Expected/Counted + variance color/note, owner Staff advance balances). Zero-valued difference green, shortage red, overage amber; statuses amber waiting, green acknowledged, red disputed, outline voided; show an **Over 24 h** red badge for stale pending entries. Use ≥ 48 px controls; avoid technical labels like “session/counter-party” in headings (use plain words: Starting cash, Cash counted at closing, Difference, Owner takes cash).

**Cash mobile polish (D-58 update, 2026-12-21):** everything must fit a 320–375 px phone without clipping or horizontal bleed. Hub action cards are single-column under 360 px and 2-col from 360 px (4-col desktop). History session summaries use stacked label/value rows on phones (3 compact tiles only from `sm+`) — never cram 3 columns on mobile. Zero cash-out shows `₱0.00` (no `−₱0.00`). All long notes, purposes, IDs, movement descriptions and field labels use `min-w-0` + wrapping; form fields stay `w-full min-w-0 max-w-full`. The staff main area and fixed bottom nav reserve `env(safe-area-inset-bottom)` so content is not hidden behind the phone home indicator; the 6-tab bottom nav must fit 320 px without labels overflowing.

**Daily checklists (D-60, 2026-12-21; customizable D-61):** `/staff/checklist` is a card-based mobile page: overall progress bar card, then one card per role template grouped into **Opening / During the day / Closing** sections. A multi-role staff member (e.g. cashier + florist) sees **one card per matching template** and the overall progress combines all their items. Each item is a rounded card with a large check/circle, title, help text, `Auto` / `Photo required` badges, optional **Open screen** link button, and one primary action — **Mark done** (manual), **Complete with photo** (file input required), or **Undo** for manual ticks; auto-checked items show the auto timestamp and no undo. Staff home **Checklist** module card shows an SVG circular progress ring with `X/Y done today` (or `All done today`). Owner **and Admin-portal cashier** `/admin/checklists` uses cards per template with role/branch/active badges, `<details>` **Edit template details** (name/role/branch) + **Edit item** / **Add item** forms; owner-only `/admin/checklists/board` shows branch/date filters and a card per staff member with progress bars and unticked-item badges. All forms/fields must stay `min-w-0` and fit 320–375 px without page overflow.

**Sale checkout (D-59, 2026-12-21):** only **Take away** requires full payment. **Pickup** and **Delivery** show **Amount paid now ₱** (optional; 0/blank allowed) with **Balance after this sale**, a helper line “Paid now: … · Balance: …”, and the primary button reads **Save order · Balance ₱X** (or **Paid in full**). Take away keeps **Amount received ₱ \*** + **Change** and shows an inline “Take away requires full payment” error if short. Non-cash payments exceeding the total show an inline error (no change on GCash/Maribank/BDO; cash overpay returns change). Success screen title adapts: **Sale complete** (take away), **Pickup order saved**, **Delivery order saved**, with Total / Paid / Balance, balance collection note, and print buttons for receipt, order form and order tag (pickup/delivery).

**Slot capacity (D-64, 2026-12-22):** owner-only `/admin/capacity` (Admin nav/Overview/Settings links) has branch + date filters and one card per active time slot (color bar, letter/label, No limit / Limited / At-over capacity badge, booked count, max orders input — blank removes the limit — and **Save slot capacity**). New Order, Sale Pickup/Delivery and order-view reschedule show an amber warning card when the selected date/slot is at or over capacity (“This slot is at capacity (X/Y orders booked). You can still proceed.”) without blocking the action; no warning when no rule exists.

**Purchases & materials forecast (D-63, 2026-12-22):** Admin portal adds **Purchases** (`/admin/purchases`, also linked from Materials): branch selector, multi-line Record purchase card (purchase date, optional supplier, dynamic material lines with purchase qty + line cost, live per-line stock-unit conversion/cost helper and purchase total, paid-from account with disabled cash drawer + link note when no drawer is open, notes, optional receipt photo), Add supplier + Suppliers cards, and Recent purchases cards with lines, payment account/drawer badge and receipt link. `/admin/materials/forecast` (linked from Materials/Purchases) has branch/from/to filters, KPI cards (materials needed, items to buy, shortfall value), a scrollable table (Material, Category, Required, On hand, Shortfall, Buy in purchase units, Avg cost) and **Print forecast** (half-letter compact sheet). Empty states explain confirmed/in-production made-to-order items not yet Ready. All cards/fields stay `min-w-0` and stack cleanly on phones.

**Owner dashboard & cash session report (D-62, 2026-12-21):** `/admin` opens with a compact branch dashboard for the working branch: stat cards for today's net sales (owner-only, linking to `/admin/reports?preset=today&branch=…`), awaiting verification (payments + rider remittances), delivery fees pending, balance due, low stock, unpaid riders, unacknowledged advances, gate overrides today, and checklist completion (with progress bar); then a two-column section for **Orders by status** (active pipeline counts) and **Today's pickups & deliveries by batch** (slot color bar + pickup/delivery badges + dispatch board link). All cards/links are `min-w-0`, stack responsively, and use plain labels. Cash history cards add a **View session report** button opening `/staff/cash/history/[id]`: summary tiles for Starting cash / Cash in / Cash out / Expected cash / Counted at closing / Variance (with note), **Cash in by type** and **Cash out by type** grouped lists, and the full movement list. Phone summary tiles stack label/value rows (like History) and never clip at 320–375 px.

**Owner sales & analytics (D-56, 2026-12-21):** `/admin/reports` is an owner-only Admin module linked from the sidebar/Overview as **Reports**. Top filter card: date-range select (Today, Last 7 days, This month, Last month, Custom with From/To dates), branch select (All branches or a branch), Apply, and a **Download CSV** button pinning the selected range. KPI cards show Net sales, Gross profit, Gross margin, Average order value, Order discounts and Delivery fees (with courier/rider cost note). Below are clean scrollable tables (horizontal scroll on phones): Daily sales, Product & variant profit margins, Sales by source, Payments collected by method, Sales by category, and Price overrides & discounts. Always label that sales are counted by completion date (Asia/Manila), payments by verified payment date, COGS uses the order-line cost snapshot and product/category margins exclude order-level discounts/delivery fees. Empty periods show short explanatory text, never blank tables.

**Delivery fee guard & rider-fee promotion (D-55, 2026-12-21):** New Order and Sale/POS delivery flows show a required **Customer delivery fee ₱** field (hint: enter 0 only for free delivery; rider fee is a shop cost set later) and include it in the live total/summary. Order view shows a warning when the customer delivery fee is still pending; dispatch/order view rider-fee request cards state that approving will also set the customer fee when it is pending. Delivery fee inputs reject blank values; explicit 0 is shown as free delivery.

**Rider-collected COD & rider fee (D-54, 2026-12-21):** staff views label the payment pill **To collect from rider** while the rider holds collected COD, with the amount shown separately from the customer balance; the customer tracker shows **Settled** (customer perspective) with a note that cash was paid to the rider. Use **Courier** in all user-facing labels (never “Carrier”); the internal `carrier_type` column remains. Delivery/pickup time forms include **Open time** as the first/default option. Rider delivery detail includes a **Your rider fee** card: accept the staff-set fee or enter/request a different fee with a note; show a clear pending/change-requested/accepted state and lock pickup until accepted. Dispatch and order view show rider fee status/requested fee with an **Approve rider fee ₱X** button and allow a counter fee; staff forms let the rider fee stay blank (rider enters/requests it).

**Payment preference & cash confirmation (D-53, 2026-12-21):** the customer tracker payment section offers **Cash on Delivery** (delivery) or **Cash on Pickup** (pickup) alongside online methods as a card showing “no reference number or screenshot needed”; selecting it shows a success note with the balance to prepare and a Change payment method button. Show the current payment preference in the tracker, staff order view and rider delivery page. Staff scanning an order QR (`/q/SH-…`) sees a prominent **Confirm cash payment ₱X** button when balance is due (blocked with a clear message if a delivery rider already holds unremitted COD); after confirming cash on a Ready pickup order, show **Complete pickup**. Keep rider delivery photo upload error handling clear; multi-photo uploads up to 20 MB are allowed.

**Rider portal (D-52, 2026-12-21):** `rider.shoppinher.app` is a phone-first, centered `max-w-lg` portal with the same brand palette/cards but simpler than staff screens. Login is one step: pick your name from big cards, then enter a 4–6 digit PIN (first time: create PIN with last 4 digits of registered mobile; big numeric inputs). Inside the portal use a 5-tab bottom bar — Home, Deliveries, Scan, Remit, History — with big tap targets (≥ 48 px), short plain English, cards only, and one clear primary action per screen. Home shows four summary tiles (To collect COD, To remit to shop, Owed to you fees, Remittance waiting) plus Scan/Remit buttons and active delivery cards. Delivery detail: map link button, items, large Collected amount, and a required photo upload (1–4 images) on Mark delivered. Scan shows a prominent caution card for unassigned/other-rider deliveries with a required “I confirmed with staff” checkbox; pickup orders and courier deliveries show a clear block message. Remit: tick delivered orders, choose Cash (then choose the staff member who received it) or Transfer (show shop QR/account details, require reference no. + proof screenshot), sticky total and Submit button; statuses read Waiting for staff verification / Verified / Rejected — can resubmit. Use green for verified/paid, amber for waiting, red for rejected/blocked.

**Riders, dispatch & rider payouts (D-51, 2026-12-21):** the Admin portal adds an owner-only **Riders** module (`/admin/riders`) with add/edit cards, photo preview and active toggle. The staff portal adds **Dispatch** (`/staff/dispatch`, date + slot/color tabs, cards grouped by slot band, inline rider/courier assignment + fee, bulk print button) and **Rider payouts** (`/staff/payouts`, rider cards with unpaid count/total, stub camera/wedge ticker, large checkboxes, sticky total/Pay-selected bar, recent payouts with slip links). Paid-stub scans must show a high-contrast red **PAID on <date> by <staff>** alert and never offer a pay button. The order view shows delivery form / rider payout status inside Schedule & delivery. Delivery form prints as a half-letter delivery copy plus perforated rider claim stub.

**Confirmed preferred style (D-41, 2026-12-21):** the owner confirmed the minimalist card-based mobile-first look as the preferred style for the whole project — keep it consistent everywhere. The staff portal and back office share one shell: same header (logo, subtle branch chip/user, sign out), same cards/typography/colors and same bottom tab bar on phones; desktop adds the back-office sidebar for POS, materials and administrative work. Opening an admin module from the staff portal must feel seamless, not like a separate basic website.

## 2. Direction: modern minimalist e-commerce

- **Whitespace over decoration.** Generous spacing, soft blush neutrals, white cards, thin warm borders, restrained shadows (`shadow-sm` / `shadow-md` at most). No heavy gradients on large surfaces, no busy patterns.
- **Magenta is the accent, not the theme.** Roughly 90% neutral, 10% brand color (logo, primary CTA, active nav underline, small badges, gradient hairline).
- **Product photos lead.** On the storefront, large, clean imagery in rounded (`rounded-2xl`) cards with name, price, and one clear action. Cards, never dense tables, on customer and staff mobile screens.
- **Typography:** Geist Sans (headings tight tracking, `text-balance` on hero), Geist Mono for codes/SKUs/order numbers (`SH-…`, `PU-…`). Sizes: hero `text-4xl/5xl` mobile→desktop; section title `text-2xl/3xl`; body `text-base`; captions `text-sm`. Minimum 16px inputs on mobile to prevent iOS zoom.
- **Radius & spacing:** base radius `0.625rem` (Tailwind `rounded-lg`/`rounded-xl`/`rounded-2xl`); section padding `py-16` desktop / `py-10` mobile; container `max-w-6xl mx-auto px-4 sm:px-6`.
- **Motion:** subtle 150–200ms transitions on hover/active; respect `prefers-reduced-motion`. No auto-playing carousels.

## 3. Surfaces and patterns

### Storefront (public, phone-first)
- **MVP-0 (`coming_soon`, FR-WEB-01):** centered hero with logo badge, brand name, short tagline ("Floral crafts & personalized gifts — Roxas City, Capiz"), a clean "Online ordering is coming soon" note + Facebook CTA, and a quiet "Staff login" link in the footer (or hidden until auth exists).
- **Later catalog:** sticky minimal header (logo left, search/categories, cart), hero, category tiles, product grid (2 cols phone / 3–4 desktop), product detail with large image, price, size/variant picker, one primary CTA. Footer: contact, location, policies, staff login.
- Buttons: primary = magenta pill/rounded-lg with white text; secondary = white with border; ghost = text only.

### Staff mobile portal (`/staff`)
- **Landing for every staff role after login** (`/staff`, D-45); owners and cashiers open the Admin portal from there.
- Big tap targets (**≥ 48 px**), one primary action per screen, cards not tables, plain short labels, bottom-friendly actions; scan button prominent. Use the brand accent for the single primary action only.
- **Modules are permission-filtered** by the staff member's roles (e.g. florist sees scan/assign labels, production, materials usage, checklists; cashier also sees orders, payments, materials; owner adds catalog, staff, audit). Don't show dead links for unavailable modules.
- **Working branch is subtle**: show it as a small muted chip/label in the top bar (not a large hero card).
- **Phone-friendly & installable**: responsive 375 px-first layout, `viewport` meta, web app manifest + icons + minimal service worker so staff can add Shoppinher to their homescreen (standalone display, no offline mode yet).
- **Adaptive desktop (D-44):** on `lg` screens the staff portal switches to a wide container with a horizontal section nav, 4-column module cards, side-by-side sale terminal and multi-column order/production cards — not a stretched phone layout.
- **Camera permission:** scanner checks the Permissions API first; if camera access is already granted it starts without prompting, otherwise the user taps *Start camera* once. Avoid auto-calling `getUserMedia` from an effect on every mount.

### Back office (`/admin`, desktop/tablet)
- Left sidebar navigation, top bar with working branch + user menu, compact tables (TanStack Table later), status badges using semantic colors, filters in a single toolbar. Keep data dense but readable; brand accent for active nav item and primary action.

### Printouts
- Half-letter (5.5×8.5 in) per DESIGN §9; black-first for legibility, logo optional; never rely on background colors that waste ink.
- **Label sheets exception (D-39):** SKU/unit labels tile on the selected paper size (half-letter, Letter 8.5×11, Folio 8.5×13, A4). Each label has a dashed cut outline; each QR code has a dashed cutout outline for trimming.

## 4. Components

- Use **shadcn/ui** components only (`src/components/ui/`) — add via `npx shadcn@latest add <name>` (Base UI primitives, `base-nova` style). Don't introduce Radix or another kit.
- Shared variants via `cva`; use `cn()` from `src/lib/utils.ts`.
- Icons: **lucide-react**, 16–20px inline, `aria-hidden` when decorative.
- Empty/error/loading states are designed, not afterthoughts: short explanation + one action. Use skeletons for loading, inline validation messages in plain language.

## 5. Accessibility & content

- WCAG 2.1 AA basics (NFR-09): contrast, keyboard reachable, visible focus, labels tied to inputs, alt text on images, semantic landmarks.
- Tap targets ≥ 48 px on staff mobile; body ≥ 16 px there.
- Plain, warm, short copy — no internal jargon on customer/staff screens (say "Order" not "order record"). Prices in `₱` with 2 decimals (`numeric(12,2)`, PHP).
- Business dates displayed in `Asia/Manila`; codes in `Geist Mono`.

## 6. Logo usage

- Committed asset: `public/brand/shoppinher-logo.jpg` (square, white background). Use `<Image src="/brand/shoppinher-logo.jpg" ... unoptimized />` or a circular `overflow-hidden rounded-full` badge; minimum clear space equal to the badge's inner margin; never stretch, recolor, or place on a dark/busy background.
- If a transparent PNG/SVG becomes available from the owner, replace the asset and update this section.

## 7. Checklist for any UI change

- [ ] Uses palette tokens from this guide (no ad-hoc hex values in components).
- [ ] Mobile-first; checked at 375 px width and desktop.
- [ ] Tap targets ≥ 48 px on staff/customer mobile; focus states visible.
- [ ] Loading, empty, and error states exist.
- [ ] Text is plain and short; codes use Geist Mono; prices formatted as PHP.
- [ ] Uses shadcn/ui components; no new UI/CSS libraries without updating `docs/STACK.md`.
