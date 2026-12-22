# Shoppinher peak-season stress test report — 2026-12-22

**Environment:** production VM `appserver` (Lenovo ThinkCentre M710q, 4 vCPU, 3.7 GiB RAM, 3.9 GiB swap, 97 GiB free disk), Debian 13, PostgreSQL 17.12, Nginx loopback proxy, Cloudflare Tunnel, Next.js 16.5.3 (`next start`, single Node process), release `a7507462eb66-20261222-221309` (app behaviour identical to `e278764`, docs-only D-84/D-85 commits). **Production data was not modified**: live DB stayed at 7 sample orders; all write workflows ran against a scratch DB restored from the latest pre-deploy backup and were dropped after the test. Temporary test sessions were removed.

**Verdict:** **Production stayed up and served every request successfully.** Across **13,206 HTTP test requests** plus **280 full order-workflow lifecycles** (200-order peak rehearsal + 80 concurrent writes), there were **0 HTTP errors, 0 5xx, 0 application errors, 0 deadlocks, 0 lock waits, and 0 health failures**. `doctor` remained 0 fail / 0 warning before and after. However, the origin has a clear single-process saturation point around **~45–70 requests/sec** depending on page mix; beyond ~50 concurrent in-flight page requests, latency rises sharply (seconds) though the site still answers. The main outage risks for peak season are **not normal order traffic** but the **desktop Firefox/GNOME session consuming ~1 GiB RAM on the 4 GiB server**, **single-VM / single-process architecture**, and **memory/swap headroom** — all manageable before peak.

---

## 1. Baseline (idle production)

| Metric | Idle baseline |
|---|---|
| App release / health | `a750746` / HTTP 200, DB ok |
| App process memory (`shoppinher.service`) | ~132 MB cgroup memory (RSS ~143 MB) |
| PostgreSQL cgroup memory / DB size | ~142 MB / 14.2 MB |
| Nginx / cloudflared memory | ~3.4 MB / ~37 MB |
| System memory used / available | ~2.2 GiB / ~1.6 GiB |
| Swap used | ~1.45 GiB (of 3.9 GiB) |
| Desktop overhead | GNOME shell + `firefox-esr` with multiple tabs using ~1+ GiB RSS combined |
| Disk | 9% used, ~97 GiB free |
| PostgreSQL settings | `max_connections=100`, `shared_buffers=16MB`, `work_mem=4MB` |
| App DB pool | `max: 10` connections (`src/lib/db/server.ts`) |
| Timers | backups 00:00/12:00, restore-test 04:00, email/expire-quotes/expire-unpaid/cleanup-otps active |

**Important finding:** the production "server" runs a GNOME desktop with Firefox tabs open. Those processes consumed ~1+ GiB RAM and some CPU while idle; swap was already ~1.45 GiB used. This is the biggest avoidable memory pressure during peak.

---

## 2. What was executed

### 2.1 Full peak workflow rehearsal — 200 orders (isolated scratch DB)

Restored latest backup to `shoppinher_stress_rehearsal`; ran `scripts/seed-valentine-rehearsal.mjs --confirm` (date `2027-02-14`, MAIN + POP1, 4 time slots/batches, 200 orders). It exercised real SQL workflow functions: online `place_online_order`, customer submitted-payment verification, staff down/full payments, production consumption, dispatch/rider assignment, COD collection/remittances, rider payouts (on-the-spot + end-of-day), branch stock transfer, and cash-session closing.

- **Result:** `VALENTINE REHEARSAL SEED + WORKFLOW CHECKS PASSED`
- **Wall time:** **4.13 seconds** for all 200 orders (≈48 orders/sec single connection)
- **Order status mix:** `completed=112`, `ready=32`, `in_production=16`, `confirmed=16`, `awaiting_payment=8`, `out_for_delivery=8`, `cancelled=8`; 9 print-ready batches; 4 on-the-spot + 4 end-of-day rider payouts; 24 cash + 8 GCash remittances; transfer `TR-261222-001` (100 material / 20 add-on / 2 unit); both cash sessions closed with **0.00 variance**.

