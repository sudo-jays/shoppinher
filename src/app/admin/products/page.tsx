import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageNotice, firstParam } from "@/components/page-notice";
import { requireOwner } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { formatPriceRange } from "@/lib/domain/costing";
import { toggleSoldOutAction } from "@/lib/catalog/actions";

export const instant = false;

interface ProductRow {
  id: string;
  name: string;
  slug: string;
  status: string;
  is_addon: boolean;
  is_featured_online: boolean;
  is_sold_out: boolean;
  is_visible_online: boolean;
  is_available_in_pos: boolean;
  lead_time_hours: number;
  category_code: string;
  category_name: string;
  skus: string[];
  variant_count: string;
  min_price: string;
  max_price: string;
}

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireOwner();
  const params = await searchParams;
  const { rows } = await query<ProductRow>(
    `select p.id, p.name, p.slug, p.status, p.is_addon, p.is_featured_online, p.is_sold_out,
            p.is_visible_online, p.is_available_in_pos, p.lead_time_hours,
            c.code as category_code, c.name as category_name,
            coalesce((select array_agg(v.sku order by v.sort_order, v.variant_no)
                      from product_variants v where v.product_id = p.id), '{}') as skus,
            (select count(*) from product_variants v where v.product_id = p.id) as variant_count,
            coalesce((select min(v.price) from product_variants v where v.product_id = p.id), 0) as min_price,
            coalesce((select max(coalesce(v.price_max, v.price)) from product_variants v where v.product_id = p.id), 0) as max_price
     from products p
     join categories c on c.id = p.category_id
     order by c.sort_order, c.code, p.product_no`,
  );

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">Catalog</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Product definitions: designs, variants, SKUs, recipes, prices and images. Available
            stock, labels and production are managed in the staff{" "}
            <Link href="/staff/production" className="text-brand-plum underline-offset-4 hover:underline">
              Production
            </Link>{" "}
            module.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/admin/products/categories"
            className="inline-flex min-h-11 items-center rounded-xl border border-border bg-background px-3.5 text-sm font-semibold hover:bg-secondary"
          >
            Categories
          </Link>
          <Link
            href="/print/sku-labels"
            className="inline-flex min-h-11 items-center rounded-xl border border-border bg-background px-3.5 text-sm font-semibold hover:bg-secondary"
          >
            Print variant labels
          </Link>
          <Link
            href="/admin/products/new"
            className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary-hover"
          >
            New product
          </Link>
        </div>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <Card>
        <CardHeader>
          <CardTitle>Products ({rows.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <div className="flex flex-col items-start gap-2 text-sm text-muted-foreground">
              <p>No products yet. Create a category and add your first product.</p>
              <Link
                href="/admin/products/new"
                className="text-brand-plum underline-offset-4 hover:underline"
              >
                Add a product
              </Link>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-2 py-2 font-medium">Product</th>
                    <th className="px-2 py-2 font-medium">Category</th>
                    <th className="px-2 py-2 font-medium">Variants / SKUs</th>
                    <th className="px-2 py-2 font-medium">Price</th>
                    <th className="px-2 py-2 font-medium">Status</th>
                    <th className="px-2 py-2 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((product) => (
                    <tr key={product.id} className="border-b border-border/70 last:border-0">
                      <td className="px-2 py-3">
                        <Link
                          href={`/admin/products/${product.id}`}
                          className="font-medium text-brand-plum-strong underline-offset-4 hover:underline"
                        >
                          {product.name}
                        </Link>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {product.is_addon ? <Badge variant="secondary">Add-on</Badge> : null}
                          {product.is_featured_online ? (
                            <Badge variant="default">Featured</Badge>
                          ) : null}
                          {product.is_sold_out ? (
                            <Badge variant="destructive">Sold out</Badge>
                          ) : null}
                          {!product.is_visible_online ? (
                            <Badge variant="outline">Hidden online</Badge>
                          ) : null}
                          {!product.is_available_in_pos ? (
                            <Badge variant="outline">Not in POS</Badge>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-2 py-3 text-xs">
                        <span className="font-mono">{product.category_code}</span>
                        <p className="text-muted-foreground">{product.category_name}</p>
                      </td>
                      <td className="px-2 py-3">
                        <p className="text-xs text-muted-foreground">
                          {product.variant_count} variant(s)
                        </p>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          {product.skus.slice(0, 3).join(", ")}
                          {product.skus.length > 3 ? "…" : ""}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-2 py-3">
                        {formatPriceRange(Number(product.min_price), Number(product.max_price))}
                      </td>
                      <td className="px-2 py-3">
                        <Badge variant={product.status === "active" ? "default" : "outline"}>
                          {product.status}
                        </Badge>
                        <p className="mt-1 text-xs text-muted-foreground">
                          lead {product.lead_time_hours}h
                        </p>
                      </td>
                      <td className="px-2 py-3">
                        <div className="flex items-center justify-end gap-2">
                          <form action={toggleSoldOutAction}>
                            <input type="hidden" name="id" value={product.id} />
                            <input
                              type="hidden"
                              name="sold_out"
                              value={product.is_sold_out ? "false" : "true"}
                            />
                            <input type="hidden" name="return_to" value="/admin/products" />
                            <button
                              type="submit"
                              className="rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-muted"
                            >
                              {product.is_sold_out ? "Mark available" : "Mark sold out"}
                            </button>
                          </form>
                          <Link
                            href={`/admin/products/${product.id}`}
                            className="text-sm font-medium text-brand-plum underline-offset-4 hover:underline"
                          >
                            Edit
                          </Link>
                        </div>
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
