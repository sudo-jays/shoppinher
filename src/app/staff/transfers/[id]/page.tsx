import Link from "next/link";
import { notFound } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { PageNotice, firstParam } from "@/components/page-notice";
import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { formatManilaDateTime } from "@/lib/domain/format";
import { receiveTransferAction } from "@/lib/inventory/actions";

export const instant = false;

export default async function TransferDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff } = await requireWorkingBranch();
  const { id } = await params;
  const queryParams = await searchParams;

  const transferResult = await query<{
    id: string;
    transfer_no: string;
    status: string;
    sent_at: Date | string;
    received_at: Date | string | null;
    notes: string | null;
    from_branch_id: string;
    to_branch_id: string;
    from_code: string;
    from_name: string;
    to_code: string;
    to_name: string;
    sent_by_email: string | null;
    received_by_email: string | null;
  }>(
    `select t.id, t.transfer_no, t.status, t.sent_at, t.received_at, t.notes,
            t.from_branch_id, t.to_branch_id,
            fb.code as from_code, fb.name as from_name, tb.code as to_code, tb.name as to_name,
            sp1.email as sent_by_email, sp2.email as received_by_email
     from stock_transfers t
     join branches fb on fb.id = t.from_branch_id
     join branches tb on tb.id = t.to_branch_id
     left join staff_profiles sp1 on sp1.user_id = t.sent_by
     left join staff_profiles sp2 on sp2.user_id = t.received_by
     where t.id = $1`,
    [id],
  );
  const transfer = transferResult.rows[0];
  if (!transfer) notFound();

  const { rows: lines } = await query<{
    id: string;
    qty: string;
    material_name: string | null;
    stock_unit: string | null;
    variant_label: string | null;
    unit_code: string | null;
  }>(
    `select l.id, l.qty, m.name as material_name, m.stock_unit,
            case when v.id is not null then p.name || ' — ' || v.name || ' (' || v.sku || ')' end as variant_label,
            pu.unit_code
     from stock_transfer_lines l
     left join materials m on m.id = l.material_id
     left join product_variants v on v.id = l.variant_id
     left join products p on p.id = v.product_id
     left join product_units pu on pu.id = l.product_unit_id
     where l.transfer_id = $1 order by l.created_at`,
    [id],
  );

  const canReceive =
    transfer.status === "sent" &&
    staff.branches.some((b) => b.id === transfer.to_branch_id && b.isActive);

  return (
    <div className="flex flex-col gap-4 lg:mx-auto lg:max-w-3xl">
      <div>
        <Link
          href="/staff/transfers"
          className="text-sm text-brand-plum underline-offset-4 hover:underline"
        >
          ← Transfers
        </Link>
        <h1 className="mt-2 font-mono text-2xl font-semibold tracking-tight">
          {transfer.transfer_no}
        </h1>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
          <Badge variant={transfer.status === "received" ? "secondary" : "outline"}>
            {transfer.status}
          </Badge>
          <span className="text-muted-foreground">
            {transfer.from_code} → {transfer.to_code}
          </span>
        </div>
      </div>

      <PageNotice notice={firstParam(queryParams.notice)} error={firstParam(queryParams.error)} />

      <div className="rounded-2xl border border-border bg-card p-4 text-sm">
        <p>
          <span className="text-muted-foreground">From:</span> {transfer.from_code} ·{" "}
          {transfer.from_name}
        </p>
        <p>
          <span className="text-muted-foreground">To:</span> {transfer.to_code} · {transfer.to_name}
        </p>
        <p className="text-xs text-muted-foreground">
          Sent {formatManilaDateTime(transfer.sent_at)}
          {transfer.sent_by_email ? ` by ${transfer.sent_by_email}` : ""}
        </p>
        {transfer.received_at ? (
          <p className="text-xs text-muted-foreground">
            Received {formatManilaDateTime(transfer.received_at)}
            {transfer.received_by_email ? ` by ${transfer.received_by_email}` : ""}
          </p>
        ) : null}
      </div>

      <div className="rounded-2xl border border-border bg-card p-4">
        <h2 className="text-sm font-semibold">Lines</h2>
        <ul className="mt-2 flex flex-col divide-y divide-border/70 text-sm">
          {lines.map((line) => (
            <li key={line.id} className="flex items-center justify-between gap-2 py-2">
              <span>
                {line.material_name
                  ? `${line.material_name} (${line.stock_unit})`
                  : line.unit_code
                    ? `Unit ${line.unit_code} · ${line.variant_label ?? ""}`
                    : line.variant_label}
              </span>
              <span className="font-medium">× {Number(line.qty)}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-wrap gap-2">
        <Link
          href={`/print/transfer-slip?transfer=${transfer.id}`}
          className="inline-flex min-h-12 items-center rounded-xl border border-border bg-background px-4 text-sm font-medium"
        >
          Print transfer slip
        </Link>
        {canReceive ? (
          <form action={receiveTransferAction}>
            <input type="hidden" name="transfer_id" value={transfer.id} />
            <button
              type="submit"
              className="min-h-12 rounded-xl bg-primary px-5 text-base font-medium text-primary-foreground hover:bg-primary-hover"
            >
              Confirm receipt at {transfer.to_code}
            </button>
          </form>
        ) : null}
      </div>
    </div>
  );
}
