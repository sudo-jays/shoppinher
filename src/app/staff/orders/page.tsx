import Link from "next/link";
import { redirect } from "next/navigation";

import {
  BalanceRequestedBadge,
  OrderStatusBadge,
  PaymentStatusBadge,
  TagOutdatedBadge,
} from "@/components/order/order-status-badge";
import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { hasAdminAccess } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
import { displayName, formatManilaDate } from "@/lib/domain/format";
import type { OrderStatus } from "@/lib/domain/statusGates";
import { cn } from "@/lib/utils";

export const instant = false;

interface OrderCard {
  id: string;
  order_no: string;
  shelf_no: string | null;
  fulfillment_type: string;
  fulfillment_date: string;
  status: string;
  payment_status: string;
  balance: string;
  rider_collect_due: string;
  tag_outdated: boolean;
  balance_requested_at: Date | string | null;
  buyer_name: string | null;
  recipient_name: string | null;
  slot_letter: string | null;
  slot_color: string | null;
  slot_label: string | null;
  item_count: string;
}

const TABS = [
  { key: "pickups", label: "Pickups" },
  { key: "deliveries", label: "Deliveries" },
  { key: "production", label: "Production" },
] as const;

export default async function StaffOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  if (!hasAdminAccess(staff.roles)) redirect("/staff");
  const params = await searchParams;
  const view = TABS.some((tab) => tab.key === params.view) ? params.view! : "pickups";
  const showMoney = hasAdminAccess(staff.roles);

  const values: unknown[] = [branch.id];
  const conditions = ["o.branch_id = $1"];
  if (view === "pickups") {
    conditions.push(`o.fulfillment_type = 'pickup'`);
    conditions.push(`o.status in ('confirmed','in_production','ready')`);
  } else if (view === "deliveries") {
    conditions.push(`o.fulfillment_type = 'delivery'`);
    conditions.push(`o.status in ('confirmed','in_production','ready','out_for_delivery')`);
  } else {
    conditions.push(`o.status in ('confirmed','in_production')`);
  }

  const { rows } = await query<OrderCard>(
    `select o.id, o.order_no, o.shelf_no, o.fulfillment_type,
            to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date,
            o.status, o.payment_status, o.balance, o.rider_collect_due, o.tag_outdated,
            o.balance_requested_at,
            c.full_name as buyer_name, o.recipient_name,
            ts.letter as slot_letter, ts.color_hex as slot_color, ts.label as slot_label,
            (select count(*) from order_items oi where oi.order_id = o.id and oi.voided_at is null) as item_count
     from orders o
     left join customers c on c.id = o.customer_id
     left join time_slots ts on ts.id = o.slot_id
     where ${conditions.join(" and ")}
     order by o.fulfillment_date, ts.sort_order, o.shelf_no nulls last, o.created_at
     limit 100`,
    values,
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">Orders</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Open an order for production, payment and fulfillment actions.
          </p>
        </div>
        <Link
          href="/staff/orders/new"
          className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
        >
          New order
        </Link>
      </div>

      <div className="flex gap-1 rounded-xl bg-secondary p-1">
        {TABS.map((tab) => (
          <Link
            key={tab.key}
            href={`/staff/orders?view=${tab.key}`}
            className={cn(
              "flex min-h-11 flex-1 items-center justify-center rounded-lg text-sm font-medium",
              view === tab.key
                ? "bg-background text-brand-plum-strong shadow-sm"
                : "text-muted-foreground",
            )}
          >
            {tab.label}
          </Link>
        ))}
      </div>

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
          No open {view} for {branch.code}.
        </div>
      ) : (
        <div className="flex flex-col gap-2.5 lg:grid lg:grid-cols-2 lg:items-start">
          {rows.map((order) => (
            <Link
              key={order.id}
              href={`/staff/orders/${order.id}`}
              className="relative flex gap-3 overflow-hidden rounded-2xl border border-border bg-card p-3 pl-4 shadow-sm active:bg-secondary"
            >
              <span
                aria-hidden="true"
                className="absolute inset-y-0 left-0 w-1.5"
                style={{ backgroundColor: order.slot_color ?? "#D81B7F" }}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-sm font-semibold text-brand-plum-strong">
                      {order.order_no}
                    </p>
                    <p className="text-sm font-medium">
                      {displayName(order.buyer_name)}
                      {order.fulfillment_type === "delivery" && order.recipient_name
                        ? ` → ${order.recipient_name}`
                        : ""}
                    </p>
                  </div>
                  <p className="font-mono text-xl font-bold leading-none">
                    {order.shelf_no ?? "—"}
                  </p>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                  <OrderStatusBadge
                    status={order.status as OrderStatus}
                    fulfillmentType={order.fulfillment_type as "pickup" | "delivery"}
                  />
                  {showMoney ? <PaymentStatusBadge status={order.payment_status} /> : null}
                  {order.balance_requested_at && Number(order.balance) > 0 ? (
                    <BalanceRequestedBadge />
                  ) : null}
                  {order.tag_outdated ? <TagOutdatedBadge /> : null}
                  <span className="text-muted-foreground">
                    {formatManilaDate(order.fulfillment_date)}
                    {order.slot_letter ? ` · ${order.slot_letter}` : ""} · {order.item_count} item(s)
                  </span>
                </div>
                {showMoney ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {Number(order.rider_collect_due) > 0
                      ? `To collect from rider ${formatPeso(Number(order.rider_collect_due))}`
                      : `Total ${formatPeso(Number(order.balance))} balance due`}
                  </p>
                ) : null}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
