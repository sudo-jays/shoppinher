#!/usr/bin/env node
/**
 * Valentine's Day 2027 peak rehearsal (DESIGN §15 Phase 1B, §16.2 step 18).
 *
 * Seeds 200 orders across 2 branches (MAIN + POP1) and 4 batches (slots A–D on
 * VALENTINE_DATE), then exercises the real SQL workflow:
 *   - online checkout + customer payment verification + auto-confirm;
 *   - staff downpayments/full payments (cash drawer + e-wallet) and expenses;
 *   - production consumption (materials + counted add-ons);
 *   - dispatch/courier assignment + rider fee acceptance;
 *   - rider pickup, delivery proof, COD collection, cash/transfer remittances;
 *   - rider payouts both ways (on-the-spot + end-of-day);
 *   - stock transfer MAIN -> POP1 (material + counted add-on + serialized unit);
 *   - closing both cash sessions with 0 unexplained variance.
 *
 * Safety: this script mutates the database. Always run it against a fresh
 * scratch database restored from backup. `--confirm` is required; `--rollback`
 * wraps the whole run in a transaction and rolls it back at the end.
 *
 * Usage:
 *   node scripts/seed-valentine-rehearsal.mjs --confirm [--rollback] [--date=2027-02-14]
 *
 * Environment: DATABASE_URL (loaded from .env.local when absent).
 */
import nextEnv from "@next/env";
import pg from "pg";

const silent = { error() {}, warn() {}, info() {} };
nextEnv.loadEnvConfig(process.cwd(), true, silent);

const args = process.argv.slice(2);
const CONFIRM = args.includes("--confirm");
const ROLLBACK = args.includes("--rollback");
const dateArg = args.find((arg) => arg.startsWith("--date="));
const DATE = dateArg ? dateArg.slice("--date=".length) : "2027-02-14";
if (!/^\d{4}-\d{2}-\d{2}$/.test(DATE)) {
  console.error("Invalid --date (expected YYYY-MM-DD).");
  process.exit(2);
}
if (!CONFIRM) {
  console.error(
    "Refusing to mutate data without --confirm. Use a fresh scratch database restored from backup.\n" +
      "Usage: node scripts/seed-valentine-rehearsal.mjs --confirm [--rollback] [--date=2027-02-14]",
  );
  process.exit(2);
}

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("Missing DATABASE_URL. Set it in .env.local or the environment.");
  process.exit(1);
}

const MARKER = `VALENTINE_REHEARSAL_2027:${DATE}`;
const SLOT_LETTERS = ["A", "B", "C", "D"];
const ORDERS_PER_SLOT = 25;
const BUYER_FIRST_NAMES = [
  "Maria", "Juan", "Ana", "Jose", "Clara", "Miguel", "Rosa", "Paolo", "Liza", "Rafael",
  "Grace", "Daniel", "Elena", "Marco", "Teresa", "Carlo", "Nina", "Luis", "Sofia", "Ben",
];
const BUYER_LAST_NAMES = [
  "Santos", "Reyes", "Cruz", "Garcia", "Mendoza", "Torres", "Ramos", "Flores", "Villanueva", "Dela Cruz",
];
const RECIPIENT_FIRST_NAMES = [
  "Andrea", "Mark", "Bea", "Kevin", "Joy", "Allan", "Mika", "Ryan", "Cathy", "Jerome",
  "Ally", "Nico", "Pat", "Sam", "Trina", "Leo", "Ivy", "Dale", "Faye", "Gio",
];
const RECIPIENT_LAST_NAMES = [
  "Lopez", "Gonzales", "Perez", "Bautista", "Aquino", "Castillo", "Rivera", "Domingo", "Mercado", "Salazar",
];
const PER_BATCH_PATTERN = {
  pickupCompleted: [0, 9],
  pickupReady: [9, 11],
  pickupInProduction: [11, 12],
  pickupConfirmed: [12, 13],
  deliveryCompleted: [13, 18],
  deliveryReady: [18, 20],
  deliveryAssigned: [20, 22],
  deliveryOut: [22, 23],
  awaiting: [23, 24],
  closed: [24, 25],
};

function money(value) {
  return Math.round(Number(value) * 100) / 100;
}

function pad(value, width) {
  return String(value).padStart(width, "0");
}

function assert(condition, message) {
  if (!condition) throw new Error(`REHEARSAL ASSERTION FAILED: ${message}`);
}

function inRange(index, range) {
  return index >= range[0] && index < range[1];
}

const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 1 });
const client = await pool.connect();
let inTransaction = false;

async function q(sql, params = []) {
  return client.query(sql, params);
}

async function one(sql, params = []) {
  const result = await client.query(sql, params);
  return result.rows[0] ?? null;
}

async function scalar(sql, params = []) {
  const row = await one(sql, params);
  return row ? Object.values(row)[0] : null;
}

