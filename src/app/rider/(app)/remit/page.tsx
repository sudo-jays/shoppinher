import Link from "next/link";
import { Banknote } from "lucide-react";

import { PageNotice, firstParam } from "@/components/page-notice";
import { query } from "@/lib/db/server";
import { formatPeso } from "@/lib/domain/costing";
import { formatManilaDateTime } from "@/lib/domain/format";
import { remittanceStatusLabel } from "@/lib/domain/rider";
import { requireRider } from "@/lib/rider/session";
import { RemitForm, type RemitDeliveryOption, type RemitMethodOption } from "./remit-form";

export const instant = false;

interface UnremittedRow {
  delivery_id: string;
  control_no: string | null;
  collected_amount: string;
  order_no: string;
  recipient_name: string | null;
  branch_id: string;
  branch_code: string;
}

interface MethodRow {
  id: string;
  code: string;
  name: string;
  account_name: string | null;
  account_no_masked: string | null;
  instructions: string | null;
}

interface StaffRow {
  branch_id: string;
  user_id: string;
  full_name: string;
}

interface RemittanceRow {
  id: string;
  remittance_no: string;
  status: string;
  amount: string;
  submitted_at: Date | string;
  verified_at: Date | string | null;
  rejection_reason: string | null;
  reference_no: string | null;
  method_name: string;
  recipient_name: string | null;
  orders: string | null;
}

export default async function RiderRemitPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const rider = await requireRider();
  const params = await searchParams;

  const [unremittedResult, methodsResult, remittancesResult] = await Promise.all([
    query<UnremittedRow>(
      `select d.id as delivery_id, d.control_no, d.collected_amount,
              o.order_no, o.recipient_name, o.branch_id, b.code as branch_code
         from deliveries d
         join orders o on o.id = d.order_id
         join branches b on b.id = o.branch_id
        where d.rider_id = $1 and d.carrier_type = 'rider'
          and d.status = 'delivered' and d.collected_amount > 0
          and not exists (
            select 1 from rider_remittance_items ri
            join rider_remittances r on r.id = ri.remittance_id
            where ri.delivery_id = d.id and r.status in ('submitted','verified')
          )
        order by b.code, o.order_no`,
      [rider.riderId],
    ),
    query<MethodRow>(
      `select id, code, name, account_name, account_no_masked, instructions
         from payment_methods
        where is_active
        order by sort_order, code`,
    ),
    query<RemittanceRow>(
      `select r.id, r.remittance_no, r.status, r.amount, r.submitted_at,
              r.verified_at, r.rejection_reason, r.reference_no,
              pm.name as method_name, sp.full_name as recipient_name,
              (
                select string_agg(o.order_no, ', ' order by o.order_no)
                  from rider_remittance_items ri
                  join deliveries d on d.id = ri.delivery_id
                  join orders o on o.id = d.order_id
                 where ri.remittance_id = r.id
              ) as orders
         from rider_remittances r
         join payment_methods pm on pm.id = r.method_id
         left join staff_profiles sp on sp.user_id = r.recipient_staff_id
        where r.rider_id = $1
        order by r.submitted_at desc
        limit 12`,
      [rider.riderId],
    ),
  ]);

  const groups = new Map<
    string,
    { branchId: string; branchCode: string; deliveries: RemitDeliveryOption[] }
  >();
  for (const row of unremittedResult.rows) {
    const group = groups.get(row.branch_id) ?? {
      branchId: row.branch_id,
      branchCode: row.branch_code,
      deliveries: [],
    };
    group.deliveries.push({
      id: row.delivery_id,
      controlNo: row.control_no,
      orderNo: row.order_no,
      recipientName: row.recipient_name,
      collectedAmount: Number(row.collected_amount),
    });
    groups.set(row.branch_id, group);
  }
  const groupList = [...groups.values()];
  const methods: RemitMethodOption[] = methodsResult.rows.map((method) => ({
    id: method.id,
    code: method.code,
    name: method.name,
    accountName: method.account_name,
    accountNoMasked: method.account_no_masked,
    instructions: method.instructions,
  }));

  const branchIds = groupList.map((group) => group.branchId);
  let staffByBranch = new Map<string, { id: string; fullName: string }[]>();
  if (branchIds.length > 0) {
    const staffResult = await query<StaffRow>(
      `select distinct sb.branch_id, sp.user_id, sp.full_name
         from staff_branches sb
         join staff_profiles sp on sp.user_id = sb.user_id and sp.is_active
         join staff_roles sr on sr.user_id = sp.user_id
        where sb.branch_id = any($1::uuid[])
          and sr.role in ('owner', 'cashier')
        order by sp.full_name`,
      [branchIds],
    );
    staffByBranch = new Map();
    for (const row of staffResult.rows) {
      const list = staffByBranch.get(row.branch_id) ?? [];
      list.push({ id: row.user_id, fullName: row.full_name });
      staffByBranch.set(row.branch_id, list);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Remit cash</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Hand over cash or send a transfer for the orders you delivered. Staff verify it before
          the order is marked paid.
        </p>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      {groupList.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
          Nothing to remit right now. Delivered cash collections will appear here.
        </div>
      ) : (
        groupList.map((group) => (
          <RemitForm
            key={group.branchId}
            branchId={group.branchId}
            branchCode={group.branchCode}
            deliveries={group.deliveries}
            methods={methods}
            staff={staffByBranch.get(group.branchId) ?? []}
          />
        ))
      )}

      <section className="flex flex-col gap-2.5">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Banknote className="size-4 text-brand-plum" aria-hidden="true" />
          My remittances
        </h2>
        {remittancesResult.rows.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card p-5 text-center text-sm text-muted-foreground">
            No remittances submitted yet.
          </div>
        ) : (
          remittancesResult.rows.map((remittance) => (
            <div
              key={remittance.id}
              className="rounded-2xl border border-border bg-card p-3.5 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-mono text-sm font-semibold text-brand-plum-strong">
                    {remittance.remittance_no}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatManilaDateTime(remittance.submitted_at)} · {remittance.method_name}
                    {remittance.recipient_name ? ` · to ${remittance.recipient_name}` : ""}
                    {remittance.reference_no ? ` · ref ${remittance.reference_no}` : ""}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Orders: {remittance.orders ?? "—"}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-semibold">{formatPeso(Number(remittance.amount))}</p>
                  <p
                    className={
                      remittance.status === "verified"
                        ? "text-xs font-semibold text-success"
                        : remittance.status === "rejected"
                          ? "text-xs font-semibold text-destructive"
                          : "text-xs font-semibold text-warning"
                    }
                  >
                    {remittanceStatusLabel(remittance.status)}
                  </p>
                </div>
              </div>
              {remittance.rejection_reason ? (
                <p className="mt-2 rounded-xl bg-destructive/5 px-3 py-2 text-xs text-destructive">
                  Reason: {remittance.rejection_reason} — select the orders above to resubmit.
                </p>
              ) : null}
            </div>
          ))
        )}
      </section>

      <p className="text-center text-xs text-muted-foreground">
        Rider fees are paid separately by staff (on the spot or end of day).{" "}
        <Link href="/rider/history" className="text-brand-plum underline-offset-4 hover:underline">
          See full history
        </Link>
      </p>
    </div>
  );
}
