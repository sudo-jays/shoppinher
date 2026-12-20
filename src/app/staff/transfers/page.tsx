import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { PageNotice, firstParam } from "@/components/page-notice";
import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { canManageMaterials } from "@/lib/domain/access";
import { formatManilaDateTime } from "@/lib/domain/format";
import { NewTransferForm } from "./new-transfer-form";

export const instant = false;

export default async function TransfersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  const params = await searchParams;
  const canCreate = canManageMaterials(staff.roles);

  const [transfersResult, materialsResult, addonResult] = await Promise.all([
    query<{
      id: string;
      transfer_no: string;
      status: string;
      sent_at: Date | string;
      from_code: string;
      to_code: string;
      from_branch_id: string;
      to_branch_id: string;
      line_count: string;
    }>(
      `select t.id, t.transfer_no, t.status, t.sent_at,
              fb.code as from_code, tb.code as to_code,
              t.from_branch_id, t.to_branch_id,
              (select count(*) from stock_transfer_lines l where l.transfer_id = t.id) as line_count
       from stock_transfers t
       join branches fb on fb.id = t.from_branch_id
       join branches tb on tb.id = t.to_branch_id
       where t.from_branch_id = any($1::uuid[]) or t.to_branch_id = any($1::uuid[])
       order by t.created_at desc
       limit 50`,
      [staff.branches.map((b) => b.id)],
    ),
    query<{ id: string; name: string; stock_unit: string }>(
      `select id, name, stock_unit from materials where is_active order by name`,
    ),
    query<{ id: string; label: string }>(
      `select v.id, p.name || ' — ' || v.name || ' (' || v.sku || ')' as label
       from product_variants v join products p on p.id = v.product_id
       where v.is_active and p.status = 'active' and p.is_addon = true
       order by p.name, v.sort_order`,
    ),
  ]);

  const activeBranches = staff.branches.filter((b) => b.isActive);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Transfers</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Move materials, counted add-ons and display units between branches.
        </p>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      {canCreate ? (
        <div className="rounded-2xl border border-border bg-card p-4">
          <h2 className="mb-3 text-sm font-semibold">New transfer from {branch.code}</h2>
          {activeBranches.length < 2 ? (
            <p className="text-sm text-muted-foreground">
              You need to be assigned to at least two branches to create a transfer. Ask the owner
              to assign the destination branch (e.g. POP1) to your account.
            </p>
          ) : (
            <NewTransferForm
              branches={activeBranches.map((b) => ({ id: b.id, code: b.code, name: b.name }))}
              defaultBranchId={branch.id}
              materials={materialsResult.rows.map((material) => ({
                id: material.id,
                name: material.name,
                stockUnit: material.stock_unit,
              }))}
              addonVariants={addonResult.rows}
            />
          )}
        </div>
      ) : null}

      <div className="rounded-2xl border border-border bg-card p-4">
        <h2 className="mb-2 text-sm font-semibold">Recent transfers</h2>
        {transfersResult.rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No transfers yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {transfersResult.rows.map((transfer) => (
              <li key={transfer.id}>
                <Link
                  href={`/staff/transfers/${transfer.id}`}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border/70 px-3 py-2.5 text-sm hover:bg-muted"
                >
                  <div>
                    <p className="font-mono font-semibold">{transfer.transfer_no}</p>
                    <p className="text-xs text-muted-foreground">
                      {transfer.from_code} → {transfer.to_code} · {transfer.line_count} line(s) ·{" "}
                      {formatManilaDateTime(transfer.sent_at)}
                    </p>
                  </div>
                  <Badge variant={transfer.status === "received" ? "secondary" : "outline"}>
                    {transfer.status}
                  </Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
