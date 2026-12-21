import { Banknote, HandCoins, Package, Wallet } from "lucide-react";

import { query } from "@/lib/db/server";
import { formatPeso } from "@/lib/domain/costing";
import { PAYOUT_MODE_LABELS, type PayoutMode } from "@/lib/domain/delivery";
import { formatManilaDate, formatManilaDateTime } from "@/lib/domain/format";
import { remittanceStatusLabel } from "@/lib/domain/rider";
import { requireRider } from "@/lib/rider/session";

export const instant = false;

interface HistoryDeliveryRow {
  order_id: string;
  order_no: string;
  order_status: string;
  fulfillment_date: string;
  recipient_name: string | null;
  control_no: string | null;
  delivery_status: string;
  collected_amount: string;
  rider_fee: string;
  rider_pay_status: string;
  delivered_at: Date | string | null;
  latest_remittance_status: string | null;
  latest_remittance_no: string | null;
}

interface HistoryRemittanceRow {
  id: string;
  remittance_no: string;
  status: string;
  amount: string;
  method_name: string;
  recipient_name: string | null;
  reference_no: string | null;
  submitted_at: Date | string;
  verified_at: Date | string | null;
  rejection_reason: string | null;
  orders: string | null;
}

interface HistoryPayoutRow {
  id: string;
  payout_no: string;
  mode: string;
  total: string;
  paid_at: Date | string;
  paid_by_name: string | null;
  paid_by_email: string | null;
  delivery_count: string;
}

