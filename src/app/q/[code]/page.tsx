import Link from "next/link";
import { redirect } from "next/navigation";
import { ScanLine } from "lucide-react";

import { OrderStatusBadge, PaymentStatusBadge } from "@/components/order/order-status-badge";
import { OrderPipeline } from "@/components/order/order-pipeline";
import { UnitQuickView, type ScanUnitInfo } from "@/components/scan/unit-quick-view";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageNotice, firstParam } from "@/components/page-notice";
import { getSession, requireWorkingBranch } from "@/lib/auth/session";
import { assignSkuLabelAction, voidSkuLabelAction } from "@/lib/catalog/label-actions";
import { query } from "@/lib/db/server";
import { canViewAudit, hasAdminAccess } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
import {
  deliveryAddressText,
  paidStubMessage,
  riderPayoutBlockReason,
} from "@/lib/domain/delivery";
import { formatManilaDate } from "@/lib/domain/format";
import type { OrderStatus } from "@/lib/domain/statusGates";
import { paymentIntentLabel, type PaymentIntent } from "@/lib/domain/paymentIntent";
import { payRiderAction } from "@/lib/delivery/actions";
import { confirmCashPaymentAction, setOrderStatusAction } from "@/lib/orders/actions";

export const instant = false;

interface LabelRow {
  id: string;
  code: string;
  status: string;
  batch_id: string;
  variant_id: string | null;
  product_unit_id: string | null;
  branch_id: string | null;
  assigned_at: Date | string | null;
  product_name: string | null;
  variant_name: string | null;
  sku: string | null;
  price: string | null;
  unit_code: string | null;
  unit_cost: string | null;
  unit_status: string | null;
}

async function resolvePublicProductSlug(code: string): Promise<string | null> {
  const byVariant = await query<{ slug: string }>(
    `select p.slug from product_variants v join products p on p.id = v.product_id
     where v.sku = $1 and v.is_active and p.status = 'active' and p.is_visible_online`,
    [code],
  );
  if (byVariant.rows[0]) return byVariant.rows[0].slug;

  const byUnit = await query<{ slug: string }>(
    `select p.slug from product_units pu
     join product_variants v on v.id = pu.variant_id
     join products p on p.id = v.product_id
     where pu.unit_code = $1 and p.status = 'active' and p.is_visible_online`,
    [code],
  );
  if (byUnit.rows[0]) return byUnit.rows[0].slug;

  const byLabel = await query<{ slug: string }>(
    `select p.slug from sku_labels sl
     join product_variants v on v.id = sl.variant_id
     join products p on p.id = v.product_id
     where sl.code = $1 and sl.status = 'assigned'
       and p.status = 'active' and p.is_visible_online`,
    [code],
  );
  return byLabel.rows[0]?.slug ?? null;
}

async function loadUnitInfo(value: string, by: "id" | "unit_code"): Promise<ScanUnitInfo | null> {
  const result = await query<{
    id: string;
    unit_code: string;
    label_code: string | null;
    status: string;
    unit_cost: string;
    sku: string;
    variant_id: string;
    variant_name: string;
    product_name: string;
    price: string;
    branch_code: string;
    produced_at: Date | string;
    produced_by_name: string | null;
    assigned_at: Date | string | null;
    assigned_by_name: string | null;
    order_id: string | null;
    order_no: string | null;
  }>(
    `select pu.id, pu.unit_code, sl.code as label_code, pu.status, pu.unit_cost,
            v.sku, v.id as variant_id, v.name as variant_name, p.name as product_name,
            v.price, b.code as branch_code, pu.produced_at,
            sp.full_name as produced_by_name,
            sl.assigned_at, asp.full_name as assigned_by_name,
            oi.order_id, o.order_no
     from product_units pu
     join product_variants v on v.id = pu.variant_id
     join products p on p.id = v.product_id
     join branches b on b.id = pu.branch_id
     left join sku_labels sl
       on sl.product_unit_id = pu.id and sl.status = 'assigned'
     left join staff_profiles sp on sp.user_id = pu.produced_by
     left join staff_profiles asp on asp.user_id = sl.assigned_by
     left join order_items oi on oi.id = pu.sold_order_item_id
     left join orders o on o.id = oi.order_id
     where ${by === "id" ? "pu.id" : "pu.unit_code"} = $1`,
    [value],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    unitCode: row.unit_code,
    labelCode: row.label_code,
    status: row.status,
    unitCost: row.unit_cost,
    price: row.price,
    sku: row.sku,
    variantId: row.variant_id,
    variantName: row.variant_name,
    productName: row.product_name,
    branchCode: row.branch_code,
    producedAt: row.produced_at,
    producedByName: row.produced_by_name,
    assignedAt: row.assigned_at,
    assignedByName: row.assigned_by_name,
    orderId: row.order_id,
    orderNo: row.order_no,
  };
}

