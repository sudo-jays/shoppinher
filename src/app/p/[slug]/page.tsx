import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { MessageCircle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { query } from "@/lib/db/server";
import { formatPriceRange } from "@/lib/domain/costing";
import { readSettings, readShopProfile, settingString } from "@/lib/settings/read";

export const instant = false;

interface ProductDetail {
  id: string;
  slug: string;
  name: string;
  short_desc: string | null;
  description: string | null;
  is_addon: boolean;
  is_customizable: boolean;
  is_sold_out: boolean;
  category_name: string;
  category_slug: string;
  image_path: string | null;
}

async function getProduct(slug: string) {
  const { rows } = await query<ProductDetail>(
    `select p.id, p.slug, p.name, p.short_desc, p.description, p.is_addon,
            p.is_customizable, p.is_sold_out,
            c.name as category_name, c.slug as category_slug,
            (select pi.path_full from product_images pi
             where pi.product_id = p.id order by pi.is_primary desc, pi.sort_order limit 1) as image_path
     from products p
     join categories c on c.id = p.category_id
     where p.slug = $1 and p.status = 'active' and p.is_visible_online
       and c.is_visible_online and c.archived_at is null`,
    [slug],
  );
  return rows[0] ?? null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProduct(decodeURIComponent(slug));
  if (!product) return { title: "Product" };
  return {
    title: product.name,
    description: product.short_desc ?? product.description ?? undefined,
    openGraph: {
      title: product.name,
      description: product.short_desc ?? product.description ?? undefined,
      type: "website",
    },
  };
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  const { slug } = await params;
  const product = await getProduct(decodeURIComponent(slug));
  if (!product) notFound();

  const [variantsResult, settings] = await Promise.all([
    query<{
      id: string;
      sku: string;
      name: string;
      price: string;
      price_max: string | null;
      is_active: boolean;
    }>(
      `select id, sku, name, price, price_max, is_active
       from product_variants where product_id = $1 and is_active
       order by sort_order, variant_no`,
      [product.id],
    ),
    readSettings(),
  ]);
  const profile = await readShopProfile();
  const mode = settingString(settings, "storefront_mode", "coming_soon");
  const backHref = mode === "coming_soon" ? "/" : `/?category=${product.category_slug}`;

  return (
    <main className="flex flex-1 flex-col bg-background">
      <div aria-hidden="true" className="h-1 w-full bg-brand-gradient" />
      <header className="border-b border-border bg-background">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <Link href={backHref} className="text-sm text-brand-plum underline-offset-4 hover:underline">
            ← Back
          </Link>
          <p className="truncate font-heading text-sm font-semibold">{profile.name}</p>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-5">
        <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-border bg-secondary">
          {product.image_path ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`/api/files/${product.image_path}`}
              alt={product.name}
              className="size-full object-cover"
            />
          ) : (
            <div className="flex size-full items-center justify-center">
              <Image
                src="/brand/shoppinher-logo.jpg"
                alt=""
                width={160}
                height={160}
                unoptimized
                className="size-24 rounded-full object-cover opacity-60"
              />
            </div>
          )}
          <div className="absolute left-3 top-3 flex gap-1">
            {product.is_sold_out ? <Badge variant="destructive">Sold out</Badge> : null}
            {product.is_addon ? <Badge variant="secondary">Add-on</Badge> : null}
            {product.is_customizable ? <Badge variant="outline">Customizable</Badge> : null}
          </div>
        </div>

        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-brand-plum">
            {product.category_name}
          </p>
          <h1 className="mt-1 font-heading text-3xl font-semibold tracking-tight">
            {product.name}
          </h1>
          {product.short_desc ? (
            <p className="mt-2 text-base text-muted-foreground">{product.short_desc}</p>
          ) : null}
        </div>

        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-sm font-semibold">Sizes &amp; prices</p>
          <ul className="mt-2 flex flex-col divide-y divide-border/70">
            {variantsResult.rows.map((variant) => (
              <li key={variant.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <div>
                  <p className="font-medium">{variant.name}</p>
                  <p className="font-mono text-[11px] text-muted-foreground">{variant.sku}</p>
                </div>
                <p className="font-semibold text-brand-plum-strong">
                  {formatPriceRange(Number(variant.price), variant.price_max === null ? null : Number(variant.price_max))}
                </p>
              </li>
            ))}
          </ul>
        </div>

        {product.description ? (
          <div className="text-sm leading-relaxed text-muted-foreground whitespace-pre-wrap">
            {product.description}
          </div>
        ) : null}

        <a
          href={profile.facebookUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-primary px-5 text-base font-medium text-primary-foreground hover:bg-primary-hover"
        >
          <MessageCircle className="size-5" aria-hidden="true" />
          Order via Messenger
        </a>
        <p className="text-center text-xs text-muted-foreground">
          Online ordering is coming soon. Mention the product and size when you message us.
        </p>
      </div>
    </main>
  );
}
