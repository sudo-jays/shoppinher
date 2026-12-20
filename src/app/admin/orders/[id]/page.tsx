import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageNotice, firstParam } from "@/components/page-notice";
import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { hasAdminAccess } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
import { recordPaymentAction } from "@/lib/orders/actions";

export const instant = false;

interface OrderDetail {
  id: string;
  order_no: string;
  source: string;
  status: string;
  payment_status: string;
  fulfillment_type: string;
  fulfillment_date: string;
  shelf_no: string | null;
  recipient_name: string | null;
  recipient_mobile: string | null;
  card_message: string | null;
  special_instructions: string | null;
  internal_notes: string | null;
  subtotal: string;
  discount_total: string;
  delivery_fee: string;
  delivery_fee_status: string;
  other_charges: string;
  total: string;
  amount_paid: string;
  balance: string;
  branch_code: string | null;
  branch_name: string | null;
  slot_letter: string | null;
  slot_label: string | null;
  buyer_name: string | null;
  buyer_mobile: string | null;
  buyer_email: string | null;
  created_at: Date | string;
}

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff } = await requireWorkingBranch();
  if (!hasAdminAccess(staff.roles)) redirect("/staff");
  const { id } = await params;
  const queryParams = await searchParams;

  const orderResult = await query<OrderDetail>(
    `select o.id, o.order_no, o.source, o.status, o.payment_status, o.fulfillment_type,
            to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date, o.shelf_no,
            o.recipient_name, o.recipient_mobile, o.card_message, o.special_instructions,
            o.internal_notes, o.subtotal, o.discount_total, o.delivery_fee,
            o.delivery_fee_status, o.other_charges, o.total, o.amount_paid, o.balance,
            o.created_at, b.code as branch_code, b.name as branch_name,
            ts.letter as slot_letter, ts.label as slot_label,
            c.full_name as buyer_name, c.mobile as buyer_mobile, c.email as buyer_email
     from orders o
     join branches b on b.id = o.branch_id
     left join time_slots ts on ts.id = o.slot_id
     left join customers c on c.id = o.customer_id
     where o.id = $1`,
    [id],
  );
  const order = orderResult.rows[0];
  if (!order) notFound();

  const [itemsResult, paymentsResult, methodsResult, eventsResult] = await Promise.all([
    query<{
      id: string;
      product_name_snap: string;
      variant_name_snap: string;
      sku_snap: string;
      qty: string;
      catalog_price: string;
      unit_price: string;
      override_reason: string | null;
      override_note: string | null;
      line_total: string;
      unit_cost_snap: string;
    }>(
      `select id, product_name_snap, variant_name_snap, sku_snap, qty, catalog_price,
              unit_price, override_reason, override_note, line_total, unit_cost_snap
       from order_items where order_id = $1 order by created_at, id`,
      [id],
    ),
    query<{
      id: string;
      payment_no: string;
      kind: string;
      amount: string;
      status: string;
      reference_no: string | null;
      paid_at: Date | string;
      method_name: string;
    }>(
      `select p.id, p.payment_no, p.kind, p.amount, p.status, p.reference_no, p.paid_at,
              pm.name as method_name
       from payments p join payment_methods pm on pm.id = p.method_id
       where p.order_id = $1 order by p.created_at desc`,
      [id],
    ),
    query<{ id: string; name: string }>(
      `select id, name from payment_methods where is_active and available_in_store order by sort_order`,
    ),
    query<{
      id: string;
      type: string;
      to_value: string | null;
      note: string | null;
      at: Date | string;
      actor_email: string | null;
    }>(
      `select oe.id, oe.type, oe.to_value, oe.note, oe.at, sp.email as actor_email
       from order_events oe left join staff_profiles sp on sp.user_id = oe.actor_user_id
       where oe.order_id = $1 order by oe.at desc`,
      [id],
    ),
  ]);

  const items = itemsResult.rows;
  const payments = paymentsResult.rows;
  const methods = methodsResult.rows;
  const balance = Number(order.balance);

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link
            href="/admin/orders"
            className="text-sm text-brand-plum underline-offset-4 hover:underline"
          >
            ← Orders
          </Link>
          <h1 className="mt-2 font-mono text-2xl font-semibold tracking-tight">
            {order.order_no}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
            <Badge variant={order.status === "cancelled" ? "destructive" : "secondary"}>
              {order.status}
            </Badge>
            <Badge variant="outline">{order.payment_status}</Badge>
            <span className="capitalize text-muted-foreground">
              {order.source} · {order.fulfillment_type}
            </span>
          </div>
        </div>
        <div className="text-right text-sm">
          <p className="font-medium">{order.branch_code}</p>
          <p className="text-xs text-muted-foreground">{order.branch_name}</p>
        </div>
      </div>

      <PageNotice notice={firstParam(queryParams.notice)} error={firstParam(queryParams.error)} />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Customer</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <p className="font-medium">{order.buyer_name ?? "—"}</p>
            {order.buyer_mobile ? <p className="text-muted-foreground">{order.buyer_mobile}</p> : null}
            {order.buyer_email ? <p className="text-muted-foreground">{order.buyer_email}</p> : null}
            {order.recipient_name ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Recipient: {order.recipient_name}
                {order.recipient_mobile ? ` · ${order.recipient_mobile}` : ""}
              </p>
            ) : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Fulfillment</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <p className="font-medium">{order.fulfillment_date}</p>
            <p className="text-muted-foreground">
              {order.slot_letter ? `Slot ${order.slot_letter} · ` : ""}
              {order.slot_label ?? "No slot"}
            </p>
            {order.shelf_no ? (
              <p className="mt-2 font-mono text-lg font-semibold">{order.shelf_no}</p>
            ) : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Notes</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {order.card_message ? <p>Card: {order.card_message}</p> : null}
            {order.special_instructions ? <p>Instructions: {order.special_instructions}</p> : null}
            {order.internal_notes ? <p>Internal: {order.internal_notes}</p> : null}
            {!order.card_message && !order.special_instructions && !order.internal_notes ? (
              <p>No notes.</p>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Items</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-2 py-2 font-medium">Item</th>
                  <th className="px-2 py-2 font-medium">Qty</th>
                  <th className="px-2 py-2 font-medium">Unit price</th>
                  <th className="px-2 py-2 font-medium">Line total</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id} className="border-b border-border/70 last:border-0">
                    <td className="px-2 py-2.5">
                      <p className="font-medium">
                        {item.product_name_snap} — {item.variant_name_snap}
                      </p>
                      <p className="font-mono text-xs text-muted-foreground">{item.sku_snap}</p>
                      {item.override_reason ? (
                        <p className="text-xs text-warning">
                          Override: {item.override_reason}
                          {item.override_note ? ` — ${item.override_note}` : ""} (catalog{" "}
                          {formatPeso(Number(item.catalog_price))})
                        </p>
                      ) : null}
                    </td>
                    <td className="px-2 py-2.5">{Number(item.qty)}</td>
                    <td className="px-2 py-2.5">{formatPeso(Number(item.unit_price))}</td>
                    <td className="px-2 py-2.5 font-medium">
                      {formatPeso(Number(item.line_total))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="mt-4 ml-auto grid max-w-xs grid-cols-2 gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Subtotal</dt>
            <dd className="text-right">{formatPeso(Number(order.subtotal))}</dd>
            <dt className="text-muted-foreground">Discount</dt>
            <dd className="text-right">−{formatPeso(Number(order.discount_total))}</dd>
            <dt className="text-muted-foreground">
              Delivery fee ({order.delivery_fee_status})
            </dt>
            <dd className="text-right">
              {order.delivery_fee_status === "set"
                ? formatPeso(Number(order.delivery_fee))
                : "—"}
            </dd>
            <dt className="text-muted-foreground">Other charges</dt>
            <dd className="text-right">{formatPeso(Number(order.other_charges))}</dd>
            <dt className="border-t border-border pt-1 font-medium">Total</dt>
            <dd className="border-t border-border pt-1 text-right font-semibold">
              {formatPeso(Number(order.total))}
            </dd>
            <dt className="text-muted-foreground">Paid</dt>
            <dd className="text-right">{formatPeso(Number(order.amount_paid))}</dd>
            <dt className="font-medium">Balance</dt>
            <dd className="text-right font-semibold">{formatPeso(balance)}</dd>
          </dl>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Record payment</CardTitle>
          </CardHeader>
          <CardContent>
            {methods.length === 0 ? (
              <p className="text-sm text-muted-foreground">No payment methods configured.</p>
            ) : (
              <form action={recordPaymentAction} className="grid gap-3 sm:grid-cols-2">
                <input type="hidden" name="order_id" value={order.id} />
                <div className="flex flex-col gap-1">
                  <label htmlFor="pay-kind" className="text-xs font-medium text-muted-foreground">
                    Kind
                  </label>
                  <select
                    id="pay-kind"
                    name="kind"
                    defaultValue="payment"
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                  >
                    <option value="payment">Payment</option>
                    <option value="refund">Refund</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="pay-method" className="text-xs font-medium text-muted-foreground">
                    Method
                  </label>
                  <select
                    id="pay-method"
                    name="method_id"
                    required
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                  >
                    {methods.map((method) => (
                      <option key={method.id} value={method.id}>
                        {method.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="pay-amount" className="text-xs font-medium text-muted-foreground">
                    Amount (₱)
                  </label>
                  <input
                    id="pay-amount"
                    name="amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    defaultValue={balance > 0 ? balance : ""}
                    required
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="pay-ref" className="text-xs font-medium text-muted-foreground">
                    Reference no. (optional)
                  </label>
                  <input
                    id="pay-ref"
                    name="reference_no"
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    className="h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
                  >
                    Record &amp; verify payment
                  </button>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Staff-recorded payments are saved as verified (FR-PAY-06).
                  </p>
                </div>
              </form>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Payments ({payments.length})</CardTitle>
          </CardHeader>
          <CardContent>
            {payments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No payments recorded yet.</p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {payments.map((payment) => (
                  <li
                    key={payment.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border/70 px-3 py-2"
                  >
                    <div>
                      <p className="font-medium">
                        {payment.kind === "refund" ? "−" : ""}
                        {formatPeso(Number(payment.amount))}{" "}
                        <span className="text-xs font-normal text-muted-foreground">
                          {payment.method_name}
                        </span>
                      </p>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {payment.payment_no}
                        {payment.reference_no ? ` · ${payment.reference_no}` : ""}
                      </p>
                    </div>
                    <Badge variant={payment.status === "verified" ? "secondary" : "outline"}>
                      {payment.status}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Timeline</CardTitle>
        </CardHeader>
        <CardContent>
          {eventsResult.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No events recorded.</p>
          ) : (
            <ul className="flex flex-col gap-1.5 text-xs">
              {eventsResult.rows.map((event) => (
                <li key={event.id} className="flex flex-wrap gap-2">
                  <span className="font-mono text-muted-foreground">
                    {new Date(event.at).toLocaleString("en-PH", {
                      timeZone: "Asia/Manila",
                    })}
                  </span>
                  <span className="font-medium">{event.type}</span>
                  {event.note ? <span className="text-muted-foreground">{event.note}</span> : null}
                  {event.actor_email ? (
                    <span className="text-muted-foreground">by {event.actor_email}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
