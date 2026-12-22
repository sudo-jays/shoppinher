import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";

import { query } from "@/lib/db/server";
import { formatPeso } from "@/lib/domain/costing";
import { displayName, formatManilaDate } from "@/lib/domain/format";
import { serverEnv } from "@/lib/env";
import { recordOrderTagPrint } from "@/lib/print/log";
import type { AuthBranch, AuthStaff } from "@/lib/auth/session";
import { PrintButton } from "./print-button";

interface TagOrder {
  id: string;
  order_no: string;
  shelf_no: string | null;
  fulfillment_type: string;
  fulfillment_date: string;
  balance: string;
  branch_id: string;
  buyer_name: string | null;
  recipient_name: string | null;
  branch_code: string;
  slot_letter: string | null;
  slot_label: string | null;
  slot_color: string | null;
}

interface TagItem {
  order_id: string;
  product_name_snap: string;
  variant_name_snap: string;
  qty: string;
}

export async function TagsPrint({
  staff,
  branch,
  searchParams,
}: {
  staff: AuthStaff;
  branch: AuthBranch;
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const orderId =
    typeof searchParams.order === "string" &&
    /^[0-9a-f-]{36}$/i.test(searchParams.order)
      ? searchParams.order
      : null;
  const dateParam =
    typeof searchParams.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.date)
      ? searchParams.date
      : null;
  const slotLetter =
    typeof searchParams.slot === "string" && /^[A-Z]$/.test(searchParams.slot)
      ? searchParams.slot
      : null;

  let date = dateParam;
  if (!orderId && !date) {
    const today = await query<{ today: string }>(
      `select to_char(now() at time zone 'Asia/Manila', 'YYYY-MM-DD') as today`,
    );
    date = today.rows[0]?.today ?? null;
  }

  const values: unknown[] = [];
  const conditions: string[] = [];
  if (orderId) {
    values.push(orderId);
    conditions.push(`o.id = $${values.length}`);
    const accessibleBranchIds = staff.branches.filter((b) => b.isActive).map((b) => b.id);
    values.push(accessibleBranchIds);
    conditions.push(`o.branch_id = any($${values.length}::uuid[])`);
  } else {
    values.push(date);
    conditions.push(`o.fulfillment_date = $${values.length}::date`);
    values.push(branch.id);
    conditions.push(`o.branch_id = $${values.length}`);
    if (slotLetter) {
      values.push(slotLetter);
      conditions.push(`ts.letter = $${values.length}`);
    }
  }
  conditions.push(`o.status not in ('cancelled','expired')`);
  // Bulk date printing still requires a shelf code to sort/identify tags;
  // single-order printing repairs a missing shelf code below instead of 404ing.
  if (!orderId) conditions.push(`o.shelf_no is not null`);

  const ordersResult = await query<TagOrder>(
    `select o.id, o.order_no, o.shelf_no, o.fulfillment_type,
            to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date, o.balance,
            o.branch_id, c.full_name as buyer_name, o.recipient_name, b.code as branch_code,
            ts.letter as slot_letter, ts.label as slot_label, ts.color_hex as slot_color
     from orders o
     join branches b on b.id = o.branch_id
     left join customers c on c.id = o.customer_id
     left join time_slots ts on ts.id = o.slot_id
     where ${conditions.join(" and ")}
     order by o.fulfillment_date, ts.sort_order, o.shelf_no`,
    values,
  );
  const orders = ordersResult.rows;
  if (orderId && orders.length === 0) notFound();
  if (orderId && orders[0] && !orders[0].shelf_no) {
    // Defensive repair for legacy/imported orders that bypassed the DB trigger.
    const assigned = await query<{ shelf_no: string | null }>(
      `select public.assign_shelf_code($1) as shelf_no`,
      [orderId],
    );
    orders[0].shelf_no = assigned.rows[0]?.shelf_no ?? "—";
  }

  const itemsResult = await query<TagItem>(
    `select order_id, product_name_snap, variant_name_snap, qty
     from order_items where order_id = any($1::uuid[]) and voided_at is null
     order by order_id, created_at, id`,
    [orders.map((o) => o.id)],
  );
  const itemsByOrder = new Map<string, TagItem[]>();
  for (const item of itemsResult.rows) {
    const list = itemsByOrder.get(item.order_id) ?? [];
    list.push(item);
    itemsByOrder.set(item.order_id, list);
  }

  // Log prints and mark tags printed.
  for (const order of orders) {
    await recordOrderTagPrint(order.id, staff.userId, order.branch_id);
  }

  const qrCache = new Map<string, string>();
  interface TagEntry {
    key: string;
    order: TagOrder;
    qrSvg: string;
    itemIndex: number;
    itemTotal: number;
    item: TagItem;
  }
  const tags: TagEntry[] = [];
  for (const order of orders) {
    if (!qrCache.has(order.order_no)) {
      qrCache.set(
        order.order_no,
        await QRCode.toString(
          `${serverEnv.siteUrl.replace(/\/$/, "")}/q/${order.order_no}`,
          { type: "svg", margin: 0, errorCorrectionLevel: "M" },
        ),
      );
    }
    const items = itemsByOrder.get(order.id) ?? [];
    items.forEach((item, index) => {
      tags.push({
        key: `${order.id}-${index}`,
        order,
        qrSvg: qrCache.get(order.order_no)!,
        itemIndex: index + 1,
        itemTotal: items.length,
        item,
      });
    });
  }

  const sheets: (typeof tags)[] = [];
  for (let i = 0; i < tags.length; i += 8) sheets.push(tags.slice(i, i + 8));
  if (sheets.length === 0) sheets.push([]);

  const backHref = orderId ? `/staff/orders/${orderId}` : "/staff/orders";

  return (
    <div className="min-h-screen bg-neutral-200 py-6 print:bg-white print:py-0">
      <style>{`@page { size: 5.5in 8.5in; margin: 0.25in; }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-4xl flex-wrap items-center gap-3 rounded-xl border border-border bg-background p-4 text-sm">
        <div>
          <h1 className="font-heading text-lg font-semibold">Order tags</h1>
          <p className="text-muted-foreground">
            8 tags per half-letter sheet (2 × 4) · {tags.length} tag(s) ·{" "}
            {orderId ? "single order" : date}
          </p>
        </div>
        <div className="ml-auto flex gap-2">
          <PrintButton label="Print tags" />
          <Link
            href={backHref}
            className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted"
          >
            Back
          </Link>
        </div>
      </div>

      <div className="print-root">
        {sheets.map((sheet, sheetIndex) => (
          <div key={sheetIndex} className="tag-sheet">
            <div className="tag-grid">
              {sheet.length === 0 ? (
                <p className="col-span-2 p-4 text-sm text-muted-foreground">
                  No orders with shelf codes match this selection.
                </p>
              ) : (
                sheet.map((tag) => (
                  <div key={tag.key} className="tag">
                    <div
                      className="tag-band"
                      style={{ backgroundColor: tag.order.slot_color ?? "#2563EB" }}
                    >
                      <span className="tag-band-letter">
                        {tag.order.slot_letter ?? "A"}
                      </span>
                      <span className="tag-band-slot">
                        {tag.order.slot_label ?? ""}
                      </span>
                      <span className="tag-band-date">
                        {formatManilaDate(tag.order.fulfillment_date)}
                      </span>
                    </div>
                    <div className="tag-body">
                      <div className="tag-left">
                        <p className="tag-shelf">{tag.order.shelf_no}</p>
                        <p className="tag-order-no">{tag.order.order_no}</p>
                        <p className="tag-type">
                          <span className="tag-type-box">
                            {tag.order.fulfillment_type.toUpperCase()}
                          </span>{" "}
                          {tag.order.branch_code}
                        </p>
                        <p className="tag-names">
                          {displayName(tag.order.buyer_name)}
                          {tag.order.fulfillment_type === "delivery" &&
                          tag.order.recipient_name
                            ? ` → ${tag.order.recipient_name}`
                            : ""}
                        </p>
                        <p className="tag-item">
                          Item {tag.itemIndex}/{tag.itemTotal} · {tag.item.product_name_snap} —{" "}
                          {tag.item.variant_name_snap} · qty {Number(tag.item.qty)}
                        </p>
                        <p className="tag-balance">
                          BAL {formatPeso(Number(tag.order.balance))}
                        </p>
                      </div>
                      <div
                        className="tag-qr"
                        dangerouslySetInnerHTML={{ __html: tag.qrSvg }}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