async function suite() {
  await q("begin");
  inTransaction = true;

  const dbName = await scalar("select current_database()");
  console.log(`==> Rehearsal target database: ${dbName}`);
  console.log(`==> Rehearsal date: ${DATE} (4 batches A/B/C/D, 2 branches, 200 orders)`);

  const existing = Number(
    await scalar(`select count(*) from orders where internal_notes like $1`, [`${MARKER}%`]),
  );
  if (existing > 0) {
    throw new Error(
      `This database already has ${existing} rehearsal order(s) for ${MARKER}. Use a fresh scratch database or --rollback.`,
    );
  }

  // -------------------------------------------------------------------------
  // Master data and fixtures
  // -------------------------------------------------------------------------
  const actor = await ensureOwner();
  const branches = await ensureBranches(actor);
  const slots = await loadSlots();
  const methods = await loadPaymentMethods();
  const accounts = {
    MAIN: await cashDrawerAccount(branches.MAIN.id),
    POP1: await cashDrawerAccount(branches.POP1.id),
  };
  const expenseCategoryId = await ensureExpenseCategory();
  const materials = await ensureMaterials();
  const catalog = await ensureCatalog(actor, materials);
  const riders = await ensureRiders(actor);
  await ensureOpeningStock(branches, materials, catalog, actor);

  // Replace any pre-existing open drawers (e.g. from a restored backup) with
  // clean rehearsal sessions so closing variance reflects only this run.
  const sessions = {};
  for (const code of ["MAIN", "POP1"]) {
    sessions[code] = await openFreshSession(branches[code], actor, 10000);
  }

  // -------------------------------------------------------------------------
  // Seed 200 orders across MAIN/POP1 and batches A–D
  // -------------------------------------------------------------------------
  const orders = [];
  const completedDeliveries = [];
  let seq = 0;
  for (const branchCode of ["MAIN", "POP1"]) {
    for (const slot of slots) {
      for (let batchIndex = 0; batchIndex < ORDERS_PER_SLOT; batchIndex += 1) {
        seq += 1;
        const order = await seedOrder({
          seq,
          date: DATE,
          branch: branches[branchCode],
          slot,
          batchIndex,
          actor,
          catalog,
          methods,
          riderAlpha: riders.alpha,
          riderBeta: riders.beta,
        });
        orders.push(order);
      }
    }
  }
  assert(orders.length === 200, `expected 200 orders, got ${orders.length}`);

  // -------------------------------------------------------------------------
  // Dispatch, delivery completion, COD remittances and rider payouts
  // -------------------------------------------------------------------------
  for (const order of orders) {
    if (order.kind === "delivery_completed") {
      completedDeliveries.push(order);
    }
  }

  // Pay riders both ways: one on-the-spot delivery per rider/branch group, the
  // remaining delivered deliveries as an end-of-day payout.
  const payouts = { on_the_spot: [], end_of_day: [] };
  for (const branchCode of ["MAIN", "POP1"]) {
    const branchOrders = completedDeliveries.filter((order) => order.branchCode === branchCode);
    const byRider = new Map();
    for (const order of branchOrders) {
      const list = byRider.get(order.riderId) ?? [];
      list.push(order);
      byRider.set(order.riderId, list);
    }
    for (const [, list] of byRider) {
      const [first, ...rest] = list;
      const onSpot = await one(
        `select id, payout_no, mode, total from public.pay_riders($1::uuid[], $2, 'on_the_spot')`,
        [[first.deliveryId], actor],
      );
      payouts.on_the_spot.push({ branchCode, ...onSpot });
      if (rest.length > 0) {
        const eod = await one(
          `select id, payout_no, mode, total from public.pay_riders($1::uuid[], $2, 'end_of_day')`,
          [rest.map((order) => order.deliveryId), actor],
        );
        payouts.end_of_day.push({ branchCode, ...eod });
      }
    }
  }
  assert(payouts.on_the_spot.length > 0, "expected at least one on-the-spot rider payout");
  assert(payouts.end_of_day.length > 0, "expected at least one end-of-day rider payout");

  // -------------------------------------------------------------------------
  // Transfer stock MAIN -> POP1 (material, counted add-on, serialized unit)
  // -------------------------------------------------------------------------
  const transfer = await rehearseTransfer({
    fromBranch: branches.MAIN,
    toBranch: branches.POP1,
    actor,
    materials,
    catalog,
  });

  // -------------------------------------------------------------------------
  // Cash expenses + close both cash sessions with zero variance
  // -------------------------------------------------------------------------
  const expenses = [];
  for (const code of ["MAIN", "POP1"]) {
    const amount = code === "MAIN" ? 125.5 : 80;
    const expense = await one(
      `select id, amount from public.record_expense($1, $2, $3, $4, $5::date, $6, null, $7)`,
      [
        branches[code].id,
        expenseCategoryId,
        amount,
        accounts[code].id,
        DATE,
        `${MARKER} rehearsal supplies (${code})`,
        actor,
      ],
    );
    expenses.push({ branchCode: code, ...expense });
  }

  const closedSessions = {};
  for (const code of ["MAIN", "POP1"]) {
    const sessionId = sessions[code].id;
    const expectedRow = await one(
      `select round(cs.opening_cash + coalesce(sum(cm.amount), 0), 2) as expected
         from cash_sessions cs
         left join cash_movements cm on cm.session_id = cs.id
        where cs.id = $1
        group by cs.opening_cash`,
      [sessionId],
    );
    const expected = Number(expectedRow.expected);
    const closed = await one(
      `select id, status, expected_cash, counted_cash, variance
         from public.close_cash_session($1, $2, null, $3)`,
      [sessionId, expected, actor],
    );
    assert(closed.status === "closed", `${code} cash session did not close`);
    assert(Number(closed.expected_cash) === money(expected), `${code} expected cash mismatch`);
    assert(Number(closed.variance) === 0, `${code} cash session variance is not zero`);
    closedSessions[code] = closed;
  }

  // -------------------------------------------------------------------------
  // Verification assertions (counts, batches, stock, print readiness, cash)
  // -------------------------------------------------------------------------
  const totalOrders = Number(
    await scalar(`select count(*) from orders where internal_notes like $1`, [`${MARKER}%`]),
  );
  assert(totalOrders === 200, `expected 200 marked orders, got ${totalOrders}`);

  const branchCounts = await q(
    `select b.code, count(*)::int as count
       from orders o join branches b on b.id = o.branch_id
      where o.internal_notes like $1
      group by b.code order by b.code`,
    [`${MARKER}%`],
  );
  assert(branchCounts.rows.length === 2, "expected orders in 2 branches");
  for (const row of branchCounts.rows) {
    assert(row.count === 100, `${row.code} expected 100 orders, got ${row.count}`);
  }

  const batchCounts = await q(
    `select b.code as branch_code, ts.letter as slot_letter, count(*)::int as count
       from orders o
       join branches b on b.id = o.branch_id
       join time_slots ts on ts.id = o.slot_id
      where o.internal_notes like $1
      group by b.code, ts.letter
      order by b.code, ts.letter`,
    [`${MARKER}%`],
  );
  assert(batchCounts.rows.length === 8, `expected 2 branches × 4 batches, got ${batchCounts.rows.length}`);
  for (const row of batchCounts.rows) {
    assert(row.count === 25, `${row.branch_code}/${row.slot_letter} expected 25 orders, got ${row.count}`);
  }

  const missingShelfRows = await q(
    `select o.order_no, o.status, o.source, o.internal_notes, o.shelf_no
       from orders o
      where o.internal_notes like $1
        and o.status in ('confirmed','in_production','ready','out_for_delivery')
        and o.shelf_no is null
      order by o.order_no
      limit 10`,
    [`${MARKER}%`],
  );
  assert(
    missingShelfRows.rows.length === 0,
    `${missingShelfRows.rows.length > 0 ? "active orders lack shelf codes" : "shelf code check failed"}: ${JSON.stringify(missingShelfRows.rows)}`,
  );

  const printReadiness = await q(
    `select b.code as branch_code, ts.letter as slot_letter,
            count(*) filter (where o.status not in ('cancelled','expired'))::int as visible_orders,
            count(*) filter (
              where o.status in ('confirmed','in_production','ready','out_for_delivery')
            )::int as active_orders,
            count(*) filter (
              where o.status not in ('cancelled','expired') and o.shelf_no is not null
            )::int as with_shelf,
            count(*) filter (
              where o.fulfillment_type = 'delivery' and d.control_no is not null
            )::int as delivery_forms
       from orders o
       join branches b on b.id = o.branch_id
       join time_slots ts on ts.id = o.slot_id
       left join deliveries d on d.order_id = o.id
      where o.internal_notes like $1
      group by b.code, ts.letter
      order by b.code, ts.letter`,
    [`${MARKER}%`],
  );
  assert(printReadiness.rows.length === 8, "expected print readiness for all 8 branch/batch pairs");
  for (const row of printReadiness.rows) {
    assert(
      row.visible_orders === 24,
      `${row.branch_code}/${row.slot_letter} expected 24 visible orders, got ${row.visible_orders}`,
    );
    assert(
      row.active_orders === 9,
      `${row.branch_code}/${row.slot_letter} expected 9 active fulfillment orders, got ${row.active_orders}`,
    );
    assert(
      row.with_shelf === 23,
      `${row.branch_code}/${row.slot_letter} expected 23 print-ready orders with shelf codes, got ${row.with_shelf}`,
    );
    assert(
      row.delivery_forms === 10,
      `${row.branch_code}/${row.slot_letter} expected 10 delivery forms, got ${row.delivery_forms}`,
    );
  }

  const negativeStock = await q(
    `select b.code as branch_code, m.name, coalesce(sum(mm.qty), 0) as qty
       from branches b
       cross join materials m
       left join material_movements mm on mm.branch_id = b.id and mm.material_id = m.id
      where b.code in ('MAIN','POP1') and m.name in ('Local Rose','Plain Wrapper','Ribbon Plain')
      group by b.code, m.name
     having coalesce(sum(mm.qty), 0) < 0`,
  );
  assert(negativeStock.rows.length === 0, "material stock went negative");

  const negativeCounted = await q(
    `select b.code as branch_code, v.name, coalesce(sum(fm.qty), 0) as qty
       from branches b
       cross join product_variants v
       join products p on p.id = v.product_id and p.is_addon = true
       left join finished_movements fm
         on fm.branch_id = b.id and fm.variant_id = v.id and fm.product_unit_id is null
      where b.code in ('MAIN','POP1') and p.slug = 'valentine-rehearsal-chocolate-box'
      group by b.code, v.name
     having coalesce(sum(fm.qty), 0) < 0`,
  );
  assert(negativeCounted.rows.length === 0, "counted add-on stock went negative");

  const commissionStatus = await q(
    `select o.status, count(*)::int as count
       from orders o
      where o.internal_notes like $1
      group by o.status
      order by o.status`,
    [`${MARKER}%`],
  );
  const statusMap = new Map(commissionStatus.rows.map((row) => [row.status, row.count]));
  assert((statusMap.get("cancelled") ?? 0) === 8, "expected 8 cancelled orders");
  assert((statusMap.get("awaiting_payment") ?? 0) === 8, "expected 8 awaiting-payment orders");

  assert(payouts.on_the_spot.length > 0, "expected at least one on-the-spot rider payout");
  assert(payouts.end_of_day.length > 0, "expected at least one end-of-day rider payout");
  for (const payout of [...payouts.on_the_spot, ...payouts.end_of_day]) {
    const deliveryCheck = await one(
      `select count(*)::int as total,
              count(*) filter (where d.rider_pay_status = 'paid')::int as linked
         from deliveries d
        where d.rider_payout_id = $1`,
      [payout.id],
    );
    assert(deliveryCheck.linked > 0, `payout ${payout.payout_no} has no paid deliveries`);
  }

  const unremitted = Number(
    await scalar(
      `select count(*) from deliveries d
         join orders o on o.id = d.order_id
        where o.internal_notes like $1
          and d.status = 'delivered'
          and d.collected_amount > 0
          and not exists (
            select 1 from rider_remittance_items ri
            join rider_remittances r on r.id = ri.remittance_id
            where ri.delivery_id = d.id and r.status = 'verified'
          )`,
      [`${MARKER}%`],
    ),
  );
  assert(unremitted === 0, `${unremitted} delivered COD order(s) are not remitted`);

  const remittanceMethods = await q(
    `select pm.code, count(*)::int as count
       from rider_remittances r
       join payment_methods pm on pm.id = r.method_id
       join rider_remittance_items ri on ri.remittance_id = r.id
       join deliveries d on d.id = ri.delivery_id
       join orders o on o.id = d.order_id
      where o.internal_notes like $1 and r.status = 'verified'
      group by pm.code`,
    [`${MARKER}%`],
  );
  const remittanceCodes = new Set(remittanceMethods.rows.map((row) => row.code));
  assert(remittanceCodes.has("cash") && remittanceCodes.has("gcash"), "expected verified cash and transfer remittances");

  const openSessions = Number(
    await scalar(`select count(*) from cash_sessions where branch_id = any($1::uuid[]) and status = 'open'`, [
      [branches.MAIN.id, branches.POP1.id],
    ]),
  );
  assert(openSessions === 0, "rehearsal cash sessions are still open");

  const transferAssertions = transfer.assertions;

  console.log("==> Rehearsal summary");
  console.log(`orders: ${totalOrders} (MAIN ${branchCounts.rows.find((r) => r.code === "MAIN")?.count}, POP1 ${branchCounts.rows.find((r) => r.code === "POP1")?.count})`);
  console.log(`batches: ${batchCounts.rows.length} branch/batch groups (25 orders each)`);
  console.log(
    `status mix: ${commissionStatus.rows.map((row) => `${row.status}=${row.count}`).join(", ")}`,
  );
  console.log(
    `print readiness: ${printReadiness.rows
      .map((row) => `${row.branch_code}/${row.slot_letter}=${row.active_orders}`)
      .join(", ")}`,
  );
  console.log(
    `payouts: on-the-spot=${payouts.on_the_spot.length}, end-of-day=${payouts.end_of_day.length}; ` +
      `remittances: ${remittanceMethods.rows.map((row) => `${row.code}=${row.count}`).join(", ")}`,
  );
  console.log(
    `transfer: ${transfer.transferNo} ${transferAssertions.materialDelta} material / ${transferAssertions.countedDelta} add-on / ${transferAssertions.unitDelta} unit`,
  );
  console.log(
    `closed cash sessions: MAIN expected=${closedSessions.MAIN.expected_cash} variance=${closedSessions.MAIN.variance}, ` +
      `POP1 expected=${closedSessions.POP1.expected_cash} variance=${closedSessions.POP1.variance}`,
  );
  console.log("VALENTINE REHEARSAL SEED + WORKFLOW CHECKS PASSED");
}

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------
async function ensureOwner() {
  let row = await one(
    `select sp.user_id
       from staff_profiles sp
       join staff_roles sr on sr.user_id = sp.user_id and sr.role = 'owner'
      where sp.is_active
      order by sp.created_at, sp.user_id
      limit 1`,
  );
  if (!row) {
    row = await one(
      `insert into staff_profiles (email, full_name, is_active)
       values ('valentine-rehearsal-owner@example.test', 'Valentine Rehearsal Owner', true)
       on conflict ((lower(email))) do update set is_active = true
       returning user_id`,
    );
    await q(
      `insert into staff_roles (user_id, role) values ($1, 'owner')
       on conflict (user_id, role) do nothing`,
      [row.user_id],
    );
  }
  return row.user_id;
}

