import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { ProductCard } from "@/components/shop/product-card";
import {
  loadStoreTags,
  loadVisibleCategories,
  loadVisibleProducts,
} from "@/lib/shop/products";
import { readStorefrontSettings } from "@/lib/storefront/data";
import { ShopFilters } from "./shop-filters";

export const instant = false;

export const metadata = {
  title: "Shop flowers & gifts",
  description: "Browse handcrafted bouquets, dried arrangements, balloons and personalized gifts.",
};

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0]?.trim() ?? "";
  return typeof value === "string" ? value.trim() : "";
}

export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const params = await searchParams;
  const settings = await readStorefrontSettings();
  if (settings.mode === "coming_soon") redirect("/");

  const q = first(params.q);
  const categorySlug = first(params.category);
  const tag = first(params.tag);
  const minRaw = first(params.min);
  const maxRaw = first(params.max);
  const sort = first(params.sort) || "featured";
  const minPrice = minRaw && Number.isFinite(Number(minRaw)) ? Math.max(0, Number(minRaw)) : null;
  const maxPrice = maxRaw && Number.isFinite(Number(maxRaw)) ? Math.max(0, Number(maxRaw)) : null;

  const [categories, tags, products] = await Promise.all([
    loadVisibleCategories(),
    loadStoreTags(),
    loadVisibleProducts({
      categorySlug: categorySlug || null,
      q: q || null,
      tag: tag || null,
      minPrice,
      maxPrice,
      sort,
    }),
  ]);
  const activeCategory = categories.find((category) => category.slug === categorySlug);
  const canOrder = settings.mode === "ordering";

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="rounded-3xl bg-secondary px-5 py-6 sm:px-8 sm:py-8">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-plum">Shop</p>
        <h1 className="mt-1 font-heading text-3xl font-semibold tracking-tight sm:text-4xl">
          {activeCategory ? activeCategory.name : "Flowers & gifts for every occasion"}
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground sm:text-base">
          {activeCategory?.description ||
            "Handmade bouquets, dried arrangements, balloons and thoughtful add-ons. Choose your favorite and order online for pickup or delivery."}
        </p>
      </div>

      <div className="mt-5">
        <ShopFilters
          categories={categories.map((category) => ({
            id: category.id,
            name: category.name,
            slug: category.slug,
          }))}
          tags={tags}
          initial={{
            q,
            category: categorySlug,
            tag,
            min: minRaw,
            max: maxRaw,
            sort,
          }}
        />
      </div>

      <div className="mt-5 flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {products.length} {products.length === 1 ? "product" : "products"}
          {q ? ` for “${q}”` : ""}
        </p>
        {!canOrder ? (
          <Link href="/contact" className="text-xs font-semibold text-brand-plum hover:underline">
            Order via Messenger
          </Link>
        ) : null}
      </div>

      {products.length === 0 ? (
        <div className="mt-6 flex flex-col items-center rounded-2xl border border-border bg-card px-6 py-12 text-center shadow-sm">
          <p className="font-heading text-xl font-semibold">No products found</p>
          <p className="mt-2 max-w-sm text-sm text-muted-foreground">
            Try a different search, category or price range. We can also create a custom arrangement
            for you.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Link
              href="/shop"
              className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
            >
              Clear filters
            </Link>
            <Link
              href="/contact"
              className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm font-semibold"
            >
              Contact us
            </Link>
          </div>
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
          {products.map((product) => (
            <ProductCard key={product.id} product={product} canOrder={canOrder} />
          ))}
        </div>
      )}
    </div>
  );
}
