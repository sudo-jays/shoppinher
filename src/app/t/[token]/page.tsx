import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import QRCode from "qrcode";
import { connection } from "next/server";

import { OrderPipeline } from "@/components/order/order-pipeline";
import { CustomOrderWorkflow } from "@/components/shop/custom-order-workflow";
import { OrderStatusBadge, PaymentStatusBadge } from "@/components/order/order-status-badge";
import { TrackingCodePanel } from "@/components/tracking/tracking-code";
import { TrackerPaymentForm } from "./tracker-payment-form";
import { TrackerQuoteResponse } from "./tracker-quote-response";
import { query } from "@/lib/db/server";
import { formatPeso } from "@/lib/domain/costing";
import { displayName, formatManilaDate, formatManilaDateTime, maskMobile } from "@/lib/domain/format";
import {
  canCustomerPayOrder,
  formatQuoteVersion,
  QUOTE_STATUS_LABELS,
  type QuoteStatus,
} from "@/lib/domain/quotes";
import {
  paymentIntentLabel,
  requiresMinimumDownpaymentBeforeCash,
  type PaymentIntent,
} from "@/lib/domain/paymentIntent";
import { customerPaymentMethodLabel } from "@/lib/domain/payments";
import type { OrderStatus } from "@/lib/domain/statusGates";
import { normalizeTrackingToken } from "@/lib/domain/tracking";
import { serverEnv } from "@/lib/env";
import { clientIp, rateLimit } from "@/lib/security/rate";
import { readShopProfile } from "@/lib/settings/read";

export const instant = false;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const token = normalizeTrackingToken(decodeURIComponent((await params).token));
  if (!token) return { title: "Order tracker", robots: { index: false, follow: false } };
  return {
    title: "Order tracker",
    robots: { index: false, follow: false },
    alternates: { canonical: serverEnv.trackerUrlForToken(token) },
  };
}

