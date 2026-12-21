import Link from "next/link";
import { redirect } from "next/navigation";
import { Receipt, ShoppingCart, TrendingUp } from "lucide-react";

import { BackButton } from "@/components/back-button";
import { PageNotice, firstParam } from "@/components/page-notice";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireWorkingBranch } from "@/lib/auth/session";
import { getManilaToday } from "@/lib/db/manila";
import { canManageMaterials } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
import { formatManilaDateTime } from "@/lib/domain/format";
import { createSupplierAction } from "@/lib/inventory/actions";
import { loadPurchasesPageData } from "@/lib/inventory/data";
import { PurchaseForm } from "./purchase-form";

export const instant = false;

const FIELD =
  "min-h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30";

export default async function PurchasesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  if (!canManageMaterials(staff.roles)) redirect("/staff");
  const params = await searchParams;
  const activeBranches = staff.branches.filter((b) => b.isActive);
  const branchParam = firstParam(params.branch);
  const selectedBranch =
    activeBranches.find((item) => item.id === branchParam) ?? branch;

  const today = await getManilaToday();
  const data = await loadPurchasesPageData(selectedBranch.id);

  const forecastHref = `/admin/materials/forecast?branch=${selectedBranch.id}`;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <BackButton href="/admin/materials" label="Materials" />
          <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
            Purchases &amp; restock
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {selectedBranch.code} · {selectedBranch.name} — record stock received, update
            moving-average cost and post cash-drawer payments.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href={forecastHref}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-sm font-semibold shadow-sm hover:bg-secondary"
          >
            <TrendingUp className="size-4 text-brand-plum" aria-hidden="true" />
            Materials forecast
          </Link>
        </div>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      {activeBranches.length > 1 ? (
        <Card>
          <CardContent>
            <form
              method="get"
              action="/admin/purchases"
              className="flex flex-wrap items-end gap-3"
            >
              <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-medium text-muted-foreground">
                Branch
                <select name="branch" defaultValue={selectedBranch.id} className={FIELD}>
                  {activeBranches.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.code} · {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="submit"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-secondary"
              >
                Show branch
              </button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid min-w-0 gap-5 lg:grid-cols-5">
        <Card className="min-w-0 lg:col-span-3">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShoppingCart className="size-4 text-brand-plum" aria-hidden="true" />
              Record purchase
            </CardTitle>
            <CardDescription>
              Material lines are entered in purchase units with the total line cost. Stock is
              posted in stock units.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PurchaseForm
              branchId={selectedBranch.id}
              branchCode={selectedBranch.code}
              today={today}
              materials={data.materials.map((material) => ({
                id: material.id,
                name: material.name,
                stockUnit: material.stock_unit,
                purchaseUnit: material.purchase_unit,
                unitsPerPurchase: Number(material.units_per_purchase),
                unitCost: Number(material.unit_cost),
                onHand: Number(material.on_hand),
              }))}
              suppliers={data.suppliers.map((supplier) => ({
                id: supplier.id,
                name: supplier.name,
              }))}
              accounts={data.accounts.map((account) => ({
                id: account.id,
                name: account.name,
                kind: account.kind,
                branchId: account.branch_id,
              }))}
              openSessionId={data.openSessionId}
            />
          </CardContent>
        </Card>

        <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle className="text-base">Add supplier</CardTitle>
              <CardDescription>
                Suppliers are shared across branches and can be chosen on purchases and materials.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                action={createSupplierAction}
                className="flex min-w-0 flex-col gap-3"
              >
                <input type="hidden" name="branch_id" value={selectedBranch.id} />
                <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
                  Name *
                  <input name="name" required className={FIELD} />
                </label>
                <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
                  Contact
                  <input name="contact" placeholder="Mobile / Messenger" className={FIELD} />
                </label>
                <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
                  Notes
                  <input name="notes" className={FIELD} />
                </label>
                <button
                  type="submit"
                  className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-secondary"
                >
                  Add supplier
                </button>
              </form>
            </CardContent>
          </Card>

          <Card className="min-w-0">
            <CardHeader>
              <CardTitle className="text-base">
                Suppliers ({data.suppliers.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              {data.suppliers.length === 0 ? (
                <p className="rounded-2xl border border-border bg-background p-3 text-sm text-muted-foreground">
                  No suppliers yet. Purchases can still be recorded as walk-in / no supplier.
                </p>
              ) : (
                <ul className="flex max-h-56 flex-col gap-1.5 overflow-y-auto pr-1 text-sm">
                  {data.suppliers.map((supplier) => (
                    <li
                      key={supplier.id}
                      className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2"
                    >
                      <span className="min-w-0 break-words font-medium">{supplier.name}</span>
                      {supplier.contact ? (
                        <span className="break-words text-xs text-muted-foreground">
                          {supplier.contact}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle className="text-base">
            Recent purchases for {selectedBranch.code} ({data.purchases.length})
          </CardTitle>
          <CardDescription>
            Newest 30 restock records. Purchases and their lines are append-only.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.purchases.length === 0 ? (
            <p className="rounded-2xl border border-border bg-background p-4 text-sm text-muted-foreground">
              No purchases recorded for this branch yet.
            </p>
          ) : (
            <ul className="flex min-w-0 flex-col gap-3">
              {data.purchases.map((purchase) => (
                <li
                  key={purchase.id}
                  className="min-w-0 rounded-2xl border border-border bg-background p-3.5 text-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="break-words font-semibold">
                        {formatPeso(Number(purchase.total))} ·{" "}
                        {purchase.supplier_name ?? "No supplier / walk-in"}
                      </p>
                      <p className="break-words text-xs text-muted-foreground">
                        {formatManilaDateTime(purchase.purchased_at)} · {purchase.account_name}
                        {purchase.created_by_name
                          ? ` · by ${purchase.created_by_name}`
                          : ""}
                      </p>
                      {purchase.notes ? (
                        <p className="break-words text-xs">{purchase.notes}</p>
                      ) : null}
                    </div>
                    <Badge variant="outline">
                      {purchase.cash_session_id ? "Cash drawer" : "No drawer"}
                    </Badge>
                  </div>
                  <ul className="mt-2 flex flex-col gap-1 border-t border-border/70 pt-2 text-xs">
                    {purchase.lines.map((line) => (
                      <li
                        key={line.id}
                        className="flex min-w-0 flex-wrap items-center justify-between gap-2"
                      >
                        <span className="min-w-0 break-words font-medium">
                          {line.materialName}: {Number(line.qtyPurchaseUnit)}{" "}
                          {line.purchaseUnit}
                          <span className="text-muted-foreground">
                            {" "}
                            ({Number(line.qtyStock)} {line.stockUnit})
                          </span>
                        </span>
                        <span className="shrink-0">
                          {formatPeso(Number(line.lineCost))}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {purchase.receipt_path ? (
                    <Link
                      href={`/api/files/${purchase.receipt_path}`}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-2 inline-flex min-h-10 items-center gap-1 text-xs font-semibold text-brand-plum underline-offset-4 hover:underline"
                    >
                      <Receipt className="size-3.5" aria-hidden="true" />
                      View receipt
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
