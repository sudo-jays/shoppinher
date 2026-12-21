import Link from "next/link";
import { Banknote, Camera, ChevronRight, HandCoins, Wallet } from "lucide-react";

import { PageNotice, firstParam } from "@/components/page-notice";
import { query } from "@/lib/db/server";
import { formatPeso } from "@/lib/domain/costing";
import { formatManilaDate } from "@/lib/domain/format";
import { requireRider } from "@/lib/rider/session";

export const instant = false;

interface ActiveDelivery {
  order_id: string;
  order_no: string;
  order_status: string;
  fulfillment_date: string;
  balance: string;
  recipient_name: string | null;
  recipient_mobile: string | null;
  control_no: string | null;
  slot_letter: string | null;
  slot_color: string | null;
}

export default async function RiderHomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const rider = await requireRider();
  const params = await searchParams;

  const [activeResult, totalsResult] = await Promise.all([
    query<ActiveDelivery>(
      `select o.id as order_id, o.order_no, o.status as order_status,
              to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date,
              o.balance, o.recipient_name, o.recipient_mobile, d.control_no,
              ts.letter as slot_letter, ts.color_hex as slot_color
         from deliveries d
         join orders o on o.id = d.order_id
         left join time_slots ts on ts.id = o.slot_id
        where d.rider_id = $1 and d.carrier_type = 'rider'
          and o.fulfillment_type = 'delivery'
          and o.status in ('ready', 'out_for_delivery')
        order by o.fulfillment_date, ts.sort_order, o.order_no`,
      [rider.riderId],
    ),
    query<{
      to_collect: string;
      to_remit: string;
      pending_remit: string;
      owed_fees: string;
    }>(
      `select
         coalesce((
           select sum(greatest(o.balance, 0))
             from deliveries d join orders o on o.id = d.order_id
            where d.rider_id = $1 and d.carrier_type = 'rider'
              and o.fulfillment_type = 'delivery'
              and o.status in ('ready', 'out_for_delivery')
         ), 0) as to_collect,
         coalesce((
           select sum(d.collected_amount)
             from deliveries d
            where d.rider_id = $1 and d.carrier_type = 'rider'
              and d.status = 'delivered' and d.collected_amount > 0
              and not exists (
                select 1 from rider_remittance_items ri
                join rider_remittances r on r.id = ri.remittance_id
                where ri.delivery_id = d.id and r.status in ('submitted','verified')
              )
         ), 0) as to_remit,
         coalesce((
           select sum(r.amount) from rider_remittances r
            where r.rider_id = $1 and r.status = 'submitted'
         ), 0) as pending_remit,
         coalesce((
           select sum(d.rider_fee)
             from deliveries d
            where d.rider_id = $1 and d.carrier_type = 'rider'
              and d.status = 'delivered' and d.rider_pay_status = 'unpaid'
         ), 0) as owed_fees`,
      [rider.riderId],
    ),
  ]);

  const active = activeResult.rows;
  const totals = totalsResult.rows[0] ?? {
    to_collect: "0",
    to_remit: "0",
    pending_remit: "0",
    owed_fees: "0",
  };
  const toRemit = Number(totals.to_remit);
  const pending = Number(totals.pending_remit);
  const owed = Number(totals.owed_fees);
  const firstName = rider.fullName.split(" ")[0];

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Hi, {firstName}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Here is your cash and delivery summary for today.
        </p>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <div className="grid grid-cols-2 gap-3">
        <Link
          href="/rider/deliveries"
          className="rounded-2xl border border-border bg-card p-4 shadow-sm transition-colors active:bg-secondary"
        >
          <span className="flex size-9 items-center justify-center rounded-xl bg-secondary text-brand-plum">
            <Wallet className="size-4" aria-hidden="true" />
          </span>
          <p className="mt-2 text-xs font-medium text-muted-foreground">To collect (COD)</p>
          <p className="mt-0.5 text-xl font-bold">{formatPeso(Number(totals.to_collect))}</p>
        </Link>
        <Link
          href="/rider/remit"
          className={
            toRemit > 0
              ? "rounded-2xl border-2 border-warning/60 bg-warning/5 p-4 shadow-sm transition-colors active:bg-warning/10"
              : "rounded-2xl border border-border bg-card p-4 shadow-sm transition-colors active:bg-secondary"
          }
        >
          <span className="flex size-9 items-center justify-center rounded-xl bg-secondary text-brand-plum">
            <Banknote className="size-4" aria-hidden="true" />
          </span>
          <p className="mt-2 text-xs font-medium text-muted-foreground">To remit to shop</p>
          <p className="mt-0.5 text-xl font-bold">{formatPeso(toRemit)}</p>
        </Link>
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <span className="flex size-9 items-center justify-center rounded-xl bg-secondary text-brand-plum">
            <HandCoins className="size-4" aria-hidden="true" />
          </span>
          <p className="mt-2 text-xs font-medium text-muted-foreground">Owed to you (fees)</p>
          <p className="mt-0.5 text-xl font-bold">{formatPeso(owed)}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Paid by staff on the spot or end of day.
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <span className="flex size-9 items-center justify-center rounded-xl bg-secondary text-brand-plum">
            <Banknote className="size-4" aria-hidden="true" />
          </span>
          <p className="mt-2 text-xs font-medium text-muted-foreground">
            Remittance waiting
          </p>
          <p className="mt-0.5 text-xl font-bold">{formatPeso(pending)}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">Waiting for staff verify.</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Link
          href="/rider/scan"
          className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-primary px-4 text-base font-semibold text-primary-foreground shadow-sm hover:bg-primary-hover"
        >
          <Camera className="size-5" aria-hidden="true" />
          Scan code
        </Link>
        <Link
          href="/rider/remit"
          className="flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-border bg-background px-4 text-base font-semibold hover:bg-secondary"
        >
          <Banknote className="size-5" aria-hidden="true" />
          Remit cash
        </Link>
      </div>

      <section className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">My active deliveries ({active.length})</h2>
          <Link
            href="/rider/deliveries"
            className="text-sm font-medium text-brand-plum underline-offset-4 hover:underline"
          >
            View all
          </Link>
        </div>
        {active.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card p-5 text-center text-sm text-muted-foreground">
            No active deliveries right now. Scan an order or DL code when staff assigns one.
          </div>
        ) : (
          active.map((delivery) => (
            <Link
              key={delivery.order_id}
              href={`/rider/deliveries/${delivery.order_id}`}
              className="flex min-h-16 items-center gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-sm active:bg-secondary"
              style={{ borderLeftWidth: 6, borderLeftColor: delivery.slot_color ?? "#D81B7F" }}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-brand-plum-strong">
                    {delivery.order_no}
                  </span>
                  <span
                    className={
                      delivery.order_status === "out_for_delivery"
                        ? "rounded-full border border-info/40 bg-info/10 px-2 py-0.5 text-[11px] font-semibold text-info"
                        : "rounded-full border border-success/40 bg-success/10 px-2 py-0.5 text-[11px] font-semibold text-success"
                    }
                  >
                    {delivery.order_status === "out_for_delivery"
                      ? "Out for delivery"
                      : "Ready for pickup"}
                  </span>
                </div>
                <p className="mt-1 truncate text-sm font-medium">
                  {delivery.recipient_name ?? "Recipient"}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {formatManilaDate(delivery.fulfillment_date)}
                  {delivery.slot_letter ? ` · Slot ${delivery.slot_letter}` : ""}
                  {delivery.control_no ? ` · ${delivery.control_no}` : ""}
                </p>
              </div>
              <div className="text-right">
                <p className="text-sm font-bold">{formatPeso(Number(delivery.balance))}</p>
                <p className="text-[11px] text-muted-foreground">to collect</p>
              </div>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          ))
        )}
      </section>
    </div>
  );
}
