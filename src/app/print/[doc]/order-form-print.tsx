import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";

import type { AuthBranch, AuthStaff } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { displayName, formatManilaDate, isValidIsoDate } from "@/lib/domain/format";
import { serverEnv } from "@/lib/env";
import { recordPrint, wasDocumentPrinted } from "@/lib/print/log";
import { PrintButton } from "./print-button";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface OrderFormOrder {
  id: string;
  order_no: string;
  shelf_no: string | null;
  fulfillment_type: string;
  fulfillment_date: string;
  card_message: string | null;
  special_instructions: string | null;
  branch_id: string;
  branch_code: string;
  buyer_name: string | null;
  recipient_name: string | null;
  slot_letter: string | null;
  slot_label: string | null;
  slot_color: string | null;
  event_note: string | null;
}

interface OrderFormItem {
  id: string;
  order_id: string;
  product_name_snap: string;
  variant_name_snap: string;
  qty: string;
  fulfillment_mode: string;
  customization_notes: string | null;
}

interface OrderFormMaterial {
  order_item_id: string;
  name: string;
  stock_unit: string;
  qty: string;
}

function OrderFormSheet({
  order,
  items,
  materialsByItem,
  optionsByItem,
  references,
  qrSvg,
}: {
  order: OrderFormOrder;
  items: OrderFormItem[];
  materialsByItem: Map<string, OrderFormMaterial[]>;
  optionsByItem: Map<string, string[]>;
  references: { id: string; path: string }[];
  qrSvg: string;
}) {
  return (
    <div className="doc-sheet order-form-sheet">
      <div
        className="doc-batch-band"
        style={{ backgroundColor: order.slot_color ?? "#2563EB" }}
      >
        <span className="text-lg font-bold">{order.slot_letter ?? "A"}</span>
        <span>{order.slot_label ?? ""}</span>
        <span>{formatManilaDate(order.fulfillment_date)}</span>
        <span className="ml-auto font-mono">{order.shelf_no ?? "—"}</span>
      </div>

      <div className="doc-order-head">
        <div>
          <p className="doc-title">PRODUCTION ORDER FORM</p>
          <p className="doc-subtitle">
            {order.order_no} · {order.fulfillment_type.toUpperCase()} · {order.branch_code}
          </p>
          <p className="doc-note">
            {displayName(order.buyer_name)}
            {order.recipient_name ? ` → ${order.recipient_name}` : ""}
          </p>
        </div>
        <div className="doc-qr" dangerouslySetInnerHTML={{ __html: qrSvg }} />
      </div>

      {items.map((item, index) => (
        <div key={item.id} className="doc-item-block">
          <p className="doc-item-title">
            {index + 1}. {item.product_name_snap} — {item.variant_name_snap} ×{" "}
            {Number(item.qty)}{" "}
            <span className="doc-note">({item.fulfillment_mode})</span>
          </p>
          {(optionsByItem.get(item.id) ?? []).length > 0 ? (
            <p className="doc-note">
              Options: {(optionsByItem.get(item.id) ?? []).join(", ")}
            </p>
          ) : null}
          {item.customization_notes ? (
            <p className="doc-note">Customization: {item.customization_notes}</p>
          ) : null}
          <p className="doc-section-title mt-1">Recipe materials</p>
          {(materialsByItem.get(item.id) ?? []).length === 0 ? (
            <p className="doc-note">No materials prefilled.</p>
          ) : (
            <ul className="doc-material-list">
              {(materialsByItem.get(item.id) ?? []).map((material, materialIndex) => (
                <li key={materialIndex}>
                  ☐ {material.name}: {Number(material.qty)} {material.stock_unit}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}

      {references.length > 0 ? (
        <div className="doc-message">
          <p className="doc-section-title">Reference photos</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "4px" }}>
            {references.map((reference) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={reference.id}
                src={`/api/files/${reference.path}`}
                alt="Reference"
                style={{ width: "88px", height: "88px", objectFit: "cover", borderRadius: "4px" }}
              />
            ))}
          </div>
        </div>
      ) : null}
      {order.card_message ? (
        <div className="doc-message">
          <p className="doc-section-title">Card message</p>
          <p className="whitespace-pre-wrap">{order.card_message}</p>
        </div>
      ) : null}
      {order.special_instructions ? (
        <div className="doc-message">
          <p className="doc-section-title">Special instructions</p>
          <p className="whitespace-pre-wrap">{order.special_instructions}</p>
        </div>
      ) : null}
      {order.event_note ? (
        <div className="doc-message">
          <p className="doc-section-title">Internal notes</p>
          <p className="whitespace-pre-wrap">{order.event_note}</p>
        </div>
      ) : null}

      <p className="doc-signoff">Florist sign-off: ______________________ &nbsp; Time: ________</p>
    </div>
  );
}

export async function OrderFormPrint({
  staff,
  branch,
  searchParams,
}: {
  staff: AuthStaff;
  branch: AuthBranch;
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const orderId =
    typeof searchParams.order === "string" && UUID_RE.test(searchParams.order)
      ? searchParams.order
      : null;
  const dateParam =
    typeof searchParams.date === "string" && isValidIsoDate(searchParams.date)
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
  } else {
    values.push(date);
    conditions.push(`to_char(o.fulfillment_date, 'YYYY-MM-DD') = $${values.length}`);
    values.push(branch.id);
    conditions.push(`o.branch_id = $${values.length}`);
    if (slotLetter) {
      values.push(slotLetter);
      conditions.push(`ts.letter = $${values.length}`);
    }
    conditions.push(`o.status in ('confirmed','in_production','ready','out_for_delivery')`);
  }

  const ordersResult = await query<OrderFormOrder>(
    `select o.id, o.order_no, o.shelf_no, o.fulfillment_type,
            to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date,
            o.card_message, o.special_instructions, o.branch_id, b.code as branch_code,
            c.full_name as buyer_name, o.recipient_name,
            ts.letter as slot_letter, ts.label as slot_label, ts.color_hex as slot_color,
            o.internal_notes as event_note
     from orders o
     join branches b on b.id = o.branch_id
     left join customers c on c.id = o.customer_id
     left join time_slots ts on ts.id = o.slot_id
     where ${conditions.join(" and ")}
     order by o.fulfillment_date, ts.sort_order nulls last, o.shelf_no nulls last, o.order_no`,
    values,
  );

  if (orderId) {
    const order = ordersResult.rows[0];
    if (!order) notFound();
    if (!staff.branches.some((b) => b.id === order.branch_id)) notFound();
  }

  const orders = ordersResult.rows;
  const backHref = orderId
    ? `/staff/orders/${orderId}`
    : `/staff/production`;

  if (orders.length === 0) {
    return (
      <div className="min-h-screen bg-neutral-200 py-6 print:bg-white print:py-0">
        <div className="mx-auto flex max-w-lg flex-col gap-3 rounded-xl border border-border bg-background p-5 text-sm">
          <h1 className="font-heading text-lg font-semibold">No order forms to print</h1>
          <p className="text-muted-foreground">
            No confirmed or in-production orders match {date ?? "this selection"} at{" "}
            {branch.code}
            {slotLetter ? ` in slot ${slotLetter}` : ""}.
          </p>
          <Link
            href={backHref}
            className="inline-flex h-10 w-fit items-center rounded-lg border border-border px-4 text-sm font-medium"
          >
            Back
          </Link>
        </div>
      </div>
    );
  }

  const itemsResult = await query<OrderFormItem>(
    `select id, order_id, product_name_snap, variant_name_snap, qty,
            fulfillment_mode, customization_notes
     from order_items
     where order_id = any($1::uuid[]) and voided_at is null
     order by order_id, created_at, id`,
    [orders.map((order) => order.id)],
  );
  const itemsByOrder = new Map<string, OrderFormItem[]>();
  for (const item of itemsResult.rows) {
    const list = itemsByOrder.get(item.order_id) ?? [];
    list.push(item);
    itemsByOrder.set(item.order_id, list);
  }

  const materialsResult = await query<OrderFormMaterial>(
    `select oim.order_item_id, m.name, m.stock_unit, oim.qty
     from order_item_materials oim
     join materials m on m.id = oim.material_id
     join order_items oi on oi.id = oim.order_item_id
     where oi.order_id = any($1::uuid[]) and oi.voided_at is null
     order by oim.order_item_id, m.name`,
    [orders.map((order) => order.id)],
  );
  const materialsByItem = new Map<string, OrderFormMaterial[]>();
  for (const row of materialsResult.rows) {
    const list = materialsByItem.get(row.order_item_id) ?? [];
    list.push(row);
    materialsByItem.set(row.order_item_id, list);
  }

  const optionsResult = await query<{ order_item_id: string; option_name_snap: string }>(
    `select oio.order_item_id, oio.option_name_snap
       from order_item_options oio
       join order_items oi on oi.id = oio.order_item_id
      where oi.order_id = any($1::uuid[]) and oi.voided_at is null
      order by oio.created_at, oio.id`,
    [orders.map((order) => order.id)],
  );
  const optionsByItem = new Map<string, string[]>();
  for (const row of optionsResult.rows) {
    const list = optionsByItem.get(row.order_item_id) ?? [];
    list.push(row.option_name_snap);
    optionsByItem.set(row.order_item_id, list);
  }

  const referencesResult = await query<{ id: string; owner_id: string; path: string }>(
    `select id, owner_id, path from attachments
      where owner_type = 'order' and owner_id = any($1::uuid[]) and kind = 'reference'
      order by created_at`,
    [orders.map((order) => order.id)],
  );
  const referencesByOrder = new Map<string, { id: string; path: string }[]>();
  for (const row of referencesResult.rows) {
    const list = referencesByOrder.get(row.owner_id) ?? [];
    list.push({ id: row.id, path: row.path });
    referencesByOrder.set(row.owner_id, list);
  }

  const printables: { order: OrderFormOrder; qrSvg: string; isReprint: boolean }[] = [];
  const qrCache = new Map<string, string>();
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
    const isReprint = await wasDocumentPrinted("order-form", order.id);
    await recordPrint({
      document: "order-form",
      objectType: "order",
      objectId: order.id,
      copies: 1,
      isReprint,
      printedBy: staff.userId,
      branchId: order.branch_id,
    });
    printables.push({ order, qrSvg: qrCache.get(order.order_no)!, isReprint });
  }

  const allReprints = printables.every((item) => item.isReprint);

  return (
    <div className="min-h-screen bg-neutral-200 py-6 print:bg-white print:py-0">
      <style>{`@page { size: 5.5in 8.5in; margin: 0.25in; }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-2xl flex-wrap items-center gap-3 rounded-xl border border-border bg-background p-4 text-sm">
        <div>
          <h1 className="font-heading text-lg font-semibold">
            Production order form{printables.length === 1 ? "" : "s"}
          </h1>
          <p className="text-muted-foreground">
            {printables.length} form{printables.length === 1 ? "" : "s"} · no prices ·{" "}
            {orderId ? "single order" : `${date}${slotLetter ? ` · slot ${slotLetter}` : ""}`}
            {allReprints ? " · REPRINT" : ""}
          </p>
        </div>
        <div className="ml-auto flex gap-2">
          <PrintButton label="Print order forms" />
          <Link
            href={backHref}
            className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted"
          >
            Back
          </Link>
        </div>
      </div>

      {printables.map(({ order, qrSvg }) => (
        <OrderFormSheet
          key={order.id}
          order={order}
          items={itemsByOrder.get(order.id) ?? []}
          materialsByItem={materialsByItem}
          optionsByItem={optionsByItem}
          references={referencesByOrder.get(order.id) ?? []}
          qrSvg={qrSvg}
        />
      ))}
    </div>
  );
}