async function ensureBranches(actor) {
  const main = await one(`select id, code, name from branches where code = 'MAIN'`);
  if (!main) throw new Error("MAIN branch is missing; run migrations first.");
  await q(
    `update branches set is_active = true, accepts_online_pickup = true where id = $1`,
    [main.id],
  );
  let pop1 = await one(`select id, code, name from branches where code = 'POP1'`);
  if (!pop1) {
    pop1 = await one(
      `insert into branches (
         code, name, address, phone, is_pop_up, active_from, active_to,
         accepts_online_pickup, is_active, created_by
       ) values (
         'POP1', 'Shoppinher Pop-up 1 (Valentine''s)', 'Roxas City', '',
         true, $1::date - 2, $1::date + 1, true, true, $2
       ) returning id, code, name`,
      [DATE, actor],
    );
  } else {
    await q(
      `update branches set
         is_pop_up = true,
         active_from = $1::date - 2,
         active_to = $1::date + 1,
         accepts_online_pickup = true,
         is_active = true
       where id = $2`,
      [DATE, pop1.id],
    );
  }
  const mainId = await scalar(`select id from branches where code = 'MAIN'`);
  const pop1Id = await scalar(`select id from branches where code = 'POP1'`);
  const mainRow = await one(`select id, code, name from branches where id = $1`, [mainId]);
  const pop1Row = await one(`select id, code, name from branches where id = $1`, [pop1Id]);

  for (const branchId of [mainId, pop1Id]) {
    await q(
      `insert into staff_branches (user_id, branch_id) values ($1, $2)
       on conflict (user_id, branch_id) do nothing`,
      [actor, branchId],
    );
  }
  await q(
    `update staff_profiles set default_branch_id = coalesce(default_branch_id, $1)
      where user_id = $2`,
    [mainId, actor],
  );
  return { MAIN: mainRow, POP1: pop1Row };
}

async function loadSlots() {
  const rows = await q(
    `select id, letter, label from time_slots where letter = any($1::text[]) and is_active
     order by sort_order, letter`,
    [SLOT_LETTERS],
  );
  if (rows.rows.length !== SLOT_LETTERS.length) {
    throw new Error(`Expected active time slots ${SLOT_LETTERS.join("/")}, found ${rows.rows.length}`);
  }
  return rows.rows;
}

async function loadPaymentMethods() {
  const rows = await q(
    `select id, code from payment_methods where code = any($1::text[]) and is_active`,
    [["cash", "gcash", "maribank", "bdo"]],
  );
  const map = Object.fromEntries(rows.rows.map((row) => [row.code, row.id]));
  for (const code of ["cash", "gcash", "maribank", "bdo"]) {
    if (!map[code]) throw new Error(`Payment method ${code} is missing`);
  }
  return map;
}

