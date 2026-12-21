import Image from "next/image";
import { BackButton } from "@/components/back-button";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageNotice, firstParam } from "@/components/page-notice";
import { requireWorkingBranch } from "@/lib/auth/session";
import { canViewAudit } from "@/lib/domain/access";
import {
  addVariantAction,
  deleteProductImageAction,
  deleteVariantAction,
  updateLeadTimeAction,
  updateProductAction,
  updateVariantAction,
  uploadProductImageAction,
} from "@/lib/catalog/actions";
import { query } from "@/lib/db/server";
import { RecipeEditor } from "./recipe-editor";

export const instant = false;

interface ProductRow {
  id: string;
  category_id: string;
  product_no: number;
  name: string;
  slug: string;
  short_desc: string | null;
  description: string | null;
  is_visible_online: boolean;
  is_available_in_pos: boolean;
  is_customizable: boolean;
  is_addon: boolean;
  lead_time_hours: number;
  available_from: string | null;
  available_to: string | null;
  status: string;
  tags: string[];
  is_sold_out: boolean;
  category_code: string;
  category_name: string;
}

interface VariantRow {
  id: string;
  variant_no: number;
  sku: string;
  name: string;
  price: string;
  price_max: string | null;
  misc_cost: string;
  manual_unit_cost: string | null;
  sort_order: number;
  is_active: boolean;
}

