import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle } from "lucide-react";

import { PaymentStatusBadge } from "@/components/order/order-status-badge";
import { PageNotice, firstParam } from "@/components/page-notice";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { canViewAudit, hasAdminAccess } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
import { formatManilaDateTime } from "@/lib/domain/format";
import { remittanceStatusLabel } from "@/lib/domain/rider";
import { rejectPaymentAction, verifyPaymentAction } from "@/lib/orders/actions";
import {
  rejectRiderRemittanceAction,
  verifyRiderRemittanceAction,
} from "@/lib/payments/remittance-actions";

export const instant = false;

interface PaymentRow {
  id: string;
  payment_no: string;
  order_id: string;
  order_no: string;
  buyer_name: string | null;
  buyer_mobile: string | null;
  buyer_email: string | null;
  recipient_name: string | null;
  fulfillment_type: string;
  order_status: string;
  source: string;
  kind: string;
  amount: string;
  status: string;
  reference_no: string | null;
  rejection_reason: string | null;
  paid_at: Date | string;
  method_name: string;
  verified_by_email: string | null;
  total: string;
  balance: string;
  proof_path: string | null;
  duplicate_ref_count: number;
}

interface RemittanceItemRow {
  delivery_id: string;
  control_no: string | null;
  order_id: string;
  order_no: string;
  amount: string;
  order_balance: string;
  recipient_name: string | null;
  buyer_name: string | null;
  buyer_mobile: string | null;
}

interface RiderRemittanceRow {
  id: string;
  remittance_no: string;
  rider_name: string;
  rider_mobile: string | null;
  rider_plate: string | null;
  branch_code: string;
  method_code: string;
  method_name: string;
  recipient_staff_id: string | null;
  recipient_name: string | null;
  amount: string;
  reference_no: string | null;
  notes: string | null;
  status: string;
  submitted_at: Date | string;
  verified_at: Date | string | null;
  rejection_reason: string | null;
  proof_path: string | null;
  items: RemittanceItemRow[] | null;
}

