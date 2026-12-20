import Link from "next/link";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageNotice, firstParam } from "@/components/page-notice";
import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { hasAdminAccess } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";

export const instant = false;

interface OrderListRow {
  id: string;
  order_no: string;
  source: string;
  status: string;
  payment_status: string;
  fulfillment_type: string;
  fulfillment_date: string;
  shelf_no: string | null;
  total: string;
  amount_paid: string;
  balance: string;
  buyer_name: string | null;
  recipient_name: string | null;
  slot_letter: string | null;
}

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  if (!hasAdminAccess(staff.roles)) redirect("/staff");
  const params = await searchParams;
  const q = firstParam(params.q).trim();
  const status = firstParam(params.status).trim();

  const values: unknown[] = [branch.id];
  const conditions = ["o.branch_id = $1"];
  if (q) {
    values.push(`%${q}%`);
    const n = `$${values.length}`;
    conditions.push(
      `(o.order_no ilike ${n} or o.shelf_no ilike ${n} or c.full_name ilike ${n}
        or c.mobile ilike ${n} or o.recipient_name ilike ${n} or o.recipient_mobile ilike ${n})`,
    );
  }
  if (status) {
    values.push(status);
    conditions.push(`o.status = $${values.length}`);
  }

  const { rows } = await query<OrderListRow>(
    `select o.id, o.order_no, o.source, o.status, o.payment_status, o.fulfillment_type,
            to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date, o.shelf_no,
            o.total, o.amount_paid, o.balance, c.full_name as buyer_name,
            o.recipient_name, ts.letter as slot_letter
     from orders o
     left join customers c on c.id = o.customer_id
     left join time_slots ts on ts.id = o.slot_id
     where ${conditions.join(" and ")}
     order by o.created_at desc
     limit 100`,
    values,
  );

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">Orders</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {branch.code} · {branch.name} · latest 100
          </p>
        </div>
        <Link
          href="/admin/orders/new"
          className="inline-flex h-9 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
        >
          New order
        </Link>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Search &amp; filter</CardTitle>
        </CardHeader>
        <CardContent>
          <form method="get" action="/admin/orders" className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="order-q" className="text-xs font-medium text-muted-foreground">
                Search
              </label>
              <input
                id="order-q"
                name="q"
                defaultValue={q}
                placeholder="Order no., shelf code, name, mobile"
                className="h-9 w-64 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="order-status" className="text-xs font-medium text-muted-foreground">
                Status
              </label>
              <select
                id="order-status"
                name="status"
                defaultValue={status}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              >
                <option value="">All statuses</option>
                {[
                  "confirmed",
                  "in_production",
                  "ready",
                  "out_for_delivery",
                  "completed",
                  "cancelled",
                ].map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              className="h-9 rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted"
            >
              Filter
            </button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Orders ({rows.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <div className="flex flex-col items-start gap-2 text-sm text-muted-foreground">
              <p>No orders match yet.</p>
              <Link
                href="/admin/orders/new"
                className="text-brand-plum underline-offset-4 hover:underline"
              >
                Encode an order
              </Link>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[840px] text-left text-sm">
                <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-2 py-2 font-medium">Order</th>
                    <th className="px-2 py-2 font-medium">Customer</th>
                    <th className="px-2 py-2 font-medium">Fulfillment</th>
                    <th className="px-2 py-2 font-medium">Source</th>
                    <th className="px-2 py-2 font-medium">Status</th>
                    <th className="px-2 py-2 font-medium text-right">Total / Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((order) => (
                    <tr key={order.id} className="border-b border-border/70 last:border-0">
                      <td className="px-2 py-2.5">
                        <Link
                          href={`/admin/orders/${order.id}`}
                          className="font-mono text-xs font-semibold text-brand-plum-strong underline-offset-4 hover:underline"
                        >
                          {order.order_no}
                        </Link>
                        {order.shelf_no ? (
                          <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                            {order.shelf_no}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-2 py-2.5 text-xs">
                        <p className="font-medium">{order.buyer_name ?? "—"}</p>
                        {order.recipient_name ? (
                          <p className="text-muted-foreground">→ {order.recipient_name}</p>
                        ) : null}
                      </td>
                      <td className="px-2 py-2.5 text-xs">
                        <p className="font-medium">
                          {order.fulfillment_date}
                          {order.slot_letter ? ` · ${order.slot_letter}` : ""}
                        </p>
                        <p className="capitalize text-muted-foreground">{order.fulfillment_type}</p>
                      </td>
                      <td className="px-2 py-2.5 text-xs capitalize">{order.source}</td>
                      <td className="px-2 py-2.5">
                        <div className="flex flex-col gap-1">
                          <Badge
                            variant={order.status === "cancelled" ? "destructive" : "secondary"}
                          >
                            {order.status}
                          </Badge>
                          <Badge variant="outline">{order.payment_status}</Badge>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right text-xs">
                        <p className="font-medium">{formatPeso(Number(order.total))}</p>
                        <p className="text-muted-foreground">
                          bal {formatPeso(Number(order.balance))}
                        </p>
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
