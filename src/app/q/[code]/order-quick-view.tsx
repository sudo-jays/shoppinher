import Link from "next/link";
import { Banknote, ExternalLink, Printer, ScanLine } from "lucide-react";

import { PageNotice } from "@/components/page-notice";
import { OrderPipeline } from "@/components/order/order-pipeline";
import { OrderStatusBadge, PaymentStatusBadge } from "@/components/order/order-status-badge";
import { OrderStatusForms } from "@/components/order/order-status-forms";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { query } from "@/lib/db/server";
import { formatPeso } from "@/lib/domain/costing";
import { formatManilaDate } from "@/lib/domain/format";
import { paymentIntentLabel, type PaymentIntent } from "@/lib/domain/paymentIntent";
import type { OrderStatus, StatusAction } from "@/lib/domain/statusGates";
import { confirmCashPaymentAction } from "@/lib/orders/actions";
import { cn } from "@/lib/utils";

interface QuickViewOrder {
  id: string;
  order_no: string;
  status: string;
  payment_status: string;
  total: string;
  balance: string;
  amount_paid: string;
  subtotal: string;
  discount_total: string;
  delivery_fee: string;
  delivery_fee_status: string;
  rider_collect_due: string;
  fulfillment_type: "pickup" | "delivery";
  fulfillment_date: string;
  shelf_no: string | null;
  source: string;
  payment_intent: PaymentIntent;
  tracking_token: string;
  collected_amount: string | null;
  cod_remitted: boolean;
  buyer_name: string | null;
  buyer_mobile: string | null;
  buyer_email: string | null;
  recipient_name: string | null;
  recipient_mobile: string | null;
  slot_letter: string | null;
  slot_label: string | null;
}

interface QuickViewItem {
  product_name_snap: string;
  variant_name_snap: string;
  qty: string;
  item_status: string;
  customization_notes: string | null;
}

/**
 * Staff order quick view for /q/<order no or tracking token>. Extracted from
 * the QR resolver so order lookup/rendering stays self-contained and easy to
 * maintain alongside the other quick views (SKU, unit/label, delivery).
 */
