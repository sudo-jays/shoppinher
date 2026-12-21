import Link from "next/link";
import { redirect } from "next/navigation";
import { Printer } from "lucide-react";

import { BackButton } from "@/components/back-button";
import { PageNotice, firstParam } from "@/components/page-notice";
import { OrderStatusBadge, PaymentStatusBadge } from "@/components/order/order-status-badge";
import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { hasAdminAccess } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
import { deliveryAddressText } from "@/lib/domain/delivery";
import { formatManilaDate, isValidIsoDate } from "@/lib/domain/format";
import type { OrderStatus } from "@/lib/domain/statusGates";
import { approveRiderFeeAction } from "@/lib/orders/actions";
import { DispatchAssignForm } from "./dispatch-assign-form";

export const instant = false;

interface DispatchRow {
  order_id: string;
  order_no: string;
  shelf_no: string | null;
  order_status: string;
  payment_status: string;
  balance: string;
  fulfillment_date: string;
  recipient_name: string | null;
  recipient_mobile: string | null;
  buyer_name: string | null;
  delivery_id: string | null;
  control_no: string | null;
  carrier_type: string | null;
  rider_id: string | null;
  courier_name: string | null;
  courier_ref: string | null;
  rider_fee: string | null;
  rider_fee_status: string | null;
  rider_fee_proposed: string | null;
  delivery_fee_status: string;
  rider_fee_note: string | null;
  cod_amount: string | null;
  delivery_status: string | null;
  rider_pay_status: string | null;
  rider_collect_due: string;
  address_line: string | null;
  barangay: string | null;
  municipality: string | null;
  landmark: string | null;
  rider_name: string | null;
  rider_plate: string | null;
  rider_mobile: string | null;
  slot_letter: string | null;
  slot_label: string | null;
  slot_color: string | null;
}

interface SlotRow {
  letter: string;
  label: string;
  color_hex: string;
}

interface RiderRow {
  id: string;
  full_name: string;
  plate_no: string | null;
  default_fee: string;
}

