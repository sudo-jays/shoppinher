"use client";

import Image from "next/image";
import Link from "next/link";
import { Plus, ShoppingBag } from "lucide-react";

import { useCart } from "@/components/shop/cart-provider";
import { Badge } from "@/components/ui/badge";
import { formatPriceRange } from "@/lib/domain/costing";
import type { StoreProduct } from "@/lib/shop/products";

export function ProductCard({
  product,
  canOrder = false,
}: {
  product: StoreProduct;
  canOrder?: boolean;
}) {
  const { addItem, openCart } = useCart();
  const minPrice = Number(product.min_price);
  const maxPrice = Number(product.max_price);

  const quickAdd = () => {
    if (!product.default_variant_id) return;
    addItem({
      variantId: product.default_variant_id,
      productId: product.id,
      slug: product.slug,
      productName: product.name,
      variantName: product.variant_count > 1 ? "Standard" : product.name,
      sku: "",
      unitPrice: minPrice,
      imagePath: product.image_path,
      qty: 1,
      addons: [],
      options: [],
      customizationNotes: null,
    });
    openCart();
  };

  return (
    <article className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition-shadow hover:shadow-md motion-reduce:transition-none">
      <Link href={`/p/${product.slug}`} className="relative block aspect-square overflow-hidden bg-secondary">
        {product.image_path ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/files/${product.image_path}`}
            alt={product.name}
            className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none"
            loading="lazy"
          />
        ) : (
          <div className="flex size-full items-center justify-center">
            <Image
              src="/brand/shoppinher-logo.jpg"
              alt=""
              width={120}
              height={120}
              unoptimized
              className="size-20 rounded-full object-cover opacity-50"
            />
          </div>
        )}
        <div className="absolute left-2.5 top-2.5 flex flex-wrap gap-1">
          {product.is_sold_out ? <Badge variant="destructive">Sold out</Badge> : null}
          {product.is_featured_online && !product.is_sold_out ? (
            <Badge variant="default">Featured</Badge>
          ) : null}
          {product.is_customizable ? <Badge variant="outline">Customizable</Badge> : null}
        </div>
      </Link>
      <div className="flex flex-1 flex-col p-3 sm:p-4">
        <p className="text-[11px] font-medium uppercase tracking-wide text-brand-plum">
          {product.category_name}
        </p>
        <Link href={`/p/${product.slug}`} className="mt-0.5">
          <h3 className="line-clamp-2 font-heading text-base font-semibold leading-snug hover:text-brand-plum-strong">
            {product.name}
          </h3>
        </Link>
        {product.short_desc ? (
          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{product.short_desc}</p>
        ) : null}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
          <p className="font-heading text-base font-semibold text-brand-plum-strong">
            {formatPriceRange(minPrice, maxPrice)}
          </p>
          {canOrder && !product.is_sold_out ? (
            product.variant_count === 1 ? (
              <button
                type="button"
                onClick={quickAdd}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
              >
                <Plus className="size-4" aria-hidden="true" />
                Add to cart
              </button>
            ) : (
              <Link
                href={`/p/${product.slug}`}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
              >
                <ShoppingBag className="size-4" aria-hidden="true" />
                Choose size
              </Link>
            )
          ) : null}
        </div>
      </div>
    </article>
  );
}