export async function OrderQuickView({
  code,
  canSell,
  notice,
  error,
}: {
  code: string;
  canSell: boolean;
  notice?: string;
  error?: string;
}) {
  const orderResult = await query<QuickViewOrder>(
    `select o.id, o.order_no, o.status, o.payment_status, o.total, o.balance,
            o.amount_paid, o.subtotal, o.discount_total, o.delivery_fee,
            o.delivery_fee_status, o.rider_collect_due, o.fulfillment_type,
            to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date,
            o.shelf_no, o.source, o.payment_intent, o.tracking_token, d.collected_amount,
            exists(
              select 1 from rider_remittance_items ri
              join rider_remittances r on r.id = ri.remittance_id
              where ri.delivery_id = d.id and r.status = 'verified'
            ) as cod_remitted,
            c.full_name as buyer_name, c.mobile as buyer_mobile, c.email as buyer_email,
            o.recipient_name, o.recipient_mobile,
            ts.letter as slot_letter, ts.label as slot_label
       from orders o
       left join deliveries d on d.order_id = o.id
       left join customers c on c.id = o.customer_id
       left join time_slots ts on ts.id = o.slot_id
      where o.order_no = $1 or o.tracking_token = $1`,
    [code],
  );
  const order = orderResult.rows[0];
  if (!order) return null;

  const itemsResult = await query<QuickViewItem>(
    `select product_name_snap, variant_name_snap, qty, item_status, customization_notes
       from order_items
      where order_id = $1 and voided_at is null
      order by created_at, id`,
    [order.id],
  );

  const balance = Number(order.balance);
  const closed = ["cancelled", "expired"].includes(order.status);
  const isQuoteStage = ["quote_pending", "quoted"].includes(order.status);
  const hasUnremittedRiderCash =
    order.fulfillment_type === "delivery" &&
    Number(order.collected_amount ?? 0) > 0 &&
    !order.cod_remitted;
  const canConfirmCash =
    canSell && !closed && !isQuoteStage && balance > 0 && !hasUnremittedRiderCash;
  const canCompletePickup =
    canSell &&
    !closed &&
    order.fulfillment_type === "pickup" &&
    order.status === "ready" &&
    balance === 0;
  const quickStatusActions: StatusAction[] = [];
  if (order.status === "confirmed") {
    quickStatusActions.push({
      to: "in_production",
      label: "Start production",
      variant: "outline",
      canOverride: false,
    });
  }
  if (order.status === "confirmed" || order.status === "in_production") {
    quickStatusActions.push({
      to: "ready",
      label: "Mark Ready",
      variant: "outline",
      canOverride: false,
    });
  }
  if (order.status === "ready") {
    if (canCompletePickup) {
      quickStatusActions.push({
        to: "completed",
        label: "Complete pickup",
        variant: "default",
        canOverride: false,
      });
    }
    quickStatusActions.push({
      to: "in_production",
      label: "Undo Ready",
      variant: "outline",
      canOverride: false,
    });
  }
  const returnTo = `/q/${encodeURIComponent(code)}`;
  const contactLine = [order.buyer_mobile, order.buyer_email].filter(Boolean).join(" · ");

  return (
    <main className="mx-auto flex w-full max-w-lg flex-col gap-4 px-4 py-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <ScanLine className="size-4" aria-hidden="true" />
            Order quick view
          </div>
          <h1 className="mt-1 font-mono text-2xl font-semibold">{order.order_no}</h1>
          <p className="mt-1 text-lg font-semibold leading-tight">
            {order.buyer_name ?? "Walk-in customer"}
          </p>
          <p className="break-all text-xs text-muted-foreground">
            {contactLine || "No customer contact saved"}
          </p>
        </div>
        {order.shelf_no ? (
          <span className="shrink-0 rounded-xl bg-secondary px-3 py-1.5 font-mono text-lg font-bold text-brand-plum-strong">
            {order.shelf_no}
          </span>
        ) : null}
      </div>
      <PageNotice notice={notice} error={error} />
      <Card>
        <CardContent className="flex flex-col gap-3 pt-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <OrderStatusBadge
              status={order.status as OrderStatus}
              fulfillmentType={order.fulfillment_type}
            />
            <PaymentStatusBadge status={order.payment_status} />
            <Badge variant="outline">
              {order.fulfillment_type === "delivery" ? "Delivery" : "Pickup"}
            </Badge>
            <Badge variant="outline">{order.source.replaceAll("_", " ")}</Badge>
          </div>
          <OrderPipeline
            status={order.status as OrderStatus}
            fulfillmentType={order.fulfillment_type}
            compact
          />
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-xl border border-border bg-background p-3 text-xs">
            {order.fulfillment_type === "delivery" ? (
              <>
                <dt className="text-muted-foreground">Recipient</dt>
                <dd className="text-right font-medium">
                  {order.recipient_name ?? "—"}
                  {order.recipient_mobile ? ` · ${order.recipient_mobile}` : ""}
                </dd>
              </>
            ) : null}
            <dt className="text-muted-foreground">Schedule</dt>
            <dd className="text-right">
              {formatManilaDate(order.fulfillment_date)}
              {order.slot_letter ? ` · ${order.slot_letter} ${order.slot_label ?? ""}` : ""}
            </dd>
            <dt className="text-muted-foreground">Tracking code</dt>
            <dd className="text-right font-mono font-semibold tracking-wide">
              {order.tracking_token}
            </dd>
            {order.payment_intent !== "unspecified" ? (
              <>
                <dt className="text-muted-foreground">Payment preference</dt>
                <dd className="text-right font-medium">
                  {paymentIntentLabel(order.payment_intent)}
                </dd>
              </>
            ) : null}
          </dl>

          {itemsResult.rows.length > 0 ? (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Items ({itemsResult.rows.length})
              </p>
              <ul className="mt-1.5 flex flex-col gap-1.5">
                {itemsResult.rows.map((item, index) => (
                  <li
                    key={index}
                    className="rounded-lg border border-border bg-background px-2.5 py-2 text-xs"
                  >
                    <span className="font-semibold">
                      {Number(item.qty)} × {item.product_name_snap} — {item.variant_name_snap}
                    </span>
                    {item.item_status === "ready" ? (
                      <Badge variant="outline" className="ml-1.5">
                        ready
                      </Badge>
                    ) : null}
                    {item.customization_notes ? (
                      <span className="mt-0.5 block text-muted-foreground">
                        {item.customization_notes}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-xl bg-muted/40 p-3 text-sm">
            <dt className="text-muted-foreground">Total</dt>
            <dd className="text-right font-semibold">
              {order.status === "quote_pending" ? "To be quoted" : formatPeso(Number(order.total))}
            </dd>
            <dt className="text-muted-foreground">Paid</dt>
            <dd className="text-right">{formatPeso(Number(order.amount_paid))}</dd>
            <dt className="text-muted-foreground">Customer balance</dt>
            <dd
              className={
                balance > 0
                  ? "text-right font-semibold text-warning"
                  : "text-right font-semibold text-success"
              }
            >
              {formatPeso(balance)}
            </dd>
            {Number(order.rider_collect_due) > 0 ? (
              <>
                <dt className="text-muted-foreground">To collect from rider</dt>
                <dd className="text-right font-semibold text-warning">
                  {formatPeso(Number(order.rider_collect_due))}
                </dd>
              </>
            ) : null}
          </dl>

          <div className="flex flex-col gap-2.5 border-t border-border pt-3">
            {canConfirmCash ? (
              <form action={confirmCashPaymentAction}>
                <input type="hidden" name="order_id" value={order.id} />
                <input type="hidden" name="return_to" value={returnTo} />
                <button
                  type="submit"
                  className={cn(
                    buttonVariants({ variant: "default", size: "lg" }),
                    "min-h-12 w-full rounded-xl text-base font-semibold shadow-sm",
                  )}
                >
                  <Banknote className="size-5" aria-hidden="true" />
                  Confirm cash payment {formatPeso(balance)}
                </button>
              </form>
            ) : null}
            {quickStatusActions.length > 0 ? (
              <OrderStatusForms
                orderId={order.id}
                returnTo={returnTo}
                fromStatus={order.status as OrderStatus}
                actions={quickStatusActions}
              />
            ) : null}
            {canSell && !canConfirmCash && balance > 0 && !closed && !isQuoteStage ? (
              <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                {hasUnremittedRiderCash
                  ? "Rider holds unremitted COD — verify the remittance in Payments to settle this order."
                  : "Open the order to record a non-cash payment or adjust the balance."}
              </p>
            ) : null}
            <div className="grid grid-cols-2 gap-2">
              <Link
                href={`/staff/orders/${order.id}`}
                className={cn(
                  buttonVariants({ variant: "default", size: "lg" }),
                  "col-span-2 min-h-12 rounded-xl text-base font-semibold shadow-sm",
                )}
              >
                <ExternalLink className="size-4" aria-hidden="true" />
                Open order
              </Link>
              <Link
                href={`/print/tags?order=${order.id}`}
                className={cn(
                  buttonVariants({ variant: "outline", size: "lg" }),
                  "min-h-12 rounded-xl text-sm font-semibold",
                )}
              >
                <Printer className="size-4 text-brand-plum" aria-hidden="true" />
                Print tag
              </Link>
              <Link
                href="/staff/scan"
                className={cn(
                  buttonVariants({ variant: "outline", size: "lg" }),
                  "min-h-12 rounded-xl text-sm font-semibold",
                )}
              >
                <ScanLine className="size-4 text-brand-plum" aria-hidden="true" />
                Scan another
              </Link>
            </div>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