export default async function TrackerPage({ params }: { params: Promise<{ token: string }> }) {
  await connection();
  const rawToken = decodeURIComponent((await params).token);
  const token = normalizeTrackingToken(rawToken);
  if (!token) return <TrackerMessage title="Order not found" />;

  const ip = await clientIp();
  if (!(await rateLimit(`tracker:view:ip:${ip}`, 120, 600))) {
    return <TrackerMessage title="Too many requests" message="Please wait a few minutes and try again." />;
  }

  const { rows } = await query<{
    id: string;
    order_no: string;
    status: string;
    payment_status: string;
    fulfillment_type: "pickup" | "delivery";
    fulfillment_date: string;
    shelf_no: string | null;
    recipient_name: string | null;
    card_message: string | null;
    subtotal: string;
    discount_total: string;
    delivery_fee: string;
    delivery_fee_status: string;
    other_charges: string;
    total: string;
    amount_paid: string;
    balance: string;
    min_payment_required: string;
    rider_collect_due: string;
    balance_requested_at: Date | string | null;
    expires_at: Date | string | null;
    payment_intent: PaymentIntent;
    payment_intent_at: Date | string | null;
    buyer_name: string | null;
    buyer_mobile: string | null;
    branch_name: string;
    branch_code: string;
    branch_address: string | null;
    slot_letter: string | null;
    slot_label: string | null;
    delivery_status: string | null;
    courier_name: string | null;
    carrier_type: string | null;
  }>(
    `select o.id, o.order_no, o.status, o.payment_status, o.fulfillment_type,
            to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date, o.shelf_no,
            o.recipient_name, o.card_message, o.subtotal, o.discount_total, o.delivery_fee,
            o.delivery_fee_status, o.other_charges, o.total, o.amount_paid, o.balance,
            o.min_payment_required, o.rider_collect_due, o.balance_requested_at,
            o.expires_at, o.payment_intent, o.payment_intent_at,
            c.full_name as buyer_name, c.mobile as buyer_mobile,
            b.name as branch_name, b.code as branch_code, b.address as branch_address,
            ts.letter as slot_letter, ts.label as slot_label,
            d.status as delivery_status, d.courier_name, d.carrier_type
     from orders o
     join branches b on b.id = o.branch_id
     left join customers c on c.id = o.customer_id
     left join time_slots ts on ts.id = o.slot_id
     left join deliveries d on d.order_id = o.id
     where o.tracking_token = $1`,
    [token],
  );
  const order = rows[0];
  if (!order) return <TrackerMessage title="Order not found" />;

  const [itemsResult, itemOptionsResult, paymentsResult, methodsResult, cashAvailableResult, profile, quoteResult, referenceResult] =
    await Promise.all([
      query<{
        id: string;
        product_name_snap: string;
        variant_name_snap: string;
        qty: string;
        unit_price: string;
        line_total: string;
        customization_notes: string | null;
      }>(
        `select id, product_name_snap, variant_name_snap, qty, unit_price, line_total,
                customization_notes
           from order_items where order_id = $1 and voided_at is null
          order by created_at, id`,
        [order.id],
      ),
      query<{ order_item_id: string; option_name_snap: string }>(
        `select oio.order_item_id, oio.option_name_snap
           from order_item_options oio
           join order_items oi on oi.id = oio.order_item_id
          where oi.order_id = $1 and oi.voided_at is null
          order by oio.created_at, oio.id`,
        [order.id],
      ),
      query<{
        payment_no: string;
        method_name: string;
        customer_method_label: string | null;
        submitted_by_kind: string;
        amount: string;
        status: string;
        kind: string;
      }>(
        `select p.payment_no, pm.name as method_name, p.customer_method_label,
                p.submitted_by_kind, p.amount, p.status, p.kind
           from payments p join payment_methods pm on pm.id = p.method_id
          where p.order_id = $1 order by p.created_at`,
        [order.id],
      ),
      Number(order.balance) > 0
        ? query<{
            id: string;
            code: string;
            name: string;
            account_name: string | null;
            account_no_masked: string | null;
            instructions: string | null;
          }>(
            `select id, code, name, account_name, account_no_masked, instructions
               from payment_methods
              where is_active and available_online and code <> 'cash'
              order by sort_order, code`,
          )
        : Promise.resolve({ rows: [] }),
      query<{ available: boolean }>(
        `select exists(select 1 from payment_methods where code = 'cash' and is_active) as available`,
      ),
      readShopProfile(),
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
           from quotes where order_id = $1 order by version desc limit 1`,
        [order.id],
      ),
      query<{ count: string }>(
        `select count(*)::text as count from attachments
          where owner_type = 'order' and owner_id = $1 and kind = 'reference'`,
        [order.id],
      ),
    ]);

  const status = order.status as OrderStatus;
  const balance = Number(order.balance);
  const riderCollectDue = Number(order.rider_collect_due);
  const customerPaid = Number(order.amount_paid) + riderCollectDue;
  const minRequired = Number(order.min_payment_required ?? 0);
  const isAwaitingPayment = status === "awaiting_payment";
  const requiresDownpaymentFirst = requiresMinimumDownpaymentBeforeCash({
    status,
    minPaymentRequired: minRequired,
    verifiedPaid: Number(order.amount_paid ?? 0),
  });
  const isQuotePending = status === "quote_pending";
  const isQuoted = status === "quoted";
  const amountDueNow = isAwaitingPayment ? Math.min(balance, Math.max(minRequired, 0)) : balance;
  const canAcceptPayment = canCustomerPayOrder(status) && balance > 0;
  const latestQuote = quoteResult.rows[0] ?? null;
  const referenceCount = Number(referenceResult.rows[0]?.count ?? 0);
  const isCustomOrder =
    isQuotePending || isQuoted || latestQuote?.status === "accepted" || Boolean(latestQuote);
  const customWorkflowStep = isQuotePending
    ? 2
    : isQuoted
      ? 3
      : latestQuote?.status === "accepted"
        ? status === "awaiting_payment"
          ? 4
          : 5
        : undefined;
  const cashAvailable = Boolean(cashAvailableResult.rows[0]?.available);
  const optionsByItem = new Map<string, string[]>();
  for (const row of itemOptionsResult.rows) {
    const list = optionsByItem.get(row.order_item_id) ?? [];
    list.push(row.option_name_snap);
    optionsByItem.set(row.order_item_id, list);
  }
  const trackerUrl = serverEnv.trackerUrlForToken(token);
  const qrSvg = await QRCode.toString(trackerUrl, {
    type: "svg",
    margin: 1,
    errorCorrectionLevel: "M",
  });
  const shopUrl = serverEnv.siteUrl.replace(/\/$/, "");

  return (
    <main className="min-h-screen bg-surface pb-12">
      <div aria-hidden="true" className="h-1 w-full bg-brand-gradient" />
      <header className="border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <a href={shopUrl} className="flex min-w-0 items-center gap-2">
            <Image
              src="/brand/shoppinher-logo.jpg"
              alt=""
              width={40}
              height={40}
              unoptimized
              className="size-9 rounded-full object-cover"
            />
            <div className="min-w-0">
              <p className="truncate font-heading text-base font-semibold leading-tight">
                {profile.name}
              </p>
              <p className="text-[11px] text-muted-foreground">Order tracker</p>
            </div>
          </a>
          <Link
            href="/my-orders"
            className="inline-flex min-h-10 shrink-0 items-center rounded-full border border-border bg-background px-3 text-xs font-semibold text-brand-plum-strong hover:bg-secondary"
          >
            Find my orders
          </Link>
        </div>
      </header>

      <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-5 lg:max-w-4xl">
        <section className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-mono text-xs font-semibold text-brand-plum-strong">
                {order.order_no}
              </p>
              <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight sm:text-3xl">
                Hi, {displayName(order.buyer_name)}!
              </h1>
            </div>
            {order.shelf_no && status !== "completed" && status !== "cancelled" ? (
              <div className="rounded-xl bg-secondary px-3 py-2 text-right">
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  Pickup shelf
                </p>
                <p className="font-mono text-lg font-bold text-brand-plum-strong">{order.shelf_no}</p>
              </div>
            ) : null}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <OrderStatusBadge status={status} fulfillmentType={order.fulfillment_type} />
            <PaymentStatusBadge status={order.payment_status} perspective="customer" />
          </div>

          {status === "quote_pending" || status === "quoted" ? (
            <p className="mt-3 rounded-xl border border-info/40 bg-info/10 px-3 py-2 text-xs text-info">
              {status === "quote_pending"
                ? "Custom quote request received. Our team is preparing your quote — no price has been set yet and no payment is needed now."
                : "Your custom quote is ready. Accept it to start payment, request changes, or decline below."}
            </p>
          ) : (
            <div className="mt-4">
              <OrderPipeline status={status} fulfillmentType={order.fulfillment_type} compact />
            </div>
          )}

          {isQuotePending && latestQuote ? (
            <div className="mt-3 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs">
              <p className="font-semibold text-foreground">
                Quote {formatQuoteVersion(latestQuote.version)}:{" "}
                {QUOTE_STATUS_LABELS[latestQuote.status]}
              </p>
              {latestQuote.response_note ? (
                <p className="mt-1 text-muted-foreground">
                  Your requested changes: {latestQuote.response_note}
                </p>
              ) : null}
            </div>
          ) : null}

          {referenceCount > 0 ? (
            <p className="mt-3 text-xs text-muted-foreground">
              Reference photos attached: <strong>{referenceCount}</strong>
            </p>
          ) : null}
          {isCustomOrder ? (
            <div className="mt-4 border-t border-border pt-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Custom order progress
              </p>
              <CustomOrderWorkflow currentStep={customWorkflowStep} />
            </div>
          ) : null}

          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-border pt-3 text-sm">
            <dt className="text-muted-foreground">Tracking code</dt>
            <dd className="text-right font-mono font-semibold tracking-wide">{token}</dd>
            <dt className="text-muted-foreground">Fulfillment</dt>
            <dd className="text-right capitalize">
              {order.fulfillment_type} · {formatManilaDate(order.fulfillment_date)}
              {order.slot_letter ? ` · ${order.slot_letter} ${order.slot_label ?? ""}` : ""}
            </dd>
            <dt className="text-muted-foreground">Branch</dt>
            <dd className="text-right">{order.branch_name}</dd>
            {order.fulfillment_type === "pickup" && order.branch_address ? (
              <>
                <dt className="text-muted-foreground">Pickup at</dt>
                <dd className="text-right text-xs text-muted-foreground">{order.branch_address}</dd>
              </>
            ) : null}
            {order.fulfillment_type === "delivery" && order.delivery_status ? (
              <>
                <dt className="text-muted-foreground">Delivery</dt>
                <dd className="text-right capitalize">
                  {order.delivery_status.replaceAll("_", " ")}
                  {order.carrier_type === "courier" && order.courier_name
                    ? ` · ${order.courier_name}`
                    : ""}
                </dd>
              </>
            ) : null}
            {order.recipient_name ? (
              <>
                <dt className="text-muted-foreground">Recipient</dt>
                <dd className="text-right">{order.recipient_name}</dd>
              </>
            ) : null}
            {order.buyer_mobile ? (
              <>
                <dt className="text-muted-foreground">Contact</dt>
                <dd className="text-right">{maskMobile(order.buyer_mobile)}</dd>
              </>
            ) : null}
          </dl>
          {order.card_message ? (
            <p className="mt-3 rounded-xl bg-muted px-3 py-2 text-xs">
              <span className="font-semibold">Card message:</span> {order.card_message}
            </p>
          ) : null}
          {isAwaitingPayment && order.expires_at ? (
            <p className="mt-3 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
              Please pay and submit your reference before{" "}
              <strong>{formatManilaDateTime(order.expires_at)}</strong> so your order is not
              automatically expired.
            </p>
          ) : null}
        </section>

        <div className="grid gap-4 lg:grid-cols-5">
          <div className="flex min-w-0 flex-col gap-4 lg:col-span-3">
            <section className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
              <h2 className="text-base font-semibold">Items</h2>
              <ul className="mt-2 flex flex-col divide-y divide-border/70 text-sm">
                {itemsResult.rows.map((item) => (
                  <li key={item.id} className="flex items-start justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {Number(item.qty)} × {item.product_name_snap} — {item.variant_name_snap}
                      </p>
                      {isQuotePending ? (
                        <p className="text-xs text-muted-foreground">Price to be quoted</p>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          {formatPeso(Number(item.unit_price))} each
                        </p>
                      )}
                      {(optionsByItem.get(item.id) ?? []).length > 0 ? (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Options: {(optionsByItem.get(item.id) ?? []).join(", ")}
                        </p>
                      ) : null}
                      {item.customization_notes ? (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Note: {item.customization_notes}
                        </p>
                      ) : null}
                    </div>
                    {isQuotePending ? null : (
                      <p className="shrink-0 font-medium">{formatPeso(Number(item.line_total))}</p>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            {isQuoted && latestQuote ? (
              <section id="quote" className="rounded-2xl border border-primary/40 bg-card p-4 shadow-sm sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold">
                    Your custom quote ({formatQuoteVersion(latestQuote.version)})
                  </h2>
                  <span className="font-heading text-lg font-semibold text-brand-plum-strong">
                    {formatPeso(Number(latestQuote.total))}
                  </span>
                </div>
                {latestQuote.message ? (
                  <p className="mt-2 whitespace-pre-wrap rounded-xl bg-muted px-3 py-2 text-sm">
                    {latestQuote.message}
                  </p>
                ) : null}
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                  <dt className="text-muted-foreground">Items total</dt>
                  <dd className="text-right">{formatPeso(Number(latestQuote.items_total))}</dd>
                  <dt className="text-muted-foreground">Delivery fee</dt>
                  <dd className="text-right">
                    {order.fulfillment_type === "delivery"
                      ? formatPeso(Number(latestQuote.delivery_fee))
                      : "—"}
                  </dd>
                  <dt className="border-t border-border pt-1 font-semibold">Quote total</dt>
                  <dd className="border-t border-border pt-1 text-right font-semibold">
                    {formatPeso(Number(latestQuote.total))}
                  </dd>
                </dl>
                {latestQuote.expires_at ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Quote valid until <strong>{formatManilaDateTime(latestQuote.expires_at)}</strong>.
                    If you accept, the minimum downpayment applies to confirm your order.
                  </p>
                ) : null}
                <TrackerQuoteResponse
                  token={token}
                  quoteVersion={latestQuote.version}
                  total={Number(latestQuote.total)}
                />
              </section>
            ) : null}

            {latestQuote?.status === "accepted" ? (
              <section className="rounded-2xl border border-success/40 bg-success/5 p-4 text-sm">
                <p className="font-semibold text-success">
                  Quote {formatQuoteVersion(latestQuote.version)} accepted
                </p>
                <p className="mt-1 text-muted-foreground">
                  Total {formatPeso(Number(latestQuote.total))} · Your quoted lines are locked.
                </p>
              </section>
            ) : null}

            {canAcceptPayment ? (
              <section id="pay" className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold">
                    {isAwaitingPayment ? "Pay for your order" : "Pay balance"}
                  </h2>
                  <span className="font-heading text-lg font-semibold text-brand-plum-strong">
                    {formatPeso(amountDueNow)}
                  </span>
                </div>
                {order.balance_requested_at ? (
                  <p className="mt-2 rounded-xl border border-info/40 bg-info/10 px-3 py-2 text-sm text-info">
                    We have requested the balance payment — please settle{" "}
                    <strong>{formatPeso(balance)}</strong>.
                  </p>
                ) : isAwaitingPayment && minRequired > 0 && minRequired < balance ? (
                  <div className="mt-2 flex flex-col gap-2">
                    <p className="text-sm text-muted-foreground">
                      Pay at least <strong>{formatPeso(minRequired)}</strong> now via QR (minimum
                      downpayment) to confirm your order (total{" "}
                      {formatPeso(Number(order.total))}). You can pay the rest later.
                    </p>
                    <p className="rounded-xl border border-info/40 bg-info/10 px-3 py-2 text-xs text-info">
                      Paid directly at the store? Our staff will record your payment and confirm
                      your order shortly — no online submission needed.
                    </p>
                  </div>
                ) : isAwaitingPayment && minRequired > 0 ? (
                  <div className="mt-2 flex flex-col gap-2">
                    <p className="text-sm text-muted-foreground">
                      Pay <strong>{formatPeso(minRequired)}</strong> via QR (minimum downpayment)
                      to confirm your order.
                    </p>
                    <p className="rounded-xl border border-info/40 bg-info/10 px-3 py-2 text-xs text-info">
                      Paid directly at the store? Our staff will record your payment and confirm
                      your order shortly — no online submission needed.
                    </p>
                  </div>
                ) : (
                  <p className="mt-1 text-sm text-muted-foreground">
                    {isAwaitingPayment ? "Amount due now" : "Remaining balance"}:{" "}
                    <strong>{formatPeso(amountDueNow)}</strong>
                  </p>
                )}
                <div className="mt-4">
                  <TrackerPaymentForm
                    token={token}
                    balance={balance}
                    amountDueNow={amountDueNow}
                    minDue={isAwaitingPayment ? minRequired : 0}
                    methods={methodsResult.rows}
                    fulfillmentType={order.fulfillment_type}
                    paymentIntent={order.payment_intent}
                    cashAvailable={cashAvailable}
                    requiresDownpaymentFirst={requiresDownpaymentFirst}
                  />
                </div>
                <p className="mt-3 text-xs text-muted-foreground">
                  After submitting, a staff member will verify your payment and update this page.
                  Need help?{" "}
                  <a
                    href={profile.facebookUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-brand-plum underline-offset-4 hover:underline"
                  >
                    Message us on Facebook
                  </a>
                  .
                </p>
              </section>
            ) : null}
          </div>

          <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
            <section className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold">Payment summary</h2>
                <PaymentStatusBadge status={order.payment_status} perspective="customer" />
              </div>
              {isQuotePending ? (
                <p className="mt-3 rounded-xl border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                  Your quote has not been sent yet. Totals and payment will appear here once our team
                  sends your custom quote.
                </p>
              ) : (
              <>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Subtotal</dt>
                <dd className="text-right">{formatPeso(Number(order.subtotal))}</dd>
                {Number(order.discount_total) > 0 ? (
                  <>
                    <dt className="text-muted-foreground">Discount</dt>
                    <dd className="text-right">−{formatPeso(Number(order.discount_total))}</dd>
                  </>
                ) : null}
                <dt className="text-muted-foreground">Delivery fee</dt>
                <dd className="text-right">
                  {order.delivery_fee_status === "set"
                    ? formatPeso(Number(order.delivery_fee))
                    : order.fulfillment_type === "delivery"
                      ? "To be confirmed"
                      : "—"}
                </dd>
                {Number(order.other_charges) > 0 ? (
                  <>
                    <dt className="text-muted-foreground">Other charges</dt>
                    <dd className="text-right">{formatPeso(Number(order.other_charges))}</dd>
                  </>
                ) : null}
                <dt className="border-t border-border pt-1 font-medium">Total</dt>
                <dd className="border-t border-border pt-1 text-right font-semibold">
                  {formatPeso(Number(order.total))}
                </dd>
                <dt className="text-muted-foreground">Paid</dt>
                <dd className="text-right">{formatPeso(customerPaid)}</dd>
                <dt className="font-medium">Balance</dt>
                <dd className="text-right font-semibold">{formatPeso(balance)}</dd>
              </dl>
              {order.fulfillment_type === "delivery" && order.delivery_fee_status !== "set" ? (
                <p className="mt-3 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                  Delivery fee is pending and will be confirmed by staff. We will add it to your
                  order and let you know the updated balance.
                </p>
              ) : null}
              {riderCollectDue > 0 ? (
                <p className="mt-3 rounded-xl border border-info/30 bg-info/5 px-3 py-2 text-xs text-info">
                  {formatPeso(riderCollectDue)} was paid in cash to the rider on delivery — the shop
                  will confirm on remittance.
                </p>
              ) : null}
              <div className="mt-3 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs">
                <span className="text-muted-foreground">Payment preference: </span>
                <strong>{paymentIntentLabel(order.payment_intent)}</strong>
                {balance > 0 && order.payment_intent === "cash_on_delivery" ? (
                  <span className="block text-muted-foreground">
                    {requiresDownpaymentFirst
                      ? "Cash on Delivery applies to the remaining balance after the downpayment is verified."
                      : `Pay ${formatPeso(balance)} in cash to the rider when your order is delivered.`}
                  </span>
                ) : null}
                {balance > 0 && order.payment_intent === "cash_on_pickup" ? (
                  <span className="block text-muted-foreground">
                    {requiresDownpaymentFirst
                      ? "Cash on Pickup applies to the remaining balance after the downpayment is verified."
                      : `Pay ${formatPeso(balance)} in cash at the shop when you pick up your order.`}
                  </span>
                ) : null}
              </div>
              {paymentsResult.rows.length > 0 ? (
                <ul className="mt-3 flex flex-col gap-1.5 border-t border-border pt-3 text-sm">
                  {paymentsResult.rows.map((payment) => (
                    <li key={payment.payment_no} className="flex items-center justify-between gap-2">
                      <span>
                        {payment.kind === "refund" ? "−" : ""}
                        {formatPeso(Number(payment.amount))}{" "}
                        <span className="text-xs text-muted-foreground">
                          {customerPaymentMethodLabel({
                            submittedByKind: payment.submitted_by_kind,
                            methodName: payment.method_name,
                            customerMethodLabel: payment.customer_method_label,
                          })}
                        </span>
                      </span>
                      <span
                        className={
                          payment.status === "verified"
                            ? "text-xs font-medium capitalize text-success"
                            : payment.status === "rejected"
                              ? "text-xs font-medium capitalize text-destructive"
                              : "text-xs font-medium capitalize text-warning"
                        }
                      >
                        {payment.status}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
              </>
              )}
            </section>

            <TrackingCodePanel code={token} url={trackerUrl} qrSvg={qrSvg} />
          </div>
        </div>

        <p className="text-center text-xs text-muted-foreground">
          Need help?{" "}
          <a
            href={profile.facebookUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-brand-plum underline-offset-4 hover:underline"
          >
            Message us on Facebook
          </a>
          {" · "}
          <Link href="/my-orders" className="text-brand-plum underline-offset-4 hover:underline">
            Find my orders
          </Link>
        </p>
      </div>
    </main>
  );
}

function TrackerMessage({
  title,
  message = "This tracking link is invalid or no longer available.",
}: {
  title: string;
  message?: string;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-4">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
        <Image
          src="/brand/shoppinher-logo.jpg"
          alt=""
          width={64}
          height={64}
          unoptimized
          className="mx-auto size-14 rounded-full object-cover"
        />
        <h1 className="mt-3 font-heading text-xl font-semibold">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{message}</p>
        <Link
          href="/my-orders"
          className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground"
        >
          Find my orders
        </Link>
      </div>
    </main>
  );
}