async function cashDrawerAccount(branchId) {
  let row = await one(
    `select id, name from money_accounts
      where branch_id = $1 and kind = 'cash_drawer' and is_active
      order by sort_order limit 1`,
    [branchId],
  );
  if (!row) {
    row = await one(
      `insert into money_accounts (name, kind, branch_id, is_active)
       values ('Cash drawer', 'cash_drawer', $1, true) returning id, name`,
      [branchId],
    );
  }
  return row;
}

async function ensureExpenseCategory() {
  const row = await one(
    `select id from expense_categories
      where is_active and lower(name) in (lower('Misc. Supplies'), lower('Other'))
      order by case when lower(name) = lower('Misc. Supplies') then 0 else 1 end
      limit 1`,
  );
  if (row) return row.id;
  const created = await one(
    `insert into expense_categories (name, sort_order, is_active)
     values ('Misc. Supplies', 90, true) returning id`,
  );
  return created.id;
}

async function ensureMaterials() {
  const result = {};
  const specs = [
    { category: "Fresh Flowers", name: "Local Rose", unit: "stem", cost: 40 },
    { category: "Wrappers, Ribbons & Others", name: "Plain Wrapper", unit: "sheet", cost: 10 },
    { category: "Wrappers, Ribbons & Others", name: "Ribbon Plain", unit: "pc", cost: 5 },
  ];
  for (const spec of specs) {
    let row = await one(`select id, name, stock_unit, unit_cost from materials where lower(name) = lower($1)`, [
      spec.name,
    ]);
    if (!row) {
      const categoryId = await scalar(
        `select id from material_categories where lower(name) = lower($1)`,
        [spec.category],
      );
      if (!categoryId) throw new Error(`Material category ${spec.category} is missing`);
      row = await one(
        `insert into materials (category_id, name, stock_unit, purchase_unit, unit_cost, is_active)
         values ($1, $2, $3, $3, $4, true)
         returning id, name, stock_unit, unit_cost`,
        [categoryId, spec.name, spec.unit, spec.cost],
      );
    }
    result[spec.name] = row;
  }
  return result;
}

async function ensureCatalog(actor, materials) {
  const categories = {};
  for (const code of ["FF", "AO"]) {
    const row = await one(`select id, code from categories where code = $1`, [code]);
    if (!row) throw new Error(`Category ${code} is missing`);
    await q(`update categories set is_visible_online = true, archived_at = null where id = $1`, [row.id]);
    categories[code] = row;
  }

  async function ensureProduct(spec) {
    let product = await one(`select * from products where slug = $1`, [spec.slug]);
    if (!product) {
      const nextNo = Number(
        await scalar(
          `select coalesce(max(product_no), 0) + 1 from products where category_id = $1`,
          [categories[spec.category].id],
        ),
      );
      product = await one(
        `insert into products (
           category_id, product_no, name, slug, short_desc, description,
           is_visible_online, is_available_in_pos, is_addon, lead_time_hours,
           status, tags, created_by
         ) values (
           $1, $2, $3, $4, $5, $6, true, true, $7, 0, 'active', $8, $9
         ) returning *`,
        [
          categories[spec.category].id,
          nextNo,
          spec.name,
          spec.slug,
          spec.shortDesc,
          spec.description,
          spec.isAddon,
          spec.tags,
          actor,
        ],
      );
    } else {
      await q(
        `update products set status = 'active', is_visible_online = true, is_available_in_pos = true where id = $1`,
        [product.id],
      );
    }
    return product;
  }

  async function ensureVariant(product, categoryCode, index, spec) {
    const variantNo = index + 1;
    const sku = `${categoryCode}-${pad(product.product_no, 4)}-${pad(variantNo, 2)}`;
    let variant = await one(
      `select * from product_variants where product_id = $1 and variant_no = $2`,
      [product.id, variantNo],
    );
    if (!variant) {
      variant = await one(
        `insert into product_variants (
           product_id, variant_no, sku, name, price, misc_cost, manual_unit_cost,
           sort_order, is_active, created_by
         ) values ($1, $2, $3, $4, $5, $6, $7, $8, true, $9)
         returning *`,
        [
          product.id,
          variantNo,
          sku,
          spec.name,
          spec.price,
          spec.miscCost ?? 0,
          spec.manualUnitCost ?? null,
          variantNo,
          actor,
        ],
      );
    } else {
      await q(`update product_variants set is_active = true, price = $2 where id = $1`, [
        variant.id,
        spec.price,
      ]);
    }
    return variant;
  }

  const bouquetProduct = await ensureProduct({
    category: "FF",
    slug: "valentine-rehearsal-rose-bouquet",
    name: "Valentine's Rehearsal Rose Bouquet",
    shortDesc: "Rehearsal fixture bouquet (scratch database only).",
    description: "Deterministic Valentine's rehearsal fixture; not for live publishing.",
    isAddon: false,
    tags: ["Rehearsal", "Valentine's"],
  });

  const bouquetSpecs = [
    { name: "Small", price: 550, roses: 3, wrappers: 1, ribbons: 1 },
    { name: "Classic", price: 950, roses: 6, wrappers: 1, ribbons: 1 },
    { name: "Grand", price: 1650, roses: 12, wrappers: 2, ribbons: 2 },
    { name: "Deluxe", price: 2800, roses: 24, wrappers: 2, ribbons: 2 },
  ];
  const bouquets = [];
  for (let i = 0; i < bouquetSpecs.length; i += 1) {
    const spec = bouquetSpecs[i];
    const variant = await ensureVariant(bouquetProduct, "FF", i, {
      name: spec.name,
      price: spec.price,
      miscCost: 0,
    });
    await q(`delete from recipe_items where variant_id = $1`, [variant.id]);
    await q(
      `insert into recipe_items (variant_id, material_id, quantity, created_by)
       values ($1,$2,$3,$4), ($1,$5,$6,$4), ($1,$7,$8,$4)`,
      [
        variant.id,
        materials["Local Rose"].id,
        spec.roses,
        actor,
        materials["Plain Wrapper"].id,
        spec.wrappers,
        materials["Ribbon Plain"].id,
        spec.ribbons,
      ],
    );
    bouquets.push({
      ...variant,
      productName: bouquetProduct.name,
      roses: spec.roses,
      wrappers: spec.wrappers,
      ribbons: spec.ribbons,
    });
  }

  const addonProduct = await ensureProduct({
    category: "AO",
    slug: "valentine-rehearsal-chocolate-box",
    name: "Valentine's Rehearsal Chocolate Box",
    shortDesc: "Rehearsal fixture add-on (scratch database only).",
    description: "Deterministic Valentine's rehearsal counted add-on fixture.",
    isAddon: true,
    tags: ["Rehearsal", "Add-on"],
  });
  const addons = [];
  const addonSpecs = [
    { name: "Regular", price: 250, manualUnitCost: 100 },
    { name: "Large", price: 450, manualUnitCost: 180 },
  ];
  for (let i = 0; i < addonSpecs.length; i += 1) {
    const spec = addonSpecs[i];
    const variant = await ensureVariant(addonProduct, "AO", i, {
      name: spec.name,
      price: spec.price,
      manualUnitCost: spec.manualUnitCost,
      miscCost: 0,
    });
    addons.push({ ...variant, productName: addonProduct.name });
  }

  return { bouquets, addons, addonProduct, bouquetProduct };
}

