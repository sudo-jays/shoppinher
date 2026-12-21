import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { PageNotice, firstParam } from "@/components/page-notice";
import { query } from "@/lib/db/server";
import { formatPeso } from "@/lib/domain/costing";
import { formatManilaDate } from "@/lib/domain/format";
import { remittanceStatusLabel } from "@/lib/domain/rider";
import { requireRider } from "@/lib/rider/session";

export const instant = false;

interface DeliveryListRow {
  order_id: string;
  order_no: string;
  order_status: string;
  fulfillment_date: string;
  balance: string;
  recipient_name: string | null;
  control_no: string | null;
  delivery_status: string;
  rider_fee: string;
  collected_amount: string;
  rider_pay_status: string;
  slot_letter: string | null;
  slot_color: string | null;
  latest_remittance_status: string | null;
  latest_remittance_no: string | null;
}

export default async function RiderDeliveriesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const rider = await requireRider();
  const params = await searchParams;

  const { rows } = await query<DeliveryListRow>(
    `select o.id as order_id, o.order_no, o.status as order_status,
            to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date,
            o.balance, o.recipient_name, d.control_no, d.status as delivery_status,
            d.rider_fee, d.collected_amount, d.rider_pay_status,
            ts.letter as slot_letter, ts.color_hex as slot_color,
            lr.status as latest_remittance_status, lr.remittance_no as latest_remittance_no
       from deliveries d
       join orders o on o.id = d.order_id
       left join time_slots ts on ts.id = o.slot_id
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
      order by (o.status in ('ready','out_for_delivery')) desc,
               o.fulfillment_date desc, o.order_no desc
      limit 80`,
    [rider.riderId],
  );

  const active = rows.filter((row) => ["ready", "out_for_delivery"].includes(row.order_status));
  const delivered = rows.filter((row) => row.order_status === "completed");
  const other = rows.filter(
    (row) => !["ready", "out_for_delivery", "completed"].includes(row.order_status),
  );

  function renderRow(row: DeliveryListRow) {
    const latest = row.latest_remittance_status;
    return (
      <Link
        key={row.order_id}
        href={`/rider/deliveries/${row.order_id}`}
        className="flex min-h-16 items-center gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-sm active:bg-secondary"
        style={{ borderLeftWidth: 6, borderLeftColor: row.slot_color ?? "#D81B7F" }}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-semibold text-brand-plum-strong">
              {row.order_no}
            </span>
            <span className="rounded-full border border-border px-2 py-0.5 text-[11px] capitalize text-muted-foreground">
              {row.order_status.replaceAll("_", " ")}
            </span>
          </div>
          <p className="mt-1 truncate text-sm font-medium">
            {row.recipient_name ?? "Recipient"}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {formatManilaDate(row.fulfillment_date)}
            {row.control_no ? ` · ${row.control_no}` : ""}
            {row.order_status === "completed"
              ? ` · collected ${formatPeso(Number(row.collected_amount))} · fee ${formatPeso(
                  Number(row.rider_fee),
                )}`
              : ""}
          </p>
          {row.order_status === "completed" ? (
            <p className="mt-1 text-[11px] font-medium text-muted-foreground">
              {latest
                ? `${row.latest_remittance_no ?? "Remittance"} — ${remittanceStatusLabel(latest)}`
                : Number(row.collected_amount) > 0
                  ? "Not yet remitted"
                  : "No cash collected"}
              {" · "}
              Rider fee {row.rider_pay_status === "paid" ? "paid" : "unpaid"}
            </p>
          ) : null}
        </div>
        <div className="text-right">
          {row.order_status === "completed" ? (
            <>
              <p className="text-sm font-bold">
                {formatPeso(Number(row.collected_amount))}
              </p>
              <p className="text-[11px] text-muted-foreground">collected</p>
            </>
          ) : (
            <>
              <p className="text-sm font-bold">{formatPeso(Number(row.balance))}</p>
              <p className="text-[11px] text-muted-foreground">to collect</p>
            </>
          )}
        </div>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Link>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">My deliveries</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Active jobs first, then your delivery history.
        </p>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <section className="flex flex-col gap-2.5">
        <h2 className="text-base font-semibold">Active ({active.length})</h2>
        {active.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card p-5 text-center text-sm text-muted-foreground">
            No active deliveries. Use Scan when staff hands you an order.
          </div>
        ) : (
          active.map(renderRow)
        )}
      </section>

      {other.length > 0 ? (
        <section className="flex flex-col gap-2.5">
          <h2 className="text-base font-semibold">Waiting for production ({other.length})</h2>
          {other.map(renderRow)}
        </section>
      ) : null}

      <section className="flex flex-col gap-2.5">
        <h2 className="text-base font-semibold">Delivered ({delivered.length})</h2>
        {delivered.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card p-5 text-center text-sm text-muted-foreground">
            No delivered orders yet.
          </div>
        ) : (
          delivered.map(renderRow)
        )}
      </section>
    </div>
  );
}
