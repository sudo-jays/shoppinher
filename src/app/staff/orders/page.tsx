import Link from "next/link";
import { redirect } from "next/navigation";
import { Filter, Search } from "lucide-react";

import {
  BalanceRequestedBadge,
  OrderStatusBadge,
  PaymentStatusBadge,
  TagOutdatedBadge,
} from "@/components/order/order-status-badge";
import { TrackingCodeInline } from "@/components/tracking/tracking-code";
import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { hasAdminAccess } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
import {
  displayName,
  formatManilaDate,
  formatManilaDateTime,
} from "@/lib/domain/format";
import { ORDER_STATUS_LABELS, type OrderStatus } from "@/lib/domain/statusGates";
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
  source: string;
  total: string;
  amount_paid: string;
  min_payment_required: string;
  balance: string;
  rider_collect_due: string;
  delivery_fee: string;
  delivery_fee_status: string;
  tag_outdated: boolean;
  balance_requested_at: Date | string | null;
  expires_at: Date | string | null;
  created_at: Date | string;
  completed_at: Date | string | null;
  cancelled_at: Date | string | null;
  buyer_name: string | null;
  buyer_mobile: string | null;
  recipient_name: string | null;
  slot_letter: string | null;
  slot_color: string | null;
  slot_label: string | null;
  tracking_token: string;
  item_count: string;
  submitted_payments: string;
  control_no: string | null;
  rider_name: string | null;
  courier_name: string | null;
}

const STATUS_KEYS: OrderStatus[] = [
  "quote_pending",
  "quoted",
  "awaiting_payment",
  "confirmed",
  "in_production",
  "ready",
  "out_for_delivery",
  "completed",
  "cancelled",
  "expired",
];

const FILTERS: { key: string; label: string; statuses: OrderStatus[] | null }[] = [
  {
    key: "open",
    label: "Open",
    statuses: [
      "quote_pending",
      "quoted",
      "awaiting_payment",
      "confirmed",
      "in_production",
      "ready",
      "out_for_delivery",
    ],
  },
  { key: "quotes", label: "Quotes", statuses: ["quote_pending", "quoted"] },
  { key: "awaiting_payment", label: "Awaiting payment", statuses: ["awaiting_payment"] },
  {
    key: "in_progress",
    label: "In progress",
    statuses: ["confirmed", "in_production", "ready", "out_for_delivery"],
  },
  { key: "ready", label: "Ready", statuses: ["ready"] },
  { key: "out_for_delivery", label: "Out for delivery", statuses: ["out_for_delivery"] },
  { key: "completed", label: "Completed", statuses: ["completed"] },
  {
    key: "closed",
    label: "Closed / audit",
    statuses: ["completed", "cancelled", "expired"],
  },
  { key: "all", label: "All orders", statuses: null },
];

const SOURCES = ["website", "facebook", "walk_in", "phone", "other"] as const;

function stringParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return (value[0] ?? "").trim();
  return typeof value === "string" ? value.trim() : "";
}

function filterCount(
  filter: (typeof FILTERS)[number],
  counts: Map<string, number>,
): number {
  if (!filter.statuses) {
    return Array.from(counts.values()).reduce((sum, count) => sum + count, 0);
  }
  return filter.statuses.reduce((sum, status) => sum + (counts.get(status) ?? 0), 0);
}