### 2.2 Concurrent write burst — 80 full order lifecycles (scratch DB)

20 parallel DB clients × 4 orders each on a future date: each lifecycle = `place_online_order` → insert submitted payment → `verify_payment` → `set_order_status` `in_production` → `ready` → `completed`.

- **Result:** **80/80 succeeded, 0 errors, 0 deadlocks/lock waits**
- **Wall time:** **1.53 s** (≈52.4 orders/sec)
- **Per-order workflow:** avg 285 ms, p50 209 ms, p95 825 ms, max 1,142 ms
- Order/payment counters stayed unique under concurrency.
- **Context:** even a very busy Valentine's day at ~500 orders over 10 hours averages ~0.014 orders/sec (≈1 order every 4 minutes); bursts of 1 order/10 s = 0.1 orders/sec. The write path has **>500× headroom** over expected order volume.

### 2.3 Production HTTP load — read/browse/staff/admin workflows

Run from `appserver` against production Nginx origin (`127.0.0.1:80` → Next 127.0.0.1:3000) with real public pages and authenticated staff/owner sessions, plus a Cloudflare path stage from the same VM through `https://shoppinher.app` / `tracker.shoppinher.app`. Public mix included `/`, `/shop`, product pages, `/customize`, `/checkout`, `/cart`, tracker pages, info pages, static CSS/JS, brand/product images, and `/api/health`. Staff mix included `/staff`, `/staff/orders`, order detail, `/staff/payments`, `/staff/production`, `/staff/dispatch`, `/q/...`, `/staff/cash`, `/staff/checklist`. Admin mix included `/admin`, `/admin/reports`, CSV export, products, settings, staff, audit, riders, purchases, materials, capacity, storefront, options, checklists.

A monitor sampled CPU/memory/cgroups/PG/health/network/disk every ~1s throughout.

---

## 3. Production HTTP load results

### 3.1 Main stage table