async function ensureRiders(actor) {
  async function ensureRider(name, mobile, plate, fee) {
    let row = await one(
      `select id, full_name, default_fee from riders where full_name = $1 order by created_at limit 1`,
      [name],
    );
    if (!row) {
      row = await one(
        `insert into riders (full_name, mobile, plate_no, default_fee, is_active, created_by)
         values ($1, $2, $3, $4, true, $5)
         returning id, full_name, default_fee`,
        [name, mobile, plate, fee, actor],
      );
    } else {
      await q(`update riders set is_active = true, default_fee = $2 where id = $1`, [row.id, fee]);
    }
    return row;
  }
  const alpha = await ensureRider("Valentine Rehearsal Rider Alpha", "09170000101", "REH-101", 80);
  const beta = await ensureRider("Valentine Rehearsal Rider Beta", "09170000102", "REH-102", 70);
  return { alpha, beta };
}

async function ensureOpeningStock(branches, materials, catalog, actor) {
  for (const code of ["MAIN", "POP1"]) {
    const branchId = branches[code].id;
    for (const material of Object.values(materials)) {
      const current = Number(
        await scalar(
          `select coalesce(sum(qty), 0) from material_movements where branch_id = $1 and material_id = $2`,
          [branchId, material.id],
        ),
      );
      if (current < 1000) {
        const addQty = 50000 - Math.max(current, 0);
        await q(
          `insert into material_movements (
             branch_id, material_id, type, qty, unit_cost, reason, created_by
           ) values ($1,$2,'opening',$3,$4,$5,$6)`,
          [branchId, material.id, addQty, material.unit_cost, `${MARKER} opening stock`, actor],
        );
      }
    }
    for (const addon of catalog.addons) {
      const current = Number(
        await scalar(
          `select coalesce(sum(qty), 0) from finished_movements
            where branch_id = $1 and variant_id = $2 and product_unit_id is null`,
          [branchId, addon.id],
        ),
      );
      if (current < 100) {
        const addQty = 2000 - Math.max(current, 0);
        await q(
          `select public.record_counted_stock_movement($1, $2, 'receive', $3, $4, $5)`,
          [branchId, addon.id, addQty, `${MARKER} opening stock`, actor],
        );
      }
    }
  }
}

async function openFreshSession(branch, actor, openingCash) {
  const existing = await one(
    `select cs.id,
            round(cs.opening_cash + coalesce((
              select sum(cm.amount) from cash_movements cm where cm.session_id = cs.id
            ), 0), 2) as expected
       from cash_sessions cs
      where cs.branch_id = $1 and cs.status = 'open'
      order by cs.opened_at desc
      limit 1`,
    [branch.id],
  );
  if (existing) {
    await q(`select 1 from public.close_cash_session($1, $2, $3, $4)`, [
      existing.id,
      existing.expected,
      `${MARKER} baseline close`,
      actor,
    ]);
  }
  return one(
    `select id, branch_id, opening_cash from public.open_cash_session($1, $2, $3)`,
    [branch.id, openingCash, actor],
  );
}

// ---------------------------------------------------------------------------
// Order seeding + workflow rehearsal
// ---------------------------------------------------------------------------
function batchKind(batchIndex) {
  if (inRange(batchIndex, PER_BATCH_PATTERN.pickupCompleted)) return "pickup_completed";
  if (inRange(batchIndex, PER_BATCH_PATTERN.pickupReady)) return "pickup_ready";
  if (inRange(batchIndex, PER_BATCH_PATTERN.pickupInProduction)) return "pickup_in_production";
  if (inRange(batchIndex, PER_BATCH_PATTERN.pickupConfirmed)) return "pickup_confirmed";
  if (inRange(batchIndex, PER_BATCH_PATTERN.deliveryCompleted)) return "delivery_completed";
  if (inRange(batchIndex, PER_BATCH_PATTERN.deliveryReady)) return "delivery_ready";
  if (inRange(batchIndex, PER_BATCH_PATTERN.deliveryAssigned)) return "delivery_assigned";
  if (inRange(batchIndex, PER_BATCH_PATTERN.deliveryOut)) return "delivery_out";
  if (inRange(batchIndex, PER_BATCH_PATTERN.awaiting)) return "awaiting";
  return "cancelled";
}

function mobileFor(seq, prefix = "0918") {
  return `${prefix}${pad(seq, 7)}`;
}

