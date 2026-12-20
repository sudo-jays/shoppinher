import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CheckCircle2, Circle, Clock, Hammer, Package, Truck } from "lucide-react";

import { CopyButton } from "@/components/order/copy-button";
import { OrderStatusBadge, ProductionStatusBadge } from "@/components/order/order-status-badge";
import { OrderStatusForms } from "@/components/order/order-status-forms";
import { PageNotice, firstParam } from "@/components/page-notice";
import { Badge } from "@/components/ui/badge";
import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { hasAdminAccess } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
import { displayName, formatManilaDate, formatManilaDateTime } from "@/lib/domain/format";
import {
  availableStatusActions,
  ORDER_STATUS_LABELS,
  type OrderStatus,
} from "@/lib/domain/statusGates";
import { serverEnv } from "@/lib/env";
import {
  fulfillItemFromUnitAction,
  recordPaymentAction,
  reassignOrderScheduleAction,
  requestBalanceAction,
  setDeliveryCarrierAction,
  setDeliveryFeeAction,
} from "@/lib/orders/actions";
import { cn } from "@/lib/utils";

export const instant = false;

const PIPELINE: { status: OrderStatus; label: string }[] = [
  { status: "confirmed", label: "Confirmed" },
  { status: "in_production", label: "In production" },
  { status: "ready", label: "Ready" },
  { status: "out_for_delivery", label: "Out for delivery" },
  { status: "completed", label: "Completed" },
];
const PIPELINE_ORDER: OrderStatus[] = [
  "awaiting_payment",
  "confirmed",
  "in_production",
  "ready",
  "out_for_delivery",
  "completed",
];

