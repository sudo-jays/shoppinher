import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { generateSkuLabelsAction } from "@/lib/catalog/label-actions";
import { query } from "@/lib/db/server";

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

export async function CatalogLabelsSection() {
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
    <div id="labels" className="scroll-mt-24">
      <Card className="min-w-0">
        <CardHeader>
          <CardTitle className="text-base">Generic SKU labels &amp; printing</CardTitle>
          <CardDescription>
            Pre-printed tracked labels (<span className="font-mono">SL-…</span>) for products made
            without a fresh label print. Staff scan an unassigned label, pick the product/variant,
            and the system deducts recipe materials and adds 1 unit to inventory. Variant shelves
            labels can be printed from{" "}
            <Link href="/print/sku-labels" className="font-semibold text-brand-plum underline-offset-4 hover:underline">
              Print variant labels
            </Link>
            ; unit labels are printed after Make display in{" "}
            <Link href="/staff/display" className="font-semibold text-brand-plum underline-offset-4 hover:underline">
              Production &amp; stock
            </Link>
            .
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <form
            action={generateSkuLabelsAction}
            className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-background p-3"
          >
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
                className="h-11 w-28 rounded-xl border border-input bg-background px-3 text-sm"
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
                className="h-11 rounded-xl border border-input bg-background px-3 text-sm"
              >
                <option value="letter">Letter 8.5×11 in</option>
                <option value="folio">Folio 8.5×13 in</option>
                <option value="a4">A4 210×297 mm</option>
                <option value="half">Half-letter 5.5×8.5 in</option>
              </select>
            </div>
            <button
              type="submit"
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary-hover"
            >
              Generate &amp; print
            </button>
            <p className="text-xs text-muted-foreground">
              Each label gets a unique <span className="font-mono">SL-…</span> code and a QR to its
              assignment page.
            </p>
          </form>

          <div>
            <h3 className="text-sm font-semibold">Recent label batches</h3>
            {rows.length === 0 ? (
              <p className="mt-2 rounded-2xl border border-border bg-background p-4 text-sm text-muted-foreground">
                No label batches generated yet.
              </p>
            ) : (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-2 py-2 font-medium">Batch</th>
                      <th className="px-2 py-2 font-medium">Codes</th>
                      <th className="px-2 py-2 font-medium">Status</th>
                      <th className="px-2 py-2 font-medium">Generated</th>
                      <th className="px-2 py-2 text-right font-medium">Actions</th>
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
                          {batch.first_code !== batch.last_code
                            ? ` → ${batch.last_code}`
                            : ""}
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
                            className="inline-flex min-h-10 items-center text-sm font-medium text-brand-plum underline-offset-4 hover:underline"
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
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