async function seedOrder({
  seq,
  date,
  branch,
  slot,
  batchIndex,
  actor,
  catalog,
  methods,
  riderAlpha,
  riderBeta,
}) {
  const kind = batchKind(batchIndex);
  const isDelivery = !kind.startsWith("pickup_");
  const completedDeliveries = kind === "delivery_completed";
  const completedIndex = batchIndex - PER_BATCH_PATTERN.deliveryCompleted[0];
  const isPrepaidDelivery = completedDeliveries && completedIndex === 2;
  const isAwaiting = kind === "awaiting";
  const isCancelled = kind === "cancelled";
  const forceWebsite = isAwaiting || seq % 5 === 0;
  const source = isAwaiting
    ? "website"
    : forceWebsite
      ? "website"
      : ["facebook", "phone", "walk_in", "other"][seq % 4];
  const main = catalog.bouquets[seq % catalog.bouquets.length];
  const addon = seq % 3 === 0 ? catalog.addons[seq % catalog.addons.length] : null;
  const qty = seq % 7 === 0 ? 2 : 1;
  const deliveryFee = isDelivery ? [80, 100, 120, 150][seq % 4] : 0;
  const nameIndex = seq - 1;
  const buyerName = `${BUYER_FIRST_NAMES[nameIndex % BUYER_FIRST_NAMES.length]} ${
    BUYER_LAST_NAMES[Math.floor(nameIndex / BUYER_FIRST_NAMES.length) % BUYER_LAST_NAMES.length]
  }`;
  const buyerMobile = mobileFor(seq);
  const buyerEmail = `rehearsal.${pad(seq, 3)}@example.test`;
  const recipientName = isDelivery
    ? `${RECIPIENT_FIRST_NAMES[nameIndex % RECIPIENT_FIRST_NAMES.length]} ${
        RECIPIENT_LAST_NAMES[Math.floor(nameIndex / RECIPIENT_FIRST_NAMES.length) % RECIPIENT_LAST_NAMES.length]
      }`
    : null;
  const recipientMobile = isDelivery ? mobileFor(seq, "0919") : null;
  const address = isDelivery
    ? {
        line: `${100 + seq} Rehearsal Street`,
        barangay: ["Pueblo", "Baybay", "Tanza"][seq % 3],
        municipality: "Roxas City",
        landmark: `Near landmark ${seq}`,
        lat: 11.5853 + (seq % 10) * 0.001,
        lng: 122.7511 + (seq % 10) * 0.001,
      }
    : null;
  const cardMessage = seq % 4 === 0 ? `Happy Valentine's from rehearsal #${seq}` : null;

  let orderId;
  let orderNo;
  let total;
  let minPayment;

  if (source === "website") {
    const payload = {
      branch_id: branch.id,
      fulfillment_type: isDelivery ? "delivery" : "pickup",
      fulfillment_date: date,
      slot_id: slot.id,
      buyer_name: buyerName,
      buyer_email: buyerEmail,
      buyer_mobile: buyerMobile,
      email_verified: true,
      recipient_name: recipientName,
      recipient_mobile: recipientMobile,
      address_line: address?.line,
      barangay: address?.barangay,
      municipality: address?.municipality,
      landmark: address?.landmark,
      lat: address?.lat,
      lng: address?.lng,
      card_message: cardMessage,
      items: [
        {
          variant_id: main.id,
          qty,
          ...(addon ? { addons: [{ variant_id: addon.id, qty: 1 }] } : {}),
        },
      ],
    };
    const created = await one(
      `select id, order_no, total, min_payment_required
         from public.place_online_order($1::jsonb)`,
      [JSON.stringify(payload)],
    );
    orderId = created.id;
    orderNo = created.order_no;
    await q(`update orders set internal_notes = $2 where id = $1`, [
      orderId,
      `${MARKER} #${seq} ${branch.code}/${slot.letter}/${kind} online order`,
    ]);
    if (isDelivery) {
      await q(
        `update orders set delivery_fee = $2, delivery_fee_status = 'set' where id = $1`,
        [orderId, deliveryFee],
      );
    }
    const recalculated = await one(
      `select total, min_payment_required from public.recalc_order_totals($1)`,
      [orderId],
    );
    total = Number(recalculated.total);
    minPayment = Number(recalculated.min_payment_required);
  } else {
    let customer = await one(
      `select id from customers where mobile = $1`,
      [buyerMobile],
    );
    if (!customer) {
      customer = await one(
        `insert into customers (full_name, mobile, email, created_by)
         values ($1, $2, $3, $4)
         returning id`,
        [buyerName, buyerMobile, buyerEmail, actor],
      );
    }
    const orderInsert = await one(
      `insert into orders (
         order_no, branch_id, source, customer_id, status, payment_status,
         fulfillment_type, fulfillment_date, slot_id, recipient_name, recipient_mobile,
         card_message, discount_total, delivery_fee, delivery_fee_status,
         other_charges, min_payment_required, tracking_token, expires_at,
         internal_notes, fb_conversation_url, created_by
       ) values (
         public.next_code('SH', null, 'SH', 3), $1, $2, $3, 'awaiting_payment', 'unpaid',
         $4, $5::date, $6, $7, $8, $9, 0, $10, $11, 0, 0,
         public.generate_tracking_token(), null, $12, $13, $14
       ) returning id, order_no`,
      [
        branch.id,
        source,
        customer.id,
        isDelivery ? "delivery" : "pickup",
        date,
        slot.id,
        recipientName,
        recipientMobile,
        cardMessage,
        deliveryFee,
        isDelivery ? "set" : "not_applicable",
        `${MARKER} #${seq} ${branch.code}/${slot.letter}/${kind}`,
        source === "facebook" ? `https://m.me/rehearsal-${seq}` : null,
        actor,
      ],
    );
    orderId = orderInsert.id;
    orderNo = orderInsert.order_no;

    await insertOrderItems({
      orderId,
      main,
      addon,
      qty,
      actor,
      branchId: branch.id,
      seq,
    });

    if (isDelivery) {
      await q(
        `insert into deliveries (
           order_id, status, address_line, barangay, municipality, landmark,
           lat, lng, rider_fee, created_by
         ) values ($1, 'pending', $2, $3, $4, $5, $6, $7, 0, $8)`,
        [
          orderId,
          address.line,
          address.barangay,
          address.municipality,
          address.landmark,
          address.lat,
          address.lng,
          actor,
        ],
      );
    }
    const recalculated = await one(
      `select total, min_payment_required from public.recalc_order_totals($1)`,
      [orderId],
    );
    total = Number(recalculated.total);
    minPayment = Number(recalculated.min_payment_required);
  }

  // Ensure the online path also has items/materials when we take over its
  // order below (place_online_order expands add-ons the same way).
  let deliveryId = null;
  if (isDelivery) {
    deliveryId = await scalar(`select id from deliveries where order_id = $1`, [orderId]);
  }

  const methodSequence = ["cash", "gcash", "maribank", "bdo"];
  const methodCode = methodSequence[seq % methodSequence.length];

  if (isAwaiting) {
    // Website order waiting for payment confirmation: submit (but do not
    // verify) a customer payment for the minimum downpayment.
    const submitMethod = ["gcash", "maribank", "bdo"][seq % 3];
    await insertSubmittedPayment({
      orderId,
      branchId: branch.id,
      methodId: methods[submitMethod],
      amount: minPayment,
      reference: `REH-SUB-${pad(seq, 3)}`,
    });
    return {
      id: orderId,
      orderNo,
      branchCode: branch.code,
      kind,
      status: "awaiting_payment",
    };
  }

  // Initial payment to reach the configured minimum and auto-confirm.
  const prepayInFull =
    (kind === "pickup_completed" && batchIndex % 2 === 0) ||
    (kind === "pickup_ready" && batchIndex === 9) ||
    (kind === "delivery_ready" && batchIndex === 18) ||
    isPrepaidDelivery;
  let initialAmount = prepayInFull ? total : minPayment;

  if (source === "website") {
    await insertSubmittedPayment({
      orderId,
      branchId: branch.id,
      methodId: methods["gcash"],
      amount: initialAmount,
      reference: `REH-ON-${pad(seq, 3)}-1`,
    });
    await verifyPayment(orderId, seq, actor);
  } else {
    await recordStaffPayment({
      orderId,
      methodId: methods[methodCode],
      amount: initialAmount,
      reference: `REH-SF-${pad(seq, 3)}-1`,
      actor,
    });
  }

  const confirmed = await one(`select status, shelf_no, balance from orders where id = $1`, [orderId]);
  assert(confirmed.status === "confirmed", `order ${orderNo} did not auto-confirm after minimum payment (${confirmed.status})`);
  assert(confirmed.shelf_no, `order ${orderNo} confirmed without shelf code`);

  if (isCancelled) {
    await q(`select 1 from public.set_order_status($1, 'cancelled', $2, true, false, false, $3, false)`, [
      orderId,
      actor,
      `${MARKER} rehearsal cancellation`,
    ]);
    return { id: orderId, orderNo, branchCode: branch.code, kind, status: "cancelled" };
  }

  if (kind === "pickup_confirmed" || (kind === "delivery_assigned" && batchIndex === 21)) {
    if (isDelivery) {
      await assignRiderAndAccept(orderId, riderBeta, actor);
    }
    return { id: orderId, orderNo, branchCode: branch.code, kind, status: "confirmed" };
  }

  await transition(orderId, "in_production", actor);

  if (kind === "pickup_in_production" || (kind === "delivery_assigned" && batchIndex === 20)) {
    if (isDelivery) {
      await assignRiderAndAccept(orderId, riderAlpha, actor);
    }
    return { id: orderId, orderNo, branchCode: branch.code, kind, status: "in_production" };
  }

  await transition(orderId, "ready", actor);

  if (kind === "pickup_ready") {
    const current = await one(`select balance from orders where id = $1`, [orderId]);
    if (batchIndex === 9 && Number(current.balance) > 0) {
      await recordStaffPayment({
        orderId,
        methodId: methods[seq % 2 === 0 ? "gcash" : "cash"],
        amount: Number(current.balance),
        reference: `REH-SF-${pad(seq, 3)}-2`,
        actor,
      });
    }
    return { id: orderId, orderNo, branchCode: branch.code, kind, status: "ready" };
  }

  if (kind === "pickup_completed") {
    const current = await one(`select balance from orders where id = $1`, [orderId]);
    if (Number(current.balance) > 0) {
      await recordStaffPayment({
        orderId,
        methodId: methods[seq % 2 === 0 ? "cash" : "gcash"],
        amount: Number(current.balance),
        reference: `REH-SF-${pad(seq, 3)}-2`,
        actor,
      });
    }
    await transition(orderId, "completed", actor);
    return { id: orderId, orderNo, branchCode: branch.code, kind, status: "completed" };
  }

  // Delivery paths: assign rider and accept fee for all ready/completed/out.
  const rider = completedDeliveries && completedIndex % 4 === 3 ? riderBeta : riderAlpha;
  const riderFee = completedDeliveries ? (completedIndex % 2 === 0 ? 80 : 100) : 80;
  await assignRiderAndAccept(orderId, rider, actor, riderFee);

  if (kind === "delivery_ready") {
    return { id: orderId, orderNo, branchCode: branch.code, kind, status: "ready" };
  }

  await q(`select 1 from public.rider_start_delivery($1, $2)`, [orderId, rider.id]);

  if (kind === "delivery_out") {
    return { id: orderId, orderNo, branchCode: branch.code, kind, status: "out_for_delivery" };
  }

  // Completed delivery: attach proof, mark delivered (collect COD), remit COD.
  await q(
    `insert into attachments (owner_type, owner_id, path, kind, uploaded_by)
     values ('delivery', $1, $2, 'delivery_proof', $3)`,
    [deliveryId, `rehearsal/delivery-proof-${seq}.png`, actor],
  );
  const beforeDelivery = await one(`select balance from orders where id = $1`, [orderId]);
  const collected = isPrepaidDelivery ? 0 : Number(beforeDelivery.balance);
  await q(`select 1 from public.rider_mark_delivered($1, $2, $3, $4)`, [
    orderId,
    rider.id,
    collected,
    "Rehearsal Recipient",
  ]);

  if (collected > 0) {
    const useCash = [0, 3, 4].includes(completedIndex);
    const methodId = methods[useCash ? "cash" : "gcash"];
    const remittance = await one(
      `select id, remittance_no from public.submit_rider_remittance(
         $1, $2::uuid[], $3, $4, $5, $6
       )`,
      [
        rider.id,
        [deliveryId],
        methodId,
        useCash ? actor : null,
        useCash ? null : `REH-REM-${pad(seq, 3)}`,
        `${MARKER} COD remittance`,
      ],
    );
    await q(`select 1 from public.verify_rider_remittance($1, $2, true)`, [
      remittance.id,
      actor,
    ]);
  }

  return {
    id: orderId,
    orderNo,
    branchCode: branch.code,
    kind,
    status: "completed",
    deliveryId,
    riderId: rider.id,
  };
}

