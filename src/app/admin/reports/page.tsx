import Link from "next/link";
import { BarChart3, Download } from "lucide-react";

import { BackButton } from "@/components/back-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireOwner } from "@/lib/auth/session";
import { formatPeso, formatPercent } from "@/lib/domain/costing";
import { formatManilaDate } from "@/lib/domain/format";
import { REPORT_PRESETS, resolveReportRange } from "@/lib/domain/reports";
import { getManilaToday, loadReportData } from "@/lib/reports/data";

export const instant = false;

const SOURCE_LABELS: Record<string, string> = {
  website: "Website",
  facebook: "Facebook",
  walk_in: "Walk-in",
  phone: "Phone",
  other: "Other",
};

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function formatQty(value: number): string {
  return new Intl.NumberFormat("en-PH", { maximumFractionDigits: 3 }).format(value);
}

function formatSignedPeso(value: number): string {
  if (value === 0) return "—";
  return `${value > 0 ? "−" : "+"}${formatPeso(Math.abs(value))}`;
}

export default async function AdminReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const staff = await requireOwner();
  const params = await searchParams;
  const allowedBranches = staff.branches.filter((branch) => branch.isActive);

  const today = await getManilaToday();
  const range = resolveReportRange({
    preset: firstParam(params.preset),
    from: firstParam(params.from),
    to: firstParam(params.to),
    today,
  });
  const branchParam = firstParam(params.branch).trim();
  const selectedBranch = allowedBranches.find((branch) => branch.id === branchParam) ?? null;
  const branchIds = selectedBranch
    ? [selectedBranch.id]
    : allowedBranches.map((branch) => branch.id);

  const data = await loadReportData({
    from: range.from,
    to: range.to,
    branchIds,
  });
  const { summary } = data;

  const exportParams = new URLSearchParams({
    preset: "custom",
    from: range.from,
    to: range.to,
  });
  if (selectedBranch) exportParams.set("branch", selectedBranch.id);
  const exportHref = `/admin/reports/export?${exportParams.toString()}`;
  const branchLabel = selectedBranch
    ? `${selectedBranch.code} · ${selectedBranch.name}`
    : "All branches";

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <BackButton href="/admin" label="Admin" />
          <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
            Sales &amp; analytics
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {formatManilaDate(range.from)} – {formatManilaDate(range.to)} · {branchLabel}
          </p>
        </div>
        <Link
          href={exportHref}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-border bg-background px-3.5 text-sm font-semibold shadow-sm hover:bg-secondary"
        >
          <Download className="size-4 text-brand-plum" aria-hidden="true" />
          Download CSV
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <BarChart3 className="size-4 text-brand-plum" aria-hidden="true" />
            Report filters
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form
            method="get"
            action="/admin/reports"
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
          >
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              Date range
              <select
                name="preset"
                defaultValue={range.preset}
                className="min-h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
              >
                {REPORT_PRESETS.map((preset) => (
                  <option key={preset.key} value={preset.key}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              From (for Custom)
              <input
                name="from"
                type="date"
                defaultValue={range.from}
                className="min-h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              To (for Custom)
              <input
                name="to"
                type="date"
                defaultValue={range.to}
                className="min-h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              Branch
              <select
                name="branch"
                defaultValue={selectedBranch?.id ?? "all"}
                className="min-h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
              >
                <option value="all">All branches</option>
                {allowedBranches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.code} · {branch.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              className="min-h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
            >
              Apply
            </button>
          </form>
          <p className="mt-2 text-xs text-muted-foreground">
            Sales are counted when an order is completed (Asia/Manila). Payments collected are
            counted by verified payment date. Choose <strong>Custom</strong> to use the From/To
            dates.
          </p>
        </CardContent>
      </Card>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription>Net sales</CardDescription>
            <CardTitle className="font-heading text-2xl">{formatPeso(summary.netSales)}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Gross {formatPeso(summary.grossSales)} − refunds {formatPeso(summary.refunds)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Gross profit</CardDescription>
            <CardTitle className="font-heading text-2xl">
              {formatPeso(summary.grossProfit)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            COGS {formatPeso(summary.cogs)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Gross margin</CardDescription>
            <CardTitle className="font-heading text-2xl">
              {formatPercent(summary.grossMarginPct)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {summary.orderCount} completed order{summary.orderCount === 1 ? "" : "s"}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Average order value</CardDescription>
            <CardTitle className="font-heading text-2xl">
              {formatPeso(summary.averageOrderValue)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {formatQty(summary.unitsSold)} units sold
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Order discounts</CardDescription>
            <CardTitle className="font-heading text-2xl">
              {formatPeso(summary.discounts)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Item sales {formatPeso(summary.itemSales)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Delivery fees</CardDescription>
            <CardTitle className="font-heading text-2xl">
              {formatPeso(summary.deliveryFees)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Courier/rider fees {formatPeso(summary.riderFees)}
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Daily sales</CardTitle>
          <CardDescription>
            Completed orders by completion date; refunds by verified refund date.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.daily.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No completed orders or refunds in this period.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3">Date</th>
                    <th className="px-3 py-2 text-right">Orders</th>
                    <th className="px-3 py-2 text-right">Gross sales</th>
                    <th className="px-3 py-2 text-right">Refunds</th>
                    <th className="px-3 py-2 text-right">Net sales</th>
                    <th className="px-3 py-2 text-right">COGS</th>
                    <th className="px-3 py-2 text-right">Gross profit</th>
                    <th className="py-2 pl-3 text-right">Margin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.daily.map((row) => (
                    <tr key={row.day}>
                      <td className="py-2 pr-3 font-medium">{formatManilaDate(row.day)}</td>
                      <td className="px-3 py-2 text-right">{row.orderCount}</td>
                      <td className="px-3 py-2 text-right">{formatPeso(row.grossSales)}</td>
                      <td className="px-3 py-2 text-right">{formatPeso(row.refunds)}</td>
                      <td className="px-3 py-2 text-right font-medium">
                        {formatPeso(row.netSales)}
                      </td>
                      <td className="px-3 py-2 text-right">{formatPeso(row.cogs)}</td>
                      <td className="px-3 py-2 text-right">{formatPeso(row.grossProfit)}</td>
                      <td className="py-2 pl-3 text-right font-medium">
                        {formatPercent(row.grossMarginPct)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Product &amp; variant profit margins</CardTitle>
          <CardDescription>
            Top 50 variants by item sales. Item margin uses line sales before order-level discounts
            and excludes delivery fees.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.topProducts.length === 0 ? (
            <p className="text-sm text-muted-foreground">No completed items in this period.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3">Product / variant</th>
                    <th className="px-3 py-2">SKU</th>
                    <th className="px-3 py-2 text-right">Units</th>
                    <th className="px-3 py-2 text-right">Item sales</th>
                    <th className="px-3 py-2 text-right">COGS</th>
                    <th className="px-3 py-2 text-right">Gross profit</th>
                    <th className="py-2 pl-3 text-right">Margin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.topProducts.map((row) => (
                    <tr key={row.key}>
                      <td className="py-2 pr-3 font-medium">
                        {row.productName}
                        <span className="block text-xs font-normal text-muted-foreground">
                          {row.variantName}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono text-xs text-muted-foreground">
                        {row.sku}
                      </td>
                      <td className="px-3 py-2 text-right">{formatQty(row.unitsSold)}</td>
                      <td className="px-3 py-2 text-right">{formatPeso(row.itemSales)}</td>
                      <td className="px-3 py-2 text-right">{formatPeso(row.cogs)}</td>
                      <td className="px-3 py-2 text-right font-medium">
                        {formatPeso(row.grossProfit)}
                      </td>
                      <td className="py-2 pl-3 text-right font-medium">
                        {formatPercent(row.grossMarginPct)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Sales by source</CardTitle>
          </CardHeader>
          <CardContent>
            {data.bySource.length === 0 ? (
              <p className="text-sm text-muted-foreground">No completed orders in this period.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[360px] text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-3">Source</th>
                      <th className="px-3 py-2 text-right">Orders</th>
                      <th className="px-3 py-2 text-right">Gross sales</th>
                      <th className="py-2 pl-3 text-right">Share</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.bySource.map((row) => (
                      <tr key={row.source}>
                        <td className="py-2 pr-3 font-medium">
                          {SOURCE_LABELS[row.source] ?? row.source.replaceAll("_", " ")}
                        </td>
                        <td className="px-3 py-2 text-right">{row.orderCount}</td>
                        <td className="px-3 py-2 text-right">{formatPeso(row.grossSales)}</td>
                        <td className="py-2 pl-3 text-right">
                          {summary.grossSales > 0
                            ? formatPercent((row.grossSales / summary.grossSales) * 100)
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Payments collected by method</CardTitle>
            <CardDescription>Verified payments by payment date.</CardDescription>
          </CardHeader>
          <CardContent>
            {data.byPaymentMethod.length === 0 ? (
              <p className="text-sm text-muted-foreground">No verified payments in this period.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[360px] text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-3">Method</th>
                      <th className="px-3 py-2 text-right">Txns</th>
                      <th className="px-3 py-2 text-right">Collected</th>
                      <th className="px-3 py-2 text-right">Refunds</th>
                      <th className="py-2 pl-3 text-right">Net</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.byPaymentMethod.map((row) => (
                      <tr key={row.methodName}>
                        <td className="py-2 pr-3 font-medium">{row.methodName}</td>
                        <td className="px-3 py-2 text-right">{row.txnCount}</td>
                        <td className="px-3 py-2 text-right">{formatPeso(row.collected)}</td>
                        <td className="px-3 py-2 text-right">{formatPeso(row.refunded)}</td>
                        <td className="py-2 pl-3 text-right font-medium">
                          {formatPeso(row.netCollected)}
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

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Sales by category</CardTitle>
          <CardDescription>
            Item sales before order-level discounts and delivery fees.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.byCategory.length === 0 ? (
            <p className="text-sm text-muted-foreground">No completed items in this period.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-left text-sm">
                <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3">Category</th>
                    <th className="px-3 py-2 text-right">Units</th>
                    <th className="px-3 py-2 text-right">Item sales</th>
                    <th className="px-3 py-2 text-right">COGS</th>
                    <th className="px-3 py-2 text-right">Gross profit</th>
                    <th className="py-2 pl-3 text-right">Margin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.byCategory.map((row) => (
                    <tr key={row.categoryName}>
                      <td className="py-2 pr-3 font-medium">{row.categoryName}</td>
                      <td className="px-3 py-2 text-right">{formatQty(row.unitsSold)}</td>
                      <td className="px-3 py-2 text-right">{formatPeso(row.itemSales)}</td>
                      <td className="px-3 py-2 text-right">{formatPeso(row.cogs)}</td>
                      <td className="px-3 py-2 text-right font-medium">
                        {formatPeso(row.grossProfit)}
                      </td>
                      <td className="py-2 pl-3 text-right font-medium">
                        {formatPercent(row.grossMarginPct)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Price overrides &amp; discounts</CardTitle>
          <CardDescription>
            Most recent 50 overridden lines on completed orders. Difference is versus catalog price.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.overrides.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No price overrides on completed orders in this period.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[880px] text-left text-sm">
                <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3">Order</th>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Item</th>
                    <th className="px-3 py-2 text-right">Catalog</th>
                    <th className="px-3 py-2 text-right">Sold</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Diff vs catalog</th>
                    <th className="px-3 py-2">Reason</th>
                    <th className="py-2 pl-3">Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.overrides.map((row, index) => (
                    <tr key={`${row.orderNo}-${row.sku}-${index}`}>
                      <td className="py-2 pr-3 font-mono text-xs">{row.orderNo}</td>
                      <td className="px-3 py-2 text-xs">{formatManilaDate(row.completedDate)}</td>
                      <td className="px-3 py-2">
                        {row.productName}
                        <span className="block text-xs text-muted-foreground">
                          {row.variantName}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">{formatPeso(row.catalogPrice)}</td>
                      <td className="px-3 py-2 text-right">{formatPeso(row.unitPrice)}</td>
                      <td className="px-3 py-2 text-right">{formatQty(row.qty)}</td>
                      <td className="px-3 py-2 text-right font-medium">
                        {formatSignedPeso(row.difference)}
                      </td>
                      <td className="px-3 py-2 text-xs capitalize">
                        {(row.overrideReason ?? "").replaceAll("_", " ")}
                      </td>
                      <td className="py-2 pl-3 text-xs text-muted-foreground">
                        {row.overrideNote ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        COGS uses the cost snapshot on each order line (recipe cost for made-to-order items, manual
        cost for add-ons/counted items, unit cost for display units). Gross profit = net sales −
        COGS. Product and category margins use item line sales before order-level discounts and
        delivery fees. Courier/rider fees are shown separately as delivery cost.
      </p>
    </div>
  );
}
