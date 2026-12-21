import Link from "next/link";
import { Boxes } from "lucide-react";

import { BackButton } from "@/components/back-button";
import { PageNotice, firstParam } from "@/components/page-notice";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireWorkingBranch } from "@/lib/auth/session";
import { formatPeso } from "@/lib/domain/costing";
import { recordCountedStockAction } from "@/lib/inventory/actions";
import { loadProductionInventory } from "@/lib/inventory/data";

export const instant = false;

const FIELD =
  "min-h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30";

export default async function ProductionAddonsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { branch } = await requireWorkingBranch();
  const params = await searchParams;
  const inventory = await loadProductionInventory(branch.id);
  const addons = inventory.variants.filter((variant) => variant.isAddon);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      <div>
        <BackButton href="/staff/production" label="Production" />
        <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
          Counted add-on stock
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {branch.code} · {branch.name} — add-ons use quantity stock instead of serialized unit
          codes. Sales and Ready orders deduct them automatically.
        </p>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Boxes className="size-4 text-brand-plum" aria-hidden="true" />
            Add-on stock on hand
          </CardTitle>
          <CardDescription>
            Current quantity for each active add-on product at {branch.code}.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {addons.length === 0 ? (
            <p className="rounded-2xl border border-border bg-background p-4 text-sm text-muted-foreground">
              No active add-on products yet. Mark a product as add-on in the Catalog.
            </p>
          ) : (
            <>
              <ul className="grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {addons.map((variant) => (
                  <li
                    key={variant.variantId}
                    className="min-w-0 rounded-2xl border border-border bg-background p-3 text-sm"
                  >
                    <p className="break-words font-semibold">
                      {variant.productName} — {variant.variantName}
                    </p>
                    <p className="font-mono text-[11px] text-muted-foreground">{variant.sku}</p>
                    <p className="mt-1 font-heading text-lg font-semibold">
                      {variant.countedOnHand} on hand
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Cost {formatPeso(variant.unitCost)} · sold {variant.soldUnits}
                    </p>
                  </li>
                ))}
              </ul>
              <form
                action={recordCountedStockAction}
                className="grid min-w-0 gap-3 rounded-2xl border border-border bg-background p-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
              >
                <input type="hidden" name="branch_id" value={branch.id} />
                <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground sm:col-span-2">
                  Add-on product
                  <select name="variant_id" required className={FIELD}>
                    {addons.map((variant) => (
                      <option key={variant.variantId} value={variant.variantId}>
                        {variant.productName} — {variant.variantName} ({variant.sku})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
                  Action
                  <select name="type" defaultValue="produce" className={FIELD}>
                    <option value="produce">Made / produced (+)</option>
                    <option value="receive">Received bought stock (+)</option>
                    <option value="waste">Wastage (-)</option>
                    <option value="return">Customer return (+)</option>
                    <option value="adjust">Adjustment (+/-)</option>
                  </select>
                </label>
                <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
                  Qty
                  <input
                    name="qty"
                    type="number"
                    inputMode="decimal"
                    step="0.001"
                    required
                    defaultValue="1"
                    className={FIELD}
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground sm:col-span-2 lg:col-span-4">
                  Reason / note
                  <input name="reason" placeholder="Required for wastage/adjustment" className={FIELD} />
                </label>
                <button
                  type="submit"
                  className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary-hover"
                >
                  Save counted stock
                </button>
              </form>
            </>
          )}
          <Link
            href="/staff/production/stock"
            className="text-xs font-semibold text-brand-plum underline-offset-4 hover:underline"
          >
            View serialized display stock →
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
