import Link from "next/link";
import { notFound } from "next/navigation";

import type { AuthStaff } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { formatPeso } from "@/lib/domain/costing";
import { PAYOUT_MODE_LABELS, type PayoutMode } from "@/lib/domain/delivery";
import { formatManilaDateTime } from "@/lib/domain/format";
import { recordPrint, wasDocumentPrinted } from "@/lib/print/log";
import { PrintButton } from "./print-button";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PayoutSlipPrint({
  staff,
  searchParams,
}: {
  staff: AuthStaff;
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const payoutId = typeof searchParams.payout === "string" ? searchParams.payout : "";
  if (!UUID_RE.test(payoutId)) notFound();

  const payoutResult = await query<{
    id: string;
    payout_no: string;
    branch_id: string;
    mode: string;
    total: string;
    paid_at: Date | string;
    cash_session_id: string | null;
    branch_code: string;
    branch_name: string;
    rider_name: string;
    rider_mobile: string | null;
    rider_plate: string | null;
    paid_by_name: string | null;
    paid_by_email: string | null;
  }>(
    `select rp.id, rp.payout_no, rp.branch_id, rp.mode, rp.total, rp.paid_at,
            rp.cash_session_id, b.code as branch_code, b.name as branch_name,
            r.full_name as rider_name, r.mobile as rider_mobile, r.plate_no as rider_plate,
            sp.full_name as paid_by_name, sp.email as paid_by_email
     from rider_payouts rp
     join branches b on b.id = rp.branch_id
     join riders r on r.id = rp.rider_id
     left join staff_profiles sp on sp.user_id = rp.paid_by
     where rp.id = $1`,
    [payoutId],
  );
  const payout = payoutResult.rows[0];
  if (!payout) notFound();
  if (!staff.branches.some((branch) => branch.id === payout.branch_id)) notFound();

  const deliveriesResult = await query<{
    id: string;
    control_no: string | null;
    rider_fee: string;
    order_no: string;
    recipient_name: string | null;
  }>(
    `select d.id, d.control_no, d.rider_fee, o.order_no, o.recipient_name
     from deliveries d
     join orders o on o.id = d.order_id
     where d.rider_payout_id = $1
     order by d.control_no, o.order_no`,
    [payout.id],
  );

  const isReprint = await wasDocumentPrinted("payout-slip", payout.id);
  await recordPrint({
    document: "payout-slip",
    objectType: "rider_payout",
    objectId: payout.id,
    copies: 1,
    isReprint,
    printedBy: staff.userId,
    branchId: payout.branch_id,
  });

  return (
    <div className="min-h-screen bg-neutral-200 py-6 print:bg-white print:py-0">
      <style>{`@page { size: 5.5in 8.5in; margin: 0.25in; }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-2xl flex-wrap items-center gap-3 rounded-xl border border-border bg-background p-4 text-sm">
        <div>
          <h1 className="font-heading text-lg font-semibold">Rider payout slip</h1>
          <p className="text-muted-foreground">
            {payout.payout_no} · {isReprint ? "REPRINT" : "First print"}
          </p>
        </div>
        <div className="ml-auto flex gap-2">
          <PrintButton label="Print payout slip" />
          <Link
            href="/staff/payouts"
            className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted"
          >
            Back
          </Link>
        </div>
      </div>

      <div className="doc-sheet">
        <h2 className="doc-title">RIDER PAYOUT SLIP</h2>
        <p className="doc-subtitle">
          {payout.payout_no} ·{" "}
          {PAYOUT_MODE_LABELS[payout.mode as PayoutMode] ?? payout.mode}
        </p>

        <div className="doc-meta">
          <p>
            <strong>Branch:</strong> {payout.branch_code} · {payout.branch_name}
          </p>
          <p>
            <strong>Paid:</strong> {formatManilaDateTime(payout.paid_at)}
          </p>
          <p>
            <strong>Rider:</strong> {payout.rider_name}
          </p>
          <p>
            <strong>Mobile:</strong> {payout.rider_mobile ?? "—"}
          </p>
          <p>
            <strong>Plate:</strong> {payout.rider_plate ?? "—"}
          </p>
          <p>
            <strong>Paid by:</strong>{" "}
            {payout.paid_by_name ?? payout.paid_by_email ?? "staff"}
          </p>
        </div>

        <table className="doc-table">
          <thead>
            <tr>
              <th>DL No.</th>
              <th>Order</th>
              <th>Recipient</th>
              <th className="text-right">Fee</th>
            </tr>
          </thead>
          <tbody>
            {deliveriesResult.rows.map((delivery) => (
              <tr key={delivery.id}>
                <td className="font-mono">{delivery.control_no ?? "—"}</td>
                <td className="font-mono">{delivery.order_no}</td>
                <td>{delivery.recipient_name ?? "—"}</td>
                <td className="text-right">{formatPeso(Number(delivery.rider_fee))}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="doc-totals">
          <p className="doc-total-row">
            <span>TOTAL PAID TO RIDER</span>
            <span>{formatPeso(Number(payout.total))}</span>
          </p>
        </div>

        <p className="doc-note mt-3">
          {payout.cash_session_id
            ? "Recorded as a cash-out in the branch's open cash session."
            : "No open cash session was linked to this payout."}
        </p>

        <div className="mt-6 grid grid-cols-2 gap-4 text-[7.5pt]">
          <div>
            <p>Rider received cash:</p>
            <p className="mt-6">________________________</p>
            <p className="mt-1">Signature over printed name</p>
          </div>
          <div>
            <p>Paid by:</p>
            <p className="mt-6">________________________</p>
            <p className="mt-1">
              {payout.paid_by_name ?? payout.paid_by_email ?? "Staff"}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
