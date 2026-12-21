import Link from "next/link";
import { ScanLine, Tags } from "lucide-react";

import { BackButton } from "@/components/back-button";
import { PageNotice, firstParam } from "@/components/page-notice";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireWorkingBranch } from "@/lib/auth/session";
import { canManageCatalog, canManageMaterials } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
import { formatManilaDateTime, formatManilaDate } from "@/lib/domain/format";
import { loadProductionInventory } from "@/lib/inventory/data";

export const instant = false;

const FIELD =
  "min-h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30";

export default async function ProductionStockPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  const params = await searchParams;

  const inventory = await loadProductionInventory(branch.id);
  const qRaw = firstParam(params.q).trim();
  const q = qRaw.toLowerCase();
  const matches = (text: string | null | undefined) =>
    !q || (text ?? "").toLowerCase().includes(q);
  const matchedUnits = q
    ? inventory.availableUnits.filter((unit) =>
        [unit.unitCode, unit.labelCode, unit.productName, unit.variantName, unit.sku].some(
          matches,
        ),
      )
    : inventory.availableUnits;
  const matchedVariantIds = new Set(matchedUnits.map((unit) => unit.variantId));
  const visibleVariants = q
    ? inventory.variants.filter(
        (variant) =>
          [variant.productName, variant.variantName, variant.sku].some(matches) ||
          matchedVariantIds.has(variant.variantId),
      )
    : inventory.variants;
  const visibleRecent = q
    ? inventory.recentUnits.filter((unit) =>
        [unit.unitCode, unit.labelCode, unit.productName, unit.variantName, unit.sku].some(
          matches,
        ),
      )
    : inventory.recentUnits;
  const unitsByVariant = new Map<string, typeof matchedUnits>();
  for (const unit of matchedUnits) {
    const list = unitsByVariant.get(unit.variantId) ?? [];
    list.push(unit);
    unitsByVariant.set(unit.variantId, list);
  }
  const canManageLabels =
    canManageCatalog(staff.roles) || canManageMaterials(staff.roles);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <BackButton href="/staff/production" label="Production" />
          <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
            Stock &amp; available units
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {branch.code} · {branch.name} — search available display units and counted add-ons by
            product, SKU, PU code or SL label.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/staff/scan?next=/staff/production/stock"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-sm font-semibold shadow-sm hover:bg-secondary"
          >
            <ScanLine className="size-4 text-brand-plum" aria-hidden="true" />
            Scan generic label
          </Link>
          {canManageLabels ? (
            <Link
              href="/staff/production/labels"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-sm font-semibold shadow-sm hover:bg-secondary"
            >
              <Tags className="size-4 text-brand-plum" aria-hidden="true" />
              Labels &amp; batches
            </Link>
          ) : null}
        </div>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <Card className="min-w-0">
        <CardContent className="p-3">
          <form
            method="get"
            action="/staff/production/stock"
            className="flex min-w-0 flex-wrap items-center gap-2"
          >
            <input
              name="q"
              defaultValue={qRaw}
              placeholder="Search product, SKU, PU code or SL label…"
              className={`${FIELD} min-w-0 flex-1`}
            />
            <button
              type="submit"
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary-hover"
            >
              Search stock
            </button>
            {qRaw ? (
              <Link
                href="/staff/production/stock"
                className="inline-flex min-h-11 items-center rounded-xl border border-border bg-background px-3.5 text-sm font-semibold hover:bg-secondary"
              >
                Clear
              </Link>
            ) : null}
          </form>
          <p className="mt-2 text-xs text-muted-foreground">
            {qRaw
              ? `${visibleVariants.length} product variant(s) and ${matchedUnits.length} available unit(s) match "${qRaw}".`
              : "Each display bouquet piece is one serialized stock unit with its own PU code and optional SL label. Counted add-ons are tracked by quantity."}
          </p>
        </CardContent>
      </Card>

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle className="text-base">
            Stock by product ({visibleVariants.length} variant{visibleVariants.length === 1 ? "" : "s"})
          </CardTitle>
          <CardDescription>
            What is available now at {branch.code}: product/variant SKU, quantity, and every
            available unit code for serialized display pieces.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {visibleVariants.length === 0 ? (
            <p className="rounded-2xl border border-border bg-background p-4 text-sm text-muted-foreground">
              {qRaw
                ? `No products or stock codes match "${qRaw}".`
                : "No active products in the Catalog yet."}
            </p>
          ) : (
            <ul className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {visibleVariants.map((variant) => {
                const variantUnits = unitsByVariant.get(variant.variantId) ?? [];
                return (
                <li
                  key={variant.variantId}
                  className="min-w-0 rounded-2xl border border-border bg-background p-3.5 text-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words font-semibold">{variant.productName}</p>
                      <p className="break-words text-xs text-muted-foreground">
                        {variant.variantName} · <span className="font-mono">{variant.sku}</span>
                      </p>
                    </div>
                    <Badge variant={variant.isAddon ? "secondary" : "outline"}>
                      {variant.isAddon ? "Counted add-on" : "Display unit"}
                    </Badge>
                  </div>
                  {variant.isAddon ? (
                    <p className="mt-2 font-heading text-lg font-semibold">
                      {variant.countedOnHand} on hand
                    </p>
                  ) : (
                    <>
                      <p className="mt-2 font-heading text-lg font-semibold">
                        {variant.inStockUnits} in stock
                      </p>
                      {variantUnits.length > 0 ? (
                        <div className="mt-2">
                          <p className="text-xs font-medium text-muted-foreground">
                            Available unit codes ({variantUnits.length})
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {variantUnits.map((unit) => (
                              <a
                                key={unit.id}
                                href={`/q/${encodeURIComponent(unit.unitCode)}`}
                                title={`PU ${unit.unitCode}`}
                                className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-border bg-card px-2.5 font-mono text-[11px] font-semibold text-brand-plum hover:bg-secondary"
                              >
                                {unit.labelCode ?? unit.unitCode}
                                {unit.labelCode ? (
                                  <span className="text-[10px] font-normal text-muted-foreground">
                                    {unit.unitCode}
                                  </span>
                                ) : null}
                              </a>
                            ))}
                          </div>
                        </div>
                      ) : variant.inStockUnits === 0 ? (
                        <p className="mt-1 text-xs text-muted-foreground">No available units</p>
                      ) : null}
                    </>
                  )}
                  <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <div className="flex justify-between gap-2">
                      <dt>Made today</dt>
                      <dd className="font-medium text-foreground">{variant.producedToday}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt>Made total</dt>
                      <dd className="font-medium text-foreground">
                        {variant.isAddon ? "—" : variant.producedTotal}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt>Sold</dt>
                      <dd className="font-medium text-foreground">{variant.soldUnits}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt>Wasted</dt>
                      <dd className="font-medium text-foreground">{variant.wastedUnits}</dd>
                    </div>
                  </dl>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Price {formatPeso(variant.price)} · cost {formatPeso(variant.unitCost)}
                  </p>
                </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle className="text-base">
            Recent production units ({visibleRecent.length})
          </CardTitle>
          <CardDescription>
            Each row is one physical display item made at {branch.code}: <span className="font-mono">PU-…</span>{" "}
            is its permanent unit code; an <span className="font-mono">SL-…</span> badge is a
            pre-printed generic label attached to that same piece.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {visibleRecent.length === 0 ? (
            <p className="rounded-2xl border border-border bg-background p-4 text-sm text-muted-foreground">
              {qRaw
                ? `No production units match "${qRaw}".`
                : "No display units produced at this branch yet."}
            </p>
          ) : (
            <ul className="flex min-w-0 flex-col gap-2">
              {visibleRecent.map((unit) => (
                <li
                  key={unit.id}
                  className="flex min-w-0 flex-wrap items-start justify-between gap-2 rounded-2xl border border-border bg-background px-3.5 py-2.5 text-sm"
                >
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-semibold">{unit.unitCode}</span>
                      {unit.labelCode ? (
                        <Badge variant="secondary">{unit.labelCode}</Badge>
                      ) : null}
                      <Badge variant={unit.status === "in_stock" ? "default" : "outline"}>
                        {unit.status.replaceAll("_", " ")}
                      </Badge>
                    </p>
                    <p className="break-words text-xs text-muted-foreground">
                      {unit.productName} — {unit.variantName} · {unit.sku}
                    </p>
                    <p className="break-words text-xs text-muted-foreground">
                      {formatManilaDate(unit.producedAt)} ·{" "}
                      {formatManilaDateTime(unit.producedAt)} ·{" "}
                      {unit.producedByName ?? "staff"} · {formatPeso(Number(unit.unitCost))}
                    </p>
                  </div>
                  <a
                    href={`/q/${encodeURIComponent(unit.unitCode)}`}
                    className="inline-flex min-h-10 shrink-0 items-center rounded-lg border border-border bg-background px-3 text-xs font-semibold text-brand-plum hover:bg-secondary"
                  >
                    {unit.status === "in_stock" ? "Open unit" : "View unit"}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
