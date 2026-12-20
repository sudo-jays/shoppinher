import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { CopyButton } from "@/components/order/copy-button";
import { OrderStatusForms } from "@/components/order/order-status-forms";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageNotice, firstParam } from "@/components/page-notice";
import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { hasAdminAccess } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
import { displayName, formatManilaDate, formatManilaDateTime } from "@/lib/domain/format";
import {
  availableStatusActions,
  ORDER_STATUS_LABELS,
  statusClasses,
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

export const instant = false;

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff } = await requireWorkingBranch();
  if (!hasAdminAccess(staff.roles)) redirect("/staff");
  const { id } = await params;
  const queryParams = await searchParams;

  const orderResult = await query<{
    id: string;
    order_no: string;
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
    `select o.id, o.order_no, o.source, o.status, o.payment_status, o.fulfillment_type,
            to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date, o.slot_id,
            o.shelf_no, o.tag_outdated, o.tracking_token, o.recipient_name,
            o.recipient_mobile, o.card_message, o.special_instructions, o.internal_notes,
            o.subtotal, o.discount_total, o.delivery_fee, o.delivery_fee_status,
            o.other_charges, o.total, o.amount_paid, o.balance, o.min_payment_required,
            o.balance_requested_at, o.created_at,
            b.code as branch_code, b.name as branch_name,
            ts.letter as slot_letter, ts.label as slot_label,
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
        unit_code: string | null;
      }>(
        `select oi.id, oi.product_name_snap, oi.variant_name_snap, oi.sku_snap, oi.qty,
                oi.catalog_price, oi.unit_price, oi.override_reason, oi.override_note,
                oi.line_total, oi.unit_cost_snap, oi.item_status, oi.fulfillment_mode,
                pu.unit_code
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
        to_value: string | null;
        note: string | null;
        at: Date | string;
        actor_email: string | null;
      }>(
        `select oe.id, oe.type, oe.to_value, oe.note, oe.at, sp.email as actor_email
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
  const actions = availableStatusActions({
    status: order.status as OrderStatus,
    roles: staff.roles,
    fulfillmentType: order.fulfillment_type as "pickup" | "delivery",
    deliveryFeeStatus: order.delivery_fee_status as "not_applicable" | "pending" | "set",
    balance,
    minPaymentRequired: Number(order.min_payment_required),
    amountPaid: Number(order.amount_paid),
    hasCarrier,
    hasVerifiedPayments,
  });

  const trackingUrl = `${serverEnv.siteUrl.replace(/\/$/, "")}/t/${order.tracking_token}`;
  const messengerMessage = [
    `Hi ${displayName(order.buyer_name)}! Update on your Shoppinher order ${order.order_no}:`,
    `Status: ${ORDER_STATUS_LABELS[order.status as OrderStatus] ?? order.status}`,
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
      ? `You can settle the balance via GCash/Maribank/BDO and send us the reference number.`
      : null,
    `Order link: ${trackingUrl}`,
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link
            href="/admin/orders"
            className="text-sm text-brand-plum underline-offset-4 hover:underline"
          >
            ← Orders
          </Link>
          <h1 className="mt-2 font-mono text-2xl font-semibold tracking-tight">
            {order.order_no}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
            <Badge variant="secondary" className={statusClasses(order.status)}>
              {ORDER_STATUS_LABELS[order.status as OrderStatus] ?? order.status}
            </Badge>
            <Badge variant="outline">{order.payment_status}</Badge>
            {order.tag_outdated ? <Badge variant="destructive">Tag outdated</Badge> : null}
            {order.balance_requested_at ? <Badge variant="outline">Balance requested</Badge> : null}
            <span className="capitalize text-muted-foreground">
              {order.source} · {order.fulfillment_type}
            </span>
          </div>
        </div>
        <div className="text-right text-sm">
          <p className="font-medium">{order.branch_code}</p>
          <p className="text-xs text-muted-foreground">{order.branch_name}</p>
        </div>
      </div>

      <PageNotice notice={firstParam(queryParams.notice)} error={firstParam(queryParams.error)} />

      <div className="flex flex-wrap gap-2">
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
        <Link
          href={`/print/order-form?order=${order.id}`}
          className="inline-flex h-10 items-center rounded-lg border border-border bg-background px-3 text-sm font-medium hover:bg-muted"
        >
          Production order form
        </Link>
        <Link
          href={`/staff/orders/${order.id}`}
          className="inline-flex h-10 items-center rounded-lg border border-border bg-background px-3 text-sm font-medium hover:bg-muted"
        >
          Quick view
        </Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Customer</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <p className="font-medium">{order.buyer_name ?? "—"}</p>
            {order.buyer_mobile ? (
              <p className="text-muted-foreground">{order.buyer_mobile}</p>
            ) : null}
            {order.buyer_email ? (
              <p className="text-muted-foreground">{order.buyer_email}</p>
            ) : null}
            {order.recipient_name ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Recipient: {order.recipient_name}
                {order.recipient_mobile ? ` · ${order.recipient_mobile}` : ""}
              </p>
            ) : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Fulfillment</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <p className="font-medium">{formatManilaDate(order.fulfillment_date)}</p>
            <p className="text-muted-foreground">
              {order.slot_letter ? `Slot ${order.slot_letter} · ` : ""}
              {order.slot_label ?? "No slot"}
            </p>
            {order.shelf_no ? (
              <p className="mt-2 font-mono text-lg font-semibold">{order.shelf_no}</p>
            ) : null}
            {order.fulfillment_type === "delivery" ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Carrier:{" "}
                {hasCarrier
                  ? `${order.delivery_carrier_type} · ${
                      order.delivery_courier_name ?? "Rider"
                    }${order.delivery_control_no ? ` · ${order.delivery_control_no}` : ""}`
                  : "not assigned"}
              </p>
            ) : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Notes</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {order.card_message ? <p>Card: {order.card_message}</p> : null}
            {order.special_instructions ? (
              <p>Instructions: {order.special_instructions}</p>
            ) : null}
            {order.internal_notes ? <p>Internal: {order.internal_notes}</p> : null}
            {!order.card_message && !order.special_instructions && !order.internal_notes ? (
              <p>No notes.</p>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Status actions</CardTitle>
        </CardHeader>
        <CardContent>
          <OrderStatusForms
            orderId={order.id}
            returnTo={`/admin/orders/${order.id}`}
            actions={actions}
          />
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Reschedule</CardTitle>
          </CardHeader>
          <CardContent>
            <form action={reassignOrderScheduleAction} className="grid gap-3 sm:grid-cols-3">
              <input type="hidden" name="order_id" value={order.id} />
              <div className="flex flex-col gap-1">
                <label htmlFor="res-date" className="text-xs font-medium text-muted-foreground">
                  Fulfillment date
                </label>
                <input
                  id="res-date"
                  name="fulfillment_date"
                  type="date"
                  defaultValue={order.fulfillment_date}
                  required
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="res-slot" className="text-xs font-medium text-muted-foreground">
                  Time slot
                </label>
                <select
                  id="res-slot"
                  name="slot_id"
                  defaultValue={order.slot_id ?? ""}
                  required
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                >
                  {slotsResult.rows.map((slot) => (
                    <option key={slot.id} value={slot.id}>
                      {slot.letter} · {slot.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  className="h-9 w-full rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted"
                >
                  Save schedule
                </button>
              </div>
              <p className="text-xs text-muted-foreground sm:col-span-3">
                Changing the date or slot reassigns the shelf code and marks the tag outdated.
              </p>
            </form>
          </CardContent>
        </Card>

        {order.fulfillment_type === "delivery" ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Delivery fee &amp; carrier</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {presetsResult.rows.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {presetsResult.rows.map((preset) => (
                    <form key={preset.id} action={setDeliveryFeeAction}>
                      <input type="hidden" name="order_id" value={order.id} />
                      <input type="hidden" name="delivery_fee" value={preset.customer_fee} />
                      <input type="hidden" name="rider_fee" value={preset.rider_fee} />
                      <button
                        type="submit"
                        className="h-9 rounded-lg border border-border px-3 text-xs font-medium hover:bg-muted"
                      >
                        {preset.name} · {formatPeso(Number(preset.customer_fee))}
                      </button>
                    </form>
                  ))}
                </div>
              ) : null}
              <form action={setDeliveryFeeAction} className="grid gap-2 sm:grid-cols-3">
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
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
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
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
                  />
                </label>
                <div className="flex items-end">
                  <button
                    type="submit"
                    className="h-9 w-full rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
                  >
                    Set fee
                  </button>
                </div>
              </form>

              <form action={setDeliveryCarrierAction} className="grid gap-2 sm:grid-cols-4">
                <input type="hidden" name="order_id" value={order.id} />
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                  Carrier
                  <select
                    name="carrier_type"
                    defaultValue={order.delivery_carrier_type ?? "courier"}
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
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
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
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
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                  Booking ref
                  <input
                    name="courier_ref"
                    defaultValue={order.delivery_courier_ref ?? ""}
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
                  />
                </label>
                <div className="sm:col-span-4">
                  <button
                    type="submit"
                    className="h-9 rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted"
                  >
                    Assign carrier
                  </button>
                </div>
              </form>
            </CardContent>
          </Card>
        ) : null}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Items</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-2 py-2 font-medium">Item</th>
                  <th className="px-2 py-2 font-medium">Qty</th>
                  <th className="px-2 py-2 font-medium">Unit price</th>
                  <th className="px-2 py-2 font-medium">Line total</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id} className="border-b border-border/70 last:border-0">
                    <td className="px-2 py-2.5">
                      <p className="font-medium">
                        {item.product_name_snap} — {item.variant_name_snap}
                      </p>
                      <p className="font-mono text-xs text-muted-foreground">{item.sku_snap}</p>
                      {item.override_reason ? (
                        <p className="text-xs text-warning">
                          Override: {item.override_reason}
                          {item.override_note ? ` — ${item.override_note}` : ""} (catalog{" "}
                          {formatPeso(Number(item.catalog_price))})
                        </p>
                      ) : null}
                      <p className="text-xs text-muted-foreground">
                        {item.fulfillment_mode}
                        {item.unit_code ? ` · unit ${item.unit_code}` : ""}
                      </p>
                      {item.fulfillment_mode !== "from_unit" &&
                      Number(item.qty) === 1 &&
                      ["confirmed", "in_production"].includes(order.status) ? (
                        <form
                          action={fulfillItemFromUnitAction}
                          className="mt-2 flex flex-wrap items-center gap-2"
                        >
                          <input type="hidden" name="order_id" value={order.id} />
                          <input type="hidden" name="order_item_id" value={item.id} />
                          <input
                            name="unit_code"
                            required
                            placeholder="Scan PU-… / SL-…"
                            aria-label={`Unit code for ${item.product_name_snap}`}
                            className="h-9 w-44 rounded-lg border border-input bg-background px-2 font-mono text-xs"
                          />
                          <button
                            type="submit"
                            className="h-9 rounded-lg border border-border px-3 text-xs font-medium hover:bg-muted"
                          >
                            Fulfill from unit
                          </button>
                        </form>
                      ) : null}
                    </td>
                    <td className="px-2 py-2.5">{Number(item.qty)}</td>
                    <td className="px-2 py-2.5">{formatPeso(Number(item.unit_price))}</td>
                    <td className="px-2 py-2.5 font-medium">
                      {formatPeso(Number(item.line_total))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="mt-4 ml-auto grid max-w-xs grid-cols-2 gap-x-4 gap-y-1 text-sm">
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

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
            <form action={requestBalanceAction}>
              <input type="hidden" name="order_id" value={order.id} />
              <button
                type="submit"
                disabled={balance <= 0}
                className="inline-flex h-10 items-center rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted disabled:opacity-50"
              >
                Request balance payment
              </button>
            </form>
            <CopyButton text={messengerMessage} label="Copy Messenger message" />
            <CopyButton text={trackingUrl} label="Copy tracking link" />
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Record payment</CardTitle>
          </CardHeader>
          <CardContent>
            {methods.length === 0 ? (
              <p className="text-sm text-muted-foreground">No payment methods configured.</p>
            ) : (
              <form action={recordPaymentAction} className="grid gap-3 sm:grid-cols-2">
                <input type="hidden" name="order_id" value={order.id} />
                <div className="flex flex-col gap-1">
                  <label htmlFor="pay-kind" className="text-xs font-medium text-muted-foreground">
                    Kind
                  </label>
                  <select
                    id="pay-kind"
                    name="kind"
                    defaultValue="payment"
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                  >
                    <option value="payment">Payment</option>
                    <option value="refund">Refund</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="pay-method" className="text-xs font-medium text-muted-foreground">
                    Method
                  </label>
                  <select
                    id="pay-method"
                    name="method_id"
                    required
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                  >
                    {methods.map((method) => (
                      <option key={method.id} value={method.id}>
                        {method.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="pay-amount" className="text-xs font-medium text-muted-foreground">
                    Amount (₱)
                  </label>
                  <input
                    id="pay-amount"
                    name="amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    defaultValue={balance > 0 ? balance : ""}
                    required
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="pay-ref" className="text-xs font-medium text-muted-foreground">
                    Reference no. (optional)
                  </label>
                  <input
                    id="pay-ref"
                    name="reference_no"
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    className="h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
                  >
                    Record &amp; verify payment
                  </button>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Staff-recorded payments are saved as verified (FR-PAY-06).
                  </p>
                </div>
              </form>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Payments ({payments.length})</CardTitle>
          </CardHeader>
          <CardContent>
            {payments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No payments recorded yet.</p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {payments.map((payment) => (
                  <li
                    key={payment.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border/70 px-3 py-2"
                  >
                    <div>
                      <p className="font-medium">
                        {payment.kind === "refund" ? "−" : ""}
                        {formatPeso(Number(payment.amount))}{" "}
                        <span className="text-xs font-normal text-muted-foreground">
                          {payment.method_name}
                        </span>
                      </p>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {payment.payment_no}
                        {payment.reference_no ? ` · ${payment.reference_no}` : ""}
                      </p>
                    </div>
                    <Badge variant={payment.status === "verified" ? "secondary" : "outline"}>
                      {payment.status}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Timeline</CardTitle>
        </CardHeader>
        <CardContent>
          {eventsResult.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No events recorded.</p>
          ) : (
            <ul className="flex flex-col gap-1.5 text-xs">
              {eventsResult.rows.map((event) => (
                <li key={event.id} className="flex flex-wrap gap-2">
                  <span className="font-mono text-muted-foreground">
                    {formatManilaDateTime(event.at)}
                  </span>
                  <span className="font-medium">{event.type}</span>
                  {event.to_value ? <span>{event.to_value}</span> : null}
                  {event.note ? <span className="text-muted-foreground">{event.note}</span> : null}
                  {event.actor_email ? (
                    <span className="text-muted-foreground">by {event.actor_email}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
