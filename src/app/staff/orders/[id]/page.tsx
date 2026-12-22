import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CheckCircle2, Clock, Hammer, Package } from "lucide-react";

import { BackButton } from "@/components/back-button";
import { CopyButton } from "@/components/order/copy-button";
import { AddOrderItems } from "@/components/order/add-order-items";
import { FulfillFromStock, type StockUnitOption } from "@/components/order/fulfill-from-stock";
import { OrderItemActions } from "@/components/order/order-item-actions";
import { FulfillmentEditor } from "@/components/order/fulfillment-editor";
import { OrderActionButtons } from "@/components/order/order-action-buttons";
import { PaymentHistory, type PaymentHistoryItem } from "@/components/order/payment-history";
import {
  BalanceRequestedBadge,
  OrderStatusBadge,
  PaymentStatusBadge,
  TagOutdatedBadge,
} from "@/components/order/order-status-badge";
import { OrderPipeline } from "@/components/order/order-pipeline";
import { OrderStatusForms } from "@/components/order/order-status-forms";
import { QuoteEditor, type QuoteEditorItem } from "@/components/order/quote-editor";
import { TrackingCodePanel } from "@/components/tracking/tracking-code";
import { PageNotice, firstParam } from "@/components/page-notice";
import { requireWorkingBranch } from "@/lib/auth/session";
import { loadCapacityMap } from "@/lib/capacity/data";
import { query } from "@/lib/db/server";
import { hasAdminAccess } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
import { paidStubMessage, riderPayoutBlockReason } from "@/lib/domain/delivery";
import { displayName, formatManilaDate, formatManilaDateTime } from "@/lib/domain/format";
import { paymentIntentLabel, type PaymentIntent } from "@/lib/domain/paymentIntent";
import {
  formatQuoteVersion,
  isQuoteStage,
  QUOTE_STATUS_LABELS,
  type QuoteStatus,
} from "@/lib/domain/quotes";
import { remittanceStatusLabel } from "@/lib/domain/rider";
import { payRiderAction } from "@/lib/delivery/actions";
import {
  availableStatusActions,
  canChangeFulfillmentType,
  ORDER_STATUS_LABELS,
  type OrderStatus,
} from "@/lib/domain/statusGates";
import { serverEnv } from "@/lib/env";
import {
  approveRiderFeeAction,
  confirmCashPaymentAction,
  recordPaymentAction,
  requestBalanceAction,
  setDeliveryCarrierAction,
  setDeliveryFeeAction,
} from "@/lib/orders/actions";
import { resendQuoteEmailAction } from "@/lib/quotes/actions";
import { cn } from "@/lib/utils";
import { loadSaleData } from "@/lib/pos/data";
import { ScheduleForm } from "./schedule-form";

export const instant = false;

