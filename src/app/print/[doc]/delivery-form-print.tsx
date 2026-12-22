import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";

import type { AuthBranch, AuthStaff } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { formatPeso } from "@/lib/domain/costing";
import { deliveryAddressText, googleMapsUrl, paidStubMessage } from "@/lib/domain/delivery";
import { formatManilaDate, isValidIsoDate } from "@/lib/domain/format";
import { serverEnv } from "@/lib/env";
import { recordPrint, wasDocumentPrinted } from "@/lib/print/log";
import { PrintButton } from "./print-button";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface DeliveryFormOrder {
  order_id: string;
  order_no: string;
  shelf_no: string | null;
  fulfillment_date: string;
  card_message: string | null;
  branch_id: string;
  branch_code: string;
  branch_name: string;
  recipient_name: string | null;
  recipient_mobile: string | null;
  slot_letter: string | null;
  slot_label: string | null;
  slot_color: string | null;
  delivery_id: string | null;
  control_no: string | null;
  carrier_type: string | null;
  courier_name: string | null;
  courier_ref: string | null;
  address_line: string | null;
  barangay: string | null;
  municipality: string | null;
  landmark: string | null;
  lat: string | null;
  lng: string | null;
  cod_amount: string | null;
  rider_fee: string | null;
  rider_pay_status: string | null;
  rider_name: string | null;
  rider_plate: string | null;
  rider_mobile: string | null;
  payout_no: string | null;
  payout_paid_at: Date | string | null;
  paid_by_name: string | null;
  paid_by_email: string | null;
}

interface OrderItemAddon {
  name: string;
  qty: string;
}

interface DeliveryFormItem {
  order_id: string;
  product_name_snap: string;
  variant_name_snap: string;
  qty: string;
  addons: OrderItemAddon[] | null;
}

