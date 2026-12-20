import Link from "next/link";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageNotice, firstParam } from "@/components/page-notice";
import { requireWorkingBranch } from "@/lib/auth/session";
import { generateSkuLabelsAction } from "@/lib/catalog/label-actions";
import { query } from "@/lib/db/server";
import { canManageCatalog, canManageMaterials } from "@/lib/domain/access";

export const instant = false;

interface BatchRow {
  batch_id: string;
  total: string;
  unassigned: string;
  assigned: string;
  voided: string;
  created_at: Date | string;
  created_by_email: string | null;
  first_code: string;
  last_code: string;
}

export default async function SkuLabelsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff } = await requireWorkingBranch();
  if (!canManageCatalog(staff.roles) && !canManageMaterials(staff.roles)) {
    redirect("/staff?error=forbidden");
  }
  const params = await searchParams;

  const { rows } = await query<BatchRow>(
    `select sl.batch_id,
            count(*) as total,
            count(*) filter (where sl.status = 'unassigned') as unassigned,
            count(*) filter (where sl.status = 'assigned') as assigned,
            count(*) filter (where sl.status = 'void') as voided,
            min(sl.created_at) as created_at,
            min(sl.code) as first_code,
            max(sl.code) as last_code,
            sp.email as created_by_email
     from sku_labels sl
     left join staff_profiles sp on sp.user_id = sl.created_by
     group by sl.batch_id, sp.email
     order by min(sl.created_at) desc
     limit 30`,
  );

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div>
        <Link
          href="/admin/products"
          className="text-sm text-brand-plum underline-offset-4 hover:underline"
        >
          ← Catalog
        </Link>
        <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight">
          Generic SKU labels
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Generate tracked labels in advance. A florist scans an unassigned label to assign a
          product/variant and add the finished unit to inventory; assigned labels are then used
          when encoding orders.
        </p>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Generate label batch</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={generateSkuLabelsAction} className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="label-count" className="text-xs font-medium text-muted-foreground">
                Number of labels (1–200)
              </label>
              <input
                id="label-count"
                name="count"
                type="number"
                min={1}
                max={200}
                defaultValue={18}
                required
                className="h-9 w-28 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="label-paper" className="text-xs font-medium text-muted-foreground">
                Paper size
              </label>
              <select
                id="label-paper"
                name="paper"
                defaultValue="letter"
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              >
                <option value="letter">Letter 8.5×11 in</option>
                <option value="folio">Folio 8.5×13 in</option>
                <option value="a4">A4 210×297 mm</option>
                <option value="half">Half-letter 5.5×8.5 in</option>
              </select>
            </div>
            <button
              type="submit"
              className="h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
            >
              Generate &amp; print
            </button>
          </form>
          <p className="mt-2 text-xs text-muted-foreground">
            Each label gets a unique code like <span className="font-mono">SL-261221-0001</span>{" "}
            and a QR pointing to its assignment page.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent batches</CardTitle>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No label batches generated yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-2 py-2 font-medium">Batch</th>
                    <th className="px-2 py-2 font-medium">Codes</th>
                    <th className="px-2 py-2 font-medium">Status</th>
                    <th className="px-2 py-2 font-medium">Generated</th>
                    <th className="px-2 py-2 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((batch) => (
                    <tr key={batch.batch_id} className="border-b border-border/70 last:border-0">
                      <td className="px-2 py-2.5 font-mono text-xs">
                        {batch.batch_id.slice(0, 8)}
                      </td>
                      <td className="px-2 py-2.5 font-mono text-xs">
                        {batch.first_code}
                        {batch.first_code !== batch.last_code ? ` → ${batch.last_code}` : ""}
                      </td>
                      <td className="px-2 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          <Badge variant="secondary">{batch.total} total</Badge>
                          <Badge variant="outline">{batch.unassigned} unassigned</Badge>
                          <Badge variant="outline">{batch.assigned} assigned</Badge>
                          {Number(batch.voided) > 0 ? (
                            <Badge variant="destructive">{batch.voided} void</Badge>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-xs">
                        <p>
                          {new Date(batch.created_at).toLocaleString("en-PH", {
                            timeZone: "Asia/Manila",
                          })}
                        </p>
                        {batch.created_by_email ? (
                          <p className="text-muted-foreground">{batch.created_by_email}</p>
                        ) : null}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        <Link
                          href={`/print/sku-labels?batch=${batch.batch_id}&paper=letter`}
                          className="text-sm font-medium text-brand-plum underline-offset-4 hover:underline"
                        >
                          Print
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