export default async function ProductDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  if (!canViewAudit(staff.roles)) redirect("/staff");
  const { id } = await params;
  const queryParams = await searchParams;

  const productResult = await query<ProductRow>(
    `select p.*, c.code as category_code, c.name as category_name
     from products p join categories c on c.id = p.category_id
     where p.id = $1`,
    [id],
  );
  const product = productResult.rows[0];
  if (!product) notFound();

  const [imagesResult, variantsResult, materialsResult, recipesResult, settingsResult, stockResult] =
    await Promise.all([
    query<{ id: string; path_full: string; alt: string | null; is_primary: boolean }>(
      `select id, path_full, alt, is_primary from product_images
       where product_id = $1 order by is_primary desc, sort_order, created_at`,
      [id],
    ),
    query<VariantRow>(
      `select id, variant_no, sku, name, price, price_max, misc_cost, manual_unit_cost,
              sort_order, is_active
       from product_variants where product_id = $1
       order by sort_order, variant_no`,
      [id],
    ),
    query<{ id: string; name: string; stock_unit: string; unit_cost: string }>(
      `select id, name, stock_unit, unit_cost from materials
       where is_active order by name`,
    ),
    query<{ variant_id: string; material_id: string; quantity: string }>(
      `select variant_id, material_id, quantity from recipe_items
       where variant_id in (select id from product_variants where product_id = $1)`,
      [id],
    ),
    query<{ value: string | number }>(
      `select value from settings where key = 'low_margin_threshold_pct'`,
    ),
    query<{
      variant_id: string;
      in_stock_units: number;
      produced_total: number;
      sold_units: number;
      wasted_units: number;
      counted_on_hand: string;
    }>(
      `select v.id as variant_id,
              (select count(*)::int from product_units pu
                where pu.branch_id = $2 and pu.variant_id = v.id and pu.status = 'in_stock') as in_stock_units,
              (select count(*)::int from product_units pu
                where pu.branch_id = $2 and pu.variant_id = v.id) as produced_total,
              (select count(*)::int from product_units pu
                where pu.branch_id = $2 and pu.variant_id = v.id and pu.status = 'sold') as sold_units,
              (select count(*)::int from product_units pu
                where pu.branch_id = $2 and pu.variant_id = v.id and pu.status = 'wasted') as wasted_units,
              coalesce((select sum(fm.qty) from finished_movements fm
                         where fm.branch_id = $2 and fm.variant_id = v.id
                           and fm.product_unit_id is null), 0)::text as counted_on_hand
         from product_variants v
        where v.product_id = $1
        order by v.sort_order, v.variant_no`,
      [id, branch.id],
    ),
  ]);
  const stockByVariant = new Map(stockResult.rows.map((row) => [row.variant_id, row]));

  const variants = variantsResult.rows;
  const images = imagesResult.rows;
  const materials = materialsResult.rows.map((m) => ({
    id: m.id,
    name: m.name,
    stockUnit: m.stock_unit,
    unitCost: Number(m.unit_cost),
  }));
  const recipesByVariant = new Map<string, { materialId: string; quantity: number }[]>();
  for (const item of recipesResult.rows) {
    const list = recipesByVariant.get(item.variant_id) ?? [];
    list.push({ materialId: item.material_id, quantity: Number(item.quantity) });
    recipesByVariant.set(item.variant_id, list);
  }
  const threshold = Number(settingsResult.rows[0]?.value ?? 40) || 40;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <BackButton href="/admin/products" label="Catalog" />
          <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight">
            {product.name}
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="font-mono">
              {product.category_code} #{product.product_no}
            </span>
            <Badge variant={product.status === "active" ? "default" : "outline"}>
              {product.status}
            </Badge>
            {product.is_addon ? <Badge variant="secondary">Add-on</Badge> : null}
            {product.is_sold_out ? <Badge variant="destructive">Sold out</Badge> : null}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/staff/display"
            className="inline-flex min-h-10 items-center rounded-lg border border-border bg-background px-3 text-sm font-semibold hover:bg-muted"
          >
            Production &amp; stock
          </Link>
          <Link
            href={`/print/sku-labels?product=${product.id}`}
            className="inline-flex min-h-10 items-center rounded-lg border border-border bg-background px-3 text-sm font-medium hover:bg-muted"
          >
            Print variant SKU labels
          </Link>
        </div>
      </div>

      <PageNotice notice={firstParam(queryParams.notice)} error={firstParam(queryParams.error)} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Product settings</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={updateProductAction} className="flex flex-col gap-4">
            <input type="hidden" name="id" value={product.id} />
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <label htmlFor="p-name" className="text-xs font-medium text-muted-foreground">
                  Name
                </label>
                <input
                  id="p-name"
                  name="name"
                  defaultValue={product.name}
                  required
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="p-slug" className="text-xs font-medium text-muted-foreground">
                  Slug
                </label>
                <input
                  id="p-slug"
                  name="slug"
                  defaultValue={product.slug}
                  required
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="p-status" className="text-xs font-medium text-muted-foreground">
                  Status
                </label>
                <select
                  id="p-status"
                  name="status"
                  defaultValue={product.status}
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                >
                  <option value="draft">Draft</option>
                  <option value="active">Active</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="p-tags" className="text-xs font-medium text-muted-foreground">
                  Tags (comma-separated)
                </label>
                <input
                  id="p-tags"
                  name="tags"
                  defaultValue={(product.tags ?? []).join(", ")}
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="p-short" className="text-xs font-medium text-muted-foreground">
                  Short description
                </label>
                <input
                  id="p-short"
                  name="short_desc"
                  defaultValue={product.short_desc ?? ""}
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="p-lead" className="text-xs font-medium text-muted-foreground">
                  Lead time (hours)
                </label>
                <input
                  id="p-lead"
                  name="lead_time_hours"
                  type="number"
                  min={0}
                  defaultValue={product.lead_time_hours}
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="p-from" className="text-xs font-medium text-muted-foreground">
                  Available from
                </label>
                <input
                  id="p-from"
                  name="available_from"
                  type="date"
                  defaultValue={product.available_from ?? ""}
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="p-to" className="text-xs font-medium text-muted-foreground">
                  Available to
                </label>
                <input
                  id="p-to"
                  name="available_to"
                  type="date"
                  defaultValue={product.available_to ?? ""}
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="p-desc" className="text-xs font-medium text-muted-foreground">
                Description
              </label>
              <textarea
                id="p-desc"
                name="description"
                rows={3}
                defaultValue={product.description ?? ""}
                className="rounded-lg border border-input bg-background px-2 py-1.5 text-sm"
              />
            </div>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="is_visible_online"
                  defaultChecked={product.is_visible_online}
                  className="size-4 accent-primary"
                />
                Visible online
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="is_available_in_pos"
                  defaultChecked={product.is_available_in_pos}
                  className="size-4 accent-primary"
                />
                Available in POS
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="is_customizable"
                  defaultChecked={product.is_customizable}
                  className="size-4 accent-primary"
                />
                Customizable
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="is_addon"
                  defaultChecked={product.is_addon}
                  className="size-4 accent-primary"
                />
                Add-on product
              </label>
            </div>
            <div>
              <button
                type="submit"
                className="h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
              >
                Save product
              </button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Images ({images.length})</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {images.length > 0 ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {images.map((image) => (
                <div key={image.id} className="flex flex-col gap-2 rounded-xl border border-border p-2">
                  <Image
                    src={`/api/files/${image.path_full}`}
                    alt={image.alt ?? product.name}
                    width={240}
                    height={240}
                    unoptimized
                    className="aspect-square w-full rounded-lg object-cover"
                  />
                  <div className="flex items-center justify-between gap-2">
                    {image.is_primary ? <Badge variant="secondary">Primary</Badge> : <span />}
                    <form action={deleteProductImageAction}>
                      <input type="hidden" name="image_id" value={image.id} />
                      <input type="hidden" name="product_id" value={product.id} />
                      <button
                        type="submit"
                        className="text-xs text-destructive underline-offset-4 hover:underline"
                      >
                        Remove
                      </button>
                    </form>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No images uploaded yet.</p>
          )}
          <form
            action={uploadProductImageAction}
            encType="multipart/form-data"
            className="grid gap-3 rounded-xl border border-border bg-muted/40 p-3 sm:grid-cols-4"
          >
            <input type="hidden" name="product_id" value={product.id} />
            <div className="flex flex-col gap-1 sm:col-span-2">
              <label htmlFor="product-image" className="text-xs font-medium text-muted-foreground">
                Upload image (JPG/PNG/WebP, ≤ 5 MB)
              </label>
              <input
                id="product-image"
                name="image"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                required
                className="text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="product-image-alt" className="text-xs font-medium text-muted-foreground">
                Alt text
              </label>
              <input
                id="product-image-alt"
                name="alt"
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col justify-end gap-2">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="is_primary" className="size-4 accent-primary" />
                Primary image
              </label>
              <button
                type="submit"
                className="h-9 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
              >
                Upload image
              </button>
            </div>
          </form>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between">
        <h2 className="font-heading text-lg font-semibold">Variants ({variants.length})</h2>
        <form action={updateLeadTimeAction} className="flex items-center gap-2">
          <input type="hidden" name="id" value={product.id} />
          <input type="hidden" name="return_to" value={`/admin/products/${product.id}`} />
          <label htmlFor="quick-lead" className="text-xs text-muted-foreground">
            Lead time (h)
          </label>
          <input
            id="quick-lead"
            name="lead_time_hours"
            type="number"
            min={0}
            defaultValue={product.lead_time_hours}
            className="h-8 w-16 rounded-lg border border-input bg-background px-2 text-sm"
          />
          <button
            type="submit"
            className="h-8 rounded-lg border border-border px-2.5 text-xs font-medium hover:bg-muted"
          >
            Update
          </button>
        </form>
      </div>

      {variants.map((variant) => {
        const stock = stockByVariant.get(variant.id);
        return (
        <Card key={variant.id} id={`variant-${variant.id}`}>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2 text-base">
              <span className="font-mono text-sm">{variant.sku}</span>
              <span>{variant.name}</span>
              {!variant.is_active ? <Badge variant="outline">Inactive</Badge> : null}
              {product.is_addon ? (
                <Badge variant="secondary">
                  {Number(stock?.counted_on_hand ?? 0)} counted on hand at {branch.code}
                </Badge>
              ) : (
                <>
                  <Badge variant="secondary">
                    {stock?.in_stock_units ?? 0} in stock at {branch.code}
                  </Badge>
                  <Badge variant="outline">
                    {stock?.produced_total ?? 0} made · {stock?.sold_units ?? 0} sold
                    {Number(stock?.wasted_units ?? 0) > 0
                      ? ` · ${stock?.wasted_units} wasted`
                      : ""}
                  </Badge>
                </>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <form action={updateVariantAction} className="grid gap-3 sm:grid-cols-4">
              <input type="hidden" name="variant_id" value={variant.id} />
              <input type="hidden" name="product_id" value={product.id} />
              <div className="flex flex-col gap-1 sm:col-span-2">
                <label
                  htmlFor={`v-name-${variant.id}`}
                  className="text-xs font-medium text-muted-foreground"
                >
                  Variant name
                </label>
                <input
                  id={`v-name-${variant.id}`}
                  name="name"
                  defaultValue={variant.name}
                  required
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label
                  htmlFor={`v-price-${variant.id}`}
                  className="text-xs font-medium text-muted-foreground"
                >
                  Price (₱)
                </label>
                <input
                  id={`v-price-${variant.id}`}
                  name="price"
                  type="number"
                  min={0}
                  step="0.01"
                  defaultValue={variant.price}
                  required
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label
                  htmlFor={`v-max-${variant.id}`}
                  className="text-xs font-medium text-muted-foreground"
                >
                  Max price (optional)
                </label>
                <input
                  id={`v-max-${variant.id}`}
                  name="price_max"
                  type="number"
                  min={0}
                  step="0.01"
                  defaultValue={variant.price_max ?? ""}
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label
                  htmlFor={`v-misc-${variant.id}`}
                  className="text-xs font-medium text-muted-foreground"
                >
                  Misc cost (₱)
                </label>
                <input
                  id={`v-misc-${variant.id}`}
                  name="misc_cost"
                  type="number"
                  min={0}
                  step="0.01"
                  defaultValue={variant.misc_cost}
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label
                  htmlFor={`v-manual-${variant.id}`}
                  className="text-xs font-medium text-muted-foreground"
                >
                  Manual unit cost (add-ons)
                </label>
                <input
                  id={`v-manual-${variant.id}`}
                  name="manual_unit_cost"
                  type="number"
                  min={0}
                  step="0.01"
                  defaultValue={variant.manual_unit_cost ?? ""}
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label
                  htmlFor={`v-sort-${variant.id}`}
                  className="text-xs font-medium text-muted-foreground"
                >
                  Sort order
                </label>
                <input
                  id={`v-sort-${variant.id}`}
                  name="sort_order"
                  type="number"
                  defaultValue={variant.sort_order}
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
              <div className="flex items-end gap-3">
                <label className="flex h-9 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="is_active"
                    defaultChecked={variant.is_active}
                    className="size-4 accent-primary"
                  />
                  Active
                </label>
                <button
                  type="submit"
                  className="h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
                >
                  Save variant
                </button>
              </div>
            </form>

            <RecipeEditor
              variantId={variant.id}
              productId={product.id}
              isAddon={product.is_addon}
              price={Number(variant.price)}
              miscCost={Number(variant.misc_cost)}
              manualUnitCost={
                variant.manual_unit_cost === null ? null : Number(variant.manual_unit_cost)
              }
              materials={materials}
              initialRecipe={recipesByVariant.get(variant.id) ?? []}
              lowMarginThreshold={threshold}
            />

            {variants.length > 1 ? (
              <form action={deleteVariantAction}>
                <input type="hidden" name="variant_id" value={variant.id} />
                <input type="hidden" name="product_id" value={product.id} />
                <button
                  type="submit"
                  className="text-xs text-destructive underline-offset-4 hover:underline"
                >
                  Delete variant
                </button>
              </form>
            ) : null}
          </CardContent>
        </Card>
        );
      })}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Add variant</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={addVariantAction} className="grid gap-3 sm:grid-cols-4">
            <input type="hidden" name="product_id" value={product.id} />
            <div className="flex flex-col gap-1">
              <label htmlFor="new-v-name" className="text-xs font-medium text-muted-foreground">
                Name
              </label>
              <input
                id="new-v-name"
                name="variant_name"
                required
                placeholder="1 doz"
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="new-v-price" className="text-xs font-medium text-muted-foreground">
                Price (₱)
              </label>
              <input
                id="new-v-price"
                name="price"
                type="number"
                min={0}
                step="0.01"
                required
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="new-v-max" className="text-xs font-medium text-muted-foreground">
                Max price
              </label>
              <input
                id="new-v-max"
                name="price_max"
                type="number"
                min={0}
                step="0.01"
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="new-v-misc" className="text-xs font-medium text-muted-foreground">
                Misc cost
              </label>
              <input
                id="new-v-misc"
                name="misc_cost"
                type="number"
                min={0}
                step="0.01"
                defaultValue={0}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="new-v-manual" className="text-xs font-medium text-muted-foreground">
                Manual unit cost
              </label>
              <input
                id="new-v-manual"
                name="manual_unit_cost"
                type="number"
                min={0}
                step="0.01"
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="new-v-sort" className="text-xs font-medium text-muted-foreground">
                Sort order
              </label>
              <input
                id="new-v-sort"
                name="sort_order"
                type="number"
                defaultValue={0}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex items-end sm:col-span-2">
              <button
                type="submit"
                className="h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
              >
                Add variant
              </button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