export default async function StaffOrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  if (!hasAdminAccess(staff.roles)) redirect("/staff");
  const params = await searchParams;
  const requestedFilter = stringParam(params.status);
  const exactStatus = STATUS_KEYS.find((status) => status === requestedFilter);
  const activeFilter =
    FILTERS.find((filter) => filter.key === requestedFilter) ??
    (exactStatus
      ? {
          key: exactStatus,
          label: ORDER_STATUS_LABELS[exactStatus] ?? exactStatus,
          statuses: [exactStatus],
        }
      : FILTERS[0]);
  const q = stringParam(params.q);
  const fulfillment = ["pickup", "delivery"].includes(stringParam(params.fulfillment))
    ? stringParam(params.fulfillment)
    : "";
  const source = SOURCES.includes(stringParam(params.source) as (typeof SOURCES)[number])
    ? stringParam(params.source)
    : "";
  const showMoney = hasAdminAccess(staff.roles);

  const [countsResult, rowsResult] = await Promise.all([
    query<{ status: string; count: number }>(
      `select status, count(*)::int as count
         from orders where branch_id = $1 group by status`,
      [branch.id],
    ),
    (() => {
      const values: unknown[] = [branch.id];
      const conditions = ["o.branch_id = $1"];
      if (activeFilter.statuses) {
        values.push(activeFilter.statuses);
        conditions.push(`o.status = any($${values.length}::text[])`);
      }
      if (q) {
        values.push(`%${q}%`);
        const n = values.length;
        conditions.push(`(
          o.order_no ilike $${n} or coalesce(o.shelf_no, '') ilike $${n}
          or o.tracking_token ilike $${n}
          or coalesce(c.full_name, '') ilike $${n} or coalesce(c.mobile, '') ilike $${n}
          or coalesce(o.recipient_name, '') ilike $${n}
          or coalesce(o.recipient_mobile, '') ilike $${n}
          or coalesce(d.control_no, '') ilike $${n}
        )`);
      }
      if (fulfillment) {
        values.push(fulfillment);
        conditions.push(`o.fulfillment_type = $${values.length}`);
      }
      if (source) {
        values.push(source);
        conditions.push(`o.source = $${values.length}`);
      }
      return query<OrderCard>(
        `select o.id, o.order_no, o.shelf_no, o.fulfillment_type,
                to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date,
                o.status, o.payment_status, o.source, o.total, o.amount_paid,
                o.min_payment_required, o.balance, o.rider_collect_due,
                o.delivery_fee, o.delivery_fee_status, o.tag_outdated,
                o.balance_requested_at, o.expires_at, o.created_at,
                o.completed_at, o.cancelled_at, o.tracking_token,
                c.full_name as buyer_name, c.mobile as buyer_mobile,
                o.recipient_name,
                ts.letter as slot_letter, ts.color_hex as slot_color,
                ts.label as slot_label,
                (select count(*) from order_items oi
                  where oi.order_id = o.id and oi.voided_at is null) as item_count,
                (select count(*) from payments p
                  where p.order_id = o.id and p.status = 'submitted') as submitted_payments,
                d.control_no, r.full_name as rider_name, d.courier_name
         from orders o
         left join customers c on c.id = o.customer_id
         left join time_slots ts on ts.id = o.slot_id
         left join deliveries d on d.order_id = o.id
         left join riders r on r.id = d.rider_id
         where ${conditions.join(" and ")}
         order by
           case o.status
             when 'awaiting_payment' then 0
             when 'quote_pending' then 1
             when 'quoted' then 2
             when 'confirmed' then 3
             when 'in_production' then 4
             when 'ready' then 5
             when 'out_for_delivery' then 6
             when 'completed' then 7
             when 'cancelled' then 8
             else 9
           end,
           o.fulfillment_date, ts.sort_order nulls last, o.created_at desc
         limit 300`,
        values,
      );
    })(),
  ]);

  const counts = new Map(countsResult.rows.map((row) => [row.status, Number(row.count)]));
  const rows = rowsResult.rows;
  const filterHref = (key: string) => {
    const search = new URLSearchParams();
    if (key !== "open") search.set("status", key);
    if (q) search.set("q", q);
    if (fulfillment) search.set("fulfillment", fulfillment);
    if (source) search.set("source", source);
    const qs = search.toString();
    return qs ? `/staff/orders?${qs}` : "/staff/orders";
  };
  const hasExtraFilters = Boolean(q || fulfillment || source || activeFilter.key !== "open");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">Orders</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            All order states for {branch.code}: unconfirmed online orders awaiting payment, active
            production, delivery, and closed orders for audit.
          </p>
        </div>
        <Link
          href="/staff/orders/new"
          className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
        >
          New order
        </Link>
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {FILTERS.map((filter) => {
          const count = filterCount(filter, counts);
          const active = activeFilter.key === filter.key;
          return (
            <Link
              key={filter.key}
              href={filterHref(filter.key)}
              className={cn(
                "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-sm font-medium",
                active
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : "border-border bg-background text-muted-foreground hover:bg-secondary",
              )}
            >
              {filter.label}
              <span
                className={cn(
                  "rounded-full px-1.5 text-[11px] font-semibold",
                  active ? "bg-white/20 text-white" : "bg-secondary text-foreground/70",
                )}
              >
                {count}
              </span>
            </Link>
          );
        })}
      </div>

      <form method="get" className="rounded-2xl border border-border bg-card p-3 shadow-sm">
        {activeFilter.key !== "open" ? (
          <input type="hidden" name="status" value={activeFilter.key} />
        ) : null}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Search orders</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              name="q"
              defaultValue={q}
              placeholder="Order no., tracking code, shelf, buyer, recipient, mobile, DL no.…"
              className="h-11 w-full rounded-xl border border-input bg-background pl-9 pr-3 text-base outline-none focus:ring-2 focus:ring-ring sm:text-sm"
            />
          </label>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <label className="flex flex-col gap-1 text-[11px] font-medium text-muted-foreground">
              Fulfillment
              <select
                name="fulfillment"
                defaultValue={fulfillment}
                className="h-11 rounded-xl border border-input bg-background px-2 text-sm"
              >
                <option value="">All</option>
                <option value="pickup">Pickup</option>
                <option value="delivery">Delivery</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[11px] font-medium text-muted-foreground">
              Source
              <select
                name="source"
                defaultValue={source}
                className="h-11 rounded-xl border border-input bg-background px-2 text-sm"
              >
                <option value="">All</option>
                {SOURCES.map((item) => (
                  <option key={item} value={item}>
                    {item === "walk_in" ? "Walk-in" : item}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
            >
              <Filter className="size-4" aria-hidden="true" />
              Apply
            </button>
            {hasExtraFilters ? (
              <Link
                href="/staff/orders"
                className="inline-flex min-h-11 items-center rounded-xl border border-border px-3 text-sm font-medium hover:bg-secondary"
              >
                Clear
              </Link>
            ) : null}
          </div>
        </div>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <p>
          Showing {rows.length} {rows.length === 1 ? "order" : "orders"}
          {activeFilter.key !== "open" ? ` · ${activeFilter.label}` : ""}
          {q ? ` · matching “${q}”` : ""}
        </p>
        <p>
          {STATUS_KEYS.filter((status) => (counts.get(status) ?? 0) > 0)
            .map((status) => `${ORDER_STATUS_LABELS[status]} ${counts.get(status)}`)
            .join(" · ")}
        </p>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
          No orders match this view for {branch.code}.
        </div>
      ) : (
        <div className="flex flex-col gap-2.5 lg:grid lg:grid-cols-2 lg:items-start">
          {rows.map((order) => {
            const isAwaitingPayment = order.status === "awaiting_payment";
            const isQuotePending = order.status === "quote_pending";
            const isQuoted = order.status === "quoted";
            const submitted = Number(order.submitted_payments ?? 0);
            const minDownpayment = Number(order.min_payment_required ?? 0);
            const paid = Number(order.amount_paid ?? 0);
            const balance = Number(order.balance ?? 0);
            const closed = ["completed", "cancelled", "expired"].includes(order.status);
            const carrier = order.rider_name
              ? `Rider · ${order.rider_name}`
              : order.courier_name
                ? `Courier · ${order.courier_name}`
                : null;
            return (
              <Link
                key={order.id}
                href={`/staff/orders/${order.id}`}
                className="relative flex min-w-0 gap-3 overflow-hidden rounded-2xl border border-border bg-card p-3 pl-4 shadow-sm active:bg-secondary"
              >
                <span
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 w-1.5"
                  style={{ backgroundColor: order.slot_color ?? "#D81B7F" }}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="font-mono text-sm font-semibold text-brand-plum-strong">
                          {order.order_no}
                        </p>
                        <span className="rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                          {order.source === "walk_in"
                            ? "Walk-in"
                            : order.source}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-sm font-medium">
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
                    {order.balance_requested_at && balance > 0 ? (
                      <BalanceRequestedBadge />
                    ) : null}
                    {order.tag_outdated ? <TagOutdatedBadge /> : null}
                    <span className="text-muted-foreground">
                      {formatManilaDate(order.fulfillment_date)}
                      {order.slot_letter ? ` · ${order.slot_letter}` : ""} · {order.item_count}{" "}
                      item(s)
                    </span>
                  </div>

                  {isAwaitingPayment ? (
                    <div className="mt-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                      <p className="font-semibold">Awaiting payment confirmation</p>
                      <p className="mt-0.5">
                        Minimum downpayment {formatPeso(minDownpayment)} · verified paid{" "}
                        {formatPeso(paid)} · balance {formatPeso(balance)}
                        {order.expires_at
                          ? ` · pay before ${formatManilaDateTime(order.expires_at)}`
                          : ""}
                      </p>
                      {submitted > 0 ? (
                        <p className="mt-1 font-medium">
                          {submitted} submitted payment{submitted === 1 ? "" : "s"} waiting for
                          verification in Payments.
                        </p>
                      ) : null}
                    </div>
                  ) : isQuotePending ? (
                    <p className="mt-2 rounded-xl border border-info/40 bg-info/10 px-3 py-2 text-xs text-info">
                      Custom quote request — no price set yet. Open to price lines, set delivery fee
                      and send the quote.
                    </p>
                  ) : isQuoted ? (
                    <p className="mt-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-primary">
                      Quote sent · total {formatPeso(Number(order.total))} · waiting for customer to
                      accept, request changes or decline on their tracking page.
                    </p>
                  ) : showMoney ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Total {formatPeso(Number(order.total))} · paid {formatPeso(paid)} ·{" "}
                      {Number(order.rider_collect_due) > 0
                        ? `to collect from rider ${formatPeso(Number(order.rider_collect_due))}`
                        : `balance ${formatPeso(balance)}`}
                      {minDownpayment > 0 && !closed
                        ? ` · min downpayment ${formatPeso(minDownpayment)}`
                        : ""}
                    </p>
                  ) : null}

                  <TrackingCodeInline code={order.tracking_token} className="mt-1" />

                  {carrier || order.control_no ? (
                    <p className="mt-1 truncate text-xs text-muted-foreground">
                      {carrier ?? "Delivery"}{order.control_no ? ` · ${order.control_no}` : ""}
                    </p>
                  ) : null}

                  {closed ? (
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {order.status === "completed"
                        ? `Completed ${order.completed_at ? formatManilaDateTime(order.completed_at) : "—"}`
                        : `Closed ${order.cancelled_at ? formatManilaDateTime(order.cancelled_at) : "—"}`}
                      {" · "}Created {formatManilaDateTime(order.created_at)}
                    </p>
                  ) : null}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
