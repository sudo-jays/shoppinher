import Link from "next/link";
import { notFound } from "next/navigation";
import { Banknote, CheckCircle2, MapPin, ScanLine } from "lucide-react";

import { BackButton } from "@/components/back-button";
import { PageNotice, firstParam } from "@/components/page-notice";
import { query } from "@/lib/db/server";
import { formatPeso } from "@/lib/domain/costing";
import { deliveryAddressText, googleMapsUrl } from "@/lib/domain/delivery";
import { formatManilaDate, formatManilaDateTime } from "@/lib/domain/format";
import { paymentIntentLabel, type PaymentIntent } from "@/lib/domain/paymentIntent";
import { remittanceStatusLabel } from "@/lib/domain/rider";
import {
  riderAcceptFeeAction,
  riderRequestFeeChangeAction,
  riderStartDeliveryAction,
} from "@/lib/rider/actions";
import { requireRider } from "@/lib/rider/session";
import { MarkDeliveredForm } from "./delivery-actions";

export const instant = false;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface DetailRow {
  order_id: string;
  order_no: string;
  order_status: string;
  fulfillment_type: string;
  fulfillment_date: string;
  balance: string;
  total: string;
  amount_paid: string;
  recipient_name: string | null;
  recipient_mobile: string | null;
  card_message: string | null;
  special_instructions: string | null;
  payment_intent: PaymentIntent;
  delivery_fee_status: string;
  slot_letter: string | null;
  slot_label: string | null;
  slot_color: string | null;
  branch_code: string;
  delivery_id: string;
  control_no: string | null;
  carrier_type: string | null;
  rider_id: string | null;
  delivery_status: string;
  address_line: string | null;
  barangay: string | null;
  municipality: string | null;
  landmark: string | null;
  lat: string | null;
  lng: string | null;
  cod_amount: string;
  rider_fee: string;
  rider_fee_status: string;
  rider_fee_proposed: string | null;
  rider_fee_note: string | null;
  rider_fee_accepted_at: Date | string | null;
  rider_pay_status: string;
  collected_amount: string;
  delivered_at: Date | string | null;
  received_by: string | null;
}

