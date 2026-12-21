import Link from "next/link";
import { notFound } from "next/navigation";

import type { AuthStaff } from "@/lib/auth/session";
import { getManilaToday } from "@/lib/db/manila";
import { canManageMaterials } from "@/lib/domain/access";
import { formatManilaDate, isValidIsoDate } from "@/lib/domain/format";
import { shiftIsoDate } from "@/lib/domain/reports";
import { loadForecastData } from "@/lib/inventory/data";
import { recordPrint, wasDocumentPrinted } from "@/lib/print/log";
import { PrintButton } from "./print-button";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function formatQty(value: number): string {
  return new Intl.NumberFormat("en-PH", { maximumFractionDigits: 3 }).format(value);
}

export async function MaterialsForecastPrint({
  staff,
  searchParams,
}: {
  staff: AuthStaff;
  searchParams: Record<string, string | string[] | undefined>;
}) {
  if (!canManageMaterials(staff.roles)) notFound();
  const branchId = typeof searchParams.branch === "string" ? searchParams.branch : "";
  if (!UUID_RE.test(branchId)) notFound();
  const branch = staff.branches.find((item) => item.id === branchId);
  if (!branch) notFound();

  const today = await getManilaToday();
  const rawFrom = typeof searchParams.from === "string" ? searchParams.from : "";
  const rawTo = typeof searchParams.to === "string" ? searchParams.to : "";
  let from = isValidIsoDate(rawFrom) ? rawFrom : today;
  let to = isValidIsoDate(rawTo) ? rawTo : shiftIsoDate(today, 7);
  if (from > to) [from, to] = [to, from];

  const rows = await loadForecastData(branch.id, from, to);
  const isReprint = await wasDocumentPrinted("materials-forecast", branch.id);
  await recordPrint({
    document: "materials-forecast",
    objectType: "branch",
    objectId: branch.id,
    copies: 1,
    isReprint,
    printedBy: staff.userId,
    branchId: branch.id,
  });

  return (
    <div className="min-h-screen bg-neutral-200 py-6 print:bg-white print:py-0">
      <style>{`@page { size: 5.5in 8.5in; margin: 0.25in; }`}</style>
      <div className="no-print mx-auto mb-4 flex max-w-2xl flex-wrap items-center gap-3 rounded-xl border border-border bg-background p-4 text-sm">
        <div>
          <h1 className="font-heading text-lg font-semibold">Materials forecast</h1>
          <p className="text-muted-foreground">
            {branch.code} · {formatManilaDate(from)} – {formatManilaDate(to)} ·{" "}
            {isReprint ? "REPRINT" : "First print"}
          </p>
        </div>
        <div className="ml-auto flex gap-2">
          <PrintButton label="Print forecast" />
          <Link
            href={`/admin/materials/forecast?branch=${branch.id}&from=${from}&to=${to}`}
            className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted"
          >
            Back
          </Link>
        </div>
      </div>

      <div className="doc-sheet">
        <h2 className="doc-title">MATERIALS FORECAST</h2>
        <p className="doc-subtitle">
          {branch.code} · {branch.name}
        </p>
        <div className="doc-meta">
          <p>
            <strong>Fulfillment dates:</strong> {formatManilaDate(from)} – {formatManilaDate(to)}
          </p>
          <p>
            <strong>Source:</strong> confirmed / in-production made-to-order items not yet Ready
          </p>
          <p>
            <strong>Printed:</strong> {formatManilaDate(today)}
          </p>
        </div>
        {rows.length === 0 ? (
          <p className="doc-note mt-3">
            No confirmed made-to-order items in this branch and date range.
          </p>
        ) : (
          <table className="doc-table">
            <thead>
              <tr>
                <th>Material</th>
                <th className="text-right">Required</th>
                <th className="text-right">On hand</th>
                <th className="text-right">Shortfall</th>
                <th className="text-right">Buy</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.materialId}>
                  <td>
                    {row.materialName} ({row.stockUnit})
                  </td>
                  <td className="text-right">{formatQty(row.required)}</td>
                  <td className="text-right">{formatQty(row.onHand)}</td>
                  <td className="text-right">
                    {row.shortfall > 0 ? formatQty(row.shortfall) : "—"}
                  </td>
                  <td className="text-right">
                    {row.purchaseUnitsToBuy > 0
                      ? `${row.purchaseUnitsToBuy} ${row.purchaseUnit}`
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="doc-note mt-3">
          Shortfall = required − on-hand for {branch.code}. Buy = purchase units needed (rounded
          up). On-hand counts current branch stock; material cost is global moving average.
        </p>
      </div>
    </div>
  );
}