| Stage | Mix | Concurrency / think | RPS | p50 / p95 / p99 / max (ms) | Errors | Prod app CPU avg/peak cores | Total CPU avg % | Prod app mem avg/peak MB | Available mem min MB | Health max ms |
|---|---|---|---|---|---|---|---|---|---|---|
| warmup | public | c1 / 0ms | 52.4 | 19.8 / 30.1 / 58.6 / 77.3 | 0 | 1.26 / 1.35 | 44.5 | 198 / 248 | 1447 | 8 |
| prod_pub_c10 | public | c10 / 0ms | 71.1 | 101.4 / 316.4 / 398.9 / 531.7 | 0 | 1.33 / 1.46 | 47.6 | 306 / 324 | 1346 | 50 |
| prod_pub_c25 | public | c25 / 0ms | 69.9 | 108.4 / 1013.8 / 1156.5 / 1211.3 | 0 | 1.37 / 1.46 | 48.0 | 350 / 355 | 1308 | 42 |
| prod_pub_c50 | public | c50 / 0ms | 55.9 | 132.8 / 2777.8 / 2974.9 / 3147.3 | 0 | 1.43 / 1.64 | 48.2 | 365 / 391 | 1291 | 446 |
| prod_pub_c100 | public | c100 / 0ms | 45.4 | 179.7 / 7948 / 8419.7 / 8698.6 | 0 | 1.65 / 1.73 | 52.2 | 416 / 443 | 1241 | 767 |
| prod_staff_c10 | staff | c10 / 0ms | 49.2 | 153.9 / 434.1 / 560.1 / 768.1 | 0 | 1.26 / 1.33 | 53.9 | 430 / 438 | 1226 | 39 |
| prod_staff_c25 | staff | c25 / 0ms | 46.7 | 172.1 / 1543.9 / 1758 / 2045.8 | 0 | 1.33 / 1.47 | 55.2 | 443 / 446 | 1134 | 46 |
| prod_admin_c10 | admin | c10 / 0ms | 44.8 | 184.9 / 426.6 / 516.3 / 576.1 | 0 | 1.27 / 1.34 | 48.5 | 455 / 460 | 1175 | 60 |
| prod_admin_c25 | admin | c25 / 0ms | 41.6 | 200.1 / 1736 / 1913.5 / 2030.2 | 0 | 1.34 / 1.42 | 49.6 | 465 / 467 | 1148 | 74 |
| peak_mix_public | public | c50 / 1000ms | 43.7 | 66.8 / 445.8 / 987 / 1022 | 0 | 0.97 / 1.19 | 38.1 | 459 / 465 | 1116 | 52 |
| peak_mix_staff | staff | c10 / 1500ms | 6 | 91.2 / 802.6 / 858.9 / 864.1 | 0 | 0.97 / 1.19 | 38.1 | 459 / 465 | 1116 | 52 |
| peak_mix_admin | admin | c3 / 2000ms | 1.4 | 95 / 495.1 / 845.1 / 845.1 | 0 | 1.01 / 1.19 | 39.3 | 459 / 465 | 1116 | 52 |
| cf_warmup | public_cf | c2 / 0ms | 10 | 180.1 / 420.9 / 511.5 / 511.5 | 0 | 0.38 / 0.44 | 18.4 | 459 / 459 | 1195 | 5 |
| prod_cf_pub_c10 | public_cf | c10 / 500ms | 14.8 | 163.2 / 250.1 / 459.6 / 546.4 | 0 | 0.40 / 0.58 | 19.8 | 459 / 459 | 1188 | 8 |
| prod_cf_pub_c25 | public_cf | c25 / 500ms | 35 | 175.1 / 325.3 / 699.7 / 733.4 | 0 | 0.75 / 0.91 | 33.7 | 460 / 461 | 1168 | 28 |
| prod_cf_pub_c50 | public_cf | c50 / 0ms | 52.3 | 1136 / 1578.6 / 1813.3 / 1881.2 | 0 | 1.43 / 1.58 | 53.8 | 471 / 475 | 1159 | 201 |
| scratch_admin_c10 | admin (207 orders) | c10 / 0ms | 39.9 | 206.9 / 505.6 / 589.1 / 756.9 | 0 | prod app idle; scratch server on 3100 | 51.7 | 194 / 194 (prod app) | 1114 | 7 |
| scratch_admin_c25 | admin (207 orders) | c25 / 0ms | 41.8 | 198.7 / 1940.6 / 2077.7 / 2269.7 | 0 | prod app idle; scratch server on 3100 | 48.7 | 197 / 201 (prod app) | 1086 | 4 |
| scratch_staff_c10 | staff (207 orders) | c10 / 0ms | 24.7 | 321.9 / 786.7 / 995 / 1207.4 | 0 | prod app idle; scratch server on 3100 | 45.3 | 205 / 207 (prod app) | 1005 | 4 |
| scratch_staff_c25 | staff (207 orders) | c25 / 0ms | 25.7 | 344.6 / 2838.8 / 3190.4 / 3368.2 | 0 | prod app idle; scratch server on 3100 | 45.1 | 208 / 208 (prod app) | 968 | 6 |

**Mixed peak stage** ran all three simultaneously for 30s: 50 public users (1s think) + 10 staff users (1.5s think) + 3 owner admin users (2s think) = **~51 combined requests/sec**; **0 errors**, public p95 **446 ms**, staff p95 **803 ms**, admin p95 **495 ms**, health max **52 ms**. Total CPU ~38–46% across 4 cores.

**Peak-data stage** used a second isolated Next server (previous release, same app code) on port 3100 against the 207-order scratch DB. Staff pages became roughly **2× slower** with 85 active/today orders vs the 7-order production DB (c10 staff: 24.7 rps / p95 787 ms vs 49.2 rps / p95 434 ms; c25: 25.7 rps / p95 2.84s). Admin reports/export handled 200 completed orders fine (export 14.5 KB, ~29–87 ms single request); admin c10 ~40 rps p95 506 ms. Totals for those stages include both Node processes, so system available memory dipped to ~968 MB and total CPU ~45–52% — still no errors.

### 3.2 Key latency and saturation observations

