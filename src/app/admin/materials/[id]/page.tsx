import { BackButton } from "@/components/back-button";
import { notFound, redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageNotice, firstParam } from "@/components/page-notice";
import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { canManageMaterials } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";
import { isLowStock } from "@/lib/domain/inventory";
import { recordMaterialMovementAction, updateMaterialAction } from "@/lib/inventory/actions";

export const instant = false;

interface MaterialDetail {
  id: string;
  category_id: string;
  name: string;
  stock_unit: string;
  purchase_unit: string;
  units_per_purchase: string;
  unit_cost: string;
  reorder_level: string;
  is_perishable: boolean;
  is_active: boolean;
  supplier_id: string | null;
  category_name: string;
}

function formatManila(value: Date | string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export default async function MaterialDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  if (!canManageMaterials(staff.roles)) redirect("/staff");
  const { id } = await params;
  const queryParams = await searchParams;

  const materialResult = await query<MaterialDetail>(
    `select m.*, mc.name as category_name
     from materials m join material_categories mc on mc.id = m.category_id
     where m.id = $1`,
    [id],
  );
  const material = materialResult.rows[0];
  if (!material) notFound();

  const [categoriesResult, suppliersResult, movementsResult, stockByBranchResult] =
    await Promise.all([
    query<{ id: string; name: string }>(
      `select id, name from material_categories order by sort_order, name`,
    ),
    query<{ id: string; name: string }>(
      `select id, name from suppliers order by name`,
    ),
    query<{
      id: string;
      type: string;
      qty: string;
      unit_cost: string | null;
      reason: string | null;
      occurred_at: Date | string;
      branch_code: string;
      created_by_email: string | null;
    }>(
      `select mm.id, mm.type, mm.qty, mm.unit_cost, mm.reason, mm.occurred_at,
              b.code as branch_code, sp.email as created_by_email
       from material_movements mm
       join branches b on b.id = mm.branch_id
       left join staff_profiles sp on sp.user_id = mm.created_by
       where mm.material_id = $1
       order by mm.occurred_at desc, mm.created_at desc
       limit 50`,
      [id],
    ),
    query<{ branch_id: string; code: string; name: string; on_hand: string }>(
      `select b.id as branch_id, b.code, b.name,
              coalesce(sum(mm.qty), 0) as on_hand
       from branches b
       left join material_movements mm on mm.branch_id = b.id and mm.material_id = $1
       where b.is_active
       group by b.id, b.code, b.name
       order by b.code`,
      [id],
    ),
  ]);

  const currentOnHand = Number(
    stockByBranchResult.rows.find((row) => row.branch_id === branch.id)?.on_hand ?? 0,
  );
  const reorderLevel = Number(material.reorder_level);
  const activeBranches = staff.branches.filter((b) => b.isActive);
  const notice = firstParam(queryParams.notice);
  const error = firstParam(queryParams.error);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div>
        <BackButton href="/admin/materials" label="Materials" />
        <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight">
          {material.name}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {material.category_name} ·{" "}
          {formatPeso(Number(material.unit_cost))} / {material.stock_unit}
        </p>
      </div>

      <PageNotice notice={notice} error={error} />

      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">On hand · {branch.code}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold">
              {currentOnHand} <span className="text-base">{material.stock_unit}</span>
            </p>
            {isLowStock(currentOnHand, reorderLevel) ? (
              <Badge variant="destructive" className="mt-2">
                Low stock (reorder at {reorderLevel})
              </Badge>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">Reorder at {reorderLevel}</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Purchase conversion</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <p className="font-medium">1 {material.purchase_unit}</p>
            <p className="text-muted-foreground">
              = {Number(material.units_per_purchase)} {material.stock_unit}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">All branches</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-1 text-sm">
            {stockByBranchResult.rows.map((row) => (
              <p key={row.branch_id} className="flex justify-between gap-2">
                <span className="font-mono text-xs">{row.code}</span>
                <span>
                  {Number(row.on_hand)} {material.stock_unit}
                </span>
              </p>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Record stock movement</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={recordMaterialMovementAction} className="grid gap-3 sm:grid-cols-4">
            <input type="hidden" name="material_id" value={material.id} />
            <div className="flex flex-col gap-1">
              <label htmlFor="mv-branch" className="text-xs font-medium text-muted-foreground">
                Branch
              </label>
              <select
                id="mv-branch"
                name="branch_id"
                defaultValue={branch.id}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              >
                {activeBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} · {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="mv-type" className="text-xs font-medium text-muted-foreground">
                Type
              </label>
              <select
                id="mv-type"
                name="type"
                defaultValue="opening"
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              >
                <option value="opening">Opening stock</option>
                <option value="adjustment">Adjustment (+/-)</option>
                <option value="wastage">Wastage (-)</option>
                <option value="return">Return (+)</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="mv-qty" className="text-xs font-medium text-muted-foreground">
                Quantity ({material.stock_unit})
              </label>
              <input
                id="mv-qty"
                name="qty"
                type="number"
                step="0.001"
                required
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="mv-reason" className="text-xs font-medium text-muted-foreground">
                Reason / note
              </label>
              <input
                id="mv-reason"
                name="reason"
                placeholder="Required for wastage/adjustment"
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="sm:col-span-4">
              <button
                type="submit"
                className="h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
              >
                Record movement
              </button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Ledger (last 50)</CardTitle>
        </CardHeader>
        <CardContent>
          {movementsResult.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No movements yet. Record an opening stock quantity to start tracking.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-2 py-2 font-medium">When</th>
                    <th className="px-2 py-2 font-medium">Branch</th>
                    <th className="px-2 py-2 font-medium">Type</th>
                    <th className="px-2 py-2 font-medium">Qty</th>
                    <th className="px-2 py-2 font-medium">Note</th>
                  </tr>
                </thead>
                <tbody>
                  {movementsResult.rows.map((movement) => (
                    <tr key={movement.id} className="border-b border-border/70 last:border-0">
                      <td className="whitespace-nowrap px-2 py-2 text-xs">
                        {formatManila(movement.occurred_at)}
                      </td>
                      <td className="px-2 py-2 font-mono text-xs">{movement.branch_code}</td>
                      <td className="px-2 py-2 text-xs">{movement.type}</td>
                      <td
                        className={`px-2 py-2 font-medium ${
                          Number(movement.qty) < 0 ? "text-destructive" : "text-success"
                        }`}
                      >
                        {Number(movement.qty) > 0 ? "+" : ""}
                        {Number(movement.qty)}
                      </td>
                      <td className="px-2 py-2 text-xs text-muted-foreground">
                        {movement.reason ?? "—"}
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
          <CardTitle className="text-base">Material settings</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={updateMaterialAction} className="grid gap-3 sm:grid-cols-4">
            <input type="hidden" name="id" value={material.id} />
            <div className="flex flex-col gap-1 sm:col-span-2">
              <label htmlFor="em-name" className="text-xs font-medium text-muted-foreground">
                Name
              </label>
              <input
                id="em-name"
                name="name"
                defaultValue={material.name}
                required
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="em-category" className="text-xs font-medium text-muted-foreground">
                Category
              </label>
              <select
                id="em-category"
                name="category_id"
                defaultValue={material.category_id}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              >
                {categoriesResult.rows.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="em-stock" className="text-xs font-medium text-muted-foreground">
                Stock unit
              </label>
              <input
                id="em-stock"
                name="stock_unit"
                defaultValue={material.stock_unit}
                required
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="em-purchase" className="text-xs font-medium text-muted-foreground">
                Purchase unit
              </label>
              <input
                id="em-purchase"
                name="purchase_unit"
                defaultValue={material.purchase_unit}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="em-units" className="text-xs font-medium text-muted-foreground">
                Units per purchase
              </label>
              <input
                id="em-units"
                name="units_per_purchase"
                type="number"
                min="0.001"
                step="0.001"
                defaultValue={material.units_per_purchase}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="em-cost" className="text-xs font-medium text-muted-foreground">
                Unit cost (₱)
              </label>
              <input
                id="em-cost"
                name="unit_cost"
                type="number"
                min={0}
                step="0.01"
                defaultValue={material.unit_cost}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="em-reorder" className="text-xs font-medium text-muted-foreground">
                Reorder level
              </label>
              <input
                id="em-reorder"
                name="reorder_level"
                type="number"
                min={0}
                step="0.001"
                defaultValue={material.reorder_level}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1 sm:col-span-2">
              <label htmlFor="em-supplier" className="text-xs font-medium text-muted-foreground">
                Supplier (optional)
              </label>
              <select
                id="em-supplier"
                name="supplier_id"
                defaultValue={material.supplier_id ?? ""}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              >
                <option value="">No default supplier</option>
                {suppliersResult.rows.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end gap-4 sm:col-span-2">
              <label className="flex h-9 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="is_perishable"
                  defaultChecked={material.is_perishable}
                  className="size-4 accent-primary"
                />
                Perishable
              </label>
              <label className="flex h-9 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="is_active"
                  defaultChecked={material.is_active}
                  className="size-4 accent-primary"
                />
                Active
              </label>
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                className="h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
              >
                Save material
              </button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
