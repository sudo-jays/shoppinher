import Link from "next/link";
import { redirect } from "next/navigation";
import { Printer, TrendingUp } from "lucide-react";

import { BackButton } from "@/components/back-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireWorkingBranch } from "@/lib/auth/session";
import { getManilaToday } from "@/lib/db/manila";
import { canManageMaterials } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
import { formatManilaDate, isValidIsoDate } from "@/lib/domain/format";
import { shiftIsoDate } from "@/lib/domain/reports";
import { loadForecastData } from "@/lib/inventory/data";

export const instant = false;

const FIELD =
  "min-h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30";

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function formatQty(value: number): string {
  return new Intl.NumberFormat("en-PH", { maximumFractionDigits: 3 }).format(value);
}

export default async function MaterialsForecastPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  if (!canManageMaterials(staff.roles)) redirect("/staff");
  const params = await searchParams;
  const activeBranches = staff.branches.filter((item) => item.isActive);
  const branchParam = firstParam(params.branch);
  const selectedBranch = activeBranches.find((item) => item.id === branchParam) ?? branch;

  const today = await getManilaToday();
  const defaultTo = shiftIsoDate(today, 7);
  const rawFrom = firstParam(params.from);
  const rawTo = firstParam(params.to);
  let from = isValidIsoDate(rawFrom) ? rawFrom : today;
  let to = isValidIsoDate(rawTo) ? rawTo : defaultTo;
  if (from > to) [from, to] = [to, from];

  const rows = await loadForecastData(selectedBranch.id, from, to);
  const shortRows = rows.filter((row) => row.shortfall > 0);
  const shortfallValue = shortRows.reduce(
    (sum, row) => sum + row.shortfall * row.unitCost,
    0,
  );
  const printParams = new URLSearchParams({
    branch: selectedBranch.id,
    from,
    to,
  });
  const printHref = `/print/materials-forecast?${printParams.toString()}`;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <BackButton href="/admin/materials" label="Materials" />
          <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
            Materials forecast
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {selectedBranch.code} · {selectedBranch.name} — recipe needs of confirmed
            made-to-order items not yet Ready, {formatManilaDate(from)} – {formatManilaDate(to)}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/admin/purchases?branch=${selectedBranch.id}`}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-sm font-semibold shadow-sm hover:bg-secondary"
          >
            Restock / purchases
          </Link>
          <Link
            href={printHref}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary-hover"
          >
            <Printer className="size-4" aria-hidden="true" />
            Print forecast
          </Link>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <TrendingUp className="size-4 text-brand-plum" aria-hidden="true" />
            Forecast range &amp; branch
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form
            method="get"
            action="/admin/materials/forecast"
            className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end"
          >
            <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
              Branch
              <select name="branch" defaultValue={selectedBranch.id} className={FIELD}>
                {activeBranches.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.code} · {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
              From
              <input name="from" type="date" defaultValue={from} className={FIELD} />
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
              To
              <input name="to" type="date" defaultValue={to} className={FIELD} />
            </label>
            <button
              type="submit"
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary-hover"
            >
              Show forecast
            </button>
          </form>
          <p className="mt-2 text-xs text-muted-foreground">
            Requirement = Σ order-item material quantities (recipe × item qty) for confirmed and
            in-production made-to-order items not yet Ready. Shortfall = required − on-hand for
            {" "}{selectedBranch.code}; Buy rounds up to purchase units.
          </p>
        </CardContent>
      </Card>

      <section className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription>Materials needed</CardDescription>
            <CardTitle className="font-heading text-2xl">{rows.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            From confirmed made-to-order items in range
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Items to buy</CardDescription>
            <CardTitle className="font-heading text-2xl">{shortRows.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Shortfall greater than zero
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Shortfall value</CardDescription>
            <CardTitle className="font-heading text-2xl">{formatPeso(shortfallValue)}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            At current moving-average unit cost
          </CardContent>
        </Card>
      </section>

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle className="text-base">Forecast by material</CardTitle>
          <CardDescription>
            Required vs on-hand vs shortfall to buy for {selectedBranch.code}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <p className="rounded-2xl border border-border bg-background p-4 text-sm text-muted-foreground">
              No confirmed made-to-order items in this branch and date range. Try a wider date
              range (default is today + next 7 days).
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3">Material</th>
                    <th className="px-3 py-2">Category</th>
                    <th className="px-3 py-2 text-right">Required</th>
                    <th className="px-3 py-2 text-right">On hand</th>
                    <th className="px-3 py-2 text-right">Shortfall</th>
                    <th className="px-3 py-2 text-right">Buy</th>
                    <th className="py-2 pl-3 text-right">Avg cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((row) => (
                    <tr key={row.materialId}>
                      <td className="py-2 pr-3">
                        <p className="font-medium">{row.materialName}</p>
                        <p className="text-xs text-muted-foreground">
                          {row.orderCount} order item{row.orderCount === 1 ? "" : "s"} · 1{" "}
                          {row.purchaseUnit} = {formatQty(row.unitsPerPurchase)} {row.stockUnit}
                        </p>
                      </td>
                      <td className="px-3 py-2 text-xs text-muted-foreground">
                        {row.categoryName}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {formatQty(row.required)} {row.stockUnit}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {formatQty(row.onHand)} {row.stockUnit}
                      </td>
                      <td
                        className={
                          row.shortfall > 0
                            ? "px-3 py-2 text-right font-semibold text-destructive"
                            : "px-3 py-2 text-right text-success"
                        }
                      >
                        {row.shortfall > 0
                          ? `${formatQty(row.shortfall)} ${row.stockUnit}`
                          : "Covered"}
                      </td>
                      <td className="px-3 py-2 text-right font-medium">
                        {row.purchaseUnitsToBuy > 0
                          ? `${row.purchaseUnitsToBuy} ${row.purchaseUnit}`
                          : "—"}
                      </td>
                      <td className="py-2 pl-3 text-right text-xs">
                        {formatPeso(row.unitCost)}/{row.stockUnit}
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