- **Origin public read capacity:** **~70 rps** at low concurrency, then RPS declines as concurrency rises (55.9 at c50, 45.4 at c100) while latency climbs. This is classic **single Node process / event-loop saturation**: app cgroup consumes only **1.3–1.7 cores** while 4 cores are available (~48–55% total CPU). Extra CPU cores will not help unless Next is run as multiple processes/instances or rendering is cached/optimized.
- **Latency by concurrency (public, max-rate no think):**
  - c10: p95 316 ms, max 532 ms — very comfortable.
  - c25: p95 ~1.0 s, max 1.2 s — still usable.
  - c50: p95 2.78 s, max 3.15 s — noticeably slow but functional.
  - c100: p95 7.95 s, max 8.70 s — severe queueing/slow pages, **but 0 errors and health endpoint kept returning 200** (max health latency 767 ms).
- **Static/assets vs HTML:** static CSS/JS and brand images served quickly even at high load (Next cached); `/api/files/products/*` image responses are larger (~175–209 KB) and marked `cache-control: private, max-age=3600` (browser cache, not shared edge cache). Under c100, image p95 rose to ~954 ms and static p95 ~864 ms because they share the same Node event loop queue.
- **Staff/admin capacity:** with 7 orders, staff/admin each handled ~42–49 rps at c10 and ~42–47 rps at c25 (p95 1.5–2.0 s at c25). With 200-order peak data, staff pages handle ~25 rps at c10 (p95 0.79 s) and ~26 rps at c25 (p95 2.84 s). Realistically 5–10 staff plus 1–3 admins at human think times generate far less than 25 rps; observed mixed peak staff/admin p95 <0.9 s.
- **Cloudflare Tunnel path:** c10/500ms think: 14.8 rps, p95 250 ms; c25/500ms: 35 rps, p95 325 ms; c50/0ms: 52.3 rps, p95 1.58 s, zero errors. Cloudflared stayed at ~37–48 MB memory and ≤0.15 CPU cores. Tunnel adds ~140–180 ms round-trip on this server-originated path; it is **not** the bottleneck, but it is a single shared tunnel/server (single point of failure).
- **Health endpoint under load:** always HTTP 200; latency rose from ~2 ms idle to ~50–450 ms at high load (max 767 ms at c100), because it shares the same Node event loop. This means load-test monitors and uptime checks remain green during slowdown, which is good for liveness but can mask responsiveness issues unless latency is tracked.

### 3.3 Resource peaks and database health

| Resource | Observed during all tests |
|---|---|
| App cgroup memory | baseline 132 MB → peak monitor ~475 MB; systemd `MemoryPeak=505,737,216` bytes (~482 MiB); settled to ~214–224 MB after tests |
| App CPU | peak ~1.73 cores (single Node process); total system CPU peak ~66% (4 cores) |
| System available memory | baseline ~1.6 GiB → low ~0.97 GiB (with second scratch server); ~1.1–1.25 GiB during production-only peaks |
| Swap used | ~1.40–1.46 GiB throughout (baseline ~1.45 GiB); no OOM/swap thrash observed |
| PostgreSQL | cgroup memory ~144–217 MB; CPU ≤~0.72 cores (staff mix); connections 11 max (app pool 10 + monitor), `max_connections=100`; active queries ≤5; lock waits 0; deadlocks 0; temp bytes 0 |
| PostgreSQL totals over test | +127,432 commits, +0 rollbacks, +1,447,755 buffer hits vs +7 reads (≈99.9995% buffer hit), 0 deadlocks, 0 temp files |
| Nginx / cloudflared | Nginx ~3–7 MB, cloudflared ~37–48 MB; no errors during test; Nginx access log had 0 new 5xx (the 4 historical 502s were from an earlier deploy at 18:44) |
| Disk | 9% used, ~97 GiB free throughout; no meaningful upload/DB growth |
| Application logs | No errors/exceptions/timeouts in `shoppinher` journal during test window; no scratch server errors |
| Post-test production | Release unchanged `a750746`; 7 sample orders unchanged; scratch DB dropped; temp sessions removed; `health` 200; `doctor` 0/0 |

