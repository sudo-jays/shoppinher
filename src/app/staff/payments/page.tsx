import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle } from "lucide-react";

import { PaymentStatusBadge } from "@/components/order/order-status-badge";
import { PageNotice, firstParam } from "@/components/page-notice";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { hasAdminAccess } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
import { formatManilaDateTime } from "@/lib/domain/format";
import { rejectPaymentAction, verifyPaymentAction } from "@/lib/orders/actions";

export const instant = false;

interface PaymentRow {
  id: string;
  payment_no: string;
  order_id: string;
  order_no: string;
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

const PAYMENT_SELECT = `
  p.id, p.payment_no, p.order_id, o.order_no, p.kind, p.amount, p.status,
  p.reference_no, p.rejection_reason, p.paid_at, o.total, o.balance,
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

  const [submittedResult, recentResult] = await Promise.all([
    query<PaymentRow>(
      `select ${PAYMENT_SELECT}
       from payments p
       join orders o on o.id = p.order_id
       join payment_methods pm on pm.id = p.method_id
       left join staff_profiles sp on sp.user_id = p.verified_by
       where p.status = 'submitted'
       order by p.created_at`,
    ),
    query<PaymentRow>(
      `select ${PAYMENT_SELECT}
       from payments p
       join orders o on o.id = p.order_id
       join payment_methods pm on pm.id = p.method_id
       left join staff_profiles sp on sp.user_id = p.verified_by
       where p.status <> 'submitted'
       order by p.created_at desc
       limit 50`,
    ),
  ]);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
          Payments
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Customer-submitted payments wait here for verification. Staff-recorded payments are
          auto-verified.
        </p>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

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
                  </li>
                ))}
              </ul>
              <div className="hidden overflow-x-auto lg:block">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-2 py-2 font-medium">Payment</th>
                      <th className="px-2 py-2 font-medium">Order</th>
                      <th className="px-2 py-2 font-medium">Method</th>
                      <th className="px-2 py-2 font-medium">Amount</th>
                      <th className="px-2 py-2 font-medium">Status</th>
                      <th className="px-2 py-2 font-medium">Verified by</th>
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
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
