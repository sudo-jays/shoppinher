import Link from "next/link";

import { OrderStatusBadge, ProductionStatusBadge } from "@/components/order/order-status-badge";
import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { setOrderStatusAction } from "@/lib/orders/actions";
import { displayName, formatManilaDate } from "@/lib/domain/format";
import type { OrderStatus } from "@/lib/domain/statusGates";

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

export default async function ProductionPage() {
  const { staff, branch } = await requireWorkingBranch();

  const ordersResult = await query<ProductionOrder>(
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
  );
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

  const canWork = staff.roles.some((role) => ["owner", "cashier", "florist"].includes(role));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">Production</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Confirmed orders for {branch.code} by date, batch color and shelf code.
          </p>
        </div>
        <Link
          href="/staff/display"
          className="inline-flex min-h-11 items-center rounded-xl border border-border bg-background px-4 text-sm font-medium"
        >
          Make display pieces
        </Link>
      </div>

      {orders.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
          No confirmed orders waiting for production.
        </div>
      ) : (
        <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start">
        {orders.map((order) => {
          const items = itemsByOrder.get(order.id) ?? [];
          return (
            <div
              key={order.id}
              className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
              style={{ borderTopWidth: 6, borderTopColor: order.slot_color ?? "#D81B7F" }}
            >
              <div className="flex items-start justify-between gap-3 p-4 pb-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-2xl font-bold">{order.shelf_no ?? "—"}</span>
                    <ProductionStatusBadge status={order.status as OrderStatus} />
                    <OrderStatusBadge status={order.status as OrderStatus} />
                    {order.tag_outdated ? (
                      <span className="rounded-full border border-destructive/40 bg-destructive/10 px-2 py-1 text-xs font-semibold text-destructive">
                        Tag outdated
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 font-mono text-xs text-muted-foreground">{order.order_no}</p>
                  <p className="text-sm font-medium">
                    {displayName(order.buyer_name)} · {order.fulfillment_type}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatManilaDate(order.fulfillment_date)}
                    {order.slot_letter ? ` · ${order.slot_letter} ${order.slot_label ?? ""}` : ""}
                  </p>
                </div>
                <Link
                  href={`/staff/orders/${order.id}`}
                  className="inline-flex min-h-10 shrink-0 items-center rounded-lg border border-border px-3 text-xs font-medium"
                >
                  View
                </Link>
              </div>

              <ul className="border-t border-border/70 px-4 py-3 text-sm">
                {items.map((item) => (
                  <li key={item.id} className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0">
                    <p className="font-medium">
                      {Number(item.qty)} × {item.product_name_snap} — {item.variant_name_snap}
                    </p>
                    {item.customization_notes ? (
                      <p className="text-xs text-muted-foreground">{item.customization_notes}</p>
                    ) : null}
                    {item.materials && item.materials.length > 0 ? (
                      <ul className="grid grid-cols-2 gap-x-3 text-xs text-muted-foreground">
                        {item.materials.map((material, index) => (
                          <li key={index}>
                            ☐ {material.name}: {Number(material.qty)} {material.stock_unit}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-muted-foreground">No prefilled materials.</p>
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
                      className="inline-flex min-h-12 items-center rounded-xl border border-border px-4 text-sm font-medium"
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
    </div>
  );
}