---

## 4. What to expect during peak season

### Likely realistic peak (VALENTINE'S / Mother's Day / December)

- **10–30 simultaneous active customers browsing/checking out**, mixed with **5–10 staff** and 1–3 owner/admin sessions: this is far below tested saturation. Expect sub-1-second typical response, p95 usually ~0.5–1 s, zero errors; background order workflow is nowhere near DB/order limits.
- **50 simultaneous active customers** with realistic think time (~1–2 s per page) plus staff/admin (our mixed peak test): ~44 public rps + ~7 internal rps, p95 <1 s, CPU ~40%, zero errors. **This is the realistic worst-case peak scenario for the local shop and the system handled it comfortably.**
- **100+ simultaneous active customers or a viral/Facebook post spike**: page loads can slow into multi-second range (p95 ~3 s at ~50 in-flight, ~8 s at ~100 in-flight max-rate test). The site should remain up and return HTTP 200, but staff/customers will perceive sluggishness; if concurrency keeps climbing beyond tested levels, request queueing/timeouts could eventually produce errors.
- **Order placement / payment verification / production updates:** write workflows have huge headroom (~52 full lifecycles/sec in burst; 200-order rehearsal in 4.1 s). Normal order rates (even hundreds per day) are negligible; the constraint is staff page rendering during peak order volume, not order inserts.
- **Admin reports / exports:** 200-order report page ~166 ms single request; CSV export ~29 ms single (200 completed orders, 14.5 KB); safe even under heavy browsing, though avoid running multiple exports in tight loops.
- **Cloudflare path:** tunnel handled 52 rps with zero errors and negligible CPU; typical added latency ~150–200 ms for this server's network path. Real users still depend on Cloudflare edge/their own internet; origin latency adds to that.

### What could actually take the system down (ranked)

1. **Memory pressure / desktop apps on the server (highest avoidable risk).** 4 GiB RAM with Firefox/GNOME using ~1+ GiB and ~1.45 GiB swap already used leaves only ~1.1–1.4 GiB available during production peaks. If Firefox grows, or a memory leak/extra Node process happens, Linux can swap-thrash or OOM-kill Postgres/Node/Firefox. App itself peaked ~482 MiB and settled to ~214 MB — healthy, but the box has little spare RAM for surprises.
2. **Single VM / single Node process / single tunnel (architectural SPOF).** Any VM, power, Wi-Fi/ISP, cloudflared, Postgres, or Node crash takes the whole site down; manual deploy also briefly stops the app (historical 502s during deploy). Current node uses only ~1.3–1.7 of 4 cores until request queueing; extra vCPU alone won't increase throughput without multiple app processes.
3. **Deploy/change during peak.** Manual `deploy` stops the app for cutover, runs migrations, rebuilds/restarts; do not deploy/update/reboot during peak hours. A bad deploy/migration would be worse under traffic.
4. **Slowdown at high concurrency (not a crash at tested levels).** At 50–100 in-flight requests latency rises to seconds; staff may double-click/retry actions, creating duplicate payment submissions/order updates (guards exist, but UX suffers). Rate-limiting/queueing at Cloudflare could smooth extreme spikes.
5. **Single-path backup/DR and no off-site sync yet.** DB backup is ~12-hourly local with restore tests; uploads `/var/lib/shoppinher/files` are not in `pg_dump`. Verify off-site encrypted backup/uploads sync before go-live/peak; RTO is 30–60 min on fresh VM.

### Pre-peak recommendations (in order)