const PAYMENT_SELECT = `
  p.id, p.payment_no, p.order_id, o.order_no, p.kind, p.amount, p.status,
  p.reference_no, p.rejection_reason, p.paid_at, o.total, o.balance,
  c.full_name as buyer_name, c.mobile as buyer_mobile, c.email as buyer_email,
  o.recipient_name, o.fulfillment_type, o.status as order_status, o.source,
  pm.name as method_name, sp.email as verified_by_email,
  (select a.path from attachments a
   where a.owner_type = 'payment' and a.owner_id = p.id and a.kind = 'payment_proof'
   order by a.created_at desc limit 1) as proof_path,
  (select count(*)::int from payments p2
   where p2.reference_no is not null and p2.reference_no = p.reference_no and p2.id <> p.id)
   as duplicate_ref_count
`;

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff } = await requireWorkingBranch();
  if (!hasAdminAccess(staff.roles)) redirect("/staff");
  const params = await searchParams;
  const isOwner = canViewAudit(staff.roles);
  const branchIds = staff.branches.filter((branch) => branch.isActive).map((branch) => branch.id);

  const [submittedResult, recentResult, remittancesResult] = await Promise.all([
    query<PaymentRow>(
      `select ${PAYMENT_SELECT}
       from payments p
       join orders o on o.id = p.order_id
       left join customers c on c.id = o.customer_id
       join payment_methods pm on pm.id = p.method_id
       left join staff_profiles sp on sp.user_id = p.verified_by
       where p.status = 'submitted'
        and o.branch_id = any($1::uuid[])
       order by p.created_at`,
      [branchIds],
    ),
    query<PaymentRow>(
      `select ${PAYMENT_SELECT}
       from payments p
       join orders o on o.id = p.order_id
       left join customers c on c.id = o.customer_id
       join payment_methods pm on pm.id = p.method_id
       left join staff_profiles sp on sp.user_id = p.verified_by
       where p.status <> 'submitted'
         and o.branch_id = any($1::uuid[])
       order by p.created_at desc
       limit 50`,
      [branchIds],
    ),
    query<RiderRemittanceRow>(
      `select r.id, r.remittance_no, rd.full_name as rider_name,
              rd.mobile as rider_mobile, rd.plate_no as rider_plate,
              b.code as branch_code, pm.code as method_code, pm.name as method_name,
              r.recipient_staff_id, sp.full_name as recipient_name,
              r.amount, r.reference_no, r.notes, r.status, r.submitted_at,
              r.verified_at, r.rejection_reason,
              (select a.path from attachments a
                where a.owner_type = 'rider_remittance' and a.owner_id = r.id
                  and a.kind = 'rider_remittance_proof'
                order by a.created_at desc limit 1) as proof_path,
              coalesce(
                json_agg(json_build_object(
                  'delivery_id', d.id,
                  'control_no', d.control_no,
                  'order_id', o.id,
                  'order_no', o.order_no,
                  'amount', ri.amount,
                  'order_balance', (o.balance + o.rider_collect_due),
                  'recipient_name', o.recipient_name,
                  'buyer_name', c.full_name,
                  'buyer_mobile', c.mobile
                ) order by o.order_no) filter (where ri.id is not null),
                '[]'
              ) as items
         from rider_remittances r
         join riders rd on rd.id = r.rider_id
         join branches b on b.id = r.branch_id
         join payment_methods pm on pm.id = r.method_id
         left join staff_profiles sp on sp.user_id = r.recipient_staff_id
         left join rider_remittance_items ri on ri.remittance_id = r.id
         left join deliveries d on d.id = ri.delivery_id
         left join orders o on o.id = d.order_id
         left join customers c on c.id = o.customer_id
        where r.branch_id = any($1::uuid[])
        group by r.id, rd.full_name, rd.mobile, rd.plate_no, b.code, pm.code, pm.name, sp.full_name,
                 c.full_name, c.mobile
        order by r.submitted_at desc
        limit 100`,
      [branchIds],
    ),
  ]);
  const waitingRemittances = remittancesResult.rows
    .filter((row) => row.status === "submitted")
    .sort((a, b) => new Date(a.submitted_at).getTime() - new Date(b.submitted_at).getTime());
  const recentRemittances = remittancesResult.rows
    .filter((row) => row.status !== "submitted")
    .slice(0, 20);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
          Payments
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Rider remittances and customer-submitted payments wait here for verification.
          Staff-recorded payments are auto-verified.
        </p>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <Card id="rider-remittances" className="scroll-mt-24">
        <CardHeader>
          <CardTitle className="text-base">
            Rider remittances waiting for verification ({waitingRemittances.length})
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            Cash remittances need an open cash drawer in that branch.{" "}
            <Link
              href="/staff/cash/drawer"
              className="font-semibold text-brand-plum underline-offset-4 hover:underline"
            >
              Open cash drawer
            </Link>
          </p>
        </CardHeader>
        <CardContent>
          {waitingRemittances.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No rider remittances waiting for verification.
            </p>
          ) : (
            <ul className="flex flex-col gap-4">
              {waitingRemittances.map((remittance) => {
                const isCash = remittance.method_code === "cash";
                const canVerify =
                  !isCash || isOwner || remittance.recipient_staff_id === staff.userId;
                const items = remittance.items ?? [];
                return (
                  <li
                    key={remittance.id}
                    className="rounded-2xl border border-border p-4 text-sm shadow-sm"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-mono font-semibold text-brand-plum-strong">
                          {remittance.remittance_no}
                        </p>
                        <p className="mt-0.5 font-medium">
                          {remittance.rider_name}
                          {remittance.rider_plate ? ` · ${remittance.rider_plate}` : ""}
                          {remittance.rider_mobile ? ` · ${remittance.rider_mobile}` : ""}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {remittance.branch_code} · {remittance.method_name} · submitted{" "}
                          {formatManilaDateTime(remittance.submitted_at)}
                        </p>
                        {isCash ? (
                          <p className="mt-1 text-xs font-medium">
                            Cash declared received by: {remittance.recipient_name ?? "—"}
                          </p>
                        ) : null}
                        {remittance.reference_no ? (
                          <p className="mt-1 break-all text-xs">
                            Reference:{" "}
                            <span className="font-mono font-semibold">
                              {remittance.reference_no}
                            </span>
                          </p>
                        ) : null}
                        {remittance.notes ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Note: {remittance.notes}
                          </p>
                        ) : null}
                      </div>
                      <p className="text-xl font-semibold">
                        {formatPeso(Number(remittance.amount))}
                      </p>
                    </div>

                    <ul className="mt-3 flex flex-col gap-1 rounded-xl bg-muted/40 p-3 text-xs">
                      {items.map((item) => (
                        <li
                          key={item.delivery_id}
                          className="flex flex-wrap items-center justify-between gap-2"
                        >
                          <span className="min-w-0">
                            <Link
                              href={`/staff/orders/${item.order_id}`}
                              className="font-mono font-semibold text-brand-plum underline-offset-4 hover:underline"
                            >
                              {item.order_no}
                            </Link>
                            {item.control_no ? ` · ${item.control_no}` : ""}
                          </span>
                          <span className="min-w-0 text-muted-foreground">
                            {item.buyer_name ?? "Walk-in / no customer"}
                            {item.buyer_mobile ? ` · ${item.buyer_mobile}` : ""}
                            {item.recipient_name ? ` → ${item.recipient_name}` : ""}
                          </span>
                          <span className="font-semibold">
                            {formatPeso(Number(item.amount))}
                          </span>
                          <Link
                            href={`/staff/orders/${item.order_id}`}
                            className="inline-flex min-h-9 items-center rounded-lg border border-border bg-background px-3 text-xs font-semibold hover:bg-secondary"
                          >
                            View order
                          </Link>
                        </li>
                      ))}
                    </ul>
                    {items.some(
                      (item) => Number(item.order_balance) < Number(item.amount),
                    ) ? (
                      <p className="mt-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                        One or more orders now have a lower balance than this remittance amount —
                        verifying may mark the order overpaid/refund due.
                      </p>
                    ) : null}

                    <div className="mt-4 grid gap-4 sm:grid-cols-[180px_1fr]">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Proof screenshot
                        </p>
                        {remittance.proof_path ? (
                          <a
                            href={`/api/files/${remittance.proof_path}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-2 block overflow-hidden rounded-xl border border-border bg-muted"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={`/api/files/${remittance.proof_path}`}
                              alt={`Proof for ${remittance.remittance_no}`}
                              className="max-h-52 w-full object-contain"
                            />
                          </a>
                        ) : (
                          <p className="mt-2 rounded-xl bg-muted px-3 py-4 text-center text-xs text-muted-foreground">
                            No screenshot attached
                          </p>
                        )}
                      </div>
                      <div className="flex flex-col gap-3">
                        {canVerify ? (
                          <form action={verifyRiderRemittanceAction}>
                            <input type="hidden" name="remittance_id" value={remittance.id} />
                            <button
                              type="submit"
                              className="min-h-12 w-full rounded-xl bg-primary px-4 text-base font-semibold text-primary-foreground hover:bg-primary-hover"
                            >
                              Verify remittance
                            </button>
                          </form>
                        ) : (
                          <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs font-medium text-warning">
                            Cash was declared to {remittance.recipient_name ?? "another staff member"}.
                            Only that staff member or an owner can verify it.
                          </p>
                        )}
                        <form action={rejectRiderRemittanceAction} className="flex flex-col gap-2">
                          <input type="hidden" name="remittance_id" value={remittance.id} />
                          <input
                            name="reason"
                            required
                            placeholder="Rejection reason (required)"
                            className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm"
                          />
                          <button
                            type="submit"
                            className="min-h-11 rounded-xl border border-destructive/40 bg-destructive/5 px-4 text-sm font-semibold text-destructive hover:bg-destructive/10"
                          >
                            Reject remittance
                          </button>
                        </form>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Waiting for verification ({submittedResult.rows.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {submittedResult.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing waiting for verification.</p>
          ) : (
            <ul className="flex flex-col gap-4">
              {submittedResult.rows.map((payment) => (
                <li
                  key={payment.id}
                  className="rounded-2xl border border-border p-4 text-sm shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link
                        href={`/staff/orders/${payment.order_id}`}
                        className="font-mono font-semibold text-brand-plum-strong underline-offset-4 hover:underline"
                      >
                        {payment.order_no}
                      </Link>
                      <p className="mt-1 text-sm font-semibold">
                        {payment.buyer_name ?? "Walk-in / no customer"}
                      </p>
                      {payment.buyer_mobile || payment.buyer_email ? (
                        <p className="break-all text-xs text-muted-foreground">
                          {[payment.buyer_mobile, payment.buyer_email].filter(Boolean).join(" · ")}
                        </p>
                      ) : null}
                      <p className="mt-0.5 text-xs capitalize text-muted-foreground">
                        {payment.fulfillment_type} · {payment.source.replaceAll("_", " ")} · order{" "}
                        {payment.order_status.replaceAll("_", " ")}
                        {payment.recipient_name ? ` · recipient ${payment.recipient_name}` : ""}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                        {payment.payment_no} · {payment.method_name} ·{" "}
                        {payment.kind === "refund" ? "Refund" : "Payment"} ·{" "}
                        {formatManilaDateTime(payment.paid_at)}
                      </p>
                      <p className="mt-1 break-all text-xs">
                        Reference:{" "}
                        <span className="font-mono font-semibold">
                          {payment.reference_no ?? "—"}
                        </span>
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Order total {formatPeso(Number(payment.total))} · remaining balance{" "}
                        {formatPeso(Number(payment.balance))}
                      </p>
                      {Number(payment.duplicate_ref_count) > 0 ? (
                        <p className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-warning/40 bg-warning/10 px-2.5 py-1 text-xs font-semibold text-warning">
                          <AlertTriangle className="size-3.5" aria-hidden="true" />
                          Duplicate reference used in {payment.duplicate_ref_count} other payment(s)
                        </p>
                      ) : null}
                    </div>
                    <p className="text-xl font-semibold">{formatPeso(Number(payment.amount))}</p>
                  </div>

                  <div className="mt-4 grid gap-4 sm:grid-cols-[180px_1fr]">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Reference screenshot
                      </p>
                      {payment.proof_path ? (
                        <a
                          href={`/api/files/${payment.proof_path}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-2 block overflow-hidden rounded-xl border border-border bg-muted"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={`/api/files/${payment.proof_path}`}
                            alt={`Payment proof for ${payment.payment_no}`}
                            className="max-h-52 w-full object-contain"
                          />
                        </a>
                      ) : (
                        <p className="mt-2 rounded-xl bg-muted px-3 py-4 text-center text-xs text-muted-foreground">
                          No screenshot attached
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col gap-3">
                      <Link
                        href={`/staff/orders/${payment.order_id}`}
                        className="inline-flex min-h-12 w-full items-center justify-center rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-secondary"
                      >
                        View order
                      </Link>
                      <form action={verifyPaymentAction}>
                        <input type="hidden" name="payment_id" value={payment.id} />
                        <button
                          type="submit"
                          className="min-h-12 w-full rounded-xl bg-primary px-4 text-base font-semibold text-primary-foreground hover:bg-primary-hover"
                        >
                          Verify payment
                        </button>
                      </form>
                      <form action={rejectPaymentAction} className="flex flex-col gap-2">
                        <input type="hidden" name="payment_id" value={payment.id} />
                        <input
                          name="reason"
                          required
                          placeholder="Rejection reason (required)"
                          className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm"
                        />
                        <button
                          type="submit"
                          className="min-h-11 rounded-xl border border-destructive/40 bg-destructive/5 px-4 text-sm font-semibold text-destructive hover:bg-destructive/10"
                        >
                          Reject payment
                        </button>
                      </form>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent payments</CardTitle>
        </CardHeader>
        <CardContent>
          {recentResult.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No payments recorded yet.</p>
          ) : (
            <>
              <ul className="flex flex-col gap-2 lg:hidden">
                {recentResult.rows.map((payment) => (
                  <li
                    key={payment.id}
                    className="rounded-xl border border-border/70 p-3 text-sm"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link
                          href={`/staff/orders/${payment.order_id}`}
                          className="font-mono text-xs font-semibold text-brand-plum underline-offset-4 hover:underline"
                        >
                          {payment.order_no}
                        </Link>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          {payment.payment_no}
                          {payment.reference_no ? ` · ${payment.reference_no}` : ""}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {payment.buyer_name ?? "Walk-in / no customer"}
                          {payment.buyer_mobile ? ` · ${payment.buyer_mobile}` : ""}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {payment.method_name} · {formatManilaDateTime(payment.paid_at)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold">
                          {payment.kind === "refund" ? "−" : ""}
                          {formatPeso(Number(payment.amount))}
                        </p>
                        <PaymentStatusBadge status={payment.status} className="mt-1" />
                      </div>
                    </div>
                    <Link
                      href={`/staff/orders/${payment.order_id}`}
                      className="mt-2 inline-flex min-h-10 w-full items-center justify-center rounded-xl border border-border bg-background px-3 text-xs font-semibold hover:bg-secondary"
                    >
                      View order
                    </Link>
                  </li>
                ))}
              </ul>
              <div className="hidden overflow-x-auto lg:block">
                <table className="w-full min-w-[860px] text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-2 py-2 font-medium">Payment</th>
                      <th className="px-2 py-2 font-medium">Order / customer</th>
                      <th className="px-2 py-2 font-medium">Method</th>
                      <th className="px-2 py-2 font-medium">Amount</th>
                      <th className="px-2 py-2 font-medium">Status</th>
                      <th className="px-2 py-2 font-medium">Verified by</th>
                      <th className="px-2 py-2 font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentResult.rows.map((payment) => (
                      <tr key={payment.id} className="border-b border-border/70 last:border-0">
                        <td className="px-2 py-2.5 font-mono text-xs">
                          {payment.payment_no}
                          {payment.reference_no ? (
                            <p className="text-muted-foreground">{payment.reference_no}</p>
                          ) : null}
                        </td>
                        <td className="px-2 py-2.5">
                          <Link
                            href={`/staff/orders/${payment.order_id}`}
                            className="font-mono text-xs text-brand-plum underline-offset-4 hover:underline"
                          >
                            {payment.order_no}
                          </Link>
                          <p className="text-xs font-medium">
                            {payment.buyer_name ?? "Walk-in / no customer"}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {payment.buyer_mobile ?? payment.buyer_email ?? ""}
                          </p>
                        </td>
                        <td className="px-2 py-2.5 text-xs">{payment.method_name}</td>
                        <td className="px-2 py-2.5 font-medium">
                          {payment.kind === "refund" ? "−" : ""}
                          {formatPeso(Number(payment.amount))}
                        </td>
                        <td className="px-2 py-2.5">
                          <PaymentStatusBadge status={payment.status} />
                        </td>
                        <td className="px-2 py-2.5 text-xs text-muted-foreground">
                          {payment.verified_by_email ?? "—"}
                        </td>
                        <td className="px-2 py-2.5">
                          <Link
                            href={`/staff/orders/${payment.order_id}`}
                            className="inline-flex min-h-9 items-center rounded-lg border border-border bg-background px-3 text-xs font-semibold hover:bg-secondary"
                          >
                            View order
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent rider remittances</CardTitle>
        </CardHeader>
        <CardContent>
          {recentRemittances.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No verified or rejected rider remittances yet.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {recentRemittances.map((remittance) => (
                <li
                  key={remittance.id}
                  className="rounded-xl border border-border/70 p-3 text-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-semibold text-brand-plum-strong">
                        {remittance.remittance_no} · {remittance.rider_name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {remittance.branch_code} · {remittance.method_name}
                        {remittance.recipient_name
                          ? ` · to ${remittance.recipient_name}`
                          : ""}{" "}
                        · {formatManilaDateTime(remittance.submitted_at)}
                      </p>
                      {remittance.rejection_reason ? (
                        <p className="text-xs text-destructive">
                          Rejected: {remittance.rejection_reason}
                        </p>
                      ) : null}
                    </div>
                    <div className="text-right">
                      <p className="font-semibold">{formatPeso(Number(remittance.amount))}</p>
                      <p
                        className={
                          remittance.status === "verified"
                            ? "text-xs font-semibold text-success"
                            : "text-xs font-semibold text-destructive"
                        }
                      >
                        {remittanceStatusLabel(remittance.status)}
                      </p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