export default async function QrResolverPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const rawCode = (await params).code;
  const code = decodeURIComponent(rawCode).trim().toUpperCase();
  const queryParams = await searchParams;

  // Public scanning (FR-SCN-02): product SKU/unit labels go to the product page;
  // order/delivery/payment codes show a neutral store-use page without data.
  const session = await getSession();
  if (!session) {
    const slug = await resolvePublicProductSlug(code);
    if (slug) redirect(`/p/${slug}`);
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-surface px-4 py-10">
        <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
          <p className="font-heading text-xl font-semibold">Shoppinher</p>
          <p className="mt-2 text-sm text-muted-foreground">
            This code is for store use. Please ask our staff for help.
          </p>
          <div className="mt-4 flex flex-col gap-2">
            <Link
              href="/"
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground"
            >
              Visit our shop
            </Link>
            <Link
              href="/login"
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-medium"
            >
              Staff sign in
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const { staff, branch } = await requireWorkingBranch();
  const isOwner = canViewAudit(staff.roles);
  const canSell = hasAdminAccess(staff.roles);

  const labelResult = await query<LabelRow>(
    `select sl.id, sl.code, sl.status, sl.batch_id, sl.variant_id, sl.product_unit_id,
            sl.branch_id, sl.assigned_at,
            p.name as product_name, v.name as variant_name, v.sku, v.price,
            pu.unit_code, pu.unit_cost, pu.status as unit_status
     from sku_labels sl
     left join product_variants v on v.id = sl.variant_id
     left join products p on p.id = v.product_id
     left join product_units pu on pu.id = sl.product_unit_id
     where sl.code = $1`,
    [code],
  );
  const label = labelResult.rows[0];

  if (!label) {
    const variantResult = await query<{
      id: string;
      sku: string;
      name: string;
      price: string;
      product_id: string;
      product_name: string;
      category_code: string;
      is_addon: boolean;
    }>(
      `select v.id, v.sku, v.name, v.price, p.id as product_id, p.name as product_name,
              c.code as category_code, p.is_addon
       from product_variants v
       join products p on p.id = v.product_id
       join categories c on c.id = p.category_id
       where v.sku = $1`,
      [code],
    );
    const variant = variantResult.rows[0];
    if (variant) {
      const recipeResult = await query<{
        name: string;
        qty: string;
        unit: string;
        on_hand: string;
      }>(
        `select m.name, ri.quantity as qty, m.stock_unit as unit,
                coalesce((
                  select sum(mm.qty) from material_movements mm
                   where mm.branch_id = $2 and mm.material_id = m.id
                ), 0)::text as on_hand
         from recipe_items ri
         join materials m on m.id = ri.material_id
         where ri.variant_id = $1
         order by m.name`,
        [variant.id, branch.id],
      );
      const recipe = recipeResult.rows.map((item) => ({
        name: item.name,
        qty: Number(item.qty),
        unit: item.unit,
        onHand: Number(item.on_hand),
      }));
      let availableCount = 0;
      let availableCodes: string[] = [];
      if (variant.is_addon) {
        const stock = await query<{ on_hand: string }>(
          `select coalesce(sum(qty), 0)::text as on_hand
             from finished_movements
            where branch_id = $1 and variant_id = $2 and product_unit_id is null`,
          [branch.id, variant.id],
        );
        availableCount = Number(stock.rows[0]?.on_hand ?? 0);
      } else {
        const stock = await query<{ in_stock: number; codes: string[] }>(
          `select count(*)::int as in_stock,
                  coalesce(array_agg(coalesce(sl.code, pu.unit_code) order by pu.unit_code)
                    filter (where pu.id is not null), '{}') as codes
             from product_units pu
             left join sku_labels sl
               on sl.product_unit_id = pu.id and sl.status = 'assigned'
            where pu.branch_id = $1 and pu.variant_id = $2 and pu.status = 'in_stock'`,
          [branch.id, variant.id],
        );
        availableCount = Number(stock.rows[0]?.in_stock ?? 0);
        availableCodes = stock.rows[0]?.codes ?? [];
      }
      return (
        <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <ScanLine className="size-4" aria-hidden="true" />
            Variant SKU
          </div>
          <h1 className="font-heading text-2xl font-semibold">
            {variant.product_name} — {variant.name}
          </h1>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex flex-wrap items-center gap-1.5 text-base">
                <Badge variant="secondary" className="font-mono">
                  {variant.sku}
                </Badge>
                <Badge variant="outline">{variant.category_code}</Badge>
                <Badge variant={variant.is_addon ? "default" : "outline"}>
                  {variant.is_addon ? "Counted add-on" : "Display piece"}
                </Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              <p className="font-heading text-xl font-semibold">
                {formatPeso(Number(variant.price))}
              </p>
              <p
                className={
                  availableCount > 0
                    ? "font-medium text-success"
                    : "font-medium text-warning"
                }
              >
                {variant.is_addon
                  ? availableCount > 0
                    ? `${availableCount} on hand at ${branch.code}`
                    : `No counted stock on hand at ${branch.code}`
                  : availableCount > 0
                    ? `${availableCount} display unit${availableCount === 1 ? "" : "s"} in stock at ${branch.code}`
                    : `No display units in stock at ${branch.code} yet`}
              </p>
              {availableCodes.length > 0 ? (
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Available codes</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {availableCodes.map((unitCode) => (
                      <Link
                        key={unitCode}
                        href={`/q/${encodeURIComponent(unitCode)}`}
                        className="inline-flex min-h-10 items-center rounded-lg border border-border bg-background px-2.5 font-mono text-xs font-semibold text-brand-plum hover:bg-secondary"
                      >
                        {unitCode}
                      </Link>
                    ))}
                  </div>
                </div>
              ) : variant.is_addon ? null : (
                <p className="rounded-xl border border-border bg-background p-3 text-xs text-muted-foreground">
                  To add stock, print or use a generic <span className="font-mono">SL-…</span>{" "}
                  label and assign it to this product/variant. Recipe materials are consumed
                  automatically.
                </p>
              )}
              {!variant.is_addon && recipe.length > 0 ? (
                <div className="rounded-xl border border-border bg-background p-3">
                  <p className="text-xs font-semibold text-muted-foreground">
                    Recipe for 1 piece at {branch.code}
                  </p>
                  <ul className="mt-1.5 flex flex-col gap-1 text-xs">
                    {recipe.map((item) => {
                      const short = item.onHand < item.qty;
                      return (
                        <li
                          key={item.name}
                          className={short ? "text-destructive" : "text-foreground"}
                        >
                          {item.name}: {item.qty} {item.unit}{" "}
                          <span className="text-muted-foreground">
                            (on hand {item.onHand} {item.unit})
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {canSell ? (
                  <Link
                    href={`/staff/sale?scan=${encodeURIComponent(code)}`}
                    className="inline-flex min-h-12 items-center rounded-lg bg-primary px-4 text-base font-medium text-primary-foreground hover:bg-primary-hover"
                  >
                    {variant.is_addon ? "Sell this item" : availableCount > 0 ? "Sell this item" : "Start sale (made to order)"}
                  </Link>
                ) : null}
                {canSell ? (
                  <Link
                    href={`/staff/orders/new?variant=${variant.id}`}
                    className="inline-flex min-h-12 items-center rounded-lg border border-border px-4 text-base"
                  >
                    Start an order
                  </Link>
                ) : null}
                {!variant.is_addon ? (
                  <Link
                    href="/staff/scan?next=/staff/production/stock"
                    className="inline-flex min-h-12 items-center rounded-lg border border-border px-4 text-base"
                  >
                    Scan production label
                  </Link>
                ) : null}
                <Link
                  href={`/staff/production/stock?q=${encodeURIComponent(code)}`}
                  className="inline-flex min-h-12 items-center rounded-lg border border-border px-4 text-base"
                >
                  View in stock
                </Link>
                <Link
                  href="/staff/scan"
                  className="inline-flex min-h-12 items-center rounded-lg border border-border px-4 text-base"
                >
                  Scan another
                </Link>
              </div>
            </CardContent>
          </Card>
        </main>
      );
    }

    const orderResult = await query<{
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
      collected_amount: string | null;
      cod_remitted: boolean;
      buyer_name: string | null;
      buyer_mobile: string | null;
      recipient_name: string | null;
      recipient_mobile: string | null;
      slot_letter: string | null;
      slot_label: string | null;
    }>(
      `select o.id, o.order_no, o.status, o.payment_status, o.total, o.balance,
              o.amount_paid, o.subtotal, o.discount_total, o.delivery_fee,
              o.delivery_fee_status, o.rider_collect_due, o.fulfillment_type,
              to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date,
              o.shelf_no, o.source, o.payment_intent, d.collected_amount,
              exists(
                select 1 from rider_remittance_items ri
                join rider_remittances r on r.id = ri.remittance_id
                where ri.delivery_id = d.id and r.status = 'verified'
              ) as cod_remitted,
              c.full_name as buyer_name, c.mobile as buyer_mobile,
              o.recipient_name, o.recipient_mobile,
              ts.letter as slot_letter, ts.label as slot_label
         from orders o
         left join deliveries d on d.order_id = o.id
         left join customers c on c.id = o.customer_id
         left join time_slots ts on ts.id = o.slot_id
        where o.order_no = $1`,
      [code],
    );
    const order = orderResult.rows[0];
    if (order) {
      const itemsResult = await query<{
        product_name_snap: string;
        variant_name_snap: string;
        qty: string;
        item_status: string;
        customization_notes: string | null;
      }>(
        `select product_name_snap, variant_name_snap, qty, item_status, customization_notes
           from order_items
          where order_id = $1
          order by created_at, id`,
        [order.id],
      );
      const balance = Number(order.balance);
      const closed = ["cancelled", "expired"].includes(order.status);
      const hasUnremittedRiderCash =
        order.fulfillment_type === "delivery" &&
        Number(order.collected_amount ?? 0) > 0 &&
        !order.cod_remitted;
      const canConfirmCash =
        canSell && !closed && balance > 0 && !hasUnremittedRiderCash;
      const canCompletePickup =
        canSell &&
        !closed &&
        order.fulfillment_type === "pickup" &&
        order.status === "ready" &&
        balance === 0;
      const canProduce = !closed && ["confirmed", "in_production"].includes(order.status);
      const returnTo = `/q/${encodeURIComponent(code)}`;
      return (
        <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <ScanLine className="size-4" aria-hidden="true" />
            Order quick view
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="font-mono text-2xl font-semibold">{order.order_no}</h1>
            {order.shelf_no ? (
              <span className="rounded-xl bg-secondary px-3 py-1.5 font-mono text-lg font-bold text-brand-plum-strong">
                {order.shelf_no}
              </span>
            ) : null}
          </div>
          <PageNotice notice={firstParam(queryParams.notice)} error={firstParam(queryParams.error)} />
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
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-xl border border-border bg-background p-3 text-xs">
                <dt className="text-muted-foreground">Buyer</dt>
                <dd className="text-right font-medium">
                  {order.buyer_name ?? "Walk-in"}
                  {order.buyer_mobile ? ` · ${order.buyer_mobile}` : ""}
                </dd>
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
                  {order.slot_letter
                    ? ` · ${order.slot_letter} ${order.slot_label ?? ""}`
                    : ""}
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
                          {Number(item.qty)} × {item.product_name_snap} —{" "}
                          {item.variant_name_snap}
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

              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Total</dt>
                <dd className="text-right font-semibold">{formatPeso(Number(order.total))}</dd>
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

              <div className="flex flex-col gap-2">
                {canConfirmCash ? (
                  <form action={confirmCashPaymentAction}>
                    <input type="hidden" name="order_id" value={order.id} />
                    <input type="hidden" name="return_to" value={returnTo} />
                    <button
                      type="submit"
                      className="min-h-12 w-full rounded-lg bg-primary px-4 text-base font-semibold text-primary-foreground hover:bg-primary-hover"
                    >
                      Confirm cash payment {formatPeso(balance)}
                    </button>
                  </form>
                ) : null}
                {canCompletePickup ? (
                  <form action={setOrderStatusAction}>
                    <input type="hidden" name="order_id" value={order.id} />
                    <input type="hidden" name="return_to" value={returnTo} />
                    <input type="hidden" name="to" value="completed" />
                    <button
                      type="submit"
                      className="min-h-12 w-full rounded-lg bg-primary px-4 text-base font-semibold text-primary-foreground hover:bg-primary-hover"
                    >
                      Complete pickup
                    </button>
                  </form>
                ) : null}
                {canProduce ? (
                  <div className="flex flex-wrap gap-2">
                    {order.status === "confirmed" ? (
                      <form action={setOrderStatusAction} className="flex-1">
                        <input type="hidden" name="order_id" value={order.id} />
                        <input type="hidden" name="return_to" value={returnTo} />
                        <input type="hidden" name="to" value="in_production" />
                        <button
                          type="submit"
                          className="min-h-12 w-full rounded-lg border border-border px-4 text-sm font-semibold hover:bg-secondary"
                        >
                          Start production
                        </button>
                      </form>
                    ) : null}
                    <form action={setOrderStatusAction} className="flex-1">
                      <input type="hidden" name="order_id" value={order.id} />
                      <input type="hidden" name="return_to" value={returnTo} />
                      <input type="hidden" name="to" value="ready" />
                      <button
                        type="submit"
                        className="min-h-12 w-full rounded-lg border border-border px-4 text-sm font-semibold hover:bg-secondary"
                      >
                        Mark Ready
                      </button>
                    </form>
                  </div>
                ) : null}
                {canSell && !canConfirmCash && balance > 0 && !closed ? (
                  <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                    {hasUnremittedRiderCash
                      ? "Rider holds unremitted COD — verify the remittance in Payments to settle this order."
                      : "Open the order to record a non-cash payment or adjust the balance."}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <Link
                    href={`/staff/orders/${order.id}`}
                    className="inline-flex min-h-12 flex-1 items-center justify-center rounded-lg border border-border px-4 text-base"
                  >
                    Open order
                  </Link>
                  <Link
                    href={`/print/order-form?order=${order.id}`}
                    className="inline-flex min-h-12 flex-1 items-center justify-center rounded-lg border border-border px-4 text-base"
                  >
                    Order form
                  </Link>
                  <Link
                    href={`/print/tags?order=${order.id}`}
                    className="inline-flex min-h-12 flex-1 items-center justify-center rounded-lg border border-border px-4 text-base"
                  >
                    Print tag
                  </Link>
                  <Link
                    href="/staff/scan"
                    className="inline-flex min-h-12 flex-1 items-center justify-center rounded-lg border border-border px-4 text-base"
                  >
                    Scan another
                  </Link>
                </div>
              </div>
            </CardContent>
          </Card>
        </main>
      );
    }

    const deliveryResult = await query<{
      id: string;
      control_no: string;
      carrier_type: string | null;
      rider_id: string | null;
      courier_name: string | null;
      courier_ref: string | null;
      address_line: string | null;
      barangay: string | null;
      municipality: string | null;
      landmark: string | null;
      status: string;
      cod_amount: string;
      rider_fee: string;
      rider_fee_status: string;
      rider_pay_status: string;
      rider_payout_id: string | null;
      delivered_at: Date | string | null;
      order_id: string;
      order_no: string;
      branch_id: string;
      order_status: string;
      rider_collect_due: string;
      recipient_name: string | null;
      recipient_mobile: string | null;
      fulfillment_date: string;
      rider_name: string | null;
      rider_plate: string | null;
      rider_mobile: string | null;
      payout_no: string | null;
      paid_at: Date | string | null;
      paid_by_name: string | null;
      paid_by_email: string | null;
    }>(
      `select d.id, d.control_no, d.carrier_type, d.rider_id, d.courier_name, d.courier_ref,
              d.address_line, d.barangay, d.municipality, d.landmark, d.status,
              d.cod_amount, d.rider_fee, d.rider_fee_status, d.rider_pay_status,
              d.rider_payout_id, d.delivered_at,
              o.id as order_id, o.order_no, o.branch_id, o.status as order_status,
              o.rider_collect_due, o.recipient_name, o.recipient_mobile,
              to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date,
              r.full_name as rider_name, r.plate_no as rider_plate, r.mobile as rider_mobile,
              rp.payout_no, rp.paid_at,
              sp.full_name as paid_by_name, sp.email as paid_by_email
       from deliveries d
       join orders o on o.id = d.order_id
       left join riders r on r.id = d.rider_id
       left join rider_payouts rp on rp.id = d.rider_payout_id
       left join staff_profiles sp on sp.user_id = rp.paid_by
       where d.control_no = $1`,
      [code],
    );
    const delivery = deliveryResult.rows[0];
    if (delivery) {
      if (!staff.branches.some((item) => item.id === delivery.branch_id)) {
        return (
          <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
            <h1 className="font-heading text-2xl font-semibold">Delivery stub</h1>
            <Card>
              <CardContent className="flex flex-col gap-3 pt-4 text-sm">
                <p>This delivery belongs to a branch you do not have access to.</p>
                <Link
                  href="/staff/scan"
                  className="inline-flex min-h-12 items-center justify-center rounded-lg border border-border px-4 text-base"
                >
                  Scan another code
                </Link>
              </CardContent>
            </Card>
          </main>
        );
      }

      const deliveryItemsResult = await query<{
        product_name_snap: string;
        variant_name_snap: string;
        qty: string;
      }>(
        `select product_name_snap, variant_name_snap, qty
           from order_items
          where order_id = $1
          order by created_at, id`,
        [delivery.order_id],
      );
      const paid = delivery.rider_pay_status === "paid";
      const address = deliveryAddressText({
        addressLine: delivery.address_line,
        barangay: delivery.barangay,
        municipality: delivery.municipality,
        landmark: delivery.landmark,
      });
      const blockReason = paid
        ? null
        : riderPayoutBlockReason({
            status: delivery.status,
            carrierType: delivery.carrier_type,
            riderId: delivery.rider_id,
            riderPayStatus: delivery.rider_pay_status,
            controlNo: delivery.control_no,
            riderFee: Number(delivery.rider_fee),
            riderFeeStatus: delivery.rider_fee_status,
            riderCollectDue: Number(delivery.rider_collect_due ?? 0),
          });
      const carrierText =
        delivery.carrier_type === "rider"
          ? [delivery.rider_name ?? "Rider", delivery.rider_plate, delivery.rider_mobile]
              .filter(Boolean)
              .join(" • ")
          : [delivery.courier_name, delivery.courier_ref].filter(Boolean).join(" • ") || "—";

      return (
        <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <ScanLine className="size-4" aria-hidden="true" />
            Delivery claim stub
          </div>
          <h1 className="font-mono text-2xl font-semibold">{delivery.control_no}</h1>
          <PageNotice notice={firstParam(queryParams.notice)} error={firstParam(queryParams.error)} />

          {paid ? (
            <div
              role="alert"
              className="rounded-2xl border-2 border-destructive bg-destructive/10 p-4 text-destructive"
            >
              <p className="text-base font-bold">
                {paidStubMessage({
                  paidAt: delivery.paid_at,
                  paidBy: delivery.paid_by_name ?? delivery.paid_by_email,
                })}
              </p>
              <p className="mt-1 text-sm font-semibold">
                This stub was already paid — do not pay again.
              </p>
              {delivery.payout_no ? (
                <p className="mt-1 font-mono text-xs font-semibold">
                  Payout {delivery.payout_no}
                </p>
              ) : null}
              {delivery.rider_payout_id ? (
                <Link
                  href={`/print/payout-slip?payout=${delivery.rider_payout_id}`}
                  className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-destructive/40 bg-background px-3 text-sm font-semibold text-destructive"
                >
                  View payout slip
                </Link>
              ) : null}
            </div>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {delivery.recipient_name ?? "Recipient"}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2.5 text-sm">
              <div className="flex flex-wrap gap-2">
                <Badge variant="secondary">{delivery.order_no}</Badge>
                <Badge variant="outline">{delivery.order_status.replaceAll("_", " ")}</Badge>
                <Badge variant="outline">
                  {delivery.status.replaceAll("_", " ")}
                </Badge>
                <Badge variant={paid ? "destructive" : "outline"}>
                  Rider {delivery.rider_pay_status}
                </Badge>
              </div>
              {delivery.recipient_mobile ? (
                <p className="text-muted-foreground">{delivery.recipient_mobile}</p>
              ) : null}
              <p>{address || "No address saved"}</p>
              <p className="text-muted-foreground">
                Fulfillment: {formatManilaDate(delivery.fulfillment_date)} · {carrierText}
              </p>
              {deliveryItemsResult.rows.length > 0 ? (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Items ({deliveryItemsResult.rows.length})
                  </p>
                  <ul className="mt-1 flex flex-col gap-1 text-xs">
                    {deliveryItemsResult.rows.map((item, index) => (
                      <li key={index} className="rounded-lg border border-border bg-background px-2.5 py-1.5">
                        {Number(item.qty)} × {item.product_name_snap} — {item.variant_name_snap}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
                <dt className="text-muted-foreground">Rider fee</dt>
                <dd className="text-right font-semibold">
                  {formatPeso(Number(delivery.rider_fee))}
                </dd>
                <dt className="text-muted-foreground">Collect from recipient (COD)</dt>
                <dd className="text-right font-semibold">
                  {formatPeso(Number(delivery.cod_amount))}
                </dd>
              </dl>
              <p className="text-xs text-muted-foreground">
                Order {delivery.order_no} · {formatManilaDate(delivery.fulfillment_date)}
              </p>
            </CardContent>
          </Card>

          <div className="flex flex-col gap-2">
            {!paid && canSell && !blockReason ? (
              <form action={payRiderAction}>
                <input type="hidden" name="delivery_id" value={delivery.id} />
                <input type="hidden" name="mode" value="on_the_spot" />
                <input type="hidden" name="return_to" value={`/q/${encodeURIComponent(code)}`} />
                <button
                  type="submit"
                  className="min-h-12 w-full rounded-xl bg-primary px-4 text-base font-semibold text-primary-foreground hover:bg-primary-hover"
                >
                  Pay rider now · {formatPeso(Number(delivery.rider_fee))}
                </button>
                <p className="mt-1 text-center text-xs text-muted-foreground">
                  Records an on-the-spot payout for this delivery only.
                </p>
              </form>
            ) : null}
            {!paid && canSell && blockReason ? (
              <p
                role="status"
                className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm font-medium text-warning"
              >
                {blockReason}{" "}
                <Link
                  href={`/staff/orders/${delivery.order_id}`}
                  className="font-semibold underline underline-offset-4"
                >
                  Open order
                </Link>
              </p>
            ) : null}
            {!paid && !canSell ? (
              <p className="rounded-xl bg-muted px-3 py-2 text-sm text-muted-foreground">
                Ask an owner or cashier to pay the rider from this stub.
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Link
                href={`/staff/orders/${delivery.order_id}`}
                className="inline-flex min-h-12 flex-1 items-center justify-center rounded-lg border border-border px-4 text-base"
              >
                Open order
              </Link>
              <Link
                href={`/print/delivery-form?order=${delivery.order_id}`}
                className="inline-flex min-h-12 flex-1 items-center justify-center rounded-lg border border-border px-4 text-base"
              >
                Print delivery form
              </Link>
              <Link
                href="/staff/scan"
                className="inline-flex min-h-12 flex-1 items-center justify-center rounded-lg border border-border px-4 text-base"
              >
                Scan another
              </Link>
            </div>
          </div>
        </main>
      );
    }

    const unitInfo = await loadUnitInfo(code, "unit_code");
    if (unitInfo) {
      return (
        <UnitQuickView
          unit={unitInfo}
          displayCode={unitInfo.unitCode}
          contextLabel="Serialized display unit"
          canSell={canSell}
        />
      );
    }

    return (
      <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
        <h1 className="font-heading text-2xl font-semibold">Code not recognized</h1>
        <Card>
          <CardContent className="flex flex-col gap-3 text-sm">
            <p>
              We couldn&apos;t find anything for{" "}
              <span className="font-mono font-semibold">{code}</span>.
            </p>
            <Link
              href="/staff/scan"
              className="inline-flex min-h-12 items-center justify-center rounded-lg bg-primary px-4 text-base font-medium text-primary-foreground"
            >
              Scan another code
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (label.status === "assigned" && label.variant_id) {
    const unitInfo = label.product_unit_id
      ? await loadUnitInfo(label.product_unit_id, "id")
      : null;
    if (unitInfo) {
      return (
        <UnitQuickView
          unit={unitInfo}
          displayCode={label.code}
          contextLabel="Assigned generic label"
          canSell={canSell}
        />
      );
    }
    return (
      <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
        <h1 className="font-heading text-2xl font-semibold">Inventory unit</h1>
        <Card>
          <CardContent className="flex flex-col gap-3 pt-4 text-sm">
            <p>
              Label <span className="font-mono font-semibold">{label.code}</span> is assigned to{" "}
              {label.product_name ?? "a product"} — {label.variant_name ?? "variant"}, but the
              linked unit could not be loaded.
            </p>
            <Link
              href="/staff/production/stock"
              className="inline-flex min-h-12 items-center justify-center rounded-lg bg-primary px-4 text-base font-medium text-primary-foreground"
            >
              Open stock
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (label.status === "void") {
    return (
      <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
        <h1 className="font-heading text-2xl font-semibold">Label voided</h1>
        <Card>
          <CardContent className="flex flex-col gap-3 text-sm">
            <p>
              <span className="font-mono font-semibold">{label.code}</span> was voided and cannot
              be assigned.
            </p>
            <Link
              href="/staff/scan"
              className="inline-flex min-h-12 items-center justify-center rounded-lg bg-primary px-4 text-base font-medium text-primary-foreground"
            >
              Scan another code
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  // Unassigned generic label: let any staff member assign a product/variant.
  const variantsResult = await query<{
    id: string;
    sku: string;
    variant_name: string;
    product_name: string;
    category_code: string;
  }>(
    `select v.id, v.sku, v.name as variant_name, p.name as product_name, c.code as category_code
     from product_variants v
     join products p on p.id = v.product_id
     join categories c on c.id = p.category_id
     where v.is_active and p.status = 'active' and p.is_addon = false
       and exists (select 1 from recipe_items ri where ri.variant_id = v.id)
     order by c.sort_order, p.name, v.sort_order, v.variant_no`,
  );

  return (
    <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
      <PageNotice notice={firstParam(queryParams.notice)} error={firstParam(queryParams.error)} />
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <ScanLine className="size-4" aria-hidden="true" />
        Unassigned generic SKU label
      </div>
      <h1 className="font-heading text-2xl font-semibold">Assign this label</h1>
      <p className="text-sm text-muted-foreground">
        Choose the product/variant for label{" "}
        <span className="font-mono font-semibold">{label.code}</span>. Assigning consumes the
        recipe materials from <span className="font-medium">{branch.code}</span> stock and adds 1
        serialized unit to product inventory.
      </p>

      <Card>
        <CardContent className="pt-4">
          {variantsResult.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No active products with recipes yet. Ask the owner to activate a product and add
              its recipe in the Catalog first.
            </p>
          ) : (
            <form action={assignSkuLabelAction} className="flex flex-col gap-3">
              <input type="hidden" name="code" value={label.code} />
              <input type="hidden" name="branch_id" value={branch.id} />
              <label htmlFor="assign-variant" className="text-sm font-medium">
                Product / variant
              </label>
              <select
                id="assign-variant"
                name="variant_id"
                required
                className="min-h-12 rounded-lg border border-input bg-background px-3 text-base"
              >
                {variantsResult.rows.map((variant) => (
                  <option key={variant.id} value={variant.id}>
                    {variant.category_code} · {variant.product_name} — {variant.variant_name} (
                    {variant.sku})
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="min-h-12 rounded-lg bg-primary px-4 text-base font-medium text-primary-foreground hover:bg-primary-hover"
              >
                Assign label &amp; make 1 unit
              </button>
            </form>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-wrap gap-2">
        <Link
          href="/staff/scan"
          className="inline-flex min-h-12 items-center rounded-lg border border-border px-4 text-base"
        >
          Scan another
        </Link>
        {isOwner ? (
          <form action={voidSkuLabelAction}>
            <input type="hidden" name="code" value={label.code} />
            <button
              type="submit"
              className="inline-flex min-h-12 items-center rounded-lg border border-destructive/40 px-4 text-base font-medium text-destructive"
            >
              Void label
            </button>
          </form>
        ) : null}
      </div>
    </main>
  );
}
