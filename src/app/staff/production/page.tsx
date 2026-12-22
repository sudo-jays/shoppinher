import Link from "next/link";
import {
  Boxes,
  ChevronRight,
  ClipboardList,
  Package,
  Printer,
  ScanLine,
  Tags,
} from "lucide-react";

import { BackButton } from "@/components/back-button";
import { OrderStatusBadge, TagOutdatedBadge } from "@/components/order/order-status-badge";
import { OrderStatusForms } from "@/components/order/order-status-forms";
import { Card, CardContent } from "@/components/ui/card";
import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { canManageCatalog, canManageMaterials } from "@/lib/domain/access";
import { displayName, formatManilaDate } from "@/lib/domain/format";
import { loadProductionInventory } from "@/lib/inventory/data";
import type { OrderStatus, StatusAction } from "@/lib/domain/statusGates";

export const instant = false;

interface ProductionOrder {
  id: string;
  order_no: string;
  shelf_no: string | null;
  status: string;
  source: string;
  fulfillment_type: string;
  fulfillment_date: string;
  tag_outdated: boolean;
  buyer_name: string | null;
  buyer_mobile: string | null;
  recipient_name: string | null;
  slot_letter: string | null;
  slot_label: string | null;
  slot_color: string | null;
}

interface ProductionItem {
  order_id: string;
  id: string;
  product_name_snap: string;
  variant_name_snap: string;
  qty: string;
  item_status: string;
  customization_notes: string | null;
  materials: { name: string; qty: string; stock_unit: string }[] | null;
}

interface ProductionAction {
  href: string;
  label: string;
  description: string;
  icon: typeof ScanLine;
}

interface ProductionBatch {
  fulfillment_date: string;
  slot_letter: string | null;
  slot_label: string | null;
  slot_color: string | null;
  active_orders: number;
  tag_orders: number;
  delivery_orders: number;
}

