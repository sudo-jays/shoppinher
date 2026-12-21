import Link from "next/link";
import {
  Boxes,
  ChevronRight,
  ClipboardList,
  Package,
  ScanLine,
  Tags,
} from "lucide-react";

import { OrderStatusBadge, TagOutdatedBadge } from "@/components/order/order-status-badge";
import { Card, CardContent } from "@/components/ui/card";
import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import {
  canManageCatalog,
  canManageMaterials,
} from "@/lib/domain/access";
import { displayName, formatManilaDate } from "@/lib/domain/format";
import { setOrderStatusAction } from "@/lib/orders/actions";
import { loadProductionInventory } from "@/lib/inventory/data";
import type { OrderStatus } from "@/lib/domain/statusGates";
import { cn } from "@/lib/utils";

export const instant = false;

interface ProductionOrder {
  id: string;
  order_no: string;
  shelf_no: string | null;
  status: string;
  fulfillment_type: string;
  fulfillment_date: string;
  tag_outdated: boolean;
  buyer_name: string | null;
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
  customization_notes: string | null;
  materials: { name: string; qty: string; stock_unit: string }[] | null;
}

interface ProductionAction {
  href: string;
  label: string;
  description: string;
  icon: typeof ScanLine;
  accent?: boolean;
}

export default async function ProductionHubPage() {
  const { staff, branch } = await requireWorkingBranch();
  const todayResult = await query<{ today: string }>(
    `select to_char(now() at time zone 'Asia/Manila', 'YYYY-MM-DD') as today`,
  );
  const today = todayResult.rows[0]?.today ?? "";

  const [inventory, ordersResult] = await Promise.all([
    loadProductionInventory(branch.id),
    query<ProductionOrder>(
      `select o.id, o.order_no, o.shelf_no, o.status, o.fulfillment_type,
              to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date, o.tag_outdated,
              c.full_name as buyer_name, ts.letter as slot_letter, ts.label as slot_label,
              ts.color_hex as slot_color
       from orders o
       left join customers c on c.id = o.customer_id
       left join time_slots ts on ts.id = o.slot_id
       where o.branch_id = $1 and o.status in ('confirmed','in_production')
       order by o.fulfillment_date, ts.sort_order, o.shelf_no nulls last, o.created_at`,
      [branch.id],
    ),
  ]);
  const orders = ordersResult.rows;

  const itemsResult =
    orders.length === 0
      ? { rows: [] as ProductionItem[] }
      : await query<ProductionItem>(
          `select oi.order_id, oi.id, oi.product_name_snap, oi.variant_name_snap, oi.qty,
                  oi.customization_notes,
                  json_agg(json_build_object('name', m.name, 'qty', oim.qty, 'stock_unit', m.stock_unit)
                           order by m.name) filter (where oim.id is not null) as materials
           from order_items oi
           left join order_item_materials oim on oim.order_item_id = oi.id
           left join materials m on m.id = oim.material_id
           where oi.order_id = any($1::uuid[])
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
      accent: true,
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
        <h1 className="font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
          Production
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {branch.code} · {branch.name} — production hub for pending orders, labels and stock.
        </p>
      </div>

      <section
        aria-label="Production at a glance"
        className="grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-4"
      >
        <Card className="min-w-0">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-muted-foreground">Pending production</p>
            <p className="mt-1 font-heading text-2xl font-semibold">{orders.length}</p>
            <p className="text-xs text-muted-foreground">
              {confirmed} confirmed · {inProduction} in progress
            </p>
          </CardContent>
        </Card>
        <Card className="min-w-0">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-muted-foreground">Due today</p>
            <p className="mt-1 font-heading text-2xl font-semibold">{dueToday}</p>
            <p className="text-xs text-muted-foreground">{formatManilaDate(today)}</p>
          </CardContent>
        </Card>
        <Card className="min-w-0">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-muted-foreground">Display stock</p>
            <p className="mt-1 font-heading text-2xl font-semibold">
              {inventory.totals.inStockUnits}
            </p>
            <p className="text-xs text-muted-foreground">
              units in stock · {inventory.totals.countedOnHand} counted add-ons
            </p>
          </CardContent>
        </Card>
        <Card className="min-w-0">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-muted-foreground">Labels ready</p>
            <p className="mt-1 font-heading text-2xl font-semibold">
              {inventory.unassignedLabelCount}
            </p>
            <p className="text-xs text-muted-foreground">Unassigned SL labels to scan</p>
          </CardContent>
        </Card>
      </section>

      <section aria-label="Production actions" className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {actions.map((action) => {
          const Icon = action.icon;
          return (
            <Link
              key={action.href}
              href={action.href}
              className={cn(
                "flex min-h-28 min-w-0 flex-col justify-between rounded-2xl border p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md",
                action.accent
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card",
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <span
                  className={cn(
                    "flex size-10 shrink-0 items-center justify-center rounded-xl",
                    action.accent
                      ? "bg-white/20 text-primary-foreground"
                      : "bg-secondary text-brand-plum",
                  )}
                >
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <ChevronRight
                  className={cn(
                    "size-4 shrink-0",
                    action.accent ? "text-primary-foreground/80" : "text-muted-foreground",
                  )}
                  aria-hidden="true"
                />
              </div>
              <div className="mt-3 min-w-0">
                <p className="break-words text-sm font-semibold">{action.label}</p>
                <p
                  className={cn(
                    "mt-0.5 break-words text-xs",
                    action.accent ? "text-primary-foreground/85" : "text-muted-foreground",
                  )}
                >
                  {action.description}
                </p>
              </div>
            </Link>
          );
        })}
      </section>

      <section className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 font-heading text-lg font-semibold tracking-tight">
              <ClipboardList className="size-4 text-brand-plum" aria-hidden="true" />
              Pending production cards ({orders.length})
            </h2>
            <p className="text-xs text-muted-foreground">
              Confirmed and in-production orders for {branch.code} by date, batch color and shelf
              code. Scroll this list for more orders.
            </p>
          </div>
          <Link
            href="/staff/orders?view=production"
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
          <div className="flex max-h-[70vh] min-w-0 flex-col gap-4 overflow-y-auto overscroll-contain pr-1">
            {orders.map((order) => {
              const items = itemsByOrder.get(order.id) ?? [];
              return (
                <div
                  key={order.id}
                  className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
                  style={{ borderTopWidth: 6, borderTopColor: order.slot_color ?? "#D81B7F" }}
                >
                  <div className="flex items-start justify-between gap-3 p-4 pb-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-2xl font-bold">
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
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatManilaDate(order.fulfillment_date)}
                        {order.slot_letter
                          ? ` · ${order.slot_letter} ${order.slot_label ?? ""}`
                          : ""}
                      </p>
                    </div>
                    <Link
                      href={`/staff/orders/${order.id}`}
                      className="inline-flex min-h-10 shrink-0 items-center rounded-lg border border-border px-3 text-xs font-medium hover:bg-secondary"
                    >
                      View
                    </Link>
                  </div>

                  <ul className="border-t border-border/70 px-4 py-3 text-sm">
                    {items.map((item) => (
                      <li key={item.id} className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0">
                        <p className="font-medium">
                          {Number(item.qty)} × {item.product_name_snap} —{" "}
                          {item.variant_name_snap}
                        </p>
                        {item.customization_notes ? (
                          <p className="text-xs text-muted-foreground">
                            {item.customization_notes}
                          </p>
                        ) : null}
                        {item.materials && item.materials.length > 0 ? (
                          <ul className="grid grid-cols-2 gap-x-3 text-xs text-muted-foreground">
                            {item.materials.map((material, index) => (
                              <li key={index}>
                                ☐ {material.name}: {Number(material.qty)}{" "}
                                {material.stock_unit}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            No prefilled materials.
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>

                  {canWork ? (
                    <div className="flex flex-col gap-2 border-t border-border/70 p-4">
                      <p className="text-xs text-muted-foreground">
                        {order.status === "confirmed"
                          ? "Not started yet — start production when work begins, or mark Ready when finished."
                          : "In production — mark Ready when finished (materials are consumed once)."}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {order.status === "confirmed" ? (
                          <form action={setOrderStatusAction}>
                            <input type="hidden" name="order_id" value={order.id} />
                            <input type="hidden" name="return_to" value="/staff/production" />
                            <input type="hidden" name="to" value="in_production" />
                            <button
                              type="submit"
                              className="min-h-12 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
                            >
                              Start production
                            </button>
                          </form>
                        ) : null}
                        <form action={setOrderStatusAction}>
                          <input type="hidden" name="order_id" value={order.id} />
                          <input type="hidden" name="return_to" value="/staff/production" />
                          <input type="hidden" name="to" value="ready" />
                          <button
                            type="submit"
                            className={
                              order.status === "confirmed"
                                ? "min-h-12 rounded-xl border border-border bg-background px-4 text-sm font-medium hover:bg-muted"
                                : "min-h-12 rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground hover:bg-primary-hover"
                            }
                          >
                            {order.status === "confirmed" ? "Mark Ready directly" : "Mark Ready"}
                          </button>
                        </form>
                        <Link
                          href={`/print/order-form?order=${order.id}`}
                          className="inline-flex min-h-12 items-center rounded-xl border border-border px-4 text-sm font-medium hover:bg-secondary"
                        >
                          Order form
                        </Link>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