export async function DeliveryFormPrint({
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
    date = today.rows[0]?.today ?? "";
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
    conditions.push(`d.control_no is not null`);
    conditions.push(`o.status not in ('cancelled','expired')`);
  }

  const ordersResult = await query<DeliveryFormOrder>(
    `select o.id as order_id, o.order_no, o.shelf_no,
            to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date,
            o.card_message, o.branch_id, b.code as branch_code, b.name as branch_name,
            o.recipient_name, o.recipient_mobile,
            ts.letter as slot_letter, ts.label as slot_label, ts.color_hex as slot_color,
            d.id as delivery_id, d.control_no, d.carrier_type, d.courier_name,
            d.courier_ref, d.address_line, d.barangay, d.municipality, d.landmark,
            d.lat, d.lng, d.cod_amount, d.rider_fee, d.rider_pay_status,
            r.full_name as rider_name, r.plate_no as rider_plate, r.mobile as rider_mobile,
            rp.payout_no, rp.paid_at as payout_paid_at,
            sp.full_name as paid_by_name, sp.email as paid_by_email
     from orders o
     join branches b on b.id = o.branch_id
     left join deliveries d on d.order_id = o.id
     left join riders r on r.id = d.rider_id
     left join rider_payouts rp on rp.id = d.rider_payout_id
     left join staff_profiles sp on sp.user_id = rp.paid_by
     left join time_slots ts on ts.id = o.slot_id
     where ${conditions.join(" and ")}
     order by ts.sort_order, o.shelf_no nulls last, o.order_no`,
    values,
  );

  if (orderId) {
    const row = ordersResult.rows[0];
    if (!row) notFound();
    if (!staff.branches.some((item) => item.id === row.branch_id)) notFound();
    if (!row.delivery_id || !row.control_no) {
      return (
        <div className="min-h-screen bg-neutral-200 py-6 print:bg-white print:py-0">
          <div className="mx-auto flex max-w-lg flex-col gap-3 rounded-xl border border-warning/40 bg-warning/5 p-5 text-sm">
            <h1 className="font-heading text-lg font-semibold">Delivery form not ready</h1>
            <p>
              Order <span className="font-mono font-semibold">{row.order_no}</span> has no DL
              control number yet. Assign a rider or third-party courier first — the control number
              is issued on first assignment and printed on the delivery form.
            </p>
            <Link
              href={`/staff/orders/${row.order_id}`}
              className="inline-flex h-10 w-fit items-center rounded-lg border border-border bg-background px-4 text-sm font-medium"
            >
              Back to order
            </Link>
          </div>
        </div>
      );
    }
  }

  const printable = ordersResult.rows.filter((row) => row.delivery_id && row.control_no);

  const backHref = orderId
    ? `/staff/orders/${orderId}`
    : `/staff/dispatch?view=day&date=${encodeURIComponent(date ?? "")}${
        slotLetter ? `&slot=${encodeURIComponent(slotLetter)}` : ""
      }`;

  if (printable.length === 0) {
    return (
      <div className="min-h-screen bg-neutral-200 py-6 print:bg-white print:py-0">
        <div className="mx-auto flex max-w-lg flex-col gap-3 rounded-xl border border-border bg-background p-5 text-sm">
          <h1 className="font-heading text-lg font-semibold">No delivery forms to print</h1>
          <p className="text-muted-foreground">
            No assigned deliveries with a DL control number match {date ?? "this selection"} at{" "}
            {branch.code}
            {slotLetter ? ` in slot ${slotLetter}` : ""}.
          </p>
          <Link
            href={backHref}
            className="inline-flex h-10 w-fit items-center rounded-lg border border-border px-4 text-sm font-medium"
          >
            Back to dispatch
          </Link>
        </div>
      </div>
    );
  }

  const itemsResult = await query<DeliveryFormItem>(
    `select oi.order_id, oi.product_name_snap, oi.variant_name_snap, oi.qty,
            coalesce(
              json_agg(json_build_object('name', p.name || ' — ' || v.name, 'qty', a.qty)
                       order by p.name, v.name)
              filter (where a.id is not null),
              '[]'
            ) as addons
     from order_items oi
     left join order_item_addons a on a.order_item_id = oi.id
     left join product_variants v on v.id = a.addon_variant_id
     left join products p on p.id = v.product_id
     where oi.order_id = any($1::uuid[]) and oi.voided_at is null
     group by oi.id
     order by oi.order_id, oi.created_at, oi.id`,
    [printable.map((row) => row.order_id)],
  );
  const itemsByOrder = new Map<string, string[]>();
  for (const item of itemsResult.rows) {
    const addonText = (item.addons ?? [])
      .map((addon) => ` + ${Number(addon.qty)}× ${addon.name}`)
      .join("");
    const summary = `${Number(item.qty)}× ${item.product_name_snap} — ${item.variant_name_snap}${addonText}`;
    const list = itemsByOrder.get(item.order_id) ?? [];
    list.push(summary);
    itemsByOrder.set(item.order_id, list);
  }

  const dlQrCache = new Map<string, string>();
  const mapsQrCache = new Map<string, string>();
  const sheets: {
    row: DeliveryFormOrder;
    controlNo: string;
    dlQr: string;
    mapsQr: string | null;
    items: string[];
  }[] = [];

  for (const row of printable) {
    const controlNo = row.control_no!;
    if (!dlQrCache.has(controlNo)) {
      dlQrCache.set(
        controlNo,
        await QRCode.toString(`${serverEnv.siteUrl.replace(/\/$/, "")}/q/${controlNo}`, {
          type: "svg",
          margin: 0,
          errorCorrectionLevel: "M",
        }),
      );
    }
    const mapsUrl = googleMapsUrl(row.lat, row.lng);
    let mapsQr: string | null = null;
    if (mapsUrl) {
      if (!mapsQrCache.has(mapsUrl)) {
        mapsQrCache.set(
          mapsUrl,
          await QRCode.toString(mapsUrl, { type: "svg", margin: 0, errorCorrectionLevel: "M" }),
        );
      }
      mapsQr = mapsQrCache.get(mapsUrl) ?? null;
    }

    const isReprint = await wasDocumentPrinted("delivery-form", row.order_id);
    await recordPrint({
      document: "delivery-form",
      objectType: "order",
      objectId: row.order_id,
      copies: 1,
      isReprint,
      printedBy: staff.userId,
      branchId: row.branch_id,
    });

    sheets.push({
      row,
      controlNo,
      dlQr: dlQrCache.get(controlNo)!,
      mapsQr,
      items: itemsByOrder.get(row.order_id) ?? [],
    });
  }

  return (
    <div className="min-h-screen bg-neutral-200 py-6 print:bg-white print:py-0">
      <style>{`@page { size: 5.5in 8.5in; margin: 0.25in; }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-3xl flex-wrap items-center gap-3 rounded-xl border border-border bg-background p-4 text-sm">
        <div>
          <h1 className="font-heading text-lg font-semibold">
            Delivery form{sheets.length > 1 ? "s" : ""} + rider claim stub
          </h1>
          <p className="text-muted-foreground">
            {sheets.length} form(s) · half-letter · {branch.code} ·{" "}
            {orderId ? "single order" : date} {slotLetter ? `· slot ${slotLetter}` : ""}
          </p>
        </div>
        <div className="ml-auto flex gap-2">
          <PrintButton label="Print delivery forms" />
          <Link
            href={backHref}
            className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted"
          >
            Back
          </Link>
        </div>
      </div>

      <div className="print-root">
        {sheets.map(({ row, controlNo, dlQr, mapsQr, items }) => {
          const paid = row.rider_pay_status === "paid";
          const address = deliveryAddressText({
            addressLine: row.address_line,
            barangay: row.barangay,
            municipality: row.municipality,
          });
          const riderLine =
            row.carrier_type === "rider"
              ? [row.rider_name ?? "Rider", row.rider_plate, row.rider_mobile]
                  .filter(Boolean)
                  .join(" • ")
              : [row.courier_name ?? "Courier", row.courier_ref].filter(Boolean).join(" • ");
          const feeLabel =
            row.carrier_type === "rider" ? "Delivery fee due to rider" : "Courier fee";
          return (
            <div key={row.order_id} className="doc-sheet delivery-sheet">
              <div className="delivery-copy">
                <p className="delivery-copy-title">DELIVERY COPY (return to shop)</p>
                <div className="delivery-head">
                  <div className="delivery-head-text">
                    <p className="doc-shop-name">
                      Shoppinher • {row.branch_code}
                    </p>
                    <p>
                      <strong>Order {row.order_no}</strong> · Batch {row.slot_letter ?? "A"}{" "}
                      {row.slot_label ?? ""} · {formatManilaDate(row.fulfillment_date)}
                    </p>
                    <p>
                      Shelf code: <strong>{row.shelf_no ?? "—"}</strong>
                    </p>
                  </div>
                  <div className="delivery-dl">
                    <p className="delivery-dl-code">{controlNo}</p>
                    <div
                      className="doc-qr"
                      dangerouslySetInnerHTML={{ __html: dlQr }}
                    />
                  </div>
                </div>

                <div className="delivery-address-row">
                  <div className="delivery-address-text">
                    <p>
                      <strong>RECIPIENT:</strong> {row.recipient_name ?? "—"}{" "}
                      {row.recipient_mobile ?? ""}
                    </p>
                    <p>
                      <strong>ADDRESS:</strong> {address || "—"}
                    </p>
                    <p>
                      <strong>LANDMARK:</strong> {row.landmark ?? "—"}
                    </p>
                  </div>
                  {mapsQr ? (
                    <div className="delivery-map-qr">
                      <div
                        className="doc-qr"
                        dangerouslySetInnerHTML={{ __html: mapsQr }}
                      />
                      <p>Map pin</p>
                    </div>
                  ) : null}
                </div>

                <p className="delivery-items">
                  <strong>ITEMS:</strong>{" "}
                  {items.length > 0 ? items.join(" • ") : "—"}
                </p>
                <p>
                  <strong>CARD MESSAGE:</strong> {row.card_message ? "attached" : "—"}
                </p>
                <p className="delivery-cod">
                  <strong>COLLECT FROM RECIPIENT:</strong>{" "}
                  <span>{formatPeso(Number(row.cod_amount ?? 0))}</span>
                </p>
                <p>
                  <strong>{row.carrier_type === "courier" ? "COURIER" : "RIDER"}:</strong>{" "}
                  {riderLine || "—"}
                </p>
                <p className="delivery-received">
                  Received by: ______________________ Time: _______ Sign: ______________
                </p>
              </div>

              <div className="delivery-cut">✂ cut here</div>

              <div className="delivery-stub">
                <div className="delivery-stub-head">
                  <div>
                    <p className="doc-section-title">RIDER CLAIM STUB</p>
                    <p className="delivery-stub-code">{controlNo}</p>
                  </div>
                  <div
                    className="doc-qr"
                    dangerouslySetInnerHTML={{ __html: dlQr }}
                  />
                </div>
                <p>
                  Date: {formatManilaDate(row.fulfillment_date)} · Rider:{" "}
                  {row.rider_name ?? row.courier_name ?? "—"} · Plate:{" "}
                  {row.rider_plate ?? "—"}
                </p>
                <p className="delivery-fee">
                  <strong>
                    {feeLabel}: {formatPeso(Number(row.rider_fee ?? 0))}
                  </strong>
                </p>
                {paid ? (
                  <p className="delivery-paid-stamp">
                    {paidStubMessage({
                      paidAt: row.payout_paid_at,
                      paidBy: row.paid_by_name ?? row.paid_by_email,
                    })}
                    {row.payout_no ? ` · ${row.payout_no}` : ""}
                  </p>
                ) : (
                  <p>
                    PAID ☐ &nbsp; Date: __________ &nbsp; Paid by: __________ &nbsp; Rider
                    sign: ____________
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