export default async function ProductionHubPage() {
  const { staff, branch } = await requireWorkingBranch();
  const todayResult = await query<{ today: string }>(
    `select to_char(now() at time zone 'Asia/Manila', 'YYYY-MM-DD') as today`,
  );
  const today = todayResult.rows[0]?.today ?? "";

  const [inventory, ordersResult, batchesResult] = await Promise.all([
    loadProductionInventory(branch.id),
    query<ProductionOrder>(
      `select o.id, o.order_no, o.shelf_no, o.status, o.source, o.fulfillment_type,
              to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date, o.tag_outdated,
              c.full_name as buyer_name, c.mobile as buyer_mobile,
              o.recipient_name, ts.letter as slot_letter, ts.label as slot_label,
              ts.color_hex as slot_color
       from orders o
       left join customers c on c.id = o.customer_id
       left join time_slots ts on ts.id = o.slot_id
       where o.branch_id = $1 and o.status in ('confirmed','in_production')
       order by o.fulfillment_date, ts.sort_order, o.shelf_no nulls last, o.created_at`,
      [branch.id],
    ),
    query<ProductionBatch>(
      `select to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date,
              ts.letter as slot_letter, ts.label as slot_label, ts.color_hex as slot_color,
              count(*) filter (
                where o.status in ('confirmed','in_production','ready','out_for_delivery')
              )::int as active_orders,
              count(*) filter (
                where o.status not in ('cancelled','expired') and o.shelf_no is not null
              )::int as tag_orders,
              count(*) filter (
                where o.fulfillment_type = 'delivery' and d.control_no is not null
              )::int as delivery_orders
       from orders o
       left join deliveries d on d.order_id = o.id
       left join time_slots ts on ts.id = o.slot_id
       where o.branch_id = $1 and o.status not in ('cancelled','expired')
       group by o.fulfillment_date, ts.letter, ts.label, ts.color_hex, ts.sort_order
       having count(*) filter (
         where o.status in ('confirmed','in_production','ready','out_for_delivery')
       ) > 0
       order by o.fulfillment_date desc, ts.sort_order nulls last
       limit 12`,
      [branch.id],
    ),
  ]);
  const orders = ordersResult.rows;
  const batches = batchesResult.rows;

  const itemsResult =
    orders.length === 0
      ? { rows: [] as ProductionItem[] }
      : await query<ProductionItem>(
          `select oi.order_id, oi.id, oi.product_name_snap, oi.variant_name_snap, oi.qty,
                  oi.item_status, oi.customization_notes,
                  json_agg(json_build_object('name', m.name, 'qty', oim.qty, 'stock_unit', m.stock_unit)
                           order by m.name) filter (where oim.id is not null) as materials
           from order_items oi
           left join order_item_materials oim on oim.order_item_id = oi.id
           left join materials m on m.id = oim.material_id
           where oi.order_id = any($1::uuid[]) and oi.voided_at is null
           group by oi.id
           order by oi.order_id, oi.created_at, oi.id`,
          [orders.map((o) => o.id)],
        );

  const itemsByOrder = new Map<string, ProductionItem[]>();
  for (const item of itemsResult.rows) {
    const list = itemsByOrder.get(item.order_id) ?? [];
    list.push(item);
    itemsByOrder.set(item.order_id, list);
  }

  const inProduction = orders.filter((order) => order.status === "in_production").length;
  const confirmed = orders.filter((order) => order.status === "confirmed").length;
  const dueToday = orders.filter((order) => order.fulfillment_date === today).length;
  const canWork = staff.roles.some((role) => ["owner", "cashier", "florist"].includes(role));
  const canManageLabels =
    canManageCatalog(staff.roles) || canManageMaterials(staff.roles);

  const actions: ProductionAction[] = [
    {
      href: "/staff/scan?next=/staff/production/stock",
      label: "Scan production label",
      description: "Assign a generic SL label to make 1 unit",
      icon: ScanLine,
    },
    {
      href: "/staff/production/stock",
      label: "Stock & available units",
      description: "Search available pieces by product, SKU or code",
      icon: Boxes,
    },
    {
      href: "/staff/production/addons",
      label: "Counted add-on stock",
      description: "Receive, make, waste or adjust add-on quantity",
      icon: Package,
    },
    ...(canManageLabels
      ? [
          {
            href: "/staff/production/labels",
            label: "Labels & batches",
            description: "Generate and print generic SKU label batches",
            icon: Tags,
          },
        ]
      : []),
  ];

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div>
        <BackButton href="/staff" label="Home" />
        <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
          Production
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {branch.code} · {branch.name} — pending orders, labels and product stock in one place.
        </p>
      </div>

      <section aria-label="Production at a glance" className="grid min-w-0 gap-3 sm:grid-cols-2">
        <Card className="min-w-0">
          <CardContent className="flex min-w-0 flex-col gap-1.5">
            <p className="text-xs font-medium text-muted-foreground">Pending production</p>
            <p className="font-heading text-2xl font-semibold tracking-tight">
              {orders.length === 0 ? "All clear" : `${orders.length} order${orders.length === 1 ? "" : "s"}`}
            </p>
            <p className="break-words text-sm font-medium">
              {orders.length === 0
                ? "No confirmed orders waiting for production."
                : `${confirmed} confirmed · ${inProduction} in progress`}
            </p>
            <p className="break-words text-xs text-muted-foreground">
              {dueToday > 0
                ? `${dueToday} due today (${formatManilaDate(today)})`
                : `Nothing due today · ${formatManilaDate(today)}`}
            </p>
          </CardContent>
        </Card>
        <Card className="min-w-0">
          <CardContent className="flex min-w-0 flex-col gap-1.5">
            <p className="text-xs font-medium text-muted-foreground">Stock &amp; labels</p>
            <p className="font-heading text-2xl font-semibold tracking-tight">
              {inventory.totals.inStockUnits} display unit
              {inventory.totals.inStockUnits === 1 ? "" : "s"}
            </p>
            <p className="break-words text-sm font-medium">
              {inventory.totals.countedOnHand} counted add-on
              {inventory.totals.countedOnHand === 1 ? "" : "s"} on hand
            </p>
            <p className="break-words text-xs text-muted-foreground">
              {inventory.unassignedLabelCount} unassigned generic label
              {inventory.unassignedLabelCount === 1 ? "" : "s"} ready to scan
            </p>
          </CardContent>
        </Card>
      </section>

      <section className="min-w-0">
        <h2 className="text-base font-semibold">What do you need to do?</h2>
        <div className="mt-2 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 lg:grid-cols-4 lg:gap-4">
          {actions.map((action) => {
            const Icon = action.icon;
            return (
              <Link
                key={action.href}
                href={action.href}
                className="group flex min-h-[128px] min-w-0 flex-col rounded-2xl border border-border bg-card p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md lg:min-h-[150px]"
              >
                <span className="flex size-11 items-center justify-center rounded-xl bg-secondary text-brand-plum">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <span className="mt-3 flex min-w-0 items-start gap-1 text-base font-semibold leading-tight">
                  <span className="min-w-0 break-words">{action.label}</span>
                  <ChevronRight
                    className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </span>
                <span className="mt-0.5 block break-words text-xs leading-snug text-muted-foreground">
                  {action.description}
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      {batches.length > 0 ? (
        <section className="min-w-0">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 font-heading text-lg font-semibold tracking-tight">
                <Printer className="size-4 text-brand-plum" aria-hidden="true" />
                Print by batch
              </h2>
              <p className="text-xs text-muted-foreground">
                One batch = fulfillment date + time slot. Print tags and production order forms
                for {branch.code}; delivery forms are printed from Dispatch day schedule.
              </p>
            </div>
          </div>
          <div className="mt-2 grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {batches.map((batch) => {
              const key = `${batch.fulfillment_date}-${batch.slot_letter ?? "none"}`;
              return (
                <article
                  key={key}
                  className="min-w-0 rounded-2xl border border-border bg-card p-4 shadow-sm"
                  style={{ borderTopWidth: 4, borderTopColor: batch.slot_color ?? "#D81B7F" }}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="inline-flex size-8 items-center justify-center rounded-lg font-heading text-base font-bold text-white"
                      style={{ backgroundColor: batch.slot_color ?? "#6B5B63" }}
                    >
                      {batch.slot_letter ?? "—"}
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold">{formatManilaDate(batch.fulfillment_date)}</p>
                      <p className="break-words text-xs text-muted-foreground">
                        {batch.slot_label ?? "No time slot"}
                      </p>
                    </div>
                  </div>
                  <p className="mt-2 break-words text-xs text-muted-foreground">
                    {batch.active_orders} active order{batch.active_orders === 1 ? "" : "s"} ·{" "}
                    {batch.tag_orders} tag{batch.tag_orders === 1 ? "" : "s"} ready ·{" "}
                    {batch.delivery_orders} delivery form
                    {batch.delivery_orders === 1 ? "" : "s"}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Link
                      href={`/print/tags?date=${encodeURIComponent(batch.fulfillment_date)}${
                        batch.slot_letter
                          ? `&slot=${encodeURIComponent(batch.slot_letter)}`
                          : ""
                      }`}
                      className="inline-flex min-h-11 items-center rounded-xl border border-border bg-background px-3 text-xs font-semibold hover:bg-secondary sm:min-h-10"
                    >
                      Print tags ({batch.tag_orders})
                    </Link>
                    <Link
                      href={`/print/order-form?date=${encodeURIComponent(batch.fulfillment_date)}${
                        batch.slot_letter
                          ? `&slot=${encodeURIComponent(batch.slot_letter)}`
                          : ""
                      }`}
                      className="inline-flex min-h-11 items-center rounded-xl border border-border bg-background px-3 text-xs font-semibold hover:bg-secondary sm:min-h-10"
                    >
                      Order forms ({batch.active_orders})
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 font-heading text-lg font-semibold tracking-tight">
              <ClipboardList className="size-4 text-brand-plum" aria-hidden="true" />
              Pending production ({orders.length})
            </h2>
            <p className="text-xs text-muted-foreground">
              Confirmed and in-production orders for {branch.code} by date, batch color and shelf
              code.
            </p>
          </div>
          <Link
            href="/staff/orders?status=in_progress"
            className="inline-flex min-h-10 items-center rounded-xl border border-border bg-background px-3.5 text-xs font-semibold hover:bg-secondary"
          >
            Open orders view
          </Link>
        </div>

        {orders.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
            No confirmed orders waiting for production.
            {canManageCatalog(staff.roles) ? (
              <>
                {" "}
                Add products or recipes in{" "}
                <Link
                  href="/admin/products"
                  className="text-brand-plum underline-offset-4 hover:underline"
                >
                  Catalog
                </Link>
                .
              </>
            ) : null}
          </div>
        ) : (
          <div className="flex min-w-0 flex-col gap-4">
            {orders.map((order) => {
              const items = itemsByOrder.get(order.id) ?? [];
              const itemQty = items.reduce((sum, item) => sum + Number(item.qty), 0);
              const cardActions: StatusAction[] = [];
              if (order.status === "confirmed") {
                cardActions.push({
                  to: "in_production",
                  label: "Start production",
                  variant: "default",
                  canOverride: false,
                });
              }
              cardActions.push({
                to: "ready",
                label: "Mark Ready",
                variant: order.status === "in_production" ? "default" : "outline",
                canOverride: false,
              });
              return (
                <article
                  key={order.id}
                  className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
                  style={{ borderTopWidth: 4, borderTopColor: order.slot_color ?? "#D81B7F" }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-2xl font-bold leading-none">
                          {order.shelf_no ?? "—"}
                        </span>
                        <OrderStatusBadge
                          status={order.status as OrderStatus}
                          fulfillmentType={order.fulfillment_type as "pickup" | "delivery"}
                        />
                        {order.tag_outdated ? <TagOutdatedBadge /> : null}
                      </div>
                      <p className="mt-1 font-mono text-xs text-muted-foreground">
                        {order.order_no}
                      </p>
                      <p className="text-sm font-medium">
                        {displayName(order.buyer_name)} · {order.fulfillment_type}
                        {order.fulfillment_type === "delivery" && order.recipient_name
                          ? ` → ${order.recipient_name}`
                          : ""}
                      </p>
                    </div>
                    <Link
                      href={`/staff/orders/${order.id}`}
                      className="inline-flex min-h-10 shrink-0 items-center rounded-lg border border-border bg-background px-3 text-xs font-semibold hover:bg-secondary"
                    >
                      View order
                    </Link>
                  </div>

                  <dl className="mx-4 grid gap-2 rounded-xl border border-border bg-muted/40 p-3 text-xs sm:grid-cols-3">
                    <div className="min-w-0">
                      <dt className="text-muted-foreground">Buyer</dt>
                      <dd className="mt-0.5 break-words font-medium">
                        {order.buyer_name ?? "Walk-in"}
                        {order.buyer_mobile ? ` · ${order.buyer_mobile}` : ""}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-muted-foreground">Fulfillment</dt>
                      <dd className="mt-0.5 break-words font-medium capitalize">
                        {order.fulfillment_type} · {formatManilaDate(order.fulfillment_date)}
                        {order.slot_letter
                          ? ` · ${order.slot_letter} ${order.slot_label ?? ""}`
                          : ""}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-muted-foreground">Items</dt>
                      <dd className="mt-0.5 font-medium">
                        {items.length} line{items.length === 1 ? "" : "s"} ·{" "}
                        {Number.isInteger(itemQty) ? itemQty : itemQty.toFixed(2)} pcs ·{" "}
                        <span className="capitalize">{order.source.replaceAll("_", " ")}</span>
                      </dd>
                    </div>
                  </dl>

                  {canWork ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2 px-4">
                      <OrderStatusForms
                        orderId={order.id}
                        returnTo="/staff/production"
                        fromStatus={order.status as OrderStatus}
                        actions={cardActions}
                      />
                      <Link
                        href={`/print/order-form?order=${order.id}`}
                        className="inline-flex min-h-12 items-center rounded-xl border border-border bg-background px-4 text-sm font-medium hover:bg-secondary"
                      >
                        Order form
                      </Link>
                    </div>
                  ) : null}

                  <ul className="mt-3 flex flex-col gap-2 border-t border-border/70 p-4">
                    {items.map((item) => (
                      <li
                        key={item.id}
                        className="rounded-xl border border-border bg-background p-3 text-sm"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-medium">
                            {Number(item.qty)} × {item.product_name_snap} —{" "}
                            {item.variant_name_snap}
                          </p>
                          <span
                            className={
                              item.item_status === "ready"
                                ? "text-xs font-semibold text-success"
                                : "text-xs font-medium text-muted-foreground"
                            }
                          >
                            {item.item_status === "ready" ? "Ready" : "Pending"}
                          </span>
                        </div>
                        {item.customization_notes ? (
                          <p className="mt-1 break-words text-xs text-muted-foreground">
                            {item.customization_notes}
                          </p>
                        ) : null}
                        {item.materials && item.materials.length > 0 ? (
                          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                            {item.materials.map((material, index) => (
                              <li key={index}>
                                ☐ {material.name}: {Number(material.qty)}{" "}
                                {material.stock_unit}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-1 text-xs text-muted-foreground">
                            No prefilled materials (stock unit or add-on).
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
