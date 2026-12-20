import Link from "next/link";
import { notFound } from "next/navigation";

import { query } from "@/lib/db/server";
import { formatManilaDateTime } from "@/lib/domain/format";
import { recordPrint, wasDocumentPrinted } from "@/lib/print/log";
import type { AuthStaff } from "@/lib/auth/session";
import { PrintButton } from "./print-button";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function TransferSlipPrint({
  staff,
  searchParams,
}: {
  staff: AuthStaff;
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const transferId = typeof searchParams.transfer === "string" ? searchParams.transfer : "";
  if (!UUID_RE.test(transferId)) notFound();

  const transferResult = await query<{
    id: string;
    transfer_no: string;
    status: string;
    sent_at: Date | string;
    received_at: Date | string | null;
    from_branch_id: string;
    to_branch_id: string;
    from_code: string;
    from_name: string;
    to_code: string;
    to_name: string;
  }>(
    `select t.id, t.transfer_no, t.status, t.sent_at, t.received_at,
            t.from_branch_id, t.to_branch_id,
            fb.code as from_code, fb.name as from_name,
            tb.code as to_code, tb.name as to_name
     from stock_transfers t
     join branches fb on fb.id = t.from_branch_id
     join branches tb on tb.id = t.to_branch_id
     where t.id = $1`,
    [transferId],
  );
  const transfer = transferResult.rows[0];
  if (!transfer) notFound();
  if (
    !staff.branches.some(
      (b) => b.id === transfer.from_branch_id || b.id === transfer.to_branch_id,
    )
  ) {
    notFound();
  }

  const { rows: lines } = await query<{
    id: string;
    qty: string;
    material_name: string | null;
    stock_unit: string | null;
    variant_label: string | null;
    unit_code: string | null;
  }>(
    `select l.id, l.qty, m.name as material_name, m.stock_unit,
            case when v.id is not null then p.name || ' — ' || v.name end as variant_label,
            pu.unit_code
     from stock_transfer_lines l
     left join materials m on m.id = l.material_id
     left join product_variants v on v.id = l.variant_id
     left join products p on p.id = v.product_id
     left join product_units pu on pu.id = l.product_unit_id
     where l.transfer_id = $1 order by l.created_at`,
    [transferId],
  );

  const isReprint = await wasDocumentPrinted("transfer-slip", transferId);
  await recordPrint({
    document: "transfer-slip",
    objectType: "stock_transfer",
    objectId: transferId,
    copies: 1,
    isReprint,
    printedBy: staff.userId,
    branchId: transfer.from_branch_id,
  });

  return (
    <div className="min-h-screen bg-neutral-200 py-6 print:bg-white print:py-0">
      <style>{`@page { size: 5.5in 8.5in; margin: 0.25in; }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-2xl flex-wrap items-center gap-3 rounded-xl border border-border bg-background p-4 text-sm">
        <div>
          <h1 className="font-heading text-lg font-semibold">Transfer slip</h1>
          <p className="text-muted-foreground">
            {transfer.transfer_no} · {isReprint ? "REPRINT" : "First print"}
          </p>
        </div>
        <div className="ml-auto flex gap-2">
          <PrintButton label="Print slip" />
          <Link
            href={`/staff/transfers/${transfer.id}`}
            className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted"
          >
            Back
          </Link>
        </div>
      </div>

      <div className="doc-sheet">
        <h2 className="doc-title">STOCK TRANSFER SLIP</h2>
        <p className="doc-subtitle">{transfer.transfer_no}</p>
        <div className="doc-meta">
          <p>
            <strong>From:</strong> {transfer.from_code} · {transfer.from_name}
          </p>
          <p>
            <strong>To:</strong> {transfer.to_code} · {transfer.to_name}
          </p>
          <p>
            <strong>Sent:</strong> {formatManilaDateTime(transfer.sent_at)}
          </p>
          <p>
            <strong>Status:</strong> {transfer.status}
          </p>
        </div>
        <table className="doc-table">
          <thead>
            <tr>
              <th>Item</th>
              <th className="text-right">Qty</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.id}>
                <td>
                  {line.material_name
                    ? `${line.material_name} (${line.stock_unit})`
                    : line.unit_code
                      ? `Unit ${line.unit_code} · ${line.variant_label ?? ""}`
                      : line.variant_label}
                </td>
                <td className="text-right">{Number(line.qty)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-4 grid grid-cols-2 gap-4 text-[7.5pt]">
          <div>
            <p>Sent by: ______________________</p>
            <p className="mt-1">Date/Time: ___________________</p>
          </div>
          <div>
            <p>Received by: __________________</p>
            <p className="mt-1">Date/Time: ___________________</p>
          </div>
        </div>
      </div>
    </div>
  );
}
