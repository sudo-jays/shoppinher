import Link from "next/link";
import { redirect } from "next/navigation";
import { Printer, ScanLine } from "lucide-react";

import { BackButton } from "@/components/back-button";
import { Badge } from "@/components/ui/badge";
import { PageNotice, firstParam } from "@/components/page-notice";
import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { hasAdminAccess } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
import {
  deliveryAddressText,
  PAYOUT_MODE_LABELS,
  type PayoutMode,
} from "@/lib/domain/delivery";
import { formatManilaDateTime } from "@/lib/domain/format";
import { PayoutSelector, type PaidStubOption, type PayoutDeliveryOption } from "./payout-selector";

export const instant = false;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface RiderSummary {
  id: string;
  full_name: string;
  mobile: string | null;
  plate_no: string | null;
  default_fee: string;
  is_active: boolean;
  unpaid_count: string;
  unpaid_total: string;
}

interface PayoutRow {
  id: string;
  payout_no: string;
  mode: string;
  total: string;
  paid_at: Date | string;
  cash_session_id: string | null;
  rider_name: string;
  paid_by_name: string | null;
  paid_by_email: string | null;
  delivery_count: string;
}

export default async function StaffPayoutsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  if (!hasAdminAccess(staff.roles)) redirect("/staff");
  const params = await searchParams;
  const riderParam = typeof params.rider === "string" && UUID_RE.test(params.rider) ? params.rider : null;

  const [ridersResult, payoutsResult, sessionResult] = await Promise.all([
    query<RiderSummary>(
      `select r.id, r.full_name, r.mobile, r.plate_no, r.default_fee, r.is_active,
              coalesce(u.unpaid_count, 0) as unpaid_count,
              coalesce(u.unpaid_total, 0) as unpaid_total
       from riders r
       left join (
         select d.rider_id, count(*) as unpaid_count,
                coalesce(sum(d.rider_fee), 0) as unpaid_total
         from deliveries d
         join orders o on o.id = d.order_id
         where o.branch_id = $1
           and o.status not in ('cancelled','expired')
           and d.carrier_type = 'rider'
           and d.rider_pay_status = 'unpaid'
           and d.control_no is not null
         group by d.rider_id
       ) u on u.rider_id = r.id
       order by r.is_active desc, r.full_name`,
      [branch.id],
    ),
    query<PayoutRow>(
      `select rp.id, rp.payout_no, rp.mode, rp.total, rp.paid_at, rp.cash_session_id,
              r.full_name as rider_name, sp.full_name as paid_by_name,
              sp.email as paid_by_email,
              (select count(*) from deliveries d where d.rider_payout_id = rp.id) as delivery_count
       from rider_payouts rp
       join riders r on r.id = rp.rider_id
       left join staff_profiles sp on sp.user_id = rp.paid_by
       where rp.branch_id = $1
       order by rp.paid_at desc
       limit 20`,
      [branch.id],
    ),
    query<{ id: string; opened_at: Date | string }>(
      `select id, opened_at from cash_sessions
       where branch_id = $1 and status = 'open' limit 1`,
      [branch.id],
    ),
  ]);

  const riders = ridersResult.rows;
  const selectedRider = riderParam ? riders.find((rider) => rider.id === riderParam) ?? null : null;
  const currentPath = selectedRider
    ? `/staff/payouts?rider=${selectedRider.id}`
    : "/staff/payouts";

  let deliveries: PayoutDeliveryOption[] = [];
  let paidStubs: PaidStubOption[] = [];
  if (selectedRider) {
    const [deliveriesResult, paidResult] = await Promise.all([
      query<{
        id: string;
        control_no: string;
        rider_fee: string;
        rider_fee_status: string;
        delivery_status: string;
        cod_amount: string;
        rider_collect_due: string;
        order_id: string;
        order_no: string;
        order_status: string;
        fulfillment_date: string;
        recipient_name: string | null;
        address_line: string | null;
        barangay: string | null;
        municipality: string | null;
        landmark: string | null;
        slot_letter: string | null;
        slot_color: string | null;
      }>(
        `select d.id, d.control_no, d.rider_fee, d.rider_fee_status,
                d.status as delivery_status,
                d.cod_amount, o.rider_collect_due, o.id as order_id,
                o.order_no, o.status as order_status,
                to_char(o.fulfillment_date, 'YYYY-MM-DD') as fulfillment_date,
                o.recipient_name, d.address_line, d.barangay, d.municipality, d.landmark,
                ts.letter as slot_letter, ts.color_hex as slot_color
         from deliveries d
         join orders o on o.id = d.order_id
         left join time_slots ts on ts.id = o.slot_id
         where o.branch_id = $1 and d.rider_id = $2
           and d.carrier_type = 'rider'
           and d.rider_pay_status = 'unpaid'
           and d.control_no is not null
           and o.status not in ('cancelled','expired')
         order by (d.status = 'delivered') desc, o.fulfillment_date, o.order_no`,
        [branch.id, selectedRider.id],
      ),
      query<{
        control_no: string;
        payout_id: string | null;
        payout_no: string | null;
        paid_at: Date | string | null;
        paid_by: string | null;
      }>(
        `select d.control_no, rp.id as payout_id, rp.payout_no, rp.paid_at,
                coalesce(sp.full_name, sp.email) as paid_by
         from deliveries d
         join orders o on o.id = d.order_id
         left join rider_payouts rp on rp.id = d.rider_payout_id
         left join staff_profiles sp on sp.user_id = rp.paid_by
         where o.branch_id = $1
           and d.rider_pay_status = 'paid'
           and d.control_no is not null
         order by rp.paid_at desc nulls last
         limit 500`,
        [branch.id],
      ),
    ]);

    deliveries = deliveriesResult.rows.map((row) => ({
      id: row.id,
      controlNo: row.control_no,
      orderId: row.order_id,
      orderNo: row.order_no,
      riderFee: Number(row.rider_fee),
      riderFeeStatus: row.rider_fee_status,
      deliveryStatus: row.delivery_status,
      riderCollectDue: Number(row.rider_collect_due),
      orderStatus: row.order_status,
      recipientName: row.recipient_name,
      addressText: deliveryAddressText({
        addressLine: row.address_line,
        barangay: row.barangay,
        municipality: row.municipality,
        landmark: row.landmark,
      }),
      fulfillmentDate: row.fulfillment_date,
      slotLetter: row.slot_letter,
      slotColor: row.slot_color,
      codAmount: Number(row.cod_amount),
    }));
    paidStubs = paidResult.rows.map((row) => ({
      controlNo: row.control_no,
      payoutId: row.payout_id,
      payoutNo: row.payout_no,
      paidAt: row.paid_at ? new Date(row.paid_at).toISOString() : null,
      paidBy: row.paid_by,
    }));
  }

  const openSession = sessionResult.rows[0] ?? null;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <BackButton href="/staff" label="Home" />
          <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight">
            Rider payouts
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {branch.code} · pay a rider on the spot from a delivery order, or choose a rider and
            pay all ticked claim stubs at end of day.
          </p>
        </div>
        <Link
          href="/staff/scan"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-secondary"
        >
          <ScanLine className="size-4" aria-hidden="true" />
          Scan a stub
        </Link>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <p
        className={
          openSession
            ? "rounded-xl border border-success/30 bg-success/5 px-3 py-2 text-sm text-success"
            : "rounded-xl border border-warning/30 bg-warning/5 px-3 py-2 text-sm text-warning"
        }
      >
        {openSession
          ? `Open cash drawer started ${formatManilaDateTime(openSession.opened_at)} — payouts are recorded as a cash-out automatically.`
          : (
              <>
                No open cash drawer for this branch —{" "}
                <Link
                  href="/staff/cash/drawer"
                  className="font-semibold underline underline-offset-4"
                >
                  open the cash drawer
                </Link>{" "}
                before paying rider fees.
              </>
            )}
      </p>

      <section className="min-w-0">
        <h2 className="text-base font-semibold">Choose rider</h2>
        {riders.length === 0 ? (
          <div className="mt-2 rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">
            No riders yet. Add riders in the{" "}
            <Link href="/admin/riders" className="text-brand-plum underline-offset-4 hover:underline">
              Admin portal
            </Link>
            .
          </div>
        ) : (
          <div className="mt-2 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {riders.map((rider) => {
              const active = selectedRider?.id === rider.id;
              const unpaidCount = Number(rider.unpaid_count);
              return (
                <Link
                  key={rider.id}
                  href={`/staff/payouts?rider=${rider.id}`}
                  className={
                    active
                      ? "rounded-2xl border-2 border-primary bg-primary/5 p-3.5 shadow-sm"
                      : "rounded-2xl border border-border bg-card p-3.5 shadow-sm transition-colors hover:bg-secondary"
                  }
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{rider.full_name}</p>
                      <p className="text-xs text-muted-foreground">
                        {rider.plate_no ?? "No plate"}
                        {rider.mobile ? ` · ${rider.mobile}` : ""}
                      </p>
                    </div>
                    {!rider.is_active ? <Badge variant="outline">Inactive</Badge> : null}
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {unpaidCount === 0
                      ? "No unpaid deliveries"
                      : `${unpaidCount} unpaid · ${formatPeso(Number(rider.unpaid_total))}`}
                  </p>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {selectedRider ? (
        <section className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">
                {selectedRider.full_name} · unpaid deliveries
              </h2>
              <p className="text-xs text-muted-foreground">
                {selectedRider.plate_no ?? "No plate"}
                {selectedRider.mobile ? ` · ${selectedRider.mobile}` : ""} · default fee{" "}
                {formatPeso(Number(selectedRider.default_fee))}
              </p>
            </div>
            <Link
              href="/staff/dispatch"
              className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 text-xs font-medium hover:bg-muted"
            >
              Dispatch board
            </Link>
          </div>
          <PayoutSelector
            riderName={selectedRider.full_name}
            deliveries={deliveries}
            paidStubs={paidStubs}
            returnTo={currentPath}
          />
        </section>
      ) : (
        <p className="rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">
          Pick a rider above to see their unpaid deliveries, then scan or tick the stubs and pay
          them together. To pay a single rider on the spot, open a delivered order or scan its DL
          stub QR.
        </p>
      )}

      <section className="min-w-0">
        <h2 className="text-base font-semibold">Recent payouts · {branch.code}</h2>
        {payoutsResult.rows.length === 0 ? (
          <div className="mt-2 rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">
            No rider payouts recorded yet.
          </div>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {payoutsResult.rows.map((payout) => (
              <li
                key={payout.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3.5 text-sm shadow-sm"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-brand-plum-strong">
                      {payout.payout_no}
                    </span>
                    <Badge variant="secondary">
                      {PAYOUT_MODE_LABELS[payout.mode as PayoutMode] ?? payout.mode}
                    </Badge>
                    {payout.cash_session_id ? (
                      <Badge variant="outline">Cash session</Badge>
                    ) : null}
                  </div>
                  <p className="mt-1 font-medium">{payout.rider_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {Number(payout.delivery_count)} delivery(ies) ·{" "}
                    {formatManilaDateTime(payout.paid_at)} · by{" "}
                    {payout.paid_by_name ?? payout.paid_by_email ?? "staff"}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold">{formatPeso(Number(payout.total))}</span>
                  <Link
                    href={`/print/payout-slip?payout=${payout.id}`}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium hover:bg-muted"
                  >
                    <Printer className="size-3.5" aria-hidden="true" />
                    Payout slip
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