export default async function StaffOrderViewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff } = await requireWorkingBranch();
  const { id } = await params;
  const queryParams = await searchParams;
  const canManage = hasAdminAccess(staff.roles);

  const orderResult = await query<{
    id: string;
    order_no: string;
    branch_id: string;
    source: string;
    status: string;
    payment_status: string;
    fulfillment_type: string;
    fulfillment_date: string;
    slot_id: string | null;
    shelf_no: string | null;
    tag_outdated: boolean;
    tracking_token: string;
    recipient_name: string | null;
    recipient_mobile: string | null;
    card_message: string | null;
    special_instructions: string | null;
    internal_notes: string | null;
    subtotal: string;
    discount_total: string;
    delivery_fee: string;
    delivery_fee_status: string;
    other_charges: string;
    total: string;
    amount_paid: string;
    balance: string;
    min_payment_required: string;
    balance_requested_at: Date | string | null;
    created_at: Date | string;
    branch_code: string;
    branch_name: string;
    slot_letter: string | null;
    slot_label: string | null;
    slot_color: string | null;
    buyer_name: string | null;
    buyer_mobile: string | null;
    buyer_email: string | null;
    delivery_carrier_type: string | null;
    delivery_courier_name: string | null;
    delivery_courier_ref: string | null;
    delivery_control_no: string | null;
    delivery_status: string | null;
    delivery_rider_fee: string | null;
  }>(
    `select o.id, o.order_no, o.branch_id, o.source, o.status, o.payment_status,
            o.fulfillment_type, to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date,
            o.slot_id, o.shelf_no, o.tag_outdated, o.tracking_token, o.recipient_name,
            o.recipient_mobile, o.card_message, o.special_instructions, o.internal_notes,
            o.subtotal, o.discount_total, o.delivery_fee, o.delivery_fee_status,
            o.other_charges, o.total, o.amount_paid, o.balance, o.min_payment_required,
            o.balance_requested_at, o.created_at,
            b.code as branch_code, b.name as branch_name,
            ts.letter as slot_letter, ts.label as slot_label, ts.color_hex as slot_color,
            c.full_name as buyer_name, c.mobile as buyer_mobile, c.email as buyer_email,
            d.carrier_type as delivery_carrier_type, d.courier_name as delivery_courier_name,
            d.courier_ref as delivery_courier_ref, d.control_no as delivery_control_no,
            d.status as delivery_status, d.rider_fee as delivery_rider_fee
     from orders o
     join branches b on b.id = o.branch_id
     left join time_slots ts on ts.id = o.slot_id
     left join customers c on c.id = o.customer_id
     left join deliveries d on d.order_id = o.id
     where o.id = $1`,
    [id],
  );
  const order = orderResult.rows[0];
  if (!order) notFound();
  if (!staff.branches.some((b) => b.id === order.branch_id)) redirect("/staff/orders");

  const [itemsResult, paymentsResult, methodsResult, eventsResult, slotsResult, presetsResult, ridersResult] =
    await Promise.all([
      query<{
        id: string;
        product_name_snap: string;
        variant_name_snap: string;
        sku_snap: string;
        qty: string;
        catalog_price: string;
        unit_price: string;
        override_reason: string | null;
        override_note: string | null;
        line_total: string;
        unit_cost_snap: string;
        item_status: string;
        fulfillment_mode: string;
        customization_notes: string | null;
        unit_code: string | null;
      }>(
        `select oi.id, oi.product_name_snap, oi.variant_name_snap, oi.sku_snap, oi.qty,
                oi.catalog_price, oi.unit_price, oi.override_reason, oi.override_note,
                oi.line_total, oi.unit_cost_snap, oi.item_status, oi.fulfillment_mode,
                oi.customization_notes, pu.unit_code
         from order_items oi
         left join product_units pu on pu.id = oi.product_unit_id
         where oi.order_id = $1 order by oi.created_at, oi.id`,
        [id],
      ),
      query<{
        id: string;
        payment_no: string;
        kind: string;
        amount: string;
        status: string;
        reference_no: string | null;
        paid_at: Date | string;
        method_name: string;
      }>(
        `select p.id, p.payment_no, p.kind, p.amount, p.status, p.reference_no, p.paid_at,
                pm.name as method_name
         from payments p join payment_methods pm on pm.id = p.method_id
         where p.order_id = $1 order by p.created_at desc`,
        [id],
      ),
      query<{ id: string; name: string }>(
        `select id, name from payment_methods where is_active and available_in_store order by sort_order`,
      ),
      query<{
        id: string;
        type: string;
        from_value: string | null;
        to_value: string | null;
        note: string | null;
        at: Date | string;
        actor_email: string | null;
      }>(
        `select oe.id, oe.type, oe.from_value, oe.to_value, oe.note, oe.at, sp.email as actor_email
         from order_events oe left join staff_profiles sp on sp.user_id = oe.actor_user_id
         where oe.order_id = $1 order by oe.at desc`,
        [id],
      ),
      query<{ id: string; letter: string; label: string }>(
        `select id, letter, label from time_slots where is_active order by sort_order`,
      ),
      query<{ id: string; name: string; customer_fee: string; rider_fee: string }>(
        `select id, name, customer_fee, rider_fee from delivery_fee_presets
         where is_active order by sort_order, name`,
      ),
      query<{ id: string; full_name: string; default_fee: string }>(
        `select id, full_name, default_fee from riders where is_active order by full_name`,
      ),
    ]);

  const items = itemsResult.rows;
  const payments = paymentsResult.rows;
  const methods = methodsResult.rows;
  const balance = Number(order.balance);
  const hasVerifiedPayments = payments.some((p) => p.status === "verified");
  const hasCarrier = Boolean(order.delivery_carrier_type);
  const status = order.status as OrderStatus;
  const actions = availableStatusActions({
    status,
    roles: staff.roles,
    fulfillmentType: order.fulfillment_type as "pickup" | "delivery",
    deliveryFeeStatus: order.delivery_fee_status as "not_applicable" | "pending" | "set",
    balance,
    minPaymentRequired: Number(order.min_payment_required),
    amountPaid: Number(order.amount_paid),
    hasCarrier,
    hasVerifiedPayments,
  });
  const productionActions =
    status === "confirmed" || status === "in_production"
      ? actions.filter((a) => a.to === "in_production" || a.to === "ready")
      : [];
  const otherActions = actions.filter((a) => !productionActions.includes(a));

  const pipelineIndex = PIPELINE_ORDER.indexOf(status);
  const cancelled = status === "cancelled" || status === "expired";
  const backHref = canManage ? "/staff/orders" : "/staff/production";
  const trackingUrl = `${serverEnv.siteUrl.replace(/\/$/, "")}/t/${order.tracking_token}`;
  const messengerMessage = [
    `Hi ${displayName(order.buyer_name)}! Update on your Shoppinher order ${order.order_no}:`,
    `Status: ${ORDER_STATUS_LABELS[status] ?? status}`,
    `Fulfillment: ${order.fulfillment_type} · ${formatManilaDate(order.fulfillment_date)}${
      order.slot_letter ? ` · Slot ${order.slot_letter} (${order.slot_label ?? ""})` : ""
    }`,
    `Total: ${formatPeso(Number(order.total))} · Paid: ${formatPeso(
      Number(order.amount_paid),
    )} · Balance: ${formatPeso(balance)}`,
    order.fulfillment_type === "delivery"
      ? `Delivery fee: ${
          order.delivery_fee_status === "set"
            ? formatPeso(Number(order.delivery_fee))
            : "to be confirmed by staff"
        }`
      : null,
    balance > 0
      ? "You can settle the balance via GCash/Maribank/BDO and send us the reference number."
      : null,
    `Order link: ${trackingUrl}`,
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href={backHref} className="text-sm text-brand-plum underline-offset-4 hover:underline">
          ← {canManage ? "Orders" : "Production"}
        </Link>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/print/order-form?order=${order.id}`}
            className="inline-flex h-10 items-center rounded-lg border border-border bg-background px-3 text-sm font-medium hover:bg-muted"
          >
            Production order form
          </Link>
          {canManage ? (
            <>
              <Link
                href={`/print/tags?order=${order.id}`}
                className="inline-flex h-10 items-center rounded-lg border border-border bg-background px-3 text-sm font-medium hover:bg-muted"
              >
                Print tags
              </Link>
              <Link
                href={`/print/receipt?order=${order.id}`}
                className="inline-flex h-10 items-center rounded-lg border border-border bg-background px-3 text-sm font-medium hover:bg-muted"
              >
                Print receipt
              </Link>
            </>
          ) : null}
        </div>
      </div>

      <PageNotice notice={firstParam(queryParams.notice)} error={firstParam(queryParams.error)} />

      {/* Order header summary */}
      <div
        className="rounded-2xl border border-border bg-card p-4 shadow-sm lg:p-5"
        style={{ borderTopWidth: 6, borderTopColor: order.slot_color ?? "#D81B7F" }}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="font-mono text-sm font-semibold text-brand-plum-strong">
              {order.order_no}
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight lg:text-3xl">
              {displayName(order.buyer_name)}
              {order.fulfillment_type === "delivery" && order.recipient_name
                ? ` → ${order.recipient_name}`
                : ""}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {order.fulfillment_type} · {formatManilaDate(order.fulfillment_date)}
              {order.slot_letter ? ` · Slot ${order.slot_letter} (${order.slot_label ?? ""})` : ""}{" "}
              · {order.branch_code}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <OrderStatusBadge status={status} />
              <ProductionStatusBadge status={status} />
              {canManage ? <Badge variant="outline">{order.payment_status}</Badge> : null}
              {order.tag_outdated ? <Badge variant="destructive">Tag outdated</Badge> : null}
              {canManage && order.balance_requested_at ? (
                <Badge variant="outline">Balance requested</Badge>
              ) : null}
            </div>
          </div>
          <div className="text-right">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Shelf code
            </p>
            <p className="font-mono text-4xl font-bold leading-none lg:text-5xl">
              {order.shelf_no ?? "—"}
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        {/* Main column */}
        <div className="flex flex-col gap-5">
          {/* Production workflow card */}
          <section className="rounded-2xl border border-border bg-card p-4 shadow-sm lg:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <Hammer className="size-4 text-brand-plum" aria-hidden="true" />
                Production
              </h2>
              <ProductionStatusBadge status={status} />
            </div>

            {cancelled ? (
              <p className="mt-3 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                This order was {status}
                {order.internal_notes ? " — production work is closed." : "."}
              </p>
            ) : (
              <>
                <ol className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {PIPELINE.map((step) => {
                    const stepIndex = PIPELINE_ORDER.indexOf(step.status);
                    const done = pipelineIndex >= stepIndex;
                    const current = status === step.status;
                    return (
                      <li
                        key={step.status}
                        className={cn(
                          "flex items-center gap-2 rounded-xl border px-2.5 py-2 text-xs font-medium",
                          current
                            ? "border-primary bg-primary/10 text-brand-plum-strong"
                            : done
                              ? "border-success/30 bg-success/5 text-success"
                              : "border-border bg-muted/40 text-muted-foreground",
                        )}
                      >
                        {done ? (
                          <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <Circle className="size-4 shrink-0" aria-hidden="true" />
                        )}
                        <span className="leading-tight">{step.label}</span>
                      </li>
                    );
                  })}
                </ol>

                {productionActions.length > 0 ? (
                  <div className="mt-4 flex flex-col gap-2">
                    <p className="text-xs text-muted-foreground">
                      {status === "confirmed"
                        ? "Not started yet — start production when the florist begins, or mark Ready when done."
                        : "In production — mark Ready when the bouquet is done (materials are consumed once)."}
                    </p>
                    <OrderStatusForms
                      orderId={order.id}
                      returnTo={`/staff/orders/${order.id}`}
                      actions={productionActions}
                    />
                  </div>
                ) : status === "ready" || status === "out_for_delivery" || status === "completed" ? (
                  <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
                    <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
                    Production is finished for this order.
                  </p>
                ) : null}
              </>
            )}

            <div className="mt-4 border-t border-border pt-4">
              <h3 className="text-sm font-semibold">Items ({items.length})</h3>
              <ul className="mt-3 flex flex-col divide-y divide-border/70">
                {items.map((item) => (
                  <li key={item.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium">
                          {item.product_name_snap} — {item.variant_name_snap}
                        </p>
                        <p className="font-mono text-xs text-muted-foreground">
                          {item.sku_snap} · qty {Number(item.qty)}
                        </p>
                        {item.customization_notes ? (
                          <p className="text-xs text-muted-foreground">
                            {item.customization_notes}
                          </p>
                        ) : null}
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                              item.item_status === "ready"
                                ? "border-success/40 bg-success/10 text-success"
                                : "border-warning/40 bg-warning/10 text-warning",
                            )}
                          >
                            {item.item_status === "ready" ? (
                              <CheckCircle2 className="size-3" aria-hidden="true" />
                            ) : (
                              <Clock className="size-3" aria-hidden="true" />
                            )}
                            {item.item_status === "ready" ? "Ready" : "Pending"}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
                            <Package className="size-3" aria-hidden="true" />
                            {item.fulfillment_mode}
                            {item.unit_code ? ` · ${item.unit_code}` : ""}
                          </span>
                        </div>
                      </div>
                      {canManage ? (
                        <p className="text-sm font-semibold">
                          {formatPeso(Number(item.line_total))}
                        </p>
                      ) : null}
                    </div>

                    {canManage && item.override_reason ? (
                      <p className="text-xs text-warning">
                        Price override: {item.override_reason}
                        {item.override_note ? ` — ${item.override_note}` : ""} (catalog{" "}
                        {formatPeso(Number(item.catalog_price))})
                      </p>
                    ) : null}

                    {canManage &&
                    item.fulfillment_mode !== "from_unit" &&
                    Number(item.qty) === 1 &&
                    ["confirmed", "in_production"].includes(status) ? (
                      <form
                        action={fulfillItemFromUnitAction}
                        className="flex flex-wrap items-center gap-2 rounded-xl bg-muted/50 p-2"
                      >
                        <input type="hidden" name="order_id" value={order.id} />
                        <input type="hidden" name="order_item_id" value={item.id} />
                        <input
                          name="unit_code"
                          required
                          placeholder="Scan PU-… / SL-…"
                          aria-label={`Unit code for ${item.product_name_snap}`}
                          className="h-10 min-w-0 flex-1 rounded-lg border border-input bg-background px-2 font-mono text-xs"
                        />
                        <button
                          type="submit"
                          className="h-10 rounded-lg border border-border bg-background px-3 text-xs font-medium hover:bg-muted"
                        >
                          Fulfill from unit
                        </button>
                      </form>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {canManage ? (
            <>
              {/* Delivery & schedule card */}
              <section className="rounded-2xl border border-border bg-card p-4 shadow-sm lg:p-5">
                <h2 className="text-base font-semibold">Schedule &amp; delivery</h2>
                <form
                  action={reassignOrderScheduleAction}
                  className="mt-3 grid gap-3 sm:grid-cols-3"
                >
                  <input type="hidden" name="order_id" value={order.id} />
                  <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                    Fulfillment date
                    <input
                      name="fulfillment_date"
                      type="date"
                      defaultValue={order.fulfillment_date}
                      required
                      className="min-h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                    Time slot (batch)
                    <select
                      name="slot_id"
                      defaultValue={order.slot_id ?? ""}
                      required
                      className="min-h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
                    >
                      {slotsResult.rows.map((slot) => (
                        <option key={slot.id} value={slot.id}>
                          {slot.letter} · {slot.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="flex items-end">
                    <button
                      type="submit"
                      className="min-h-10 w-full rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted"
                    >
                      Save schedule
                    </button>
                  </div>
                  <p className="text-xs text-muted-foreground sm:col-span-3">
                    Changing the date or slot reassigns the shelf code and flags the tag outdated.
                  </p>
                </form>

                {order.fulfillment_type === "delivery" ? (
                  <div className="mt-4 flex flex-col gap-4 border-t border-border pt-4">
                    <div>
                      <h3 className="text-sm font-semibold">Delivery fee</h3>
                      {presetsResult.rows.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {presetsResult.rows.map((preset) => (
                            <form key={preset.id} action={setDeliveryFeeAction}>
                              <input type="hidden" name="order_id" value={order.id} />
                              <input type="hidden" name="delivery_fee" value={preset.customer_fee} />
                              <input type="hidden" name="rider_fee" value={preset.rider_fee} />
                              <button
                                type="submit"
                                className="min-h-10 rounded-lg border border-border px-3 text-xs font-medium hover:bg-muted"
                              >
                                {preset.name} · {formatPeso(Number(preset.customer_fee))}
                              </button>
                            </form>
                          ))}
                        </div>
                      ) : null}
                      <form action={setDeliveryFeeAction} className="mt-2 grid gap-2 sm:grid-cols-3">
                        <input type="hidden" name="order_id" value={order.id} />
                        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                          Customer fee ₱
                          <input
                            name="delivery_fee"
                            type="number"
                            min={0}
                            step="0.01"
                            defaultValue={
                              order.delivery_fee_status === "set" ? order.delivery_fee : ""
                            }
                            required
                            className="min-h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                          Rider fee ₱
                          <input
                            name="rider_fee"
                            type="number"
                            min={0}
                            step="0.01"
                            defaultValue={order.delivery_rider_fee ?? "0"}
                            className="min-h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
                          />
                        </label>
                        <div className="flex items-end">
                          <button
                            type="submit"
                            className="min-h-10 w-full rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
                          >
                            Set fee
                          </button>
                        </div>
                      </form>
                    </div>

                    <div>
                      <h3 className="text-sm font-semibold">Carrier</h3>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Current:{" "}
                        {hasCarrier
                          ? `${order.delivery_carrier_type} · ${
                              order.delivery_courier_name ?? "Rider"
                            }${order.delivery_control_no ? ` · ${order.delivery_control_no}` : ""}`
                          : "not assigned"}
                      </p>
                      <form
                        action={setDeliveryCarrierAction}
                        className="mt-2 grid gap-2 sm:grid-cols-4"
                      >
                        <input type="hidden" name="order_id" value={order.id} />
                        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                          Type
                          <select
                            name="carrier_type"
                            defaultValue={order.delivery_carrier_type ?? "courier"}
                            className="min-h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
                          >
                            <option value="courier">Third-party courier</option>
                            <option value="rider">In-house rider</option>
                          </select>
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                          Rider
                          <select
                            name="rider_id"
                            defaultValue=""
                            className="min-h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
                          >
                            <option value="">—</option>
                            {ridersResult.rows.map((rider) => (
                              <option key={rider.id} value={rider.id}>
                                {rider.full_name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                          Courier name
                          <input
                            name="courier_name"
                            defaultValue={order.delivery_courier_name ?? ""}
                            className="min-h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                          Booking ref
                          <input
                            name="courier_ref"
                            defaultValue={order.delivery_courier_ref ?? ""}
                            className="min-h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
                          />
                        </label>
                        <div className="sm:col-span-4">
                          <button
                            type="submit"
                            className="min-h-10 rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted"
                          >
                            Assign carrier
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>
                ) : null}
              </section>

              {/* Payments card */}
              <section className="rounded-2xl border border-border bg-card p-4 shadow-sm lg:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold">Payments</h2>
                  <Badge variant="outline">{order.payment_status}</Badge>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                  <dt className="text-muted-foreground">Subtotal</dt>
                  <dd className="text-right">{formatPeso(Number(order.subtotal))}</dd>
                  <dt className="text-muted-foreground">Discount</dt>
                  <dd className="text-right">−{formatPeso(Number(order.discount_total))}</dd>
                  <dt className="text-muted-foreground">
                    Delivery fee ({order.delivery_fee_status})
                  </dt>
                  <dd className="text-right">
                    {order.delivery_fee_status === "set"
                      ? formatPeso(Number(order.delivery_fee))
                      : "—"}
                  </dd>
                  <dt className="text-muted-foreground">Other charges</dt>
                  <dd className="text-right">{formatPeso(Number(order.other_charges))}</dd>
                  <dt className="border-t border-border pt-1 font-medium">Total</dt>
                  <dd className="border-t border-border pt-1 text-right font-semibold">
                    {formatPeso(Number(order.total))}
                  </dd>
                  <dt className="text-muted-foreground">Paid</dt>
                  <dd className="text-right">{formatPeso(Number(order.amount_paid))}</dd>
                  <dt className="font-medium">Balance</dt>
                  <dd className="text-right font-semibold">{formatPeso(balance)}</dd>
                </dl>

                {payments.length > 0 ? (
                  <ul className="mt-3 flex flex-col gap-1.5 border-t border-border pt-3 text-sm">
                    {payments.map((payment) => (
                      <li key={payment.id} className="flex items-center justify-between gap-2">
                        <span>
                          {payment.kind === "refund" ? "−" : ""}
                          {formatPeso(Number(payment.amount))}{" "}
                          <span className="text-xs text-muted-foreground">
                            {payment.method_name} · {payment.payment_no}
                            {payment.reference_no ? ` · ${payment.reference_no}` : ""}
                          </span>
                        </span>
                        <Badge variant={payment.status === "verified" ? "secondary" : "outline"}>
                          {payment.status}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3 text-sm text-muted-foreground">No payments recorded yet.</p>
                )}

                <div className="mt-4 border-t border-border pt-4">
                  <h3 className="text-sm font-semibold">Record payment</h3>
                  {methods.length === 0 ? (
                    <p className="mt-2 text-sm text-muted-foreground">
                      No payment methods configured.
                    </p>
                  ) : (
                    <form action={recordPaymentAction} className="mt-2 grid gap-3 sm:grid-cols-2">
                      <input type="hidden" name="order_id" value={order.id} />
                      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                        Kind
                        <select
                          name="kind"
                          defaultValue="payment"
                          className="min-h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
                        >
                          <option value="payment">Payment</option>
                          <option value="refund">Refund</option>
                        </select>
                      </label>
                      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                        Method
                        <select
                          name="method_id"
                          required
                          className="min-h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
                        >
                          {methods.map((method) => (
                            <option key={method.id} value={method.id}>
                              {method.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                        Amount ₱
                        <input
                          name="amount"
                          type="number"
                          min="0.01"
                          step="0.01"
                          defaultValue={balance > 0 ? balance : ""}
                          required
                          className="min-h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                        Reference no. (optional)
                        <input
                          name="reference_no"
                          className="min-h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
                        />
                      </label>
                      <div className="sm:col-span-2">
                        <button
                          type="submit"
                          className="min-h-11 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
                        >
                          Record &amp; verify payment
                        </button>
                      </div>
                    </form>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
                  <form action={requestBalanceAction}>
                    <input type="hidden" name="order_id" value={order.id} />
                    <button
                      type="submit"
                      disabled={balance <= 0}
                      className="min-h-10 rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted disabled:opacity-50"
                    >
                      Request balance payment
                    </button>
                  </form>
                  <CopyButton text={messengerMessage} label="Copy Messenger message" />
                  <CopyButton text={trackingUrl} label="Copy tracking link" />
                </div>
              </section>
            </>
          ) : null}
        </div>

        {/* Side column */}
        <div className="flex flex-col gap-5">
          {otherActions.length > 0 ? (
            <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <Truck className="size-4 text-brand-plum" aria-hidden="true" />
                Fulfillment actions
              </h2>
              <div className="mt-3">
                <OrderStatusForms
                  orderId={order.id}
                  returnTo={`/staff/orders/${order.id}`}
                  actions={otherActions}
                />
              </div>
            </section>
          ) : null}

          <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <h2 className="text-base font-semibold">Details</h2>
            <dl className="mt-3 flex flex-col gap-1.5 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Customer</dt>
                <dd className="text-right font-medium">{order.buyer_name ?? "—"}</dd>
              </div>
              {order.buyer_mobile ? (
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Mobile</dt>
                  <dd>{order.buyer_mobile}</dd>
                </div>
              ) : null}
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Source</dt>
                <dd className="capitalize">{order.source}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Ordered</dt>
                <dd className="text-right text-xs">{formatManilaDateTime(order.created_at)}</dd>
              </div>
              {order.recipient_name ? (
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Recipient</dt>
                  <dd className="text-right">
                    {order.recipient_name}
                    {order.recipient_mobile ? (
                      <span className="block text-xs text-muted-foreground">
                        {order.recipient_mobile}
                      </span>
                    ) : null}
                  </dd>
                </div>
              ) : null}
            </dl>
            {order.card_message ? (
              <p className="mt-3 rounded-xl bg-muted px-3 py-2 text-xs">
                <span className="font-medium">Card:</span> {order.card_message}
              </p>
            ) : null}
            {order.special_instructions ? (
              <p className="mt-2 rounded-xl bg-muted px-3 py-2 text-xs">
                <span className="font-medium">Instructions:</span>{" "}
                {order.special_instructions}
              </p>
            ) : null}
            {order.internal_notes ? (
              <p className="mt-2 rounded-xl bg-muted px-3 py-2 text-xs">
                <span className="font-medium">Internal:</span> {order.internal_notes}
              </p>
            ) : null}
          </section>

          <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <h2 className="text-base font-semibold">Timeline</h2>
            {eventsResult.rows.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">No events recorded.</p>
            ) : (
              <ul className="mt-3 flex flex-col gap-2 text-xs">
                {eventsResult.rows.map((event) => (
                  <li key={event.id} className="flex flex-col gap-0.5">
                    <span className="font-medium">{event.type.replaceAll("_", " ")}</span>
                    {event.to_value || event.note ? (
                      <span className="text-muted-foreground">
                        {event.to_value ? `${event.to_value} ` : ""}
                        {event.note ?? ""}
                      </span>
                    ) : null}
                    <span className="text-muted-foreground/80">
                      {formatManilaDateTime(event.at)}
                      {event.actor_email ? ` · ${event.actor_email}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