export default async function RiderHistoryPage() {
  const rider = await requireRider();

  const [deliveriesResult, remittancesResult, payoutsResult, totalsResult] = await Promise.all([
    query<HistoryDeliveryRow>(
      `select o.id as order_id, o.order_no, o.status as order_status,
              to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date,
              o.recipient_name, d.control_no, d.status as delivery_status,
              d.collected_amount, d.rider_fee, d.rider_pay_status, d.delivered_at,
              lr.status as latest_remittance_status, lr.remittance_no as latest_remittance_no
         from deliveries d
         join orders o on o.id = d.order_id
         left join lateral (
           select r.status, r.remittance_no
             from rider_remittance_items ri
             join rider_remittances r on r.id = ri.remittance_id
            where ri.delivery_id = d.id
            order by r.submitted_at desc
            limit 1
         ) lr on true
        where d.rider_id = $1 and d.carrier_type = 'rider'
          and o.fulfillment_type = 'delivery'
        order by coalesce(d.delivered_at, o.created_at) desc, o.order_no desc
        limit 120`,
      [rider.riderId],
    ),
    query<HistoryRemittanceRow>(
      `select r.id, r.remittance_no, r.status, r.amount, r.submitted_at,
              r.verified_at, r.rejection_reason, r.reference_no,
              pm.name as method_name, sp.full_name as recipient_name,
              (
                select string_agg(o.order_no, ', ' order by o.order_no)
                  from rider_remittance_items ri
                  join deliveries d on d.id = ri.delivery_id
                  join orders o on o.id = d.order_id
                 where ri.remittance_id = r.id
              ) as orders
         from rider_remittances r
         join payment_methods pm on pm.id = r.method_id
         left join staff_profiles sp on sp.user_id = r.recipient_staff_id
        where r.rider_id = $1
        order by r.submitted_at desc
        limit 60`,
      [rider.riderId],
    ),
    query<HistoryPayoutRow>(
      `select rp.id, rp.payout_no, rp.mode, rp.total, rp.paid_at,
              sp.full_name as paid_by_name, sp.email as paid_by_email,
              (select count(*) from deliveries d where d.rider_payout_id = rp.id) as delivery_count
         from rider_payouts rp
         left join staff_profiles sp on sp.user_id = rp.paid_by
        where rp.rider_id = $1
        order by rp.paid_at desc
        limit 60`,
      [rider.riderId],
    ),
    query<{
      delivered_count: string;
      total_collected: string;
      total_remitted: string;
      total_paid: string;
    }>(
      `select
         (select count(*) from deliveries
           where rider_id = $1 and carrier_type = 'rider' and status = 'delivered') as delivered_count,
         coalesce((select sum(collected_amount) from deliveries
           where rider_id = $1 and carrier_type = 'rider' and status = 'delivered'), 0) as total_collected,
         coalesce((select sum(amount) from rider_remittances
           where rider_id = $1 and status = 'verified'), 0) as total_remitted,
         coalesce((select sum(total) from rider_payouts where rider_id = $1), 0) as total_paid`,
      [rider.riderId],
    ),
  ]);

  const totals = totalsResult.rows[0] ?? {
    delivered_count: "0",
    total_collected: "0",
    total_remitted: "0",
    total_paid: "0",
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">My history</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Everything you delivered, collected, remitted and received.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <Package className="size-4 text-brand-plum" aria-hidden="true" />
          <p className="mt-2 text-xs text-muted-foreground">Delivered orders</p>
          <p className="text-xl font-bold">{Number(totals.delivered_count)}</p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <Wallet className="size-4 text-brand-plum" aria-hidden="true" />
          <p className="mt-2 text-xs text-muted-foreground">Cash collected</p>
          <p className="text-xl font-bold">{formatPeso(Number(totals.total_collected))}</p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <Banknote className="size-4 text-brand-plum" aria-hidden="true" />
          <p className="mt-2 text-xs text-muted-foreground">Remitted (verified)</p>
          <p className="text-xl font-bold">{formatPeso(Number(totals.total_remitted))}</p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <HandCoins className="size-4 text-brand-plum" aria-hidden="true" />
          <p className="mt-2 text-xs text-muted-foreground">Rider fees received</p>
          <p className="text-xl font-bold">{formatPeso(Number(totals.total_paid))}</p>
        </div>
      </div>

      <section className="flex flex-col gap-2.5">
        <h2 className="text-base font-semibold">Deliveries</h2>
        {deliveriesResult.rows.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card p-5 text-center text-sm text-muted-foreground">
            No deliveries yet.
          </div>
        ) : (
          deliveriesResult.rows.map((row) => (
            <div
              key={`${row.order_id}-${row.order_no}`}
              className="rounded-2xl border border-border bg-card p-3.5 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-mono text-sm font-semibold text-brand-plum-strong">
                    {row.order_no}
                    {row.control_no ? ` · ${row.control_no}` : ""}
                  </p>
                  <p className="text-sm font-medium">{row.recipient_name ?? "Recipient"}</p>
                  <p className="text-xs text-muted-foreground">
                    {row.delivered_at
                      ? formatManilaDateTime(row.delivered_at)
                      : formatManilaDate(row.fulfillment_date)}
                    {" · "}
                    {row.order_status.replaceAll("_", " ")}
                  </p>
                </div>
                <div className="text-right text-sm">
                  <p className="font-semibold">
                    {formatPeso(Number(row.collected_amount))} collected
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Fee {formatPeso(Number(row.rider_fee))} ·{" "}
                    {row.rider_pay_status === "paid" ? "paid" : "unpaid"}
                  </p>
                </div>
              </div>
              {row.order_status === "completed" ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  {row.latest_remittance_status
                    ? `${row.latest_remittance_no ?? "Remittance"} — ${remittanceStatusLabel(
                        row.latest_remittance_status,
                      )}`
                    : Number(row.collected_amount) > 0
                      ? "Not yet remitted"
                      : "No cash collected"}
                </p>
              ) : null}
            </div>
          ))
        )}
      </section>

      <section className="flex flex-col gap-2.5">
        <h2 className="text-base font-semibold">Remittances</h2>
        {remittancesResult.rows.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card p-5 text-center text-sm text-muted-foreground">
            No remittances yet.
          </div>
        ) : (
          remittancesResult.rows.map((remittance) => (
            <div
              key={remittance.id}
              className="rounded-2xl border border-border bg-card p-3.5 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-mono text-sm font-semibold text-brand-plum-strong">
                    {remittance.remittance_no}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatManilaDateTime(remittance.submitted_at)} · {remittance.method_name}
                    {remittance.recipient_name ? ` · to ${remittance.recipient_name}` : ""}
                    {remittance.reference_no ? ` · ref ${remittance.reference_no}` : ""}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {remittance.orders ?? "—"}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-semibold">{formatPeso(Number(remittance.amount))}</p>
                  <p
                    className={
                      remittance.status === "verified"
                        ? "text-xs font-semibold text-success"
                        : remittance.status === "rejected"
                          ? "text-xs font-semibold text-destructive"
                          : "text-xs font-semibold text-warning"
                    }
                  >
                    {remittanceStatusLabel(remittance.status)}
                  </p>
                </div>
              </div>
              {remittance.rejection_reason ? (
                <p className="mt-2 text-xs text-destructive">
                  Reason: {remittance.rejection_reason}
                </p>
              ) : null}
            </div>
          ))
        )}
      </section>

      <section className="flex flex-col gap-2.5">
        <h2 className="text-base font-semibold">Rider fees paid to you</h2>
        {payoutsResult.rows.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card p-5 text-center text-sm text-muted-foreground">
            No rider payouts yet.
          </div>
        ) : (
          payoutsResult.rows.map((payout) => (
            <div
              key={payout.id}
              className="flex flex-wrap items-start justify-between gap-2 rounded-2xl border border-border bg-card p-3.5 shadow-sm"
            >
              <div className="min-w-0">
                <p className="font-mono text-sm font-semibold text-brand-plum-strong">
                  {payout.payout_no}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatManilaDateTime(payout.paid_at)} ·{" "}
                  {PAYOUT_MODE_LABELS[payout.mode as PayoutMode] ?? payout.mode} ·{" "}
                  {Number(payout.delivery_count)} delivery(ies)
                </p>
                <p className="text-xs text-muted-foreground">
                  Paid by {payout.paid_by_name ?? payout.paid_by_email ?? "staff"}
                </p>
              </div>
              <p className="font-semibold">{formatPeso(Number(payout.total))}</p>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
