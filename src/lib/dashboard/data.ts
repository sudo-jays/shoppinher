import "server-only";

import { query } from "@/lib/db/server";
import { checklistCompletionPct } from "@/lib/domain/checklists";
import { loadReportSummary, type ReportSummary } from "@/lib/reports/data";
import {
  ACTIVE_ORDER_STATUSES,
  DASHBOARD_ORDER_STATUSES,
  type OrderStatus,
} from "@/lib/domain/statusGates";

export interface DashboardOrderStatusCount {
  status: OrderStatus;
  count: number;
}

export interface DashboardBatchRow {
  slotId: string | null;
  letter: string | null;
  label: string;
  colorHex: string;
  pickups: number;
  deliveries: number;
  total: number;
}

export interface DashboardData {
  today: string;
  orderStatusCounts: DashboardOrderStatusCount[];
  activeOrderCount: number;
  todayBatches: DashboardBatchRow[];
  todayPickupCount: number;
  todayDeliveryCount: number;
  awaitingPayments: number;
  awaitingRemittances: number;
  deliveryFeesPending: number;
  balanceDue: { count: number; amount: number };
  lowStockCount: number;
  unpaidRiders: { riderCount: number; deliveryCount: number; amount: number };
  advances: { pendingCount: number; overdueCount: number; ownerOverdueCount: number };
  gateOverridesToday: number;
  checklists: {
    staffTotal: number;
    staffWithRuns: number;
    runCount: number;
    totalItems: number;
    checkedItems: number;
    completedPct: number;
  };
  todaySales: ReportSummary | null;
}

const DELIVERY_FEE_PENDING_SCOPE = `branch_id = $1
  and delivery_fee_status = 'pending'
  and status not in ('cancelled', 'expired', 'quote_pending', 'quoted')`;