async function insertOrderItems({ orderId, main, addon, qty, actor, seq }) {
  const mainCostRow = await one(
    `select coalesce(sum(ri.quantity * m.unit_cost), 0) as cost
       from recipe_items ri join materials m on m.id = ri.material_id
      where ri.variant_id = $1`,
    [main.id],
  );
  const mainCost = money(Number(mainCostRow.cost));
  const mainLine = money(qty * Number(main.price));
  const mainItem = await one(
    `insert into order_items (
       order_id, variant_id, product_name_snap, variant_name_snap, sku_snap,
       qty, catalog_price, unit_price, line_total, unit_cost_snap,
       fulfillment_mode, customization_notes, created_by
     ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'made_to_order',$11,$12)
     returning id`,
    [
      orderId,
      main.id,
      main.productName,
      main.name,
      main.sku,
      qty,
      main.price,
      main.price,
      mainLine,
      mainCost,
      seq % 6 === 0 ? `Rehearsal note #${seq}` : null,
      actor,
    ],
  );
  await q(
    `insert into order_item_materials (order_item_id, material_id, qty)
     select $1, ri.material_id, ri.quantity * $2
       from recipe_items ri where ri.variant_id = $3
     on conflict (order_item_id, material_id) do nothing`,
    [mainItem.id, qty, main.id],
  );

  if (addon) {
    const addonCost = money(Number(addon.manual_unit_cost ?? addon.misc_cost ?? 0));
    const addonLine = money(qty * Number(addon.price));
    await one(
      `insert into order_items (
         order_id, variant_id, product_name_snap, variant_name_snap, sku_snap,
         qty, catalog_price, unit_price, line_total, unit_cost_snap,
         fulfillment_mode, created_by
       ) values ($1,$2,$3,$4,$5,$6,$7,$7,$8,$9,'counted',$10)
       returning id`,
      [
        orderId,
        addon.id,
        addon.productName,
        addon.name,
        addon.sku,
        qty,
        addon.price,
        addonLine,
        addonCost,
        actor,
      ],
    );
    await q(
      `insert into order_item_addons (
         order_item_id, addon_variant_id, qty, unit_price, unit_cost_snap, created_by
       ) values ($1,$2,$3,$4,$5,$6)`,
      [mainItem.id, addon.id, qty, addon.price, addonCost, actor],
    );
  }
}

async function insertSubmittedPayment({ orderId, branchId, methodId, amount, reference }) {
  const payment = await one(
    `insert into payments (
       payment_no, order_id, branch_id, method_id, kind, amount, reference_no,
       paid_at, status, submitted_by_kind, created_by
     ) values (
       public.next_code('PY', null, 'PY', 4), $1, $2, $3, 'payment', $4, $5,
       now(), 'submitted', 'customer', null
     ) returning id, payment_no`,
    [orderId, branchId, methodId, money(amount), reference],
  );
  await q(
    `insert into order_events (order_id, type, to_value, note, actor_kind)
     values ($1, 'payment_submitted', $2, $3, 'customer')`,
    [orderId, `₱${money(amount).toFixed(2)}`, `Rehearsal customer payment · ref ${reference}`],
  );
  return payment;
}

async function verifyPayment(orderId, seq, actor) {
  const pending = await one(
    `select id from payments
      where order_id = $1 and status = 'submitted' and submitted_by_kind = 'customer'
      order by created_at desc limit 1`,
    [orderId],
  );
  assert(pending, `no submitted payment found for order during verification (seq ${seq})`);
  await q(`select 1 from public.verify_payment($1, $2)`, [pending.id, actor]);
}

async function recordStaffPayment({ orderId, methodId, amount, reference, actor }) {
  await q(
    `select 1 from public.record_staff_payment($1, $2, 'payment', $3, $4, $5)`,
    [orderId, methodId, money(amount), reference, actor],
  );
}

async function transition(orderId, to, actor) {
  await q(`select 1 from public.set_order_status($1, $2, $3, true, false, false, null, false)`, [
    orderId,
    to,
    actor,
  ]);
}

async function assignRiderAndAccept(orderId, rider, actor, fee) {
  const deliveryFee = fee ?? Number(rider.default_fee ?? 80);
  const delivery = await one(
    `select id, rider_id, rider_fee_status, control_no
       from public.assign_delivery_carrier($1, 'rider', $2, null, null, $3, $4)`,
    [orderId, rider.id, deliveryFee, actor],
  );
  if (delivery.rider_fee_status !== "accepted") {
    await q(`select 1 from public.rider_accept_rider_fee($1, $2)`, [orderId, rider.id]);
  }
  return delivery;
}