export default async function RiderDeliveryDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const rider = await requireRider();
  const { id } = await params;
  const queryParams = await searchParams;
  if (!UUID_RE.test(id)) notFound();

  const detailResult = await query<DetailRow>(
    `select o.id as order_id, o.order_no, o.status as order_status, o.fulfillment_type,
            to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date,
            o.balance, o.total, o.amount_paid, o.recipient_name, o.recipient_mobile,
            o.card_message, o.special_instructions, o.payment_intent, o.delivery_fee_status,
            ts.letter as slot_letter, ts.label as slot_label, ts.color_hex as slot_color,
            b.code as branch_code,
            d.id as delivery_id, d.control_no, d.carrier_type, d.rider_id,
            d.status as delivery_status, d.address_line, d.barangay, d.municipality,
            d.landmark, d.lat, d.lng, d.cod_amount, d.rider_fee,
            d.rider_fee_status, d.rider_fee_proposed, d.rider_fee_note,
            d.rider_fee_accepted_at, d.rider_pay_status,
            d.collected_amount, d.delivered_at, d.received_by
       from orders o
       join deliveries d on d.order_id = o.id
       join branches b on b.id = o.branch_id
       left join time_slots ts on ts.id = o.slot_id
      where o.id = $1`,
    [id],
  );
  const detail = detailResult.rows[0];
  if (!detail) notFound();
  if (
    detail.fulfillment_type !== "delivery" ||
    detail.carrier_type !== "rider" ||
    detail.rider_id !== rider.riderId
  ) {
    notFound();
  }

  const [itemsResult, proofsResult, remittancesResult] = await Promise.all([
    query<{
      id: string;
      product_name_snap: string;
      variant_name_snap: string;
      qty: string;
      customization_notes: string | null;
    }>(
      `select id, product_name_snap, variant_name_snap, qty, customization_notes
         from order_items where order_id = $1 and voided_at is null order by created_at, id`,
      [id],
    ),
    query<{ id: string; path: string }>(
      `select id, path from attachments
        where owner_type = 'delivery' and owner_id = $1 and kind = 'delivery_proof'
        order by created_at`,
      [detail.delivery_id],
    ),
    query<{
      remittance_id: string;
      remittance_no: string;
      status: string;
      amount: string;
      method_name: string;
      recipient_name: string | null;
      submitted_at: Date | string;
      verified_at: Date | string | null;
      rejection_reason: string | null;
      reference_no: string | null;
    }>(
      `select r.id as remittance_id, r.remittance_no, r.status, ri.amount,
              pm.name as method_name, sp.full_name as recipient_name,
              r.submitted_at, r.verified_at, r.rejection_reason, r.reference_no
         from rider_remittance_items ri
         join rider_remittances r on r.id = ri.remittance_id
         join payment_methods pm on pm.id = r.method_id
         left join staff_profiles sp on sp.user_id = r.recipient_staff_id
        where ri.delivery_id = $1
        order by r.submitted_at desc`,
      [detail.delivery_id],
    ),
  ]);

  const address = deliveryAddressText({
    addressLine: detail.address_line,
    barangay: detail.barangay,
    municipality: detail.municipality,
  });
  const mapUrl = googleMapsUrl(detail.lat, detail.lng);
  const balance = Number(detail.balance);
  const collected = Number(detail.collected_amount);
  const riderFee = Number(detail.rider_fee);
  const feeProposed =
    detail.rider_fee_proposed === null ? null : Number(detail.rider_fee_proposed);
  const feeAccepted = detail.rider_fee_status === "accepted";
  const feeChangeRequested = detail.rider_fee_status === "change_requested";
  const canChangeFee = !["out_for_delivery", "delivered"].includes(detail.delivery_status) &&
    !["completed", "cancelled", "expired"].includes(detail.order_status);
  const latestRemittance = remittancesResult.rows[0] ?? null;
  const waitingRemittance = latestRemittance?.status === "submitted";

  return (
    <div className="flex flex-col gap-4">
      <BackButton href="/rider/deliveries" label="Deliveries" />

      <PageNotice notice={firstParam(queryParams.notice)} error={firstParam(queryParams.error)} />

      <section
        className="rounded-2xl border border-border bg-card p-4 shadow-sm"
        style={{ borderTopWidth: 6, borderTopColor: detail.slot_color ?? "#D81B7F" }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-sm font-semibold text-brand-plum-strong">
              {detail.order_no}
            </p>
            <h1 className="mt-0.5 text-xl font-semibold">
              {detail.recipient_name ?? "Recipient"}
            </h1>
            {detail.recipient_mobile ? (
              <p className="text-sm text-muted-foreground">{detail.recipient_mobile}</p>
            ) : null}
          </div>
          <div className="flex flex-col items-end gap-1">
            <span
              className={
                detail.order_status === "completed"
                  ? "rounded-full border border-success/40 bg-success/10 px-2.5 py-1 text-xs font-semibold text-success"
                  : detail.order_status === "out_for_delivery"
                    ? "rounded-full border border-info/40 bg-info/10 px-2.5 py-1 text-xs font-semibold text-info"
                    : "rounded-full border border-warning/40 bg-warning/10 px-2.5 py-1 text-xs font-semibold text-warning"
              }
            >
              {detail.order_status === "completed"
                ? "Delivered"
                : detail.order_status === "out_for_delivery"
                  ? "Out for delivery"
                  : detail.order_status.replaceAll("_", " ")}
            </span>
            {detail.control_no ? (
              <span className="font-mono text-[11px] text-muted-foreground">
                {detail.control_no}
              </span>
            ) : null}
          </div>
        </div>

        <div className="mt-3 flex flex-col gap-2 text-sm">
          <p>{address || "No address saved"}</p>
          {detail.landmark ? (
            <p className="text-muted-foreground">Landmark: {detail.landmark}</p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            {formatManilaDate(detail.fulfillment_date)}
            {detail.slot_letter ? ` · Slot ${detail.slot_letter} (${detail.slot_label ?? ""})` : ""}
            {" · "}
            {detail.branch_code}
          </p>
          {detail.order_status !== "completed" ? (
            <p className="rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs">
              Customer payment preference:{" "}
              <strong>{paymentIntentLabel(detail.payment_intent)}</strong>
              {detail.payment_intent === "cash_on_delivery" && balance > 0
                ? ` — collect ${formatPeso(balance)} in cash on delivery.`
                : ""}
            </p>
          ) : null}
          {mapUrl ? (
            <a
              href={mapUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-sm font-medium text-brand-plum"
            >
              <MapPin className="size-4" aria-hidden="true" />
              Open map pin
            </a>
          ) : null}
        </div>

        <ul className="mt-3 flex flex-col gap-1.5 border-t border-border pt-3 text-sm">
          {itemsResult.rows.map((item) => (
            <li key={item.id}>
              <span className="font-medium">
                {Number(item.qty)}× {item.product_name_snap} — {item.variant_name_snap}
              </span>
              {item.customization_notes ? (
                <span className="block text-xs text-muted-foreground">
                  {item.customization_notes}
                </span>
              ) : null}
            </li>
          ))}
        </ul>

        {detail.card_message ? (
          <p className="mt-3 rounded-xl bg-muted/60 px-3 py-2 text-xs">
            <span className="font-semibold">Card message:</span> {detail.card_message}
          </p>
        ) : null}
        {detail.special_instructions ? (
          <p className="mt-2 rounded-xl bg-muted/60 px-3 py-2 text-xs">
            <span className="font-semibold">Instructions:</span> {detail.special_instructions}
          </p>
        ) : null}

        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 border-t border-border pt-3 text-sm">
          <dt className="text-muted-foreground">
            {detail.order_status === "completed" ? "Cash collected" : "Collect from customer"}
          </dt>
          <dd className="text-right font-bold">
            {detail.order_status === "completed"
              ? formatPeso(collected)
              : formatPeso(balance)}
          </dd>
          <dt className="text-muted-foreground">Your rider fee</dt>
          <dd className="text-right font-semibold">
            {formatPeso(riderFee)} · {feeAccepted ? "accepted" : feeChangeRequested ? "change requested" : "pending"} ·{" "}
            {detail.rider_pay_status === "paid" ? "paid" : "unpaid"}
          </dd>
        </dl>
      </section>

      <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
        <h2 className="text-base font-semibold">Your rider fee</h2>
        {feeAccepted ? (
          <p className="rounded-xl border border-success/30 bg-success/5 px-3 py-2 text-sm font-medium text-success">
            Rider fee {formatPeso(riderFee)} accepted
            {detail.rider_fee_accepted_at
              ? ` · ${formatManilaDateTime(detail.rider_fee_accepted_at)}`
              : ""}
            .
          </p>
        ) : feeChangeRequested ? (
          <div className="flex flex-col gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
            <p className="font-semibold">
              You requested {formatPeso(feeProposed ?? riderFee)}. Waiting for staff approval.
            </p>
            <p className="text-xs">
              Current staff fee: {formatPeso(riderFee)}. Pickup stays locked until staff approves
              a fee.
              {detail.rider_fee_note ? ` Note: ${detail.rider_fee_note}` : ""}
            </p>
          </div>
        ) : riderFee > 0 ? (
          <p className="text-sm text-muted-foreground">
            Staff set your rider fee at <strong>{formatPeso(riderFee)}</strong>. Accept this fee or
            request a change before picking up.
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            No rider fee has been set yet. Enter the fee you are requesting; staff will approve it
            in dispatch before you can pick up.
          </p>
        )}

        {canChangeFee && !feeAccepted ? (
          <div className="flex flex-col gap-3 border-t border-border pt-3">
            {riderFee > 0 && !feeChangeRequested ? (
              <form action={riderAcceptFeeAction}>
                <input type="hidden" name="order_id" value={detail.order_id} />
                <button
                  type="submit"
                  className="min-h-12 w-full rounded-xl bg-primary px-4 text-base font-semibold text-primary-foreground hover:bg-primary-hover"
                >
                  Accept rider fee {formatPeso(riderFee)}
                </button>
              </form>
            ) : null}
            <form action={riderRequestFeeChangeAction} className="flex flex-col gap-2">
              <input type="hidden" name="order_id" value={detail.order_id} />
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                {feeChangeRequested || riderFee <= 0
                  ? "Requested rider fee ₱"
                  : "Or request a different fee ₱"}
                <input
                  name="proposed_fee"
                  type="number"
                  min="0.01"
                  step="0.01"
                  defaultValue={
                    feeProposed !== null
                      ? feeProposed
                      : riderFee > 0
                        ? riderFee
                        : ""
                  }
                  required
                  className="min-h-12 rounded-xl border border-input bg-background px-3 text-base text-foreground"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                Note for staff (optional)
                <textarea
                  name="note"
                  rows={2}
                  defaultValue={detail.rider_fee_note ?? ""}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 text-base text-foreground"
                />
              </label>
              <button
                type="submit"
                className="min-h-12 rounded-xl border border-border bg-background px-4 text-base font-semibold hover:bg-muted"
              >
                {feeChangeRequested ? "Update fee request" : "Request rider fee change"}
              </button>
            </form>
          </div>
        ) : canChangeFee && feeAccepted ? (
          <p className="text-xs text-muted-foreground">
            Rider fee is settled. Changing it later is handled by staff in dispatch.
          </p>
        ) : null}
      </section>

      {detail.order_status === "ready" ? (
        <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
          <h2 className="text-base font-semibold">Pick up this order</h2>
          <p className="text-xs text-muted-foreground">
            Scan the order tag or DL stub in Scan, or tap below. This marks the order out for
            delivery.
          </p>
          {detail.delivery_fee_status !== "set" ? (
            <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm font-medium text-warning">
              Delivery fee is not set yet — ask staff before picking up.
            </p>
          ) : !feeAccepted ? (
            <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm font-medium text-warning">
              Accept your rider fee above before picking up this delivery.
            </p>
          ) : (
            <form action={riderStartDeliveryAction}>
              <input type="hidden" name="order_id" value={detail.order_id} />
              <button
                type="submit"
                className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground hover:bg-primary-hover"
              >
                <ScanLine className="size-5" aria-hidden="true" />
                Picked up — start delivery
              </button>
            </form>
          )}
        </section>
      ) : null}

      {detail.order_status === "out_for_delivery" ? (
        <MarkDeliveredForm
          orderId={detail.order_id}
          balance={balance}
          defaultReceivedBy={detail.recipient_name}
        />
      ) : null}

      {detail.order_status === "completed" ? (
        <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
          <h2 className="flex items-center gap-2 text-base font-semibold text-success">
            <CheckCircle2 className="size-5" aria-hidden="true" />
            Delivered
          </h2>
          <p className="text-sm text-muted-foreground">
            {detail.delivered_at ? formatManilaDateTime(detail.delivered_at) : "—"}
            {detail.received_by ? ` · received by ${detail.received_by}` : ""}
            {" · "}collected {formatPeso(collected)}
          </p>

          {proofsResult.rows.length > 0 ? (
            <div className="grid grid-cols-3 gap-2">
              {proofsResult.rows.map((proof) => (
                <a
                  key={proof.id}
                  href={`/api/rider/files/${proof.path}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block overflow-hidden rounded-xl border border-border bg-muted"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/rider/files/${proof.path}`}
                    alt="Delivery proof"
                    className="aspect-square w-full object-cover"
                  />
                </a>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">No delivery proof photos.</p>
          )}

          <div className="border-t border-border pt-3">
            <h3 className="text-sm font-semibold">Cash remittance</h3>
            {remittancesResult.rows.length === 0 ? (
              <p className="mt-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm font-medium text-warning">
                {collected > 0
                  ? `${formatPeso(collected)} still needs to be remitted to the shop.`
                  : "No cash collected for this delivery."}
              </p>
            ) : (
              <ul className="mt-2 flex flex-col gap-2">
                {remittancesResult.rows.map((remittance) => (
                  <li
                    key={remittance.remittance_id}
                    className="rounded-xl border border-border/70 px-3 py-2 text-xs"
                  >
                    <p className="font-mono font-semibold text-brand-plum-strong">
                      {remittance.remittance_no} · {formatPeso(Number(remittance.amount))}
                    </p>
                    <p className="mt-0.5 text-muted-foreground">
                      {remittance.method_name}
                      {remittance.recipient_name ? ` · to ${remittance.recipient_name}` : ""}
                      {remittance.reference_no ? ` · ref ${remittance.reference_no}` : ""}
                    </p>
                    <p
                      className={
                        remittance.status === "verified"
                          ? "mt-1 font-semibold text-success"
                          : remittance.status === "rejected"
                            ? "mt-1 font-semibold text-destructive"
                            : "mt-1 font-semibold text-warning"
                      }
                    >
                      {remittanceStatusLabel(remittance.status)}
                      {remittance.verified_at
                        ? ` · ${formatManilaDateTime(remittance.verified_at)}`
                        : ""}
                    </p>
                    {remittance.rejection_reason ? (
                      <p className="mt-1 text-destructive">{remittance.rejection_reason}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {collected > 0 && !waitingRemittance && latestRemittance?.status !== "verified" ? (
              <Link
                href="/rider/remit"
                className="mt-3 flex min-h-13 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-base font-semibold text-primary-foreground hover:bg-primary-hover"
              >
                <Banknote className="size-5" aria-hidden="true" />
                Remit {formatPeso(collected)}
              </Link>
            ) : null}
          </div>
        </section>
      ) : null}

      {["confirmed", "in_production"].includes(detail.order_status) ? (
        <p className="rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">
          This order is still being prepared. Ask staff before picking it up.
        </p>
      ) : null}
    </div>
  );
}
