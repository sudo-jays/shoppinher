import Image from "next/image";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { formatPriceRange } from "@/lib/domain/costing";
import type { StoreProduct } from "@/lib/shop/products";

export function ProductCard({ product }: { product: StoreProduct }) {
  return (
    <Link
      href={`/p/${product.slug}`}
      className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition-shadow hover:shadow-md"
    >
      <div className="relative aspect-square w-full overflow-hidden bg-brand-gradient/10">
        {product.image_path ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/files/${product.image_path}`}
            alt={product.name}
            className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="flex size-full items-center justify-center bg-secondary">
            <Image
              src="/brand/shoppinher-logo.jpg"
              alt=""
              width={120}
              height={120}
              unoptimized
              className="size-16 rounded-full object-cover opacity-60 sm:size-20"
            />
          </div>
        )}
        <div className="absolute left-2 top-2 flex flex-wrap gap-1">
          {product.is_sold_out ? <Badge variant="destructive">Sold out</Badge> : null}
          {product.is_addon ? <Badge variant="secondary">Add-on</Badge> : null}
          {product.is_customizable ? <Badge variant="outline">Customizable</Badge> : null}
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <p className="text-sm font-semibold leading-snug">{product.name}</p>
        {product.short_desc ? (
          <p className="line-clamp-2 text-xs text-muted-foreground">{product.short_desc}</p>
        ) : null}
        <p className="mt-auto pt-2 text-sm font-semibold text-brand-plum-strong">
          {formatPriceRange(Number(product.min_price), Number(product.max_price))}
        </p>
      </div>
    </Link>
  );
}
