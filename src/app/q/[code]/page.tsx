import Link from "next/link";
import { redirect } from "next/navigation";
import { ScanLine } from "lucide-react";

import { PaymentStatusBadge } from "@/components/order/order-status-badge";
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
    `select sl.id, sl.code, sl.status, sl.batch_id, sl.variant_id, sl.branch_id,
            sl.assigned_at,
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
    }>(
      `select v.id, v.sku, v.name, v.price, p.id as product_id, p.name as product_name
       from product_variants v join products p on p.id = v.product_id
       where v.sku = $1`,
      [code],
    );
    const variant = variantResult.rows[0];
    if (variant) {
      return (
        <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
          <h1 className="font-heading text-2xl font-semibold">Variant SKU</h1>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {variant.product_name} — {variant.name}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm">
              <p className="font-mono font-semibold">{variant.sku}</p>
              <p>{formatPeso(Number(variant.price))}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {canSell ? (
                  <Link
                    href={`/staff/sale?scan=${encodeURIComponent(code)}`}
                    className="inline-flex min-h-12 items-center rounded-lg bg-primary px-4 text-base font-medium text-primary-foreground"
                  >
                    Sell this item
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
      rider_collect_due: string;
      fulfillment_type: "pickup" | "delivery";
      payment_intent: PaymentIntent;
      collected_amount: string | null;
      cod_remitted: boolean;
    }>(
      `select o.id, o.order_no, o.status, o.payment_status, o.total, o.balance,
              o.rider_collect_due, o.fulfillment_type, o.payment_intent, d.collected_amount,
              exists(
                select 1 from rider_remittance_items ri
                join rider_remittances r on r.id = ri.remittance_id
                where ri.delivery_id = d.id and r.status = 'verified'
              ) as cod_remitted
         from orders o
         left join deliveries d on d.order_id = o.id
        where o.order_no = $1`,
      [code],
    );
    const order = orderResult.rows[0];
    if (order) {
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
      const returnTo = `/q/${encodeURIComponent(code)}`;
      return (
        <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
          <h1 className="font-heading text-2xl font-semibold">Order</h1>
          <PageNotice notice={firstParam(queryParams.notice)} error={firstParam(queryParams.error)} />
          <Card>
            <CardHeader>
              <CardTitle className="font-mono text-base">{order.order_no}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm">
              <div className="flex flex-wrap gap-2">
                <Badge variant="secondary">{order.status.replaceAll("_", " ")}</Badge>
                <PaymentStatusBadge status={order.payment_status} />
                <Badge variant="outline">
                  {order.fulfillment_type === "delivery" ? "Delivery" : "Pickup"}
                </Badge>
              </div>
              {order.payment_intent !== "unspecified" ? (
                <p className="text-xs text-muted-foreground">
                  Payment preference:{" "}
                  <strong className="text-foreground">
                    {paymentIntentLabel(order.payment_intent)}
                  </strong>
                </p>
              ) : null}
              <p>Total {formatPeso(Number(order.total))}</p>
              <p>Customer balance {formatPeso(balance)}</p>
              {Number(order.rider_collect_due) > 0 ? (
                <p className="font-medium text-warning">
                  To collect from rider {formatPeso(Number(order.rider_collect_due))}
                </p>
              ) : null}
              {canConfirmCash ? (
                <form action={confirmCashPaymentAction} className="mt-2">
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
                <form action={setOrderStatusAction} className="mt-1">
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
              <div className="mt-2 flex flex-wrap gap-2">
                <Link
                  href={`/staff/orders/${order.id}`}
                  className="inline-flex min-h-12 items-center rounded-lg border border-border px-4 text-base"
                >
                  Open order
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

    const unitResult = await query<{
      id: string;
      unit_code: string;
      status: string;
      unit_cost: string;
      variant_id: string;
      sku: string;
      variant_name: string;
      product_name: string;
      price: string;
      branch_code: string;
    }>(
      `select pu.id, pu.unit_code, pu.status, pu.unit_cost, v.id as variant_id,
              v.sku, v.name as variant_name, p.name as product_name, v.price,
              b.code as branch_code
       from product_units pu
       join product_variants v on v.id = pu.variant_id
       join products p on p.id = v.product_id
       join branches b on b.id = pu.branch_id
       where pu.unit_code = $1`,
      [code],
    );
    const unit = unitResult.rows[0];
    if (unit) {
      return (
        <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <ScanLine className="size-4" aria-hidden="true" />
            Serialized display unit
          </div>
          <h1 className="font-heading text-2xl font-semibold">
            {unit.product_name} — {unit.variant_name}
          </h1>
          <Card>
            <CardContent className="flex flex-col gap-3 pt-4 text-sm">
              <div className="flex flex-wrap gap-2">
                <Badge variant="secondary">{unit.unit_code}</Badge>
                <Badge variant="outline">{unit.status}</Badge>
                <Badge variant="outline">{unit.branch_code}</Badge>
              </div>
              <p className="font-mono text-xs text-muted-foreground">SKU {unit.sku}</p>
              {canSell ? (
                <p className="font-medium">{formatPeso(Number(unit.price))}</p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {canSell && unit.status === "in_stock" ? (
                  <Link
                    href={`/staff/sale?scan=${encodeURIComponent(code)}`}
                    className="inline-flex min-h-12 items-center rounded-lg bg-primary px-4 text-base font-medium text-primary-foreground"
                  >
                    Sell this unit
                  </Link>
                ) : null}
                {canSell ? (
                  <Link
                    href={`/staff/orders/new?variant=${unit.variant_id}`}
                    className="inline-flex min-h-12 items-center rounded-lg border border-border px-4 text-base"
                  >
                    Start an order
                  </Link>
                ) : null}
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
    return (
      <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <ScanLine className="size-4" aria-hidden="true" />
          Assigned label
        </div>
        <h1 className="font-heading text-2xl font-semibold">Inventory unit</h1>
        <PageNotice notice={firstParam(queryParams.notice)} error={firstParam(queryParams.error)} />
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {label.product_name} — {label.variant_name}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <div className="flex flex-wrap gap-2">
              <Badge variant="secondary">{label.code}</Badge>
              {label.unit_code ? <Badge variant="outline">Unit {label.unit_code}</Badge> : null}
              {label.unit_status ? <Badge variant="outline">{label.unit_status}</Badge> : null}
            </div>
            <p className="font-mono text-xs text-muted-foreground">SKU {label.sku}</p>
            <p>
              {label.price ? formatPeso(Number(label.price)) : "—"}
              {label.unit_cost ? ` · unit cost ${formatPeso(Number(label.unit_cost))}` : ""}
            </p>
            <p className="text-xs text-muted-foreground">
              Assigned at {branch.code} on{" "}
              {label.assigned_at
                ? new Date(label.assigned_at).toLocaleString("en-PH", {
                    timeZone: "Asia/Manila",
                  })
                : "—"}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {canSell ? (
                <Link
                  href={`/staff/sale?scan=${encodeURIComponent(label.code)}`}
                  className="inline-flex min-h-12 items-center rounded-lg bg-primary px-4 text-base font-medium text-primary-foreground"
                >
                  Sell this item
                </Link>
              ) : null}
              {canSell ? (
                <Link
                  href={`/staff/orders/new?variant=${label.variant_id}`}
                  className="inline-flex min-h-12 items-center rounded-lg border border-border px-4 text-base"
                >
                  Start an order
                </Link>
              ) : null}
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