export default async function DispatchBoardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  if (!hasAdminAccess(staff.roles)) redirect("/staff");
  const params = await searchParams;

  const todayResult = await query<{ today: string }>(
    `select to_char(now() at time zone 'Asia/Manila', 'YYYY-MM-DD') as today`,
  );
  const today = todayResult.rows[0]?.today ?? "";
  const dateParam = typeof params.date === "string" ? params.date : "";
  const date = isValidIsoDate(dateParam) ? dateParam : today;
  const slotParam =
    typeof params.slot === "string" && /^[A-Z]$/.test(params.slot) ? params.slot : null;

  const [rowsResult, slotsResult, ridersResult] = await Promise.all([
    query<DispatchRow>(
      `select o.id as order_id, o.order_no, o.shelf_no, o.status as order_status,
              o.payment_status, o.balance, o.rider_collect_due, o.delivery_fee_status,
              to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date,
              o.recipient_name, o.recipient_mobile, c.full_name as buyer_name,
              d.id as delivery_id, d.control_no, d.carrier_type, d.rider_id,
              d.courier_name, d.courier_ref, d.rider_fee,
              d.rider_fee_status, d.rider_fee_proposed, d.rider_fee_note,
              d.cod_amount, d.status as delivery_status, d.rider_pay_status,
              d.address_line, d.barangay, d.municipality, d.landmark,
              r.full_name as rider_name, r.plate_no as rider_plate, r.mobile as rider_mobile,
              ts.letter as slot_letter, ts.label as slot_label, ts.color_hex as slot_color
       from orders o
       left join deliveries d on d.order_id = o.id
       left join riders r on r.id = d.rider_id
       left join customers c on c.id = o.customer_id
       left join time_slots ts on ts.id = o.slot_id
       where o.branch_id = $1
         and o.fulfillment_type = 'delivery'
         and o.fulfillment_date = $2::date
         and o.status not in ('cancelled','expired')
         and ($3::text is null or ts.letter = $3)
       order by ts.sort_order, o.shelf_no nulls last, o.order_no`,
      [branch.id, date, slotParam],
    ),
    query<SlotRow>(
      `select letter, label, color_hex from time_slots where is_active order by sort_order`,
    ),
    query<RiderRow>(
      `select id, full_name, plate_no, default_fee from riders
       where is_active order by full_name`,
    ),
  ]);

  const rows = rowsResult.rows;
  const riders = ridersResult.rows.map((rider) => ({
    id: rider.id,
    fullName: rider.full_name,
    plateNo: rider.plate_no,
    defaultFee: Number(rider.default_fee),
  }));
  const slots = slotsResult.rows;

  const groups: { letter: string | null; label: string; color: string; rows: DispatchRow[] }[] =
    [];
  for (const slot of slots) {
    const slotRows = rows.filter((row) => row.slot_letter === slot.letter);
    if (slotRows.length > 0) {
      groups.push({
        letter: slot.letter,
        label: slot.label,
        color: slot.color_hex,
        rows: slotRows,
      });
    }
  }
  const unslotted = rows.filter((row) => !row.slot_letter);
  if (unslotted.length > 0) {
    groups.push({ letter: null, label: "No time slot", color: "#6B5B63", rows: unslotted });
  }

  const dateQuery = (nextDate: string, nextSlot: string | null) => {
    const q = new URLSearchParams({ date: nextDate });
    if (nextSlot) q.set("slot", nextSlot);
    return `/staff/dispatch?${q.toString()}`;
  };
  const currentQuery = dateQuery(date, slotParam);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <BackButton href="/staff" label="Home" />
          <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight">
            Dispatch board
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {formatManilaDate(date)} · {branch.code} · {rows.length} delivery order(s). Assign a
            rider or courier, issue the DL control number and print delivery forms.
          </p>
        </div>
        <form method="get" className="flex flex-wrap items-end gap-2">
          {slotParam ? <input type="hidden" name="slot" value={slotParam} /> : null}
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Delivery date
            <input
              type="date"
              name="date"
              defaultValue={date}
              className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm text-foreground sm:min-h-10"
            />
          </label>
          <button
            type="submit"
            className="min-h-11 rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-secondary sm:min-h-10"
          >
            Show date
          </button>
        </form>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <div className="flex flex-wrap gap-1.5">
        <Link
          href={dateQuery(date, null)}
          className={
            slotParam === null
              ? "inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
              : "inline-flex min-h-11 items-center rounded-xl border border-border bg-background px-4 text-sm font-medium"
          }
        >
          All slots
        </Link>
        {slots.map((slot) => (
          <Link
            key={slot.letter}
            href={dateQuery(date, slot.letter)}
            className={
              slotParam === slot.letter
                ? "inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
                : "inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-medium"
            }
          >
            <span
              aria-hidden="true"
              className="size-2.5 rounded-full"
              style={{ backgroundColor: slot.color_hex }}
            />
            {slot.label.toLowerCase() === "open time"
              ? slot.label
              : `${slot.letter} · ${slot.label}`}
          </Link>
        ))}
      </div>

      {groups.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
          No delivery orders for {formatManilaDate(date)} at {branch.code}
          {slotParam ? ` in slot ${slotParam}` : ""}.
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {groups.map((group) => {
            const printableCount = group.rows.filter((row) => row.control_no).length;
            return (
              <section key={group.letter ?? "none"} className="min-w-0">
                <div
                  className="flex flex-wrap items-center justify-between gap-2 rounded-t-2xl border border-b-0 border-border px-4 py-2.5"
                  style={{ borderLeftWidth: 6, borderLeftColor: group.color }}
                >
                  <div>
                    <h2 className="text-base font-semibold">
                      {group.letter ? `Batch ${group.letter}` : group.label}
                      {group.letter ? ` · ${group.label}` : ""}
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      {group.rows.length} delivery order(s) · {printableCount} form(s) ready to print
                    </p>
                  </div>
                  {printableCount > 0 ? (
                    <Link
                      href={`/print/delivery-form?date=${encodeURIComponent(date)}${
                        group.letter ? `&slot=${encodeURIComponent(group.letter)}` : ""
                      }`}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-sm font-semibold hover:bg-secondary sm:min-h-10"
                    >
                      <Printer className="size-4" aria-hidden="true" />
                      Print forms ({printableCount})
                    </Link>
                  ) : null}
                </div>

                <div className="grid min-w-0 gap-3 rounded-b-2xl border border-border bg-muted/20 p-3 lg:grid-cols-2 lg:items-start">
                  {group.rows.map((row) => {
                    const address = deliveryAddressText({
                      addressLine: row.address_line,
                      barangay: row.barangay,
                      municipality: row.municipality,
                      landmark: row.landmark,
                    });
                    const paid = row.rider_pay_status === "paid";
                    const carrierLabel = row.carrier_type
                      ? row.carrier_type === "rider"
                        ? `${row.rider_name ?? "Rider"}${
                            row.rider_plate ? ` · ${row.rider_plate}` : ""
                          }`
                        : [row.courier_name, row.courier_ref].filter(Boolean).join(" · ")
                      : null;
                    return (
                      <article
                        key={row.order_id}
                        className="min-w-0 rounded-2xl border border-border bg-card p-4 shadow-sm"
                        style={{ borderTopWidth: 4, borderTopColor: row.slot_color ?? "#D81B7F" }}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-2xl font-bold leading-none">
                                {row.shelf_no ?? "—"}
                              </span>
                              <OrderStatusBadge
                                status={row.order_status as OrderStatus}
                                fulfillmentType="delivery"
                              />
                              <PaymentStatusBadge status={row.payment_status} />
                            </div>
                            <p className="mt-1 font-mono text-xs font-semibold text-brand-plum-strong">
                              {row.order_no}
                            </p>
                            <p className="text-sm font-medium">
                              {row.recipient_name ?? row.buyer_name ?? "Recipient"}
                            </p>
                            {row.recipient_mobile ? (
                              <p className="text-xs text-muted-foreground">
                                {row.recipient_mobile}
                              </p>
                            ) : null}
                          </div>
                          <Link
                            href={`/staff/orders/${row.order_id}`}
                            className="inline-flex min-h-10 shrink-0 items-center rounded-lg border border-border px-3 text-xs font-medium hover:bg-muted"
                          >
                            Open order
                          </Link>
                        </div>

                        <p className="mt-2 text-xs text-muted-foreground">
                          {address || "No address saved"}
                        </p>

                        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
                          {row.control_no ? (
                            <span className="rounded-full border border-border bg-secondary px-2 py-1 font-mono font-semibold">
                              {row.control_no}
                            </span>
                          ) : (
                            <span className="rounded-full border border-warning/40 bg-warning/10 px-2 py-1 font-semibold text-warning">
                              No control no. yet
                            </span>
                          )}
                          {row.delivery_status ? (
                            <span className="rounded-full border border-border px-2 py-1 capitalize text-muted-foreground">
                              {row.delivery_status.replaceAll("_", " ")}
                            </span>
                          ) : null}
                          <span className="rounded-full border border-border px-2 py-1 text-muted-foreground">
                            Fee {formatPeso(Number(row.rider_fee ?? 0))}
                            {row.rider_fee_status === "accepted"
                              ? " · accepted"
                              : row.rider_fee_status === "change_requested"
                                ? " · change requested"
                                : " · pending"}
                          </span>
                          {Number(row.cod_amount ?? 0) > 0 ? (
                            <span className="rounded-full border border-info/40 bg-info/10 px-2 py-1 font-semibold text-info">
                              COD {formatPeso(Number(row.cod_amount))}
                            </span>
                          ) : null}
                          {paid ? (
                            <span className="rounded-full border border-success/40 bg-success/10 px-2 py-1 font-semibold text-success">
                              Rider paid
                            </span>
                          ) : null}
                        </div>

                        {carrierLabel ? (
                          <p className="mt-2 text-xs text-muted-foreground">
                            Courier: <span className="font-medium">{carrierLabel}</span>
                          </p>
                        ) : (
                          <p className="mt-2 text-xs text-muted-foreground">
                            No rider or courier assigned yet.
                          </p>
                        )}

                        {Number(row.rider_collect_due ?? 0) > 0 ? (
                          <p className="mt-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs font-medium text-warning">
                            To collect from rider: {formatPeso(Number(row.rider_collect_due))}
                          </p>
                        ) : null}

                        {row.rider_fee_status === "change_requested" ? (
                          <div className="mt-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs">
                            <p className="font-semibold text-warning">
                              Rider requested fee {formatPeso(Number(row.rider_fee_proposed ?? 0))}
                            </p>
                            <p className="mt-0.5 text-muted-foreground">
                              Current staff fee {formatPeso(Number(row.rider_fee ?? 0))}
                              {row.rider_fee_note ? ` · “${row.rider_fee_note}”` : ""}. Approve
                              below or set a different fee.
                            </p>
                            {row.delivery_fee_status === "pending" ? (
                              <p className="mt-1 font-medium text-warning">
                                Customer delivery fee is pending — approving also sets the customer
                                fee to this amount.
                              </p>
                            ) : null}
                            <form action={approveRiderFeeAction} className="mt-2">
                              <input type="hidden" name="order_id" value={row.order_id} />
                              <input type="hidden" name="return_to" value={currentQuery} />
                              <button
                                type="submit"
                                className="min-h-10 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
                              >
                                Approve fee {formatPeso(Number(row.rider_fee_proposed ?? 0))}
                              </button>
                            </form>
                          </div>
                        ) : null}

                        <div className="mt-3 flex flex-wrap gap-2">
                          {row.control_no ? (
                            <Link
                              href={`/print/delivery-form?order=${row.order_id}`}
                              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-sm font-medium hover:bg-muted sm:min-h-10"
                            >
                              <Printer className="size-4" aria-hidden="true" />
                              Delivery form
                            </Link>
                          ) : null}
                          {row.delivery_status === "delivered" &&
                          !paid &&
                          row.rider_fee_status === "accepted" &&
                          row.carrier_type === "rider" &&
                          row.rider_id ? (
                            <Link
                              href={`/staff/payouts?rider=${row.rider_id}`}
                              className="inline-flex min-h-11 items-center rounded-xl bg-primary px-3.5 text-sm font-semibold text-primary-foreground hover:bg-primary-hover sm:min-h-10"
                            >
                              Pay rider →
                            </Link>
                          ) : null}
                        </div>

                        {row.order_status !== "completed" && !paid ? (
                          <DispatchAssignForm
                            orderId={row.order_id}
                            returnTo={currentQuery}
                            carrierType={row.carrier_type}
                            riderId={row.rider_id}
                            courierName={row.courier_name}
                            courierRef={row.courier_ref}
                            riderFee={Number(row.rider_fee ?? 0)}
                            riders={riders}
                          />
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
