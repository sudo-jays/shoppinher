import Link from "next/link";
import { BackButton } from "@/components/back-button";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageNotice, firstParam } from "@/components/page-notice";
import { requireOwner } from "@/lib/auth/session";
import { createProductAction } from "@/lib/catalog/actions";
import { query } from "@/lib/db/server";

export const instant = false;

export default async function NewProductPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireOwner();
  const params = await searchParams;
  const { rows: categories } = await query<{ id: string; code: string; name: string }>(
    `select id, code, name from categories where archived_at is null order by sort_order, code`,
  );

  return (
    <div className="mx-auto max-w-3xl">
      <BackButton href="/admin/products" label="Catalog" />
      <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight">New product</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Product numbers and SKUs are generated automatically from the category code.
      </p>

      <div className="mt-4">
        <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="text-base">Product details</CardTitle>
        </CardHeader>
        <CardContent>
          {categories.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Create a category first.{" "}
              <Link
                href="/admin/products/categories"
                className="text-brand-plum underline-offset-4 hover:underline"
              >
                Manage categories
              </Link>
            </p>
          ) : (
            <form action={createProductAction} className="flex flex-col gap-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <label htmlFor="p-category" className="text-xs font-medium text-muted-foreground">
                    Category
                  </label>
                  <select
                    id="p-category"
                    name="category_id"
                    required
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                  >
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.code} · {category.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="p-status" className="text-xs font-medium text-muted-foreground">
                    Status
                  </label>
                  <select
                    id="p-status"
                    name="status"
                    defaultValue="draft"
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                  >
                    <option value="draft">Draft</option>
                    <option value="active">Active</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="p-name" className="text-xs font-medium text-muted-foreground">
                    Product name
                  </label>
                  <input
                    id="p-name"
                    name="name"
                    required
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="p-slug" className="text-xs font-medium text-muted-foreground">
                    Slug (optional — generated from name)
                  </label>
                  <input
                    id="p-slug"
                    name="slug"
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="p-short" className="text-xs font-medium text-muted-foreground">
                  Short description
                </label>
                <input
                  id="p-short"
                  name="short_desc"
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="p-desc" className="text-xs font-medium text-muted-foreground">
                  Description
                </label>
                <textarea
                  id="p-desc"
                  name="description"
                  rows={3}
                  className="rounded-lg border border-input bg-background px-2 py-1.5 text-sm"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="p-lead"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    Lead time (hours)
                  </label>
                  <input
                    id="p-lead"
                    name="lead_time_hours"
                    type="number"
                    min={0}
                    defaultValue={0}
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="p-from"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    Available from (optional)
                  </label>
                  <input
                    id="p-from"
                    name="available_from"
                    type="date"
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="p-to" className="text-xs font-medium text-muted-foreground">
                    Available to (optional)
                  </label>
                  <input
                    id="p-to"
                    name="available_to"
                    type="date"
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="p-tags" className="text-xs font-medium text-muted-foreground">
                  Tags (comma-separated, e.g. Valentine&apos;s, Best seller)
                </label>
                <input
                  id="p-tags"
                  name="tags"
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>

              <div className="flex flex-wrap gap-4 text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    name="is_visible_online"
                    defaultChecked
                    className="size-4 accent-primary"
                  />
                  Visible online
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    name="is_available_in_pos"
                    defaultChecked
                    className="size-4 accent-primary"
                  />
                  Available in POS
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="is_customizable" className="size-4 accent-primary" />
                  Customizable
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    name="is_featured_online"
                    className="size-4 accent-primary"
                  />
                  Featured on storefront
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="is_addon" className="size-4 accent-primary" />
                  Add-on product (no recipe; manual/counted cost)
                </label>
              </div>

              <div className="rounded-xl border border-border bg-muted p-4">
                <p className="text-sm font-medium">First variant</p>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="p-variant-name"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      Variant name
                    </label>
                    <input
                      id="p-variant-name"
                      name="variant_name"
                      defaultValue="Standard"
                      required
                      className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="p-price" className="text-xs font-medium text-muted-foreground">
                      Price (₱)
                    </label>
                    <input
                      id="p-price"
                      name="price"
                      type="number"
                      min={0}
                      step="0.01"
                      required
                      className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                    />
                  </div>
                </div>
              </div>

              <div>
                <button
                  type="submit"
                  className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
                >
                  Create product
                </button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