interface PaymentHistoryRow {
  id: string;
  payment_no: string;
  kind: string;
  amount: string;
  status: string;
  reference_no: string | null;
  paid_at: Date | string;
  verified_at: Date | string | null;
  rejection_reason: string | null;
  method_name: string;
  verified_by_email: string | null;
  proof_path: string | null;
}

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
    fulfillment_type: "pickup" | "delivery";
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
    rider_collect_due: string;
    min_payment_required: string;
    balance_requested_at: Date | string | null;
    expires_at: Date | string | null;
    payment_intent: PaymentIntent;
    payment_intent_at: Date | string | null;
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
    delivery_rider_fee_status: string | null;
    delivery_rider_fee_proposed: string | null;
    delivery_rider_fee_note: string | null;
    delivery_address_line: string | null;
    delivery_barangay: string | null;
    delivery_municipality: string | null;
    delivery_landmark: string | null;
    delivery_id: string | null;
    delivery_rider_id: string | null;
    delivery_rider_name: string | null;
    delivery_rider_plate: string | null;
    delivery_rider_mobile: string | null;
    delivery_rider_pay_status: string | null;
    delivery_rider_payout_id: string | null;
    delivery_payout_no: string | null;
    delivery_payout_paid_at: Date | string | null;
    delivery_paid_by_name: string | null;
    delivery_paid_by_email: string | null;
    delivery_cod_amount: string | null;
    delivery_lat: string | null;
    delivery_lng: string | null;
    delivery_collected_amount: string | null;
    delivery_received_by: string | null;
    delivery_delivered_at: Date | string | null;
  }>(
    `select o.id, o.order_no, o.branch_id, o.source, o.status, o.payment_status,
            o.fulfillment_type, to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date,
            o.slot_id, o.shelf_no, o.tag_outdated, o.tracking_token, o.recipient_name,
            o.recipient_mobile, o.card_message, o.special_instructions, o.internal_notes,
            o.subtotal, o.discount_total, o.delivery_fee, o.delivery_fee_status,
            o.other_charges, o.total, o.amount_paid, o.balance, o.rider_collect_due,
            o.min_payment_required,
            o.balance_requested_at, o.expires_at, o.payment_intent, o.payment_intent_at,
            o.created_at,
            b.code as branch_code, b.name as branch_name,
            ts.letter as slot_letter, ts.label as slot_label, ts.color_hex as slot_color,
            c.full_name as buyer_name, c.mobile as buyer_mobile, c.email as buyer_email,
            d.carrier_type as delivery_carrier_type, d.courier_name as delivery_courier_name,
            d.courier_ref as delivery_courier_ref, d.control_no as delivery_control_no,
            d.status as delivery_status, d.rider_fee as delivery_rider_fee,
            d.rider_fee_status as delivery_rider_fee_status,
            d.rider_fee_proposed as delivery_rider_fee_proposed,
            d.rider_fee_note as delivery_rider_fee_note,
            d.address_line as delivery_address_line, d.barangay as delivery_barangay,
            d.municipality as delivery_municipality, d.landmark as delivery_landmark,
            d.id as delivery_id, d.rider_id as delivery_rider_id,
            r.full_name as delivery_rider_name, r.plate_no as delivery_rider_plate,
            r.mobile as delivery_rider_mobile,
            d.rider_pay_status as delivery_rider_pay_status,
            d.rider_payout_id as delivery_rider_payout_id,
            rp.payout_no as delivery_payout_no, rp.paid_at as delivery_payout_paid_at,
            sp.full_name as delivery_paid_by_name, sp.email as delivery_paid_by_email,
            d.cod_amount as delivery_cod_amount, d.lat as delivery_lat, d.lng as delivery_lng,
            d.collected_amount as delivery_collected_amount,
            d.received_by as delivery_received_by,
            d.delivered_at as delivery_delivered_at
     from orders o
     join branches b on b.id = o.branch_id
     left join time_slots ts on ts.id = o.slot_id
     left join customers c on c.id = o.customer_id
     left join deliveries d on d.order_id = o.id
     left join riders r on r.id = d.rider_id
     left join rider_payouts rp on rp.id = d.rider_payout_id
     left join staff_profiles sp on sp.user_id = rp.paid_by
     where o.id = $1`,
    [id],
  );
  const order = orderResult.rows[0];
  if (!order) notFound();
  if (!staff.branches.some((b) => b.id === order.branch_id)) redirect("/staff/orders");

  const [
    itemsResult,
    paymentsResult,
    methodsResult,
    eventsResult,
    slotsResult,
    presetsResult,
    ridersResult,
    deliveryProofsResult,
    deliveryRemittancesResult,
    capacity,
    itemMaterialsResult,
    quotesResult,
    referencesResult,
    quoteMaterialsResult,
  ] = await Promise.all([
      query<{
        id: string;
        product_name_snap: string;
        variant_name_snap: string;
        variant_id: string | null;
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
        `select oi.id, oi.product_name_snap, oi.variant_name_snap, oi.variant_id, oi.sku_snap, oi.qty,
                oi.catalog_price, oi.unit_price, oi.override_reason, oi.override_note,
                oi.line_total, oi.unit_cost_snap, oi.item_status, oi.fulfillment_mode,
                oi.customization_notes, pu.unit_code
         from order_items oi
         left join product_units pu on pu.id = oi.product_unit_id
         where oi.order_id = $1 and oi.voided_at is null order by oi.created_at, oi.id`,
        [id],
      ),
      query<PaymentHistoryRow>(
        `select p.id, p.payment_no, p.kind, p.amount, p.status, p.reference_no, p.paid_at,
                p.verified_at, p.rejection_reason,
                pm.name as method_name, sp.email as verified_by_email,
                (select a.path from attachments a
                 where a.owner_type = 'payment' and a.owner_id = p.id and a.kind = 'payment_proof'
                 order by a.created_at desc limit 1) as proof_path
         from payments p
         join payment_methods pm on pm.id = p.method_id
         left join staff_profiles sp on sp.user_id = p.verified_by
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
        actor_rider_name: string | null;
      }>(
        `select oe.id, oe.type, oe.from_value, oe.to_value, oe.note, oe.at,
                sp.email as actor_email, rdr.full_name as actor_rider_name
         from order_events oe
         left join staff_profiles sp on sp.user_id = oe.actor_user_id
         left join riders rdr on rdr.id = oe.actor_rider_id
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
      query<{ id: string; path: string }>(
        `select id, path from attachments
          where owner_type = 'delivery' and owner_id = $1 and kind = 'delivery_proof'
          order by created_at`,
        [order.delivery_id],
      ),
      query<{
        remittance_no: string;
        status: string;
        amount: string;
        method_name: string;
        rejection_reason: string | null;
        submitted_at: Date | string;
        verified_at: Date | string | null;
      }>(
        `select r.remittance_no, r.status, ri.amount, pm.name as method_name,
                r.rejection_reason, r.submitted_at, r.verified_at
           from rider_remittance_items ri
           join rider_remittances r on r.id = ri.remittance_id
           join payment_methods pm on pm.id = r.method_id
          where ri.delivery_id = $1
          order by r.submitted_at desc
          limit 5`,
        [order.delivery_id],
      ),
      loadCapacityMap(order.branch_id),
      query<{
        order_item_id: string;
        material_id: string;
        name: string;
        stock_unit: string;
        qty: string;
      }>(
        `select oim.order_item_id, oim.material_id, m.name, m.stock_unit, oim.qty
           from order_item_materials oim
           join order_items oi on oi.id = oim.order_item_id
           join materials m on m.id = oim.material_id
          where oi.order_id = $1 and oi.voided_at is null
          order by oim.order_item_id, lower(m.name)`,
        [id],
      ),
      query<{
        id: string;
        version: number;
        items_total: string;
        delivery_fee: string;
        total: string;
        message: string | null;
        status: QuoteStatus;
        sent_at: Date | string | null;
        expires_at: Date | string | null;
        responded_at: Date | string | null;
        response_note: string | null;
      }>(
        `select id, version, items_total, delivery_fee, total, message, status,
                sent_at, expires_at, responded_at, response_note
           from quotes where order_id = $1 order by version desc limit 10`,
        [id],
      ),
      query<{ id: string; path: string }>(
        `select id, path from attachments
          where owner_type = 'order' and owner_id = $1 and kind = 'reference'
          order by created_at`,
        [id],
      ),
      query<{ id: string; name: string; stock_unit: string }>(
        `select id, name, stock_unit from materials where is_active order by lower(name)`,
      ),
    ]);
  const deliveryProofs = deliveryProofsResult.rows;
  const deliveryRemittances = deliveryRemittancesResult.rows;
  const deliveryRemittanceVerified = deliveryRemittances.some(
    (remittance) => remittance.status === "verified",
  );

  const items = itemsResult.rows;
  const itemMaterialsByItem = new Map<
    string,
    { materialId: string; name: string; unit: string; qty: number }[]
  >();
  for (const row of itemMaterialsResult.rows) {
    const list = itemMaterialsByItem.get(row.order_item_id) ?? [];
    list.push({
      materialId: row.material_id,
      name: row.name,
      unit: row.stock_unit,
      qty: Number(row.qty),
    });
    itemMaterialsByItem.set(row.order_item_id, list);
  }
  const quotes = quotesResult.rows;
  const latestQuote = quotes[0] ?? null;
  const references = referencesResult.rows;
  const quoteMaterials = quoteMaterialsResult.rows;
  const variantIds = [
    ...new Set(items.map((item) => item.variant_id).filter((value): value is string => Boolean(value))),
  ];
  const stockUnitsResult =
    canManage && variantIds.length > 0
      ? await query<{
          id: string;
          unit_code: string;
          produced_at: Date | string;
          variant_id: string;
          product_name: string;
          variant_name: string;
          sku: string;
        }>(
          `select pu.id, pu.unit_code, pu.produced_at, pu.variant_id,
                  p.name as product_name, v.name as variant_name, v.sku
           from product_units pu
           join product_variants v on v.id = pu.variant_id
           join products p on p.id = v.product_id
           where pu.branch_id = $1 and pu.status = 'in_stock'
             and pu.variant_id = any($2::uuid[])
           order by pu.produced_at, pu.unit_code`,
          [order.branch_id, variantIds],
        )
      : { rows: [] };
  const unitsByVariant = new Map<string, StockUnitOption[]>();
  for (const unit of stockUnitsResult.rows) {
    const list = unitsByVariant.get(unit.variant_id) ?? [];
    list.push({
      id: unit.id,
      unitCode: unit.unit_code,
      producedAt: formatManilaDate(unit.produced_at),
      productName: unit.product_name,
      variantName: unit.variant_name,
      sku: unit.sku,
    });
    unitsByVariant.set(unit.variant_id, list);
  }
  const payments = paymentsResult.rows;
  const submittedPaymentCount = payments.filter((payment) => payment.status === "submitted").length;
  const paymentHistory: PaymentHistoryItem[] = payments.map((payment) => ({
    id: payment.id,
    payment_no: payment.payment_no,
    kind: payment.kind,
    amount: payment.amount,
    status: payment.status,
    reference_no: payment.reference_no,
    paid_at: new Date(payment.paid_at).toISOString(),
    method_name: payment.method_name,
    verified_at: payment.verified_at ? new Date(payment.verified_at).toISOString() : null,
    verified_by_email: payment.verified_by_email,
    rejection_reason: payment.rejection_reason,
    proof_path: payment.proof_path,
  }));
  const methods = methodsResult.rows;
  const balance = Number(order.balance);
  const riderCollectDue = Number(order.rider_collect_due);
  const hasVerifiedPayments = payments.some((p) => p.status === "verified");
  const hasCarrier = Boolean(order.delivery_carrier_type);
  const deliveryCarrierLabel = order.delivery_carrier_type
    ? order.delivery_carrier_type === "rider"
      ? [order.delivery_rider_name ?? "Rider", order.delivery_rider_plate]
          .filter(Boolean)
          .join(" · ")
      : [order.delivery_courier_name, order.delivery_courier_ref].filter(Boolean).join(" · ")
    : null;
  const riderPaid = order.delivery_rider_pay_status === "paid";
  const payoutBlockReason =
    order.delivery_id && !riderPaid
      ? riderPayoutBlockReason({
          status: order.delivery_status ?? "pending",
          carrierType: order.delivery_carrier_type,
          riderId: order.delivery_rider_id,
          riderPayStatus: order.delivery_rider_pay_status ?? "unpaid",
          controlNo: order.delivery_control_no,
          riderFee: Number(order.delivery_rider_fee ?? 0),
          riderFeeStatus: order.delivery_rider_fee_status,
          riderCollectDue,
        })
      : null;
  const canPayRider =
    canManage && Boolean(order.delivery_id) && !riderPaid && !payoutBlockReason;
  const status = order.status as OrderStatus;
  const fulfillmentType = order.fulfillment_type;
  const actions = availableStatusActions({
    status,
    roles: staff.roles,
    fulfillmentType,
    deliveryFeeStatus: order.delivery_fee_status as "not_applicable" | "pending" | "set",
    balance,
    minPaymentRequired: Number(order.min_payment_required),
    amountPaid: Number(order.amount_paid),
    hasCarrier,
    hasVerifiedPayments,
  });
  const productionActions =
    status === "confirmed" || status === "in_production" || status === "ready"
      ? actions.filter((a) => a.to === "in_production" || a.to === "ready")
      : [];
  const canEditItems = canManage && ["confirmed", "in_production", "quote_pending"].includes(status);
  const addItemsData =
    canManage && ["confirmed", "in_production", "ready", "quote_pending"].includes(status)
      ? await loadSaleData(order.branch_id)
      : null;
  const quoteEditorItems: QuoteEditorItem[] = items.map((item) => ({
    id: item.id,
    productName: item.product_name_snap,
    variantName: item.variant_name_snap,
    sku: item.sku_snap,
    qty: Number(item.qty),
    unitPrice: Number(item.unit_price),
    customizationNotes: item.customization_notes,
    materials: itemMaterialsByItem.get(item.id) ?? [],
  }));
  const quoteExpirySettingResult = await query<{ value: unknown }>(
    `select value from settings where key = 'quote_expiry_hours'`,
  );
  const parsedQuoteExpiry = Number(quoteExpirySettingResult.rows[0]?.value ?? 24);
  const quoteExpiryHoursDefault =
    Number.isFinite(parsedQuoteExpiry) && parsedQuoteExpiry > 0 ? parsedQuoteExpiry : 24;
  const otherActions = actions.filter((a) => !productionActions.includes(a));
  const fulfillmentActions = otherActions.filter((a) => a.to !== "cancelled");
  const cancelActions = otherActions.filter((a) => a.to === "cancelled");

  const cancelled = status === "cancelled" || status === "expired";
  const backHref = canManage ? "/staff/orders" : "/staff/production";
  const trackingUrl = serverEnv.trackerUrlForToken(order.tracking_token);
  const isQuoteStatus = isQuoteStage(status);
  const quoteLinkMessage = [
    `Hi ${displayName(order.buyer_name)}! About your Shoppinher custom request ${order.order_no}:`,
    status === "quote_pending"
      ? "We received your custom design request and our team is preparing your quote. No payment is needed yet."
      : "Your custom quote is ready. Open your tracking page to accept it, request changes, or decline.",
    `Tracking code: ${order.tracking_token}`,
    `View your request: ${trackingUrl}`,
  ].join("\n");
  const messengerMessage = [
    `Hi ${displayName(order.buyer_name)}! Update on your Shoppinher order ${order.order_no}:`,
    `Status: ${ORDER_STATUS_LABELS[status] ?? status}`,
    `Fulfillment: ${order.fulfillment_type} · ${formatManilaDate(order.fulfillment_date)}${
      order.slot_letter ? ` · Slot ${order.slot_letter} (${order.slot_label ?? ""})` : ""
    }`,
    `Total: ${formatPeso(Number(order.total))} · Paid: ${formatPeso(
      Number(order.amount_paid),
    )} · Balance: ${formatPeso(balance)}`,
    `Tracking code: ${order.tracking_token}`,
    fulfillmentType === "delivery"
      ? `Delivery fee: ${
          order.delivery_fee_status === "set"
            ? formatPeso(Number(order.delivery_fee))
            : "to be confirmed by staff"
        }`
      : null,
    balance > 0
      ? "You can settle the balance via GCash/Maribank/BDO and send us the reference number."
      : null,
    `Track your order: ${trackingUrl}`,
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <BackButton href={backHref} label={canManage ? "Orders" : "Production"} />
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
              {order.fulfillment_type === "delivery" && order.delivery_control_no ? (
                <Link
                  href={`/print/delivery-form?order=${order.id}`}
                  className="inline-flex h-10 items-center rounded-lg border border-border bg-background px-3 text-sm font-medium hover:bg-muted"
                >
                  Delivery form
                </Link>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      <PageNotice notice={firstParam(queryParams.notice)} error={firstParam(queryParams.error)} />

      {/* Order header summary */}
      <section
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
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {fulfillmentType} · {formatManilaDate(order.fulfillment_date)}
              {order.slot_letter ? ` · Slot ${order.slot_letter} (${order.slot_label ?? ""})` : ""}{" "}
              · {order.branch_code}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <OrderStatusBadge status={status} fulfillmentType={fulfillmentType} />
              {canManage ? <PaymentStatusBadge status={order.payment_status} /> : null}
              {canManage && order.balance_requested_at && balance > 0 ? (
                <BalanceRequestedBadge />
              ) : null}
              {order.tag_outdated ? <TagOutdatedBadge /> : null}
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

        {status === "awaiting_payment" ? (
          <div className="mt-4 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
            <p className="font-semibold">Awaiting payment confirmation</p>
            <p className="mt-0.5 text-xs">
              Minimum downpayment {formatPeso(Number(order.min_payment_required))} · verified paid{" "}
              {formatPeso(Number(order.amount_paid))} · balance {formatPeso(balance)}
              {order.expires_at
                ? ` · expires ${formatManilaDateTime(order.expires_at)}`
                : ""}
              {submittedPaymentCount > 0
                ? ` · ${submittedPaymentCount} submitted payment${submittedPaymentCount === 1 ? "" : "s"} waiting in Payments.`
                : ""}
            </p>
          </div>
        ) : null}
      </section>

      {canManage && (isQuoteStatus || latestQuote?.status === "accepted") ? (
        <section className="rounded-2xl border border-primary/30 bg-card p-4 shadow-sm lg:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Custom quote</h2>
            {latestQuote ? (
              <span className="rounded-full border border-border bg-muted/50 px-2.5 py-1 text-xs font-semibold">
                {formatQuoteVersion(latestQuote.version)} · {QUOTE_STATUS_LABELS[latestQuote.status]}
              </span>
            ) : (
              <span className="text-xs text-muted-foreground">New request</span>
            )}
          </div>
          {status === "quote_pending" ? (
            <div className="mt-3 flex flex-col gap-4">
              {latestQuote?.status === "changes_requested" && latestQuote.response_note ? (
                <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
                  <strong>Customer requested changes:</strong> {latestQuote.response_note}
                </p>
              ) : null}
              <QuoteEditor
                orderId={order.id}
                fulfillmentType={fulfillmentType}
                initialDeliveryFee={Number(order.delivery_fee)}
                initialExpiryHours={quoteExpiryHoursDefault}
                defaultExpiryHours={quoteExpiryHoursDefault}
                initialMessage={latestQuote?.message ?? ""}
                items={quoteEditorItems}
                materialOptions={quoteMaterials}
              />
            </div>
          ) : latestQuote ? (
            <div className="mt-3 flex flex-col gap-3">
              {latestQuote.message ? (
                <p className="whitespace-pre-wrap rounded-xl bg-muted/60 px-3 py-2 text-sm">
                  {latestQuote.message}
                </p>
              ) : null}
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Items total</dt>
                <dd className="text-right">{formatPeso(Number(latestQuote.items_total))}</dd>
                <dt className="text-muted-foreground">Delivery fee</dt>
                <dd className="text-right">
                  {fulfillmentType === "delivery"
                    ? formatPeso(Number(latestQuote.delivery_fee))
                    : "—"}
                </dd>
                <dt className="border-t border-border pt-1 font-semibold">Quote total</dt>
                <dd className="border-t border-border pt-1 text-right font-semibold">
                  {formatPeso(Number(latestQuote.total))}
                </dd>
              </dl>
              {latestQuote.sent_at ? (
                <p className="text-xs text-muted-foreground">
                  Sent {formatManilaDateTime(latestQuote.sent_at)}
                  {latestQuote.expires_at
                    ? ` · expires ${formatManilaDateTime(latestQuote.expires_at)}`
                    : ""}
                  {latestQuote.responded_at
                    ? ` · responded ${formatManilaDateTime(latestQuote.responded_at)}`
                    : ""}
                </p>
              ) : null}
              {latestQuote.status === "accepted" ? (
                <p className="rounded-xl border border-success/40 bg-success/10 px-3 py-2 text-xs text-success">
                  Accepted by the customer — these lines are locked and payments are now open.
                </p>
              ) : latestQuote.status === "changes_requested" ? (
                <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                  Customer requested changes: {latestQuote.response_note}
                </p>
              ) : status === "quoted" ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs text-muted-foreground">
                    Waiting for the customer to Accept, Request changes, or Decline on their
                    tracking page.
                  </p>
                  <form action={resendQuoteEmailAction}>
                    <input type="hidden" name="order_id" value={order.id} />
                    <button
                      type="submit"
                      className="inline-flex min-h-10 items-center rounded-lg border border-border bg-background px-3 text-xs font-semibold hover:bg-secondary"
                    >
                      Resend quote email
                    </button>
                  </form>
                </div>
              ) : null}
              {quotes.length > 1 ? (
                <ul className="border-t border-border pt-2 text-xs text-muted-foreground">
                  {quotes.map((quote) => (
                    <li key={quote.id} className="flex items-center justify-between gap-2 py-0.5">
                      <span>
                        {formatQuoteVersion(quote.version)} · {QUOTE_STATUS_LABELS[quote.status]}
                        {quote.sent_at ? ` · ${formatManilaDateTime(quote.sent_at)}` : ""}
                      </span>
                      <span>{formatPeso(Number(quote.total))}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {isQuoteStage(status) ? (
        <div className="rounded-xl border border-info/40 bg-info/10 px-3 py-2 text-xs text-info">
          {status === "quote_pending"
            ? "Custom request — set the quote lines, recipe, delivery fee and message above, then send the quote. Payments stay disabled until the customer accepts."
            : "Quote sent — the customer must accept it on their tracking page before payments open."}
        </div>
      ) : null}

      <div
        className={cn(
          "grid gap-5 lg:items-start",
          canManage ? "lg:grid-cols-[minmax(0,1fr)_340px]" : "mx-auto w-full max-w-3xl",
        )}
      >
        <div className="flex min-w-0 flex-col gap-5">
          {/* Customer & fulfillment — clearly visible above production */}
          <section className="min-w-0 rounded-2xl border border-border bg-card p-4 shadow-sm lg:p-5">
            <h2 className="text-base font-semibold">Customer &amp; fulfillment</h2>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl bg-muted/50 p-3 text-sm">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Buyer
                </p>
                <p className="mt-1 font-semibold">{order.buyer_name ?? "—"}</p>
                {order.buyer_mobile ? (
                  <p className="text-muted-foreground">{order.buyer_mobile}</p>
                ) : null}
                {order.buyer_email ? (
                  <p className="break-all text-muted-foreground">{order.buyer_email}</p>
                ) : null}
              </div>
              <div className="rounded-xl bg-muted/50 p-3 text-sm">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Fulfillment
                </p>
                <p className="mt-1 font-semibold capitalize">
                  {fulfillmentType} · {formatManilaDate(order.fulfillment_date)}
                </p>
                {order.slot_letter ? (
                  <p className="text-muted-foreground">
                    Slot {order.slot_letter} · {order.slot_label ?? ""}
                  </p>
                ) : null}
                {order.recipient_name ? (
                  <p className="mt-1 text-muted-foreground">
                    Recipient: {order.recipient_name}
                    {order.recipient_mobile ? ` · ${order.recipient_mobile}` : ""}
                  </p>
                ) : null}
                {fulfillmentType === "delivery" ? (
                  <>
                    {order.delivery_address_line ? (
                      <p className="mt-1 break-words text-muted-foreground">
                        {order.delivery_address_line}
                        {order.delivery_barangay ? `, Brgy. ${order.delivery_barangay}` : ""}
                        {order.delivery_municipality ? `, ${order.delivery_municipality}` : ""}
                        {order.delivery_landmark ? ` (${order.delivery_landmark})` : ""}
                      </p>
                    ) : null}
                    <p className="mt-1 text-muted-foreground">
                      Courier:{" "}
                      {hasCarrier
                        ? `${order.delivery_carrier_type} · ${deliveryCarrierLabel}${
                            order.delivery_control_no ? ` · ${order.delivery_control_no}` : ""
                          }`
                        : "not assigned"}
                    </p>
                  </>
                ) : null}
              </div>
            </div>
            {isQuoteStatus ? (
              <div className="mt-3 rounded-xl border border-border bg-muted/40 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Customer quote link
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <CopyButton text={quoteLinkMessage} label="Copy quote message" />
                  <CopyButton text={trackingUrl} label="Copy tracking link" />
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Share this with Facebook/phone customers so they can view and respond to their
                  quote. The customer also receives a quote email when an email address is on file.
                </p>
              </div>
            ) : null}
            <div className="mt-3">
              <TrackingCodePanel
                compact
                code={order.tracking_token}
                url={trackingUrl}
                title="Customer tracking code"
                description="Share this code or link with the customer for tracking and balance payment."
              />
            </div>
            {references.length > 0 ? (
              <div className="mt-3 rounded-xl border border-border bg-background p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Reference photos ({references.length})
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {references.map((reference) => (
                    <a
                      key={reference.id}
                      href={`/api/files/${reference.path}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="size-20 overflow-hidden rounded-lg border border-border bg-secondary"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`/api/files/${reference.path}`}
                        alt="Customer reference photo"
                        className="size-full object-cover"
                      />
                    </a>
                  ))}
                </div>
              </div>
            ) : null}
            <p className="mt-3 text-xs text-muted-foreground">
              Source: <span className="capitalize">{order.source}</span> · Ordered{" "}
              {formatManilaDateTime(order.created_at)}
            </p>
            {order.card_message || order.special_instructions || order.internal_notes ? (
              <div className="mt-3 flex flex-col gap-2">
                {order.card_message ? (
                  <p className="rounded-xl bg-muted/60 px-3 py-2 text-xs">
                    <span className="font-semibold">Card message:</span> {order.card_message}
                  </p>
                ) : null}
                {order.special_instructions ? (
                  <p className="rounded-xl bg-muted/60 px-3 py-2 text-xs">
                    <span className="font-semibold">Special instructions:</span>{" "}
                    {order.special_instructions}
                  </p>
                ) : null}
                {order.internal_notes ? (
                  <p className="rounded-xl bg-muted/60 px-3 py-2 text-xs">
                    <span className="font-semibold">Internal notes:</span> {order.internal_notes}
                  </p>
                ) : null}
              </div>
            ) : null}
          </section>

          {/* Order workflow card: production + fulfillment + cancel */}
          <section className="min-w-0 rounded-2xl border border-border bg-card p-4 shadow-sm lg:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <Hammer className="size-4 text-brand-plum" aria-hidden="true" />
                Production &amp; fulfillment
              </h2>
              <span className="text-xs text-muted-foreground">
                {fulfillmentType === "delivery"
                  ? "Delivery workflow · 5 stages"
                  : "Pickup workflow · 4 stages"}
              </span>
            </div>

            {cancelled ? (
              <p className="mt-3 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                This order is {status}. Production and fulfillment are closed.
              </p>
            ) : (
              <>
                <div className="mt-4">
                  <OrderPipeline status={status} fulfillmentType={fulfillmentType} />
                </div>

                {productionActions.length > 0 ? (
                  <div className="mt-3 flex flex-col gap-2 rounded-xl bg-muted/50 p-3">
                    <p className="text-xs text-muted-foreground">
                      {status === "confirmed"
                        ? "Not started yet — start production when work begins, or mark Ready when it is done."
                        : status === "ready"
                          ? "Ready was marked. Undo Ready returns this order to In production and reverses the recipe materials / counted add-ons consumed."
                          : "In production — mark Ready when finished. Recipe materials are consumed once when Ready."}
                    </p>
                    <OrderStatusForms
                      orderId={order.id}
                      returnTo={`/staff/orders/${order.id}`}
                      fromStatus={status}
                      actions={productionActions}
                    />
                  </div>
                ) : status === "out_for_delivery" || status === "completed" ? (
                  <p className="mt-3 flex items-center gap-2 text-sm font-medium text-success">
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                    Production is finished for this order.
                  </p>
                ) : null}

                {canManage && fulfillmentActions.length > 0 ? (
                  <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Next fulfillment step
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {status === "ready" && fulfillmentType === "pickup"
                        ? "Hand over the order once the balance is fully settled."
                        : status === "ready" && fulfillmentType === "delivery"
                          ? "Dispatch after the delivery fee is set and a courier is assigned. Any remaining balance is collected on delivery (COD)."
                          : status === "out_for_delivery"
                            ? "Mark delivered when the recipient receives the order (collect COD if applicable), or return it to Ready if delivery failed."
                            : "Continue the order workflow."}
                    </p>
                    {fulfillmentActions
                      .filter((action) => action.blockedBy && !action.canOverride)
                      .map((action) => (
                        <div
                          key={action.to}
                          role="status"
                          className="flex flex-wrap items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning"
                        >
                          <span>
                            <strong>{action.label} blocked:</strong> {action.blockedBy}.
                          </span>
                          {action.blockedBy?.includes("Balance") ? (
                            <a
                              href="#payments"
                              className="font-semibold underline underline-offset-4"
                            >
                              Record payment
                            </a>
                          ) : null}
                        </div>
                      ))}
                    {balance > 0 &&
                    fulfillmentType === "delivery" &&
                    ["ready", "out_for_delivery"].includes(status) ? (
                      <p className="rounded-xl border border-info/40 bg-info/10 px-3 py-2 text-sm font-medium text-info">
                        {status === "ready"
                          ? `Unpaid balance ${formatPeso(balance)} will be collected from the recipient on delivery (COD).`
                          : `Collect ${formatPeso(balance)} from the recipient on delivery (COD); record the payment once collected.`}
                      </p>
                    ) : null}
                    <OrderActionButtons
                      orderId={order.id}
                      returnTo={`/staff/orders/${order.id}`}
                      fromStatus={status}
                      actions={fulfillmentActions}
                    />
                  </div>
                ) : null}
              </>
            )}

            {canManage && cancelActions.length > 0 ? (
              <div className="mt-4 border-t border-border pt-4">
                <OrderActionButtons
                  orderId={order.id}
                  returnTo={`/staff/orders/${order.id}`}
                  fromStatus={status}
                  actions={cancelActions}
                />
              </div>
            ) : null}

            <div className="mt-4 border-t border-border pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Items ({items.length})</h3>
                {addItemsData ? (
                  <AddOrderItems
                    orderId={order.id}
                    branchId={order.branch_id}
                    orderStatus={status}
                    variants={addItemsData.variants}
                    stockUnits={addItemsData.stockUnits}
                  />
                ) : null}
              </div>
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
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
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
                          <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/50 px-2 py-0.5 text-[11px] text-muted-foreground">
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
                    item.item_status !== "ready" &&
                    Number(item.qty) === 1 &&
                    item.variant_id &&
                    ["confirmed", "in_production"].includes(status) ? (
                      <FulfillFromStock
                        orderId={order.id}
                        orderItemId={item.id}
                        productName={item.product_name_snap}
                        variantName={item.variant_name_snap}
                        units={unitsByVariant.get(item.variant_id) ?? []}
                      />
                    ) : null}
                    {canEditItems &&
                    (item.fulfillment_mode === "from_unit" ||
                      item.item_status !== "ready") ? (
                      <div className="flex flex-wrap gap-2">
                        {item.fulfillment_mode === "from_unit" ? (
                          <OrderItemActions
                            orderId={order.id}
                            itemId={item.id}
                            mode="undo_unit"
                          />
                        ) : null}
                        <OrderItemActions
                          orderId={order.id}
                          itemId={item.id}
                          mode="remove"
                        />
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {canManage ? (
            <>
              <section
                id="payments"
                className="min-w-0 scroll-mt-24 rounded-2xl border border-border bg-card p-4 shadow-sm lg:p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold">Payments</h2>
                  <PaymentStatusBadge status={order.payment_status} />
                </div>
                {isQuoteStatus ? (
                  <p className="mt-3 rounded-xl border border-info/40 bg-info/10 px-3 py-2 text-xs text-info">
                    Payments are disabled until the customer accepts the quote. Quote status:{" "}
                    {latestQuote ? `${formatQuoteVersion(latestQuote.version)} · ${QUOTE_STATUS_LABELS[latestQuote.status]}` : "pending"}.
                  </p>
                ) : null}
                <div className="mt-3 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs">
                  Customer payment preference:{" "}
                  <strong>{paymentIntentLabel(order.payment_intent)}</strong>
                  {order.payment_intent_at
                    ? ` · declared ${formatManilaDateTime(order.payment_intent_at)}`
                    : ""}
                  {balance > 0 &&
                  order.payment_intent === "cash_on_pickup" &&
                  fulfillmentType === "pickup" ? (
                    <span className="mt-1 block text-muted-foreground">
                      Customer will pay the remaining balance in cash on pickup.
                    </span>
                  ) : null}
                  {balance > 0 &&
                  order.payment_intent === "cash_on_delivery" &&
                  fulfillmentType === "delivery" ? (
                    <span className="mt-1 block text-muted-foreground">
                      Customer will pay the remaining balance in cash on delivery (COD).
                    </span>
                  ) : null}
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
                  <dt className="text-muted-foreground">Paid (verified)</dt>
                  <dd className="text-right">{formatPeso(Number(order.amount_paid))}</dd>
                  {Number(order.min_payment_required) > 0 ? (
                    <>
                      <dt className="text-muted-foreground">Minimum downpayment</dt>
                      <dd className="text-right">
                        {formatPeso(Number(order.min_payment_required))}
                      </dd>
                    </>
                  ) : null}
                  {riderCollectDue > 0 ? (
                    <>
                      <dt className="font-medium text-warning">To collect from rider</dt>
                      <dd className="text-right font-semibold text-warning">
                        {formatPeso(riderCollectDue)}
                      </dd>
                    </>
                  ) : null}
                  <dt className="font-medium">Customer balance</dt>
                  <dd className="text-right font-semibold">{formatPeso(balance)}</dd>
                </dl>

                {balance > 0 &&
                ["confirmed", "in_production", "ready", "out_for_delivery"].includes(status) &&
                (fulfillmentType === "pickup" ||
                  Number(order.delivery_collected_amount ?? 0) <= 0 ||
                  deliveryRemittanceVerified) ? (
                  <form action={confirmCashPaymentAction} className="mt-4">
                    <input type="hidden" name="order_id" value={order.id} />
                    <input type="hidden" name="return_to" value={`/staff/orders/${order.id}`} />
                    <button
                      type="submit"
                      className="min-h-11 w-full rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-muted"
                    >
                      Confirm cash payment {formatPeso(balance)}
                    </button>
                  </form>
                ) : null}

                {!isQuoteStatus ? (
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
                          className="min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
                        >
                          Record &amp; verify payment
                        </button>
                      </div>
                    </form>
                  )}
                </div>
                ) : null}

                <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
                  <form action={requestBalanceAction}>
                    <input type="hidden" name="order_id" value={order.id} />
                    <button
                      type="submit"
                      disabled={balance <= 0 || isQuoteStatus}
                      className="min-h-10 rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted disabled:opacity-50"
                    >
                      Request balance payment
                    </button>
                  </form>
                  <CopyButton text={messengerMessage} label="Copy Messenger message" />
                </div>

                <div className="mt-4 border-t border-border pt-4">
                  <h3 className="mb-2 text-sm font-semibold">Payment history ({payments.length})</h3>
                  <PaymentHistory payments={paymentHistory} />
                </div>
              </section>

              <section className="min-w-0 rounded-2xl border border-border bg-card p-4 shadow-sm lg:p-5">
                <h2 className="text-base font-semibold">Schedule &amp; delivery</h2>
                {canChangeFulfillmentType(status) ? (
                  <FulfillmentEditor
                    orderId={order.id}
                    currentType={fulfillmentType}
                    recipientName={order.recipient_name}
                    recipientMobile={order.recipient_mobile}
                    addressLine={order.delivery_address_line}
                    barangay={order.delivery_barangay}
                    municipality={order.delivery_municipality}
                    landmark={order.delivery_landmark}
                    lat={order.delivery_lat}
                    lng={order.delivery_lng}
                  />
                ) : (
                  <p className="mt-3 rounded-xl bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                    Fulfillment type is locked once the order is dispatched or completed.
                  </p>
                )}
                <ScheduleForm
                  orderId={order.id}
                  currentDate={order.fulfillment_date}
                  currentSlotId={order.slot_id ?? ""}
                  slots={slotsResult.rows}
                  capacity={capacity}
                />

                {fulfillmentType === "delivery" ? (
                  <div className="mt-4 flex flex-col gap-4 border-t border-border pt-4">
                    <div>
                      <h3 className="text-sm font-semibold">Delivery fee</h3>
                      {isQuoteStatus ? (
                        <p className="mt-2 rounded-xl border border-info/40 bg-info/10 px-3 py-2 text-xs text-info">
                          The customer delivery fee is set in the custom quote editor above and
                          locked once the customer accepts the quote.
                        </p>
                      ) : null}
                      {!isQuoteStatus && order.delivery_fee_status === "pending" ? (
                        <p className="mt-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs font-medium text-warning">
                          Customer delivery fee is still pending. Set it below, or approve a
                          rider-requested fee to use that amount as the customer fee.
                        </p>
                      ) : null}
                      {!isQuoteStatus && presetsResult.rows.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {presetsResult.rows.map((preset) => (
                            <form key={preset.id} action={setDeliveryFeeAction}>
                              <input type="hidden" name="order_id" value={order.id} />
                              <input
                                type="hidden"
                                name="delivery_fee"
                                value={preset.customer_fee}
                              />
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
                      {!isQuoteStatus ? (
                      <form action={setDeliveryFeeAction} className="mt-2 grid gap-2 sm:grid-cols-3">
                        <input type="hidden" name="order_id" value={order.id} />
                        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                          Customer fee ₱
                          <input
                            name="delivery_fee"
                            type="number"
                            min={0}
                            step="0.01"
                            placeholder="Enter 0 for free delivery"
                            defaultValue={
                              order.delivery_fee_status === "set" ? order.delivery_fee : ""
                            }
                            required
                            className="min-h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                          Rider fee ₱ (optional)
                          <input
                            name="rider_fee"
                            type="number"
                            min={0}
                            step="0.01"
                            placeholder="Leave blank — rider can enter"
                            defaultValue={
                              Number(order.delivery_rider_fee ?? 0) > 0
                                ? (order.delivery_rider_fee ?? "")
                                : ""
                            }
                            className="min-h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
                          />
                        </label>
                        <div className="flex items-end">
                          <button
                            type="submit"
                            className="min-h-10 w-full rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
                          >
                            Set fee
                          </button>
                        </div>
                      </form>
                      ) : null}
                      {!isQuoteStatus ? (
                      <p className="mt-2 text-xs text-muted-foreground">
                        Rider fee is a shop cost and never changes the customer total once the
                        customer fee is set. Changing it resets it for the rider to accept.
                      </p>
                      ) : null}
                      {order.delivery_rider_fee_status === "change_requested" ? (
                        <div className="mt-3 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs">
                          <p className="font-semibold text-warning">
                            Rider requested fee{" "}
                            {formatPeso(Number(order.delivery_rider_fee_proposed ?? 0))}
                          </p>
                          <p className="mt-0.5 text-muted-foreground">
                            Current staff fee {formatPeso(Number(order.delivery_rider_fee ?? 0))}
                            {order.delivery_rider_fee_note
                              ? ` · “${order.delivery_rider_fee_note}”`
                              : ""}
                            . Approve it below or enter a different fee above.
                          </p>
                          {order.delivery_fee_status === "pending" ? (
                            <p className="mt-1 font-medium text-warning">
                              Customer delivery fee is pending — approving will also set the
                              customer fee to this amount and recalculate the total.
                            </p>
                          ) : null}
                          <form action={approveRiderFeeAction} className="mt-2">
                            <input type="hidden" name="order_id" value={order.id} />
                            <input
                              type="hidden"
                              name="return_to"
                              value={`/staff/orders/${order.id}`}
                            />
                            <button
                              type="submit"
                              className="min-h-10 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
                            >
                              Approve rider fee{" "}
                              {formatPeso(Number(order.delivery_rider_fee_proposed ?? 0))}
                            </button>
                          </form>
                        </div>
                      ) : order.delivery_rider_fee_status === "accepted" ? (
                        <p className="mt-2 rounded-xl border border-success/30 bg-success/5 px-3 py-2 text-xs font-medium text-success">
                          Rider fee {formatPeso(Number(order.delivery_rider_fee ?? 0))} accepted.
                        </p>
                      ) : Number(order.delivery_rider_fee ?? 0) > 0 ? (
                        <p className="mt-2 rounded-xl border border-warning/30 bg-warning/5 px-3 py-2 text-xs font-medium text-warning">
                          Rider fee {formatPeso(Number(order.delivery_rider_fee ?? 0))} — waiting for
                          rider acceptance.
                        </p>
                      ) : (
                        <p className="mt-2 text-xs text-muted-foreground">
                          No rider fee set yet — the rider can enter/request a fee before pickup.
                        </p>
                      )}
                    </div>

                    <div>
                      <h3 className="text-sm font-semibold">Courier</h3>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Current:{" "}
                        {hasCarrier
                          ? `${order.delivery_carrier_type} · ${deliveryCarrierLabel}${
                              order.delivery_control_no ? ` · ${order.delivery_control_no}` : ""
                            }`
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
                            defaultValue={order.delivery_rider_id ?? ""}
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
                            Assign courier
                          </button>
                        </div>
                      </form>
                    </div>

                    <div className="border-t border-border pt-4">
                      <h3 className="text-sm font-semibold">
                        Delivery proof &amp; COD collection
                      </h3>
                      {order.delivery_status === "delivered" ? (
                        <div className="mt-2 flex flex-col gap-2">
                          <p className="text-xs text-muted-foreground">
                            Collected by rider:{" "}
                            <strong className="text-foreground">
                              {formatPeso(Number(order.delivery_collected_amount ?? 0))}
                            </strong>
                            {order.delivery_received_by
                              ? ` · received by ${order.delivery_received_by}`
                              : ""}
                            {order.delivery_delivered_at
                              ? ` · ${formatManilaDateTime(order.delivery_delivered_at)}`
                              : ""}
                          </p>
                          {deliveryProofs.length > 0 ? (
                            <div className="grid grid-cols-4 gap-2">
                              {deliveryProofs.map((proof) => (
                                <a
                                  key={proof.id}
                                  href={`/api/files/${proof.path}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="block overflow-hidden rounded-lg border border-border bg-muted"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={`/api/files/${proof.path}`}
                                    alt="Delivery proof"
                                    className="aspect-square w-full object-cover"
                                  />
                                </a>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs text-muted-foreground">
                              No delivery proof photos attached.
                            </p>
                          )}
                          {deliveryRemittances.length === 0 ? (
                            <p
                              className={
                                Number(order.delivery_collected_amount ?? 0) > 0
                                  ? "rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs font-medium text-warning"
                                  : "text-xs text-muted-foreground"
                              }
                            >
                              {Number(order.delivery_collected_amount ?? 0) > 0
                                ? `${formatPeso(
                                    Number(order.delivery_collected_amount),
                                  )} collected by rider — not yet remitted.`
                                : "No cash collected by rider."}
                            </p>
                          ) : (
                            <ul className="flex flex-col gap-1">
                              {deliveryRemittances.map((remittance, index) => (
                                <li
                                  key={`${remittance.remittance_no}-${index}`}
                                  className="rounded-lg bg-muted/50 px-3 py-1.5 text-xs"
                                >
                                  <span className="font-mono font-semibold">
                                    {remittance.remittance_no}
                                  </span>{" "}
                                  · {remittance.method_name} ·{" "}
                                  {formatPeso(Number(remittance.amount))} ·{" "}
                                  <span
                                    className={
                                      remittance.status === "verified"
                                        ? "font-semibold text-success"
                                        : remittance.status === "rejected"
                                          ? "font-semibold text-destructive"
                                          : "font-semibold text-warning"
                                    }
                                  >
                                    {remittanceStatusLabel(remittance.status)}
                                  </span>
                                  {remittance.rejection_reason
                                    ? ` — ${remittance.rejection_reason}`
                                    : ""}
                                </li>
                              ))}
                            </ul>
                          )}
                          <Link
                            href="/staff/payments#rider-remittances"
                            className="w-fit text-xs font-medium text-brand-plum underline-offset-4 hover:underline"
                          >
                            Open rider remittances
                          </Link>
                        </div>
                      ) : (
                        <p className="mt-2 text-xs text-muted-foreground">
                          Not delivered yet — rider collection and proof appear here after
                          delivery.
                        </p>
                      )}
                    </div>

                    <div className="border-t border-border pt-4">
                      <h3 className="text-sm font-semibold">Delivery form &amp; rider payout</h3>
                      {order.delivery_id ? (
                        riderPaid ? (
                          <div className="mt-2 rounded-xl border border-success/40 bg-success/10 px-3 py-2 text-sm text-success">
                            <p className="font-semibold">
                              {paidStubMessage({
                                paidAt: order.delivery_payout_paid_at,
                                paidBy:
                                  order.delivery_paid_by_name ?? order.delivery_paid_by_email,
                              })}
                            </p>
                            <p className="mt-0.5 text-xs">
                              Fee {formatPeso(Number(order.delivery_rider_fee ?? 0))}
                              {order.delivery_payout_no
                                ? ` · Payout ${order.delivery_payout_no}`
                                : ""}
                            </p>
                            {order.delivery_rider_payout_id ? (
                              <Link
                                href={`/print/payout-slip?payout=${order.delivery_rider_payout_id}`}
                                className="mt-2 inline-flex min-h-10 items-center rounded-lg border border-success/40 bg-background px-3 text-xs font-semibold text-success"
                              >
                                View payout slip
                              </Link>
                            ) : null}
                          </div>
                        ) : (
                          <div className="mt-2 flex flex-col gap-2">
                            <p className="text-xs text-muted-foreground">
                              Rider fee {formatPeso(Number(order.delivery_rider_fee ?? 0))}
                              {order.delivery_rider_name
                                ? ` · ${order.delivery_rider_name}${
                                    order.delivery_rider_plate
                                      ? ` (${order.delivery_rider_plate})`
                                      : ""
                                  }`
                                : ""}
                            </p>
                            {canPayRider ? (
                              <form action={payRiderAction}>
                                <input
                                  type="hidden"
                                  name="delivery_id"
                                  value={order.delivery_id}
                                />
                                <input type="hidden" name="mode" value="on_the_spot" />
                                <input
                                  type="hidden"
                                  name="return_to"
                                  value={`/staff/orders/${order.id}`}
                                />
                                <button
                                  type="submit"
                                  className="min-h-11 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
                                >
                                  Pay rider now · {formatPeso(Number(order.delivery_rider_fee ?? 0))}
                                </button>
                              </form>
                            ) : (
                              <p className="rounded-xl border border-warning/30 bg-warning/5 px-3 py-2 text-xs text-warning">
                                {payoutBlockReason ??
                                  "Only an owner or cashier can pay riders."}
                              </p>
                            )}
                          </div>
                        )
                      ) : (
                        <p className="mt-2 text-xs text-muted-foreground">
                          No delivery record yet — set the delivery fee or assign a courier first.
                        </p>
                      )}
                      {order.delivery_control_no ? (
                        <Link
                          href={`/print/delivery-form?order=${order.id}`}
                          className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-border bg-background px-3.5 text-sm font-medium hover:bg-muted"
                        >
                          Print delivery form &amp; claim stub
                        </Link>
                      ) : (
                        <p className="mt-2 text-xs text-muted-foreground">
                          Assign a rider or courier to issue the DL control number and print the
                          delivery form.
                        </p>
                      )}
                    </div>
                  </div>
                ) : null}
              </section>
            </>
          ) : null}
        </div>

        {canManage ? (
          <section className="min-w-0 rounded-2xl border border-border bg-card p-4 shadow-sm">
            <h2 className="text-base font-semibold">Timeline</h2>
            {eventsResult.rows.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">No events recorded.</p>
            ) : (
              <ul className="mt-3 flex flex-col gap-3 text-xs">
                {eventsResult.rows.map((event) => (
                  <li key={event.id} className="flex flex-col gap-0.5">
                    <span className="font-semibold capitalize">
                      {event.type.replaceAll("_", " ")}
                    </span>
                    {event.to_value || event.note ? (
                      <span className="text-muted-foreground">
                        {event.to_value ? `${event.to_value} ` : ""}
                        {event.note ?? ""}
                      </span>
                    ) : null}
                    <span className="text-muted-foreground/80">
                      {formatManilaDateTime(event.at)}
                      {event.actor_rider_name
                        ? ` · Rider ${event.actor_rider_name}`
                        : event.actor_email
                          ? ` · ${event.actor_email}`
                          : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}
      </div>
    </div>
  );
}
