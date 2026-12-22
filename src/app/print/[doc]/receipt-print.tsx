import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import QRCode from "qrcode";

import { query } from "@/lib/db/server";
import { hasAdminAccess } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
import { formatManilaDateTime } from "@/lib/domain/format";
import { serverEnv } from "@/lib/env";
import { recordPrint, wasDocumentPrinted } from "@/lib/print/log";
import { readShopProfile } from "@/lib/settings/read";
import type { AuthStaff } from "@/lib/auth/session";
import { PrintButton } from "./print-button";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function ReceiptPrint({
  staff,
  searchParams,
}: {
  staff: AuthStaff;
  searchParams: Record<string, string | string[] | undefined>;
}) {
  if (!hasAdminAccess(staff.roles)) redirect("/staff");
  const orderId = typeof searchParams.order === "string" ? searchParams.order : "";
  if (!UUID_RE.test(orderId)) notFound();

  const orderResult = await query<{
    id: string;
    order_no: string;
    source: string;
    status: string;
    fulfillment_type: string;
    fulfillment_date: string;
    created_at: Date | string;
    subtotal: string;
    discount_total: string;
    delivery_fee: string;
    delivery_fee_status: string;
    other_charges: string;
    total: string;
    amount_paid: string;
    balance: string;
    rider_collect_due: string;
    tracking_token: string;
    branch_id: string;
    branch_code: string;
    buyer_name: string | null;
    slot_letter: string | null;
    slot_label: string | null;
    cashier_email: string | null;
  }>(
    `select o.id, o.order_no, o.source, o.status, o.fulfillment_type,
            to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date, o.created_at,
            o.subtotal, o.discount_total, o.delivery_fee, o.delivery_fee_status,
            o.other_charges, o.total, o.amount_paid, o.balance, o.rider_collect_due,
            o.tracking_token,
            o.branch_id, b.code as branch_code, c.full_name as buyer_name,
            ts.letter as slot_letter, ts.label as slot_label,
            sp.email as cashier_email
     from orders o
     join branches b on b.id = o.branch_id
     left join customers c on c.id = o.customer_id
     left join time_slots ts on ts.id = o.slot_id
     left join staff_profiles sp on sp.user_id = o.created_by
     where o.id = $1`,
    [orderId],
  );
  const order = orderResult.rows[0];
  if (!order) notFound();
  if (!staff.branches.some((b) => b.id === order.branch_id)) notFound();

  const [itemsResult, paymentsResult, profile] = await Promise.all([
    query<{
      product_name_snap: string;
      variant_name_snap: string;
      qty: string;
      unit_price: string;
      catalog_price: string;
      line_total: string;
      override_reason: string | null;
    }>(
      `select product_name_snap, variant_name_snap, qty, unit_price, catalog_price, line_total, override_reason
       from order_items where order_id = $1 and voided_at is null order by created_at, id`,
      [orderId],
    ),
    query<{ payment_no: string; method_name: string; amount: string; reference_no: string | null; kind: string }>(
      `select p.payment_no, pm.name as method_name, p.amount, p.reference_no, p.kind
       from payments p join payment_methods pm on pm.id = p.method_id
       where p.order_id = $1 and p.status = 'verified' order by p.paid_at, p.created_at`,
      [orderId],
    ),
    readShopProfile(),
  ]);

  const isReprint = await wasDocumentPrinted("receipt", orderId);
  await recordPrint({
    document: "receipt",
    objectType: "order",
    objectId: orderId,
    copies: 1,
    isReprint,
    printedBy: staff.userId,
    branchId: order.branch_id,
  });

  const trackerUrl = serverEnv.trackerUrlForToken(order.tracking_token);
  const qrSvg = await QRCode.toString(trackerUrl, {
    type: "svg",
    margin: 0,
    errorCorrectionLevel: "M",
  });

  return (
    <div className="min-h-screen bg-neutral-200 py-6 print:bg-white print:py-0">
      <style>{`@page { size: 5.5in 8.5in; margin: 0.25in; }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-2xl flex-wrap items-center gap-3 rounded-xl border border-border bg-background p-4 text-sm">
        <div>
          <h1 className="font-heading text-lg font-semibold">Acknowledgement Receipt</h1>
          <p className="text-muted-foreground">
            {order.order_no} · {isReprint ? "REPRINT" : "First print"}
          </p>
        </div>
        <div className="ml-auto flex gap-2">
          <PrintButton label="Print receipt" />
          <Link
            href={`/staff/orders/${order.id}`}
            className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted"
          >
            Back
          </Link>
        </div>
      </div>

      <div className="doc-sheet">
        <div className="doc-header">
          <Image
            src="/brand/shoppinher-logo.jpg"
            alt=""
            width={56}
            height={56}
            unoptimized
            className="size-12 rounded-full object-cover"
          />
          <div>
            <p className="doc-shop-name">{profile.name}</p>
            {profile.address ? <p>{profile.address}</p> : null}
            {profile.phone ? <p>{profile.phone}</p> : null}
          </div>
          <div className="doc-qr" dangerouslySetInnerHTML={{ __html: qrSvg }} />
        </div>

        <h2 className="doc-title">ACKNOWLEDGEMENT RECEIPT</h2>
        <p className="doc-subtitle">This is not an official receipt.</p>

        <div className="doc-meta">
          <p>
            <strong>Order No.:</strong> {order.order_no}
          </p>
          <p>
            <strong>Tracking code:</strong>{" "}
            <span className="font-mono font-bold">{order.tracking_token}</span>
          </p>
          <p>
            <strong>Track online:</strong> <span className="break-all">{trackerUrl}</span>
          </p>
          <p>
            <strong>Date:</strong> {formatManilaDateTime(order.created_at)}
          </p>
          <p>
            <strong>Cashier:</strong> {order.cashier_email ?? "—"}
          </p>
          <p>
            <strong>Source:</strong> {order.source}
          </p>
          <p>
            <strong>Customer:</strong> {order.buyer_name ?? "—"}
          </p>
          <p>
            <strong>Fulfillment:</strong> {order.fulfillment_type} ·{" "}
            {order.fulfillment_date}
            {order.slot_letter ? ` · Slot ${order.slot_letter} (${order.slot_label ?? ""})` : ""} ·{" "}
            {order.branch_code}
          </p>
        </div>

        <table className="doc-table">
          <thead>
            <tr>
              <th>Item</th>
              <th className="text-right">Qty</th>
              <th className="text-right">Price</th>
              <th className="text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {itemsResult.rows.map((item, index) => (
              <tr key={index}>
                <td>
                  {item.product_name_snap} — {item.variant_name_snap}
                  {item.override_reason ? (
                    <span className="doc-note">
                      {" "}
                      (override: {item.override_reason}; catalog{" "}
                      {formatPeso(Number(item.catalog_price))})
                    </span>
                  ) : null}
                </td>
                <td className="text-right">{Number(item.qty)}</td>
                <td className="text-right">{formatPeso(Number(item.unit_price))}</td>
                <td className="text-right">{formatPeso(Number(item.line_total))}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="doc-totals">
          <p>
            <span>Subtotal</span>
            <span>{formatPeso(Number(order.subtotal))}</span>
          </p>
          <p>
            <span>Discount</span>
            <span>−{formatPeso(Number(order.discount_total))}</span>
          </p>
          <p>
            <span>Delivery fee ({order.delivery_fee_status})</span>
            <span>
              {order.delivery_fee_status === "set"
                ? formatPeso(Number(order.delivery_fee))
                : "—"}
            </span>
          </p>
          <p>
            <span>Other charges</span>
            <span>{formatPeso(Number(order.other_charges))}</span>
          </p>
          <p className="doc-total-row">
            <span>Total</span>
            <span>{formatPeso(Number(order.total))}</span>
          </p>
          <p>
            <span>Paid</span>
            <span>
              {formatPeso(Number(order.amount_paid) + Number(order.rider_collect_due))}
            </span>
          </p>
          {Number(order.rider_collect_due) > 0 ? (
            <p className="doc-note">
              Includes cash paid to rider {formatPeso(Number(order.rider_collect_due))}
            </p>
          ) : null}
          <p className="doc-total-row">
            <span>Balance</span>
            <span>{formatPeso(Number(order.balance))}</span>
          </p>
        </div>

        <div className="doc-payments">
          <p className="doc-section-title">Payments</p>
          {paymentsResult.rows.length === 0 ? (
            <p>No verified payments.</p>
          ) : (
            paymentsResult.rows.map((payment, index) => (
              <p key={index}>
                {payment.kind === "refund" ? "−" : ""}
                {formatPeso(Number(payment.amount))} · {payment.method_name}
                {payment.reference_no ? ` · Ref ${payment.reference_no}` : ""} ·{" "}
                {payment.payment_no}
              </p>
            ))
          )}
        </div>

        <p className="doc-footer">
          Policies: Please check bouquet freshness on pickup/delivery. Flower substitution of equal
          or greater value may apply. Delivery/refund policies apply. Thank you for choosing{" "}
          {profile.name}!
        </p>
      </div>
    </div>
  );
}