// ---------------------------------------------------------------------------
// Stock transfer MAIN -> POP1 (mirrors the transactional transfer actions)
// ---------------------------------------------------------------------------
async function rehearseTransfer({ fromBranch, toBranch, actor, materials, catalog }) {
  const unitMainBefore = Number(
    await scalar(
      `select count(*) from product_units where branch_id = $1 and variant_id = $2 and status = 'in_stock'`,
      [fromBranch.id, catalog.bouquets[0].id],
    ),
  );
  const batchId = (
    await one(`select gen_random_uuid() as id`)
  ).id;
  const produced = await one(
    `select public.produce_units($1, $2, 4, $3, $4) as count`,
    [fromBranch.id, catalog.bouquets[0].id, actor, batchId],
  );
  assert(Number(produced.count) === 4, "failed to produce transfer display units");
  const units = await q(
    `select id, unit_code, variant_id, unit_cost
       from product_units where production_batch_id = $1 order by unit_code limit 2`,
    [batchId],
  );
  assert(units.rows.length === 2, "expected 2 produced units for transfer");

  const material = materials["Local Rose"];
  const addon = catalog.addons[0];
  const transferQtyMaterial = 100;
  const transferQtyAddon = 20;

  const materialBefore = Number(
    await scalar(
      `select coalesce(sum(qty), 0) from material_movements where branch_id = $1 and material_id = $2`,
      [fromBranch.id, material.id],
    ),
  );
  const materialPopBefore = Number(
    await scalar(
      `select coalesce(sum(qty), 0) from material_movements where branch_id = $1 and material_id = $2`,
      [toBranch.id, material.id],
    ),
  );
  const addonBefore = Number(
    await scalar(
      `select coalesce(sum(qty), 0) from finished_movements
        where branch_id = $1 and variant_id = $2 and product_unit_id is null`,
      [fromBranch.id, addon.id],
    ),
  );
  const addonPopBefore = Number(
    await scalar(
      `select coalesce(sum(qty), 0) from finished_movements
        where branch_id = $1 and variant_id = $2 and product_unit_id is null`,
      [toBranch.id, addon.id],
    ),
  );
  const unitPopBefore = Number(
    await scalar(
      `select count(*) from product_units where branch_id = $1 and variant_id = $2 and status = 'in_stock'`,
      [toBranch.id, catalog.bouquets[0].id],
    ),
  );

  const transferNo = await scalar(`select public.next_code('TR', null, 'TR', 3)`);
  const transfer = await one(
    `insert into stock_transfers (
       transfer_no, from_branch_id, to_branch_id, status, sent_by, sent_at,
       notes, created_by
     ) values ($1,$2,$3,'sent',$4,now(),$5,$4)
     returning id, transfer_no`,
    [transferNo, fromBranch.id, toBranch.id, actor, `${MARKER} rehearsal transfer`],
  );
  const transferId = transfer.id;

  const materialCost = Number(
    await scalar(
      `select coalesce((select unit_cost from material_movements
                         where branch_id = $1 and material_id = $2
                         order by occurred_at desc limit 1), 0)`,
      [fromBranch.id, material.id],
    ),
  );

  // Material line + out movement.
  await q(
    `insert into stock_transfer_lines (transfer_id, material_id, qty, created_by)
     values ($1,$2,$3,$4)`,
    [transferId, material.id, transferQtyMaterial, actor],
  );
  await q(
    `insert into material_movements (
       branch_id, material_id, type, qty, unit_cost, ref_type, ref_id, reason, created_by
     ) values ($1,$2,'transfer_out',$3,$4,'transfer',$5,$6,$7)`,
    [
      fromBranch.id,
      material.id,
      -transferQtyMaterial,
      materialCost,
      transferId,
      `Transfer to ${toBranch.code}`,
      actor,
    ],
  );

  // Counted add-on line + out movement.
  await q(
    `insert into stock_transfer_lines (transfer_id, variant_id, qty, created_by)
     values ($1,$2,$3,$4)`,
    [transferId, addon.id, transferQtyAddon, actor],
  );
  await q(
    `insert into finished_movements (
       branch_id, variant_id, type, qty, ref_type, ref_id, created_by
     ) values ($1,$2,'transfer_out',$3,'transfer',$4,$5)`,
    [fromBranch.id, addon.id, -transferQtyAddon, transferId, actor],
  );

  // Serialized unit lines + out movements.
  for (const unit of units.rows) {
    await q(
      `insert into stock_transfer_lines (transfer_id, product_unit_id, qty, created_by)
       values ($1,$2,1,$3)`,
      [transferId, unit.id, actor],
    );
    await q(`update product_units set status = 'in_transit' where id = $1`, [unit.id]);
    await q(
      `insert into finished_movements (
         branch_id, variant_id, product_unit_id, type, qty, unit_cost,
         ref_type, ref_id, created_by
       ) values ($1,$2,$3,'transfer_out',-1,$4,'transfer',$5,$6)`,
      [fromBranch.id, unit.variant_id, unit.id, unit.unit_cost, transferId, actor],
    );
  }

  // Receive at POP1.
  await q(
    `insert into material_movements (
       branch_id, material_id, type, qty, unit_cost, ref_type, ref_id, reason, created_by
     ) values ($1,$2,'transfer_in',$3,$4,'transfer',$5,$6,$7)`,
    [
      toBranch.id,
      material.id,
      transferQtyMaterial,
      materialCost,
      transferId,
      'Received transfer',
      actor,
    ],
  );
  await q(
    `insert into finished_movements (
       branch_id, variant_id, type, qty, ref_type, ref_id, created_by
     ) values ($1,$2,'transfer_in',$3,'transfer',$4,$5)`,
    [toBranch.id, addon.id, transferQtyAddon, transferId, actor],
  );
  for (const unit of units.rows) {
    await q(
      `update product_units set branch_id = $2, status = 'in_stock' where id = $1`,
      [unit.id, toBranch.id],
    );
    await q(
      `insert into finished_movements (
         branch_id, variant_id, product_unit_id, type, qty, unit_cost,
         ref_type, ref_id, created_by
       ) values ($1,$2,$3,'transfer_in',1,$4,'transfer',$5,$6)`,
      [toBranch.id, unit.variant_id, unit.id, unit.unit_cost, transferId, actor],
    );
  }
  await q(
    `update stock_transfers
        set status = 'received', received_by = $2, received_at = now()
      where id = $1`,
    [transferId, actor],
  );

  const materialAfter = Number(
    await scalar(
      `select coalesce(sum(qty), 0) from material_movements where branch_id = $1 and material_id = $2`,
      [fromBranch.id, material.id],
    ),
  );
  const materialPopAfter = Number(
    await scalar(
      `select coalesce(sum(qty), 0) from material_movements where branch_id = $1 and material_id = $2`,
      [toBranch.id, material.id],
    ),
  );
  const addonAfter = Number(
    await scalar(
      `select coalesce(sum(qty), 0) from finished_movements
        where branch_id = $1 and variant_id = $2 and product_unit_id is null`,
      [fromBranch.id, addon.id],
    ),
  );
  const addonPopAfter = Number(
    await scalar(
      `select coalesce(sum(qty), 0) from finished_movements
        where branch_id = $1 and variant_id = $2 and product_unit_id is null`,
      [toBranch.id, addon.id],
    ),
  );
  const unitPopAfter = Number(
    await scalar(
      `select count(*) from product_units where branch_id = $1 and variant_id = $2 and status = 'in_stock'`,
      [toBranch.id, catalog.bouquets[0].id],
    ),
  );
  const transferState = await scalar(`select status from stock_transfers where id = $1`, [transferId]);

  assert(transferState === "received", "transfer was not marked received");
  assert(
    money(materialBefore - materialAfter) === transferQtyMaterial,
    "material transfer_out delta mismatch",
  );
  assert(
    money(materialPopAfter - materialPopBefore) === transferQtyMaterial,
    "material transfer_in delta mismatch",
  );
  assert(money(addonBefore - addonAfter) === transferQtyAddon, "add-on transfer_out delta mismatch");
  assert(money(addonPopAfter - addonPopBefore) === transferQtyAddon, "add-on transfer_in delta mismatch");
  assert(unitPopAfter === unitPopBefore + 2, "serialized unit transfer delta mismatch");
  assert(unitMainBefore >= 0, "unit main sanity");

  return {
    transferId,
    transferNo: transfer.transfer_no,
    assertions: {
      materialDelta: transferQtyMaterial,
      countedDelta: transferQtyAddon,
      unitDelta: 2,
    },
  };
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------
let exitCode = 0;
try {
  await suite();
  if (ROLLBACK) {
    await q("rollback");
    inTransaction = false;
    console.log("==> --rollback set: rehearsal changes were rolled back.");
  } else {
    await q("commit");
    inTransaction = false;
    console.log("==> Rehearsal data committed (scratch database only).");
  }
} catch (error) {
  if (inTransaction) {
    try {
      await q("rollback");
    } catch {
      // ignore rollback failure
    }
  }
  console.error(error instanceof Error ? error.stack || error.message : error);
  exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
process.exit(exitCode);
