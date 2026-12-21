import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { MessageCircle } from "lucide-react";

import { OrderPipeline } from "@/components/order/order-pipeline";
import { OrderStatusBadge, PaymentStatusBadge } from "@/components/order/order-status-badge";
import { query } from "@/lib/db/server";
import { formatPeso } from "@/lib/domain/costing";
import { displayName, formatManilaDate, maskMobile } from "@/lib/domain/format";
import type { OrderStatus } from "@/lib/domain/statusGates";
import { readShopProfile } from "@/lib/settings/read";

export const instant = false;

export default async function TrackerPage({ params }: { params: Promise<{ token: string }> }) {
  await connection();
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{16,}$/.test(token)) {
    return <TrackerMessage title="Order not found" />;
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
    balance_requested_at: Date | string | null;
    buyer_name: string | null;
    buyer_mobile: string | null;
    branch_name: string;
    branch_code: string;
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
            o.balance_requested_at,
            c.full_name as buyer_name, c.mobile as buyer_mobile,
            b.name as branch_name, b.code as branch_code,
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

  const [itemsResult, paymentsResult, methodsResult, profile] = await Promise.all([
    query<{
      product_name_snap: string;
      variant_name_snap: string;
      qty: string;
      unit_price: string;
      line_total: string;
      customization_notes: string | null;
    }>(
      `select product_name_snap, variant_name_snap, qty, unit_price, line_total, customization_notes
       from order_items where order_id = $1 order by created_at, id`,
      [order.id],
    ),
    query<{ payment_no: string; method_name: string; amount: string; status: string; kind: string }>(
      `select p.payment_no, pm.name as method_name, p.amount, p.status, p.kind
       from payments p join payment_methods pm on pm.id = p.method_id
       where p.order_id = $1 order by p.created_at`,
      [order.id],
    ),
    Number(order.balance) > 0
      ? query<{
          code: string;
          name: string;
          account_name: string | null;
          account_no_masked: string | null;
          instructions: string | null;
        }>(
          `select code, name, account_name, account_no_masked, instructions
           from payment_methods
           where is_active and available_online order by sort_order, code`,
        )
      : Promise.resolve({ rows: [] }),
    readShopProfile(),
  ]);

  const status = order.status as OrderStatus;
  const balance = Number(order.balance);

  return (
    <main className="min-h-screen bg-surface pb-10">
      <div aria-hidden="true" className="h-1 w-full bg-brand-gradient" />
      <header className="border-b border-border bg-background">
        <div className="mx-auto flex max-w-2xl items-center gap-2 px-4 py-3">
          <Image
            src="/brand/shoppinher-logo.jpg"
            alt=""
            width={40}
            height={40}
            unoptimized
            className="size-9 rounded-full object-cover"
          />
          <div>
            <p className="font-heading text-base font-semibold leading-tight">{profile.name}</p>
            <p className="text-[11px] text-muted-foreground">Order tracker</p>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-5">
        <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <p className="font-mono text-xs font-semibold text-brand-plum-strong">
            {order.order_no}
          </p>
          <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">
            Hi, {displayName(order.buyer_name)}!
          </h1>
          <div className="mt-3 flex flex-wrap gap-2">
            <OrderStatusBadge status={status} fulfillmentType={order.fulfillment_type} />
            <PaymentStatusBadge status={order.payment_status} />
          </div>

          <div className="mt-4">
            <OrderPipeline status={status} fulfillmentType={order.fulfillment_type} compact />
          </div>

          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 border-t border-border pt-3 text-sm">
            <dt className="text-muted-foreground">Fulfillment</dt>
            <dd className="text-right capitalize">
              {order.fulfillment_type} · {formatManilaDate(order.fulfillment_date)}
              {order.slot_letter ? ` · Slot ${order.slot_letter}` : ""}
            </dd>
            <dt className="text-muted-foreground">Branch</dt>
            <dd className="text-right">{order.branch_name}</dd>
            {order.shelf_no && status !== "completed" && status !== "cancelled" ? (
              <>
                <dt className="text-muted-foreground">Shelf code</dt>
                <dd className="text-right font-mono font-semibold">{order.shelf_no}</dd>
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
        </section>

        <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <h2 className="text-base font-semibold">Items</h2>
          <ul className="mt-2 flex flex-col divide-y divide-border/70 text-sm">
            {itemsResult.rows.map((item, index) => (
              <li key={index} className="flex items-start justify-between gap-3 py-2.5">
                <div>
                  <p className="font-medium">
                    {item.product_name_snap} — {item.variant_name_snap}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    qty {Number(item.qty)} × {formatPeso(Number(item.unit_price))}
                  </p>
                  {item.customization_notes ? (
                    <p className="text-xs text-muted-foreground">{item.customization_notes}</p>
                  ) : null}
                </div>
                <p className="font-medium">{formatPeso(Number(item.line_total))}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Payment summary</h2>
            <PaymentStatusBadge status={order.payment_status} />
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Subtotal</dt>
            <dd className="text-right">{formatPeso(Number(order.subtotal))}</dd>
            <dt className="text-muted-foreground">Discount</dt>
            <dd className="text-right">−{formatPeso(Number(order.discount_total))}</dd>
            <dt className="text-muted-foreground">Delivery fee</dt>
            <dd className="text-right">
              {order.delivery_fee_status === "set"
                ? formatPeso(Number(order.delivery_fee))
                : order.fulfillment_type === "delivery"
                  ? "To be confirmed by staff"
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
            <dd className="text-right">{formatPeso(Number(order.amount_paid))}</dd>
            <dt className="font-medium">Balance</dt>
            <dd className="text-right font-semibold">{formatPeso(balance)}</dd>
          </dl>
          {paymentsResult.rows.length > 0 ? (
            <ul className="mt-3 flex flex-col gap-1.5 border-t border-border pt-3 text-sm">
              {paymentsResult.rows.map((payment, index) => (
                <li key={index} className="flex items-center justify-between gap-2">
                  <span>
                    {payment.kind === "refund" ? "−" : ""}
                    {formatPeso(Number(payment.amount))}{" "}
                    <span className="text-xs text-muted-foreground">{payment.method_name}</span>
                  </span>
                  <span className="text-xs font-medium capitalize text-muted-foreground">
                    {payment.status}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        {balance > 0 ? (
          <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <h2 className="text-base font-semibold">Pay balance</h2>
            {order.balance_requested_at ? (
              <p className="mt-2 rounded-xl border border-info/40 bg-info/10 px-3 py-2 text-sm text-info">
                We have requested the balance payment — please settle{" "}
                <strong>{formatPeso(balance)}</strong>.
              </p>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">
                Remaining balance: <strong>{formatPeso(balance)}</strong>
              </p>
            )}
            {methodsResult.rows.length > 0 ? (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {methodsResult.rows.map((method) => (
                  <div
                    key={method.code}
                    className="flex flex-col items-center rounded-xl border border-border p-3 text-center"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/api/payment-methods/${method.code}/qr`}
                      alt={`${method.name} QR code`}
                      className="size-36 rounded-lg border border-border bg-white object-contain p-1.5"
                    />
                    <p className="mt-2 text-sm font-semibold">{method.name}</p>
                    {method.account_name ? (
                      <p className="text-xs text-muted-foreground">{method.account_name}</p>
                    ) : null}
                    {method.account_no_masked ? (
                      <p className="font-mono text-xs">{method.account_no_masked}</p>
                    ) : null}
                    {method.instructions ? (
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {method.instructions}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">
                Please message us on Facebook to arrange payment.
              </p>
            )}
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <a
                href={profile.facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
              >
                <MessageCircle className="size-4" aria-hidden="true" />
                Send payment reference on Messenger
              </a>
              <Link
                href="/"
                className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border px-4 text-sm font-medium"
              >
                Visit shop
              </Link>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Include your order number <span className="font-mono">{order.order_no}</span> with
              the reference number after paying. A staff member will verify the payment.
            </p>
          </section>
        ) : null}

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
        </p>
      </div>
    </main>
  );
}

function TrackerMessage({ title }: { title: string }) {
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
        <p className="mt-2 text-sm text-muted-foreground">
          This tracking link is invalid or no longer available.
        </p>
        <Link
          href="/"
          className="mt-4 inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground"
        >
          Visit our shop
        </Link>
      </div>
    </main>
  );
}
