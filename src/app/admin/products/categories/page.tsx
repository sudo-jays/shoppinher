import Link from "next/link";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageNotice, firstParam } from "@/components/page-notice";
import { requireOwner } from "@/lib/auth/session";
import { createCategoryAction, updateCategoryAction } from "@/lib/catalog/actions";
import { query } from "@/lib/db/server";

export const instant = false;

interface CategoryRow {
  id: string;
  code: string;
  name: string;
  slug: string;
  description: string | null;
  sort_order: number;
  is_visible_online: boolean;
  archived_at: Date | string | null;
  product_count: string;
}

export default async function CategoriesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireOwner();
  const params = await searchParams;
  const { rows } = await query<CategoryRow>(
    `select c.id, c.code, c.name, c.slug, c.description, c.sort_order,
            c.is_visible_online, c.archived_at,
            (select count(*) from products p where p.category_id = c.id) as product_count
     from categories c
     order by c.sort_order, c.code`,
  );

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div>
        <Link
          href="/admin/products"
          className="text-sm text-brand-plum underline-offset-4 hover:underline"
        >
          ← Catalog
        </Link>
        <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight">Categories</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          2-letter category codes (reserved: SH, DL, PU, PY, CA, TR). Codes are immutable once
          created because SKUs include them.
        </p>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">New category</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={createCategoryAction} className="grid gap-3 sm:grid-cols-6">
            <div className="flex flex-col gap-1">
              <label htmlFor="cat-code" className="text-xs font-medium text-muted-foreground">
                Code
              </label>
              <input
                id="cat-code"
                name="code"
                required
                maxLength={2}
                pattern="[A-Za-z]{2}"
                placeholder="FF"
                className="h-9 rounded-lg border border-input bg-background px-2 font-mono text-sm uppercase"
              />
            </div>
            <div className="flex flex-col gap-1 sm:col-span-2">
              <label htmlFor="cat-name" className="text-xs font-medium text-muted-foreground">
                Name
              </label>
              <input
                id="cat-name"
                name="name"
                required
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="cat-slug" className="text-xs font-medium text-muted-foreground">
                Slug (optional)
              </label>
              <input
                id="cat-slug"
                name="slug"
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="cat-sort" className="text-xs font-medium text-muted-foreground">
                Sort
              </label>
              <input
                id="cat-sort"
                name="sort_order"
                type="number"
                defaultValue={0}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex items-end gap-2">
              <label className="flex h-9 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="is_visible_online"
                  defaultChecked
                  className="size-4 accent-primary"
                />
                Online
              </label>
            </div>
            <div className="sm:col-span-5">
              <label htmlFor="cat-desc" className="text-xs font-medium text-muted-foreground">
                Description (optional)
              </label>
              <input
                id="cat-desc"
                name="description"
                className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                className="h-9 w-full rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
              >
                Add category
              </button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Categories ({rows.length})</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-2 py-2 font-medium">Code</th>
                  <th className="px-2 py-2 font-medium">Name / slug</th>
                  <th className="px-2 py-2 font-medium">Sort</th>
                  <th className="px-2 py-2 font-medium">Visible</th>
                  <th className="px-2 py-2 font-medium">Products</th>
                  <th className="px-2 py-2 font-medium text-right">Save</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((category) => (
                  <tr key={category.id} className="border-b border-border/70 last:border-0">
                    <td className="px-2 py-3 font-mono font-semibold">{category.code}</td>
                    <td className="px-2 py-3">
                      <form
                        id={`cat-form-${category.id}`}
                        action={updateCategoryAction}
                        className="flex flex-wrap items-center gap-2"
                      >
                        <input type="hidden" name="id" value={category.id} />
                        <input
                          name="name"
                          defaultValue={category.name}
                          required
                          aria-label={`${category.code} name`}
                          className="h-9 w-40 rounded-lg border border-input bg-background px-2 text-sm"
                        />
                        <input
                          name="slug"
                          defaultValue={category.slug}
                          required
                          aria-label={`${category.code} slug`}
                          className="h-9 w-40 rounded-lg border border-input bg-background px-2 text-sm"
                        />
                        <input
                          name="description"
                          defaultValue={category.description ?? ""}
                          placeholder="description"
                          aria-label={`${category.code} description`}
                          className="h-9 w-48 rounded-lg border border-input bg-background px-2 text-sm"
                        />
                      </form>
                    </td>
                    <td className="px-2 py-3">
                      <input
                        form={`cat-form-${category.id}`}
                        name="sort_order"
                        type="number"
                        defaultValue={category.sort_order}
                        aria-label={`${category.code} sort order`}
                        className="h-9 w-16 rounded-lg border border-input bg-background px-2 text-sm"
                      />
                    </td>
                    <td className="px-2 py-3">
                      <input
                        form={`cat-form-${category.id}`}
                        type="checkbox"
                        name="is_visible_online"
                        defaultChecked={category.is_visible_online}
                        aria-label={`${category.code} visible online`}
                        className="size-4 accent-primary"
                      />
                    </td>
                    <td className="px-2 py-3 text-sm text-muted-foreground">
                      {category.product_count}
                    </td>
                    <td className="px-2 py-3 text-right">
                      <button
                        form={`cat-form-${category.id}`}
                        type="submit"
                        className="rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted"
                      >
                        Save
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