/** FR-RPT-01: operational dashboard data for one working branch and today. */
export async function loadDashboardData(input: {
  branchId: string;
  today: string;
  isOwner: boolean;
  ownerBranchIds: string[];
}): Promise<DashboardData> {
  const { branchId, today, isOwner, ownerBranchIds } = input;

  const [
    statusResult,
    batchResult,
    verificationResult,
    feePendingResult,
    balanceResult,
    lowStockResult,
    riderResult,
    advanceResult,
    ownerOverdueResult,
    overrideResult,
    checklistResult,
    todaySales,
  ] = await Promise.all([
    query<{ status: string; count: number }>(
      `select status, count(*)::int as count
       from orders
       where branch_id = $1 and status = any($2::text[])
       group by status`,
      [branchId, ACTIVE_ORDER_STATUSES],
    ),
    query<{
      slot_id: string | null;
      letter: string | null;
      label: string | null;
      color_hex: string | null;
      sort_order: number | null;
      pickups: number;
      deliveries: number;
    }>(
      `select ts.id as slot_id, ts.letter, ts.label, ts.color_hex, ts.sort_order,
              count(*) filter (where o.fulfillment_type = 'pickup')::int as pickups,
              count(*) filter (where o.fulfillment_type = 'delivery')::int as deliveries
       from orders o
       left join time_slots ts on ts.id = o.slot_id
       where o.branch_id = $1
         and o.fulfillment_date = $2::date
         and o.status not in ('cancelled', 'expired')
       group by ts.id, ts.letter, ts.label, ts.color_hex, ts.sort_order
       order by ts.sort_order nulls last, ts.letter nulls last`,
      [branchId, today],
    ),
    query<{ awaiting_payments: number; awaiting_remittances: number }>(
      `select
         (select count(*)::int
            from payments p
            join orders o on o.id = p.order_id
           where p.status = 'submitted' and o.branch_id = $1) as awaiting_payments,
         (select count(*)::int
            from rider_remittances r
           where r.status = 'submitted' and r.branch_id = $1) as awaiting_remittances`,
      [branchId],
    ),
    query<{ count: number }>(
      `select count(*)::int as count from orders where ${DELIVERY_FEE_PENDING_SCOPE}`,
      [branchId],
    ),
    query<{ count: number; amount: string }>(
      `select count(*)::int as count, coalesce(sum(balance), 0)::text as amount
       from orders
       where branch_id = $1
         and status not in ('cancelled', 'expired', 'quote_pending', 'quoted')
         and balance > 0`,
      [branchId],
    ),
    query<{ count: number }>(
      `select count(*)::int as count
       from (
         select m.id, m.reorder_level,
                coalesce((
                  select sum(mm.qty)
                  from material_movements mm
                  where mm.material_id = m.id and mm.branch_id = $1
                ), 0) as on_hand
         from materials m
         where m.is_active
       ) stock
       where stock.reorder_level > 0 and stock.on_hand <= stock.reorder_level`,
      [branchId],
    ),
    query<{ rider_count: number; delivery_count: number; amount: string }>(
      `select count(distinct d.rider_id)::int as rider_count,
              count(*)::int as delivery_count,
              coalesce(sum(d.rider_fee), 0)::text as amount
       from deliveries d
       join orders o on o.id = d.order_id
       where o.branch_id = $1
         and o.status not in ('cancelled', 'expired')
         and d.carrier_type = 'rider'
         and d.rider_pay_status = 'unpaid'
         and d.control_no is not null`,
      [branchId],
    ),
    query<{ pending_count: number; overdue_count: number }>(
      `select count(*)::int as pending_count,
              count(*) filter (where created_at < now() - interval '24 hours')::int as overdue_count
       from cash_advances
       where branch_id = $1
         and status = 'recorded'
         and reverses_id is null`,
      [branchId],
    ),
    isOwner && ownerBranchIds.length > 0
      ? query<{ count: number }>(
          `select count(*)::int as count
           from cash_advances
           where status = 'recorded'
             and reverses_id is null
             and created_at < now() - interval '24 hours'
             and branch_id = any($1::uuid[])`,
          [ownerBranchIds],
        )
      : Promise.resolve({ rows: [{ count: 0 }] }),
    query<{ count: number }>(
      `select count(*)::int as count
       from gate_overrides g
       join orders o on o.id = g.order_id
       where o.branch_id = $1
         and g.at >= ($2::date::timestamp at time zone 'Asia/Manila')
         and g.at < (($2::date + 1)::timestamp at time zone 'Asia/Manila')`,
      [branchId, today],
    ),
    query<{
      staff_total: number;
      staff_with_runs: number;
      run_count: number;
      total_items: number;
      checked_items: number;
    }>(
      `select
         (select count(*)::int
            from staff_profiles sp
            join staff_branches sb on sb.user_id = sp.user_id
           where sb.branch_id = $1 and sp.is_active) as staff_total,
         (select count(distinct r.user_id)::int
            from checklist_runs r
           where r.branch_id = $1 and r.run_date = $2::date) as staff_with_runs,
         (select count(*)::int
            from checklist_runs r
           where r.branch_id = $1 and r.run_date = $2::date) as run_count,
         count(ri.id)::int as total_items,
         count(ri.id) filter (where ri.checked_at is not null)::int as checked_items
       from checklist_runs r
       left join checklist_run_items ri on ri.run_id = r.id
       where r.branch_id = $1 and r.run_date = $2::date`,
      [branchId, today],
    ),
    isOwner
      ? loadReportSummary({ from: today, to: today, branchIds: [branchId] })
      : Promise.resolve(null),
  ]);

  const statusCounts = new Map(
    statusResult.rows.map((row) => [row.status, Number(row.count)]),
  );
  const orderStatusCounts: DashboardOrderStatusCount[] = DASHBOARD_ORDER_STATUSES.map(
    (status) => ({
      status,
      count: statusCounts.get(status) ?? 0,
    }),
  );
  const activeOrderCount = orderStatusCounts.reduce((sum, row) => sum + row.count, 0);

  const todayBatches: DashboardBatchRow[] = batchResult.rows.map((row) => {
    const pickups = Number(row.pickups ?? 0);
    const deliveries = Number(row.deliveries ?? 0);
    return {
      slotId: row.slot_id,
      letter: row.letter,
      label: row.label ?? row.letter ?? "No batch",
      colorHex: row.color_hex ?? "#D81B7F",
      pickups,
      deliveries,
      total: pickups + deliveries,
    };
  });
  const todayPickupCount = todayBatches.reduce((sum, row) => sum + row.pickups, 0);
  const todayDeliveryCount = todayBatches.reduce((sum, row) => sum + row.deliveries, 0);

  const checklistRow = checklistResult.rows[0];
  const totalItems = Number(checklistRow?.total_items ?? 0);
  const checkedItems = Number(checklistRow?.checked_items ?? 0);

  return {
    today,
    orderStatusCounts,
    activeOrderCount,
    todayBatches,
    todayPickupCount,
    todayDeliveryCount,
    awaitingPayments: Number(verificationResult.rows[0]?.awaiting_payments ?? 0),
    awaitingRemittances: Number(verificationResult.rows[0]?.awaiting_remittances ?? 0),
    deliveryFeesPending: Number(feePendingResult.rows[0]?.count ?? 0),
    balanceDue: {
      count: Number(balanceResult.rows[0]?.count ?? 0),
      amount: Number(balanceResult.rows[0]?.amount ?? 0),
    },
    lowStockCount: Number(lowStockResult.rows[0]?.count ?? 0),
    unpaidRiders: {
      riderCount: Number(riderResult.rows[0]?.rider_count ?? 0),
      deliveryCount: Number(riderResult.rows[0]?.delivery_count ?? 0),
      amount: Number(riderResult.rows[0]?.amount ?? 0),
    },
    advances: {
      pendingCount: Number(advanceResult.rows[0]?.pending_count ?? 0),
      overdueCount: Number(advanceResult.rows[0]?.overdue_count ?? 0),
      ownerOverdueCount: Number(ownerOverdueResult.rows[0]?.count ?? 0),
    },
    gateOverridesToday: Number(overrideResult.rows[0]?.count ?? 0),
    checklists: {
      staffTotal: Number(checklistRow?.staff_total ?? 0),
      staffWithRuns: Number(checklistRow?.staff_with_runs ?? 0),
      runCount: Number(checklistRow?.run_count ?? 0),
      totalItems,
      checkedItems,
      completedPct: checklistCompletionPct(totalItems, checkedItems),
    },
    todaySales,
  };
}
