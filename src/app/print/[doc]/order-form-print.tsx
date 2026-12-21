import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";

import { query } from "@/lib/db/server";
import { displayName, formatManilaDate } from "@/lib/domain/format";
import { serverEnv } from "@/lib/env";
import { recordPrint, wasDocumentPrinted } from "@/lib/print/log";
import type { AuthStaff } from "@/lib/auth/session";
import { PrintButton } from "./print-button";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function OrderFormPrint({
  staff,
  searchParams,
}: {
  staff: AuthStaff;
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const orderId = typeof searchParams.order === "string" ? searchParams.order : "";
  if (!UUID_RE.test(orderId)) notFound();

  const orderResult = await query<{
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
    is_custom: boolean | null;
  }>(
    `select o.id, o.order_no, o.shelf_no, o.fulfillment_type,
            to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date,
            o.card_message, o.special_instructions, o.branch_id, b.code as branch_code,
            c.full_name as buyer_name, o.recipient_name,
            ts.letter as slot_letter, ts.label as slot_label, ts.color_hex as slot_color,
            o.internal_notes as event_note, null::boolean as is_custom
     from orders o
     join branches b on b.id = o.branch_id
     left join customers c on c.id = o.customer_id
     left join time_slots ts on ts.id = o.slot_id
     where o.id = $1`,
    [orderId],
  );
  const order = orderResult.rows[0];
  if (!order) notFound();
  if (!staff.branches.some((b) => b.id === order.branch_id)) notFound();

  const itemsResult = await query<{
    id: string;
    product_name_snap: string;
    variant_name_snap: string;
    qty: string;
    fulfillment_mode: string;
    customization_notes: string | null;
  }>(
    `select id, product_name_snap, variant_name_snap, qty, fulfillment_mode, customization_notes
     from order_items where order_id = $1 and voided_at is null order by created_at, id`,
    [orderId],
  );
  const materialsResult = await query<{
    order_item_id: string;
    name: string;
    stock_unit: string;
    qty: string;
  }>(
    `select oim.order_item_id, m.name, m.stock_unit, oim.qty
     from order_item_materials oim
     join materials m on m.id = oim.material_id
     join order_items oi on oi.id = oim.order_item_id
     where oi.order_id = $1 and oi.voided_at is null
     order by oim.order_item_id, m.name`,
    [orderId],
  );
  const materialsByItem = new Map<string, typeof materialsResult.rows>();
  for (const row of materialsResult.rows) {
    const list = materialsByItem.get(row.order_item_id) ?? [];
    list.push(row);
    materialsByItem.set(row.order_item_id, list);
  }

  const isReprint = await wasDocumentPrinted("order-form", orderId);
  await recordPrint({
    document: "order-form",
    objectType: "order",
    objectId: orderId,
    copies: 1,
    isReprint,
    printedBy: staff.userId,
    branchId: order.branch_id,
  });

  const qrSvg = await QRCode.toString(
    `${serverEnv.siteUrl.replace(/\/$/, "")}/q/${order.order_no}`,
    { type: "svg", margin: 0, errorCorrectionLevel: "M" },
  );

  return (
    <div className="min-h-screen bg-neutral-200 py-6 print:bg-white print:py-0">
      <style>{`@page { size: 5.5in 8.5in; margin: 0.25in; }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-2xl flex-wrap items-center gap-3 rounded-xl border border-border bg-background p-4 text-sm">
        <div>
          <h1 className="font-heading text-lg font-semibold">Production order form</h1>
          <p className="text-muted-foreground">
            {order.order_no} · no prices · {isReprint ? "REPRINT" : "First print"}
          </p>
        </div>
        <div className="ml-auto flex gap-2">
          <PrintButton label="Print order form" />
          <Link
            href={`/staff/orders/${order.id}`}
            className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted"
          >
            Back
          </Link>
        </div>
      </div>

      <div className="doc-sheet">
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

        {itemsResult.rows.map((item, index) => (
          <div key={item.id} className="doc-item-block">
            <p className="doc-item-title">
              {index + 1}. {item.product_name_snap} — {item.variant_name_snap} ×{" "}
              {Number(item.qty)}{" "}
              <span className="doc-note">({item.fulfillment_mode})</span>
            </p>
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
    </div>
  );
}
