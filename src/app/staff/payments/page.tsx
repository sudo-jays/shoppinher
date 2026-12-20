import Link from "next/link";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageNotice, firstParam } from "@/components/page-notice";
import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { hasAdminAccess } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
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
}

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
      `select p.id, p.payment_no, p.order_id, o.order_no, p.kind, p.amount, p.status,
              p.reference_no, p.rejection_reason, p.paid_at,
              pm.name as method_name, sp.email as verified_by_email
       from payments p
       join orders o on o.id = p.order_id
       join payment_methods pm on pm.id = p.method_id
       left join staff_profiles sp on sp.user_id = p.verified_by
       where p.status = 'submitted'
       order by p.created_at`,
    ),
    query<PaymentRow>(
      `select p.id, p.payment_no, p.order_id, o.order_no, p.kind, p.amount, p.status,
              p.reference_no, p.rejection_reason, p.paid_at,
              pm.name as method_name, sp.email as verified_by_email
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
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Payments</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Verification queue and recent payments. Staff-recorded payments are auto-verified.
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
            <ul className="flex flex-col gap-3">
              {submittedResult.rows.map((payment) => (
                <li key={payment.id} className="rounded-xl border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <Link
                        href={`/staff/orders/${payment.order_id}`}
                        className="font-mono font-semibold text-brand-plum-strong underline-offset-4 hover:underline"
                      >
                        {payment.order_no}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {payment.payment_no} · {payment.method_name} ·{" "}
                        {payment.kind === "refund" ? "Refund" : "Payment"}
                        {payment.reference_no ? ` · ref ${payment.reference_no}` : ""}
                      </p>
                    </div>
                    <p className="font-semibold">{formatPeso(Number(payment.amount))}</p>
                  </div>
                  <div className="mt-3 flex flex-wrap items-end gap-2">
                    <form action={verifyPaymentAction}>
                      <input type="hidden" name="payment_id" value={payment.id} />
                      <button
                        type="submit"
                        className="h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
                      >
                        Verify
                      </button>
                    </form>
                    <form action={rejectPaymentAction} className="flex items-end gap-2">
                      <input type="hidden" name="payment_id" value={payment.id} />
                      <input
                        name="reason"
                        required
                        placeholder="Rejection reason"
                        className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                      />
                      <button
                        type="submit"
                        className="h-9 rounded-lg border border-destructive/40 px-4 text-sm font-medium text-destructive hover:bg-destructive/10"
                      >
                        Reject
                      </button>
                    </form>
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
            <div className="overflow-x-auto">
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
                        <Badge variant={payment.status === "rejected" ? "destructive" : "secondary"}>
                          {payment.status}
                        </Badge>
                      </td>
                      <td className="px-2 py-2.5 text-xs text-muted-foreground">
                        {payment.verified_by_email ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
