import Link from "next/link";
import { notFound } from "next/navigation";

import { OrderStatusForms } from "@/components/order/order-status-forms";
import { Badge } from "@/components/ui/badge";
import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { hasAdminAccess } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
import { displayName, formatManilaDate } from "@/lib/domain/format";
import {
  availableStatusActions,
  ORDER_STATUS_LABELS,
  statusClasses,
  type OrderStatus,
} from "@/lib/domain/statusGates";
import { PageNotice, firstParam } from "@/components/page-notice";

export const instant = false;

export default async function StaffOrderQuickView({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff } = await requireWorkingBranch();
  const { id } = await params;
  const queryParams = await searchParams;
  const showMoney = hasAdminAccess(staff.roles);

  const orderResult = await query<{
    id: string;
    order_no: string;
    branch_id: string;
    source: string;
    status: string;
    payment_status: string;
    fulfillment_type: string;
    fulfillment_date: string;
    shelf_no: string | null;
    tag_outdated: boolean;
    recipient_name: string | null;
    recipient_mobile: string | null;
    card_message: string | null;
    special_instructions: string | null;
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
    buyer_name: string | null;
    buyer_mobile: string | null;
    branch_code: string;
    slot_letter: string | null;
    slot_label: string | null;
    slot_color: string | null;
    delivery_carrier: string | null;
    delivery_status: string | null;
  }>(
    `select o.id, o.order_no, o.branch_id, o.source, o.status, o.payment_status,
            o.fulfillment_type, to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date,
            o.shelf_no, o.tag_outdated, o.recipient_name, o.recipient_mobile,
            o.card_message, o.special_instructions, o.subtotal, o.discount_total,
            o.delivery_fee, o.delivery_fee_status, o.other_charges, o.total,
            o.amount_paid, o.balance, o.min_payment_required, o.balance_requested_at,
            c.full_name as buyer_name, c.mobile as buyer_mobile,
            b.code as branch_code, ts.letter as slot_letter, ts.label as slot_label,
            ts.color_hex as slot_color,
            d.carrier_type as delivery_carrier, d.status as delivery_status
     from orders o
     join branches b on b.id = o.branch_id
     left join customers c on c.id = o.customer_id
     left join time_slots ts on ts.id = o.slot_id
     left join deliveries d on d.order_id = o.id
     where o.id = $1`,
    [id],
  );
  const order = orderResult.rows[0];
  if (!order) notFound();
  if (!staff.branches.some((b) => b.id === order.branch_id)) notFound();

  const [itemsResult, paymentStats] = await Promise.all([
    query<{
      id: string;
      product_name_snap: string;
      variant_name_snap: string;
      qty: string;
      unit_price: string;
      line_total: string;
      override_reason: string | null;
      customization_notes: string | null;
      item_status: string;
    }>(
      `select id, product_name_snap, variant_name_snap, qty, unit_price, line_total,
              override_reason, customization_notes, item_status
       from order_items where order_id = $1 order by created_at, id`,
      [id],
    ),
    query<{ has_verified: boolean }>(
      `select exists(
         select 1 from payments where order_id = $1 and status = 'verified'
       ) as has_verified`,
      [id],
    ),
  ]);

  const hasCarrier = Boolean(
    order.delivery_carrier &&
      order.delivery_carrier !== "" &&
      order.delivery_status !== null,
  );
  const actions = availableStatusActions({
    status: order.status as OrderStatus,
    roles: staff.roles,
    fulfillmentType: order.fulfillment_type as "pickup" | "delivery",
    deliveryFeeStatus: order.delivery_fee_status as "not_applicable" | "pending" | "set",
    balance: Number(order.balance),
    minPaymentRequired: Number(order.min_payment_required),
    amountPaid: Number(order.amount_paid),
    hasCarrier,
    hasVerifiedPayments: Boolean(paymentStats.rows[0]?.has_verified),
  });

  return (
    <div className="flex flex-col gap-4 lg:mx-auto lg:max-w-5xl lg:grid lg:grid-cols-[1fr_340px] lg:items-start lg:gap-6">
      <div className="lg:col-span-2">
        <Link
          href="/staff/orders"
          className="text-sm text-brand-plum underline-offset-4 hover:underline"
        >
          ← Orders
        </Link>
      </div>

      <PageNotice notice={firstParam(queryParams.notice)} error={firstParam(queryParams.error)} />

      <div className="flex flex-col gap-4">
      <div
        className="rounded-2xl border border-border bg-card p-4 shadow-sm"
        style={{ borderTopWidth: 6, borderTopColor: order.slot_color ?? "#D81B7F" }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-mono text-sm font-semibold text-brand-plum-strong">
              {order.order_no}
            </p>
            <p className="mt-1 text-lg font-semibold">
              {displayName(order.buyer_name)}
              {order.fulfillment_type === "delivery" && order.recipient_name
                ? ` → ${order.recipient_name}`
                : ""}
            </p>
            <p className="text-sm text-muted-foreground">
              {order.fulfillment_type} · {formatManilaDate(order.fulfillment_date)}
              {order.slot_letter ? ` · Slot ${order.slot_letter}` : ""} · {order.branch_code}
            </p>
          </div>
          <div className="text-right">
            <p className="font-mono text-3xl font-bold leading-none">{order.shelf_no ?? "—"}</p>
            {order.tag_outdated ? (
              <Badge variant="destructive" className="mt-1">
                Tag outdated
              </Badge>
            ) : null}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <Badge variant="secondary" className={statusClasses(order.status)}>
            {ORDER_STATUS_LABELS[order.status as OrderStatus] ?? order.status}
          </Badge>
          <Badge variant="outline">{order.payment_status}</Badge>
          {order.balance_requested_at ? <Badge variant="outline">Balance requested</Badge> : null}
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card p-4">
        <h2 className="text-sm font-semibold">Items</h2>
        <ul className="mt-2 flex flex-col gap-2">
          {itemsResult.rows.map((item) => (
            <li key={item.id} className="flex items-start justify-between gap-2 text-sm">
              <div>
                <p className="font-medium">
                  {item.product_name_snap} — {item.variant_name_snap}
                </p>
                <p className="text-xs text-muted-foreground">
                  Qty {Number(item.qty)}
                  {item.override_reason ? ` · override ${item.override_reason}` : ""}
                  {item.item_status !== "pending" ? ` · ${item.item_status}` : ""}
                </p>
                {item.customization_notes ? (
                  <p className="text-xs text-muted-foreground">{item.customization_notes}</p>
                ) : null}
              </div>
              {showMoney ? <p className="font-medium">{formatPeso(Number(item.line_total))}</p> : null}
            </li>
          ))}
        </ul>
        {order.card_message ? (
          <p className="mt-3 rounded-lg bg-muted px-3 py-2 text-xs">
            <span className="font-medium">Card:</span> {order.card_message}
          </p>
        ) : null}
        {order.special_instructions ? (
          <p className="mt-2 rounded-lg bg-muted px-3 py-2 text-xs">
            <span className="font-medium">Instructions:</span> {order.special_instructions}
          </p>
        ) : null}
      </div>

      {showMoney ? (
        <div className="rounded-2xl border border-border bg-card p-4 text-sm">
          <h2 className="text-sm font-semibold">Payment</h2>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1">
            <dt className="text-muted-foreground">Total</dt>
            <dd className="text-right font-medium">{formatPeso(Number(order.total))}</dd>
            <dt className="text-muted-foreground">Paid</dt>
            <dd className="text-right">{formatPeso(Number(order.amount_paid))}</dd>
            <dt className="font-medium">Balance</dt>
            <dd className="text-right font-semibold">{formatPeso(Number(order.balance))}</dd>
          </dl>
          {order.fulfillment_type === "delivery" ? (
            <p className="mt-2 text-xs text-muted-foreground">
              Delivery fee: {order.delivery_fee_status}
              {order.delivery_fee_status === "set"
                ? ` · ${formatPeso(Number(order.delivery_fee))}`
                : ""}
            </p>
          ) : null}
        </div>
      ) : null}

      </div>

      <div className="flex flex-col gap-4">
      <div className="rounded-2xl border border-border bg-card p-4">
        <h2 className="text-sm font-semibold">Update status</h2>
        <div className="mt-3">
          <OrderStatusForms orderId={order.id} returnTo={`/staff/orders/${order.id}`} actions={actions} />
        </div>
      </div>

      <div className="flex flex-wrap gap-2 lg:flex-col">
        <Link
          href={`/print/order-form?order=${order.id}`}
          className="inline-flex min-h-12 items-center rounded-xl border border-border bg-background px-4 text-sm font-medium"
        >
          Production order form
        </Link>
        {showMoney ? (
          <>
            <Link
              href={`/print/tags?order=${order.id}`}
              className="inline-flex min-h-12 items-center rounded-xl border border-border bg-background px-4 text-sm font-medium"
            >
              Print tags
            </Link>
            <Link
              href={`/print/receipt?order=${order.id}`}
              className="inline-flex min-h-12 items-center rounded-xl border border-border bg-background px-4 text-sm font-medium"
            >
              Print receipt
            </Link>
            <Link
              href={`/admin/orders/${order.id}`}
              className="inline-flex min-h-12 items-center rounded-xl border border-border bg-background px-4 text-sm font-medium"
            >
              Full order details
            </Link>
          </>
        ) : null}
      </div>
      </div>
    </div>
  );
}
