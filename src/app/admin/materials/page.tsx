import Link from "next/link";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageNotice, firstParam } from "@/components/page-notice";
import { requireWorkingBranch } from "@/lib/auth/session";
import { createMaterialAction } from "@/lib/inventory/actions";
import { query } from "@/lib/db/server";
import { canManageMaterials } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
import { isLowStock } from "@/lib/domain/inventory";

export const instant = false;

interface MaterialRow {
  id: string;
  name: string;
  stock_unit: string;
  purchase_unit: string;
  units_per_purchase: string;
  unit_cost: string;
  reorder_level: string;
  is_perishable: boolean;
  is_active: boolean;
  category_name: string;
  supplier_id: string | null;
  supplier_name: string | null;
  on_hand: string;
}

export default async function MaterialsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  if (!canManageMaterials(staff.roles)) redirect("/staff");
  const params = await searchParams;

  const [categoriesResult, suppliersResult, materialsResult] = await Promise.all([
    query<{ id: string; name: string }>(
      `select id, name from material_categories order by sort_order, name`,
    ),
    query<{ id: string; name: string }>(
      `select id, name from suppliers order by name`,
    ),
    query<MaterialRow>(
      `select m.id, m.name, m.stock_unit, m.purchase_unit, m.units_per_purchase,
              m.unit_cost, m.reorder_level, m.is_perishable, m.is_active,
              m.supplier_id, s.name as supplier_name,
              mc.name as category_name,
              coalesce((select sum(mm.qty) from material_movements mm
                        where mm.material_id = m.id and mm.branch_id = $1), 0) as on_hand
       from materials m
       join material_categories mc on mc.id = m.category_id
       left join suppliers s on s.id = m.supplier_id
       order by mc.sort_order, m.name`,
      [branch.id],
    ),
  ]);

  const categories = categoriesResult.rows;
  const suppliers = suppliersResult.rows;
  const materials = materialsResult.rows;
  const lowStockCount = materials.filter(
    (m) => isLowStock(Number(m.on_hand), Number(m.reorder_level)),
  ).length;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">Materials</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            On-hand for {branch.code} · {branch.name}. Stock changes only through ledger movements.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge variant={lowStockCount > 0 ? "destructive" : "secondary"}>
            {lowStockCount} low stock
          </Badge>
          <Link
            href="/admin/purchases"
            className="inline-flex min-h-11 items-center rounded-xl border border-border bg-background px-3.5 text-sm font-semibold shadow-sm hover:bg-secondary"
          >
            Purchases &amp; restock
          </Link>
          <Link
            href="/admin/materials/forecast"
            className="inline-flex min-h-11 items-center rounded-xl border border-border bg-background px-3.5 text-sm font-semibold shadow-sm hover:bg-secondary"
          >
            Materials forecast
          </Link>
        </div>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Add material</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={createMaterialAction} className="grid gap-3 sm:grid-cols-4">
            <div className="flex flex-col gap-1 sm:col-span-2">
              <label htmlFor="m-name" className="text-xs font-medium text-muted-foreground">
                Material name
              </label>
              <input
                id="m-name"
                name="name"
                required
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="m-category" className="text-xs font-medium text-muted-foreground">
                Category
              </label>
              <select
                id="m-category"
                name="category_id"
                required
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              >
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="m-stock-unit" className="text-xs font-medium text-muted-foreground">
                Stock unit
              </label>
              <input
                id="m-stock-unit"
                name="stock_unit"
                required
                placeholder="stem"
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="m-purchase-unit" className="text-xs font-medium text-muted-foreground">
                Purchase unit
              </label>
              <input
                id="m-purchase-unit"
                name="purchase_unit"
                placeholder="bunch"
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="m-units" className="text-xs font-medium text-muted-foreground">
                Units per purchase
              </label>
              <input
                id="m-units"
                name="units_per_purchase"
                type="number"
                min="0.001"
                step="0.001"
                defaultValue={1}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="m-cost" className="text-xs font-medium text-muted-foreground">
                Unit cost (₱ / stock unit)
              </label>
              <input
                id="m-cost"
                name="unit_cost"
                type="number"
                min={0}
                step="0.01"
                defaultValue={0}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="m-reorder" className="text-xs font-medium text-muted-foreground">
                Reorder level
              </label>
              <input
                id="m-reorder"
                name="reorder_level"
                type="number"
                min={0}
                step="0.001"
                defaultValue={0}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1 sm:col-span-2">
              <label htmlFor="m-supplier" className="text-xs font-medium text-muted-foreground">
                Supplier (optional)
              </label>
              <select
                id="m-supplier"
                name="supplier_id"
                defaultValue=""
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              >
                <option value="">No default supplier</option>
                {suppliers.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end gap-4 sm:col-span-2">
              <label className="flex h-9 items-center gap-2 text-sm">
                <input type="checkbox" name="is_perishable" className="size-4 accent-primary" />
                Perishable
              </label>
              <label className="flex h-9 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="is_active"
                  defaultChecked
                  className="size-4 accent-primary"
                />
                Active
              </label>
            </div>
            <div className="flex items-end sm:col-span-2">
              <button
                type="submit"
                className="h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
              >
                Add material
              </button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Materials ({materials.length})</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-2 py-2 font-medium">Material</th>
                  <th className="px-2 py-2 font-medium">Category</th>
                  <th className="px-2 py-2 font-medium">Unit cost</th>
                  <th className="px-2 py-2 font-medium">Reorder level</th>
                  <th className="px-2 py-2 font-medium">On hand</th>
                  <th className="px-2 py-2 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {materials.map((material) => {
                  const onHand = Number(material.on_hand);
                  const low = isLowStock(onHand, Number(material.reorder_level));
                  return (
                    <tr key={material.id} className="border-b border-border/70 last:border-0">
                      <td className="px-2 py-2.5">
                        <Link
                          href={`/admin/materials/${material.id}`}
                          className="font-medium text-brand-plum-strong underline-offset-4 hover:underline"
                        >
                          {material.name}
                        </Link>
                        <div className="mt-0.5 flex flex-wrap gap-1">
                          {material.is_perishable ? (
                            <Badge variant="outline">Perishable</Badge>
                          ) : null}
                          {!material.is_active ? <Badge variant="outline">Inactive</Badge> : null}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-xs text-muted-foreground">
                        {material.category_name}
                        {material.supplier_name ? (
                          <span className="block">Supplier: {material.supplier_name}</span>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5">
                        {formatPeso(Number(material.unit_cost))}
                        <span className="text-xs text-muted-foreground">
                          {" "}
                          / {material.stock_unit}
                        </span>
                      </td>
                      <td className="px-2 py-2.5 text-sm">
                        {Number(material.reorder_level)} {material.stock_unit}
                      </td>
                      <td className="px-2 py-2.5">
                        <span className={low ? "font-semibold text-destructive" : "font-medium"}>
                          {onHand} {material.stock_unit}
                        </span>
                        {low ? (
                          <Badge variant="destructive" className="ml-2">
                            Low
                          </Badge>
                        ) : null}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        <Link
                          href={`/admin/materials/${material.id}`}
                          className="text-sm font-medium text-brand-plum underline-offset-4 hover:underline"
                        >
                          Open
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