**P0 — cheap, immediate, highest impact**
1. **Free the server desktop memory:** close Firefox and any GNOME desktop apps on `appserver` before peak; ideally run the production VM headless (`multi-user.target`) and use a separate machine for browsing/printing. This alone moves available RAM from ~1.6 GiB to ~2.5+ GiB and removes a big OOM/CPU risk. (Not applied automatically; host change should be owner-approved.)
2. **Change freeze during peak days:** no deploys, `shoppinher-ops update`, reboots, or manual DB changes during Valentine's/Mother's Day peak window; schedule any needed deploy well before. Keep backups off the busiest hours if easy (current 00:00/12:00 is small/fast, but avoid coinciding with opening rush).
3. **Monitoring/alerting during peak:** watch `/api/health`, `shoppinher-ops status/doctor`, `free -h`/swap, app restarts, and Nginx/Postgres errors; external uptime monitor on `https://shoppinher.app/api/health` plus Cloudflare analytics/log alerts. Latency matters: health can stay 200 while slow, so watch response time too.
4. **Pre-go-live cleanup (P1):** remove sample/demo orders, demo products, unused invite links, and rotate/remove temporary accounts. This also trims heavy admin pages (audit/checklists/options) and removes test credentials.
5. **Verify DR before peak:** latest backup, restore-test pass, and off-site copy of DB + `FILES_DIR` uploads confirmed; keep the glassbreak credential secure.

**P1 — if you expect unusually high traffic (>50 active customers or a viral spike)**
6. **Scale the Node layer deliberately (not during peak):** current 4-core VM leaves ~2 cores unused while one `next start` process saturates around 1.5 cores. Run 2–3 Next instances behind Nginx upstream (separate ports/processes; update app DB pool size from 10 so total stays below Postgres `max_connections=100`), or add CPU/RAM with multiple app processes; benchmark with the same load test in a scratch/off-peak window before adopting. Keep daily/systemd orchestration and health checks updated.
7. **Add headroom:** upgrade VM to 8 GiB RAM (and/or 6–8 vCPU) if budget allows; close desktop GUI regardless. Consider caching public storefront/tracker HTML/static/product images at Cloudflare (only public assets, never customer/PII/private files) to cut origin load if traffic grows.
8. **Protect memory:** monitor app `MemoryPeak`/RSS over peak; if it grows unbounded, investigate V8 heap/leaks. If needed after testing, set `NODE_OPTIONS=--max-old-space-size` / systemd `MemoryHigh/MemoryMax` carefully so a leak restarts the app instead of inviting VM-wide OOM — do not apply untested limits right before peak.
9. **Operational pace:** staff use the mobile staff portal; avoid keeping multiple heavy admin pages (audit/storefront options/checklists) open and avoid bulk exports/label printing bursts during the busiest hour. No customer login exists, which keeps public traffic simple.

---

## 5. Limitations / caveats

- HTTP stress exercised real GET workflows (public browse/tracker/checkout/customize, authenticated staff/admin pages, Cloudflare path) with real production code and production DB for reads; **no live production write mutations** were performed to avoid polluting live data. Full write workflows were exercised end-to-end against a pristine scratch copy of production DB (200-order rehearsal + 80 concurrent order lifecycles).
- Did not simulate full browser JS rendering, image uploads, OTP/Turnstile, SMTP sending (SMTP is currently disabled, `require_email_otp=false`), or Cloudflare WAF/bot behaviour. Load generator did not follow redirects or execute client JS; server/network latency is the focus.
- Cloudflare test originated from `appserver` itself, so it measures Cloudflare edge + tunnel + origin path; real customer last-mile latency varies.
- `prod_pub_c100` was stopped at 15s to avoid prolonged production delay; no higher concurrency was attempted because the goal was to measure capacity and protect the live system. No failures occurred at tested levels.
- Monitoring overhead (1 psql + 1 health curl/sec) was included and was negligible.

---

## 6. Cleanup confirmation

- Scratch DB `shoppinher_stress_rehearsal` created from backup, used, and **dropped**.
- Temporary Next scratch server on port 3100 **stopped**; transient systemd unit gone.
- Temporary test sessions for `owner@shoppinher.test` / `staff@shoppinher.test` **deleted**; test session file removed.
- Production orders unchanged: **7**; no stress/rehearsal markers in production DB.
- Load scripts/results/temporary files removed from `/tmp`; no code, migration, env, Nginx, or systemd changes deployed.
- Post-test health: `{"status":"ok","db":"ok"}` HTTP 200; `doctor`: **0 fail / 0 warning**; release unchanged `a7507462eb66-20261222-221309`.
