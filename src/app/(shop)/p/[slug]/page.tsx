import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { MessageCircle } from "lucide-react";

import { ProductCard } from "@/components/shop/product-card";
import { ProductDetailClient } from "./product-detail-client";
import { loadProductDetail, loadRelatedProducts } from "@/lib/shop/products";
import { readStorefrontContext } from "@/lib/storefront/data";
import { serverEnv } from "@/lib/env";

export const instant = false;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const detail = await loadProductDetail(decodeURIComponent(slug));
  if (!detail) return { title: "Product" };
  const { product, images } = detail;
  const site = serverEnv.siteUrl.replace(/\/$/, "");
  const imagePath = images[0]?.path_full ?? product.image_path;
  const imageUrl = imagePath ? `${site}/api/files/${imagePath}` : `${site}/brand/shoppinher-logo.jpg`;
  const title = product.name;
  const description = product.short_desc ?? product.description ?? undefined;
  return {
    title,
    description,
    alternates: { canonical: `${site}/p/${product.slug}` },
    openGraph: {
      title: `${title} · Shoppinher`,
      description,
      type: "website",
      url: `${site}/p/${product.slug}`,
      images: [{ url: imageUrl, alt: product.name }],
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} · Shoppinher`,
      description,
      images: [imageUrl],
    },
  };
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  const { slug } = await params;
  const [{ settings, profile }, detail] = await Promise.all([
    readStorefrontContext(),
    loadProductDetail(decodeURIComponent(slug)),
  ]);
  if (settings.mode === "coming_soon") redirect("/");
  if (!detail) notFound();

  const related = await loadRelatedProducts(detail.product, 4);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <nav className="mb-4 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <Link href="/" className="hover:text-brand-plum">Home</Link>
        <span>/</span>
        <Link href="/shop" className="hover:text-brand-plum">Shop</Link>
        <span>/</span>
        <Link href={`/shop?category=${detail.product.category_slug}`} className="hover:text-brand-plum">
          {detail.product.category_name}
        </Link>
        <span>/</span>
        <span className="text-foreground">{detail.product.name}</span>
      </nav>

      <ProductDetailClient
        product={detail.product}
        images={detail.images}
        variants={detail.variants}
        addons={detail.addons}
        canOrder={settings.mode === "ordering"}
        customOrdersEnabled={settings.customOrdersEnabled}
        facebookUrl={profile.facebookUrl}
      />

      {related.length > 0 ? (
        <section className="mt-12">
          <h2 className="font-heading text-2xl font-semibold tracking-tight">You may also like</h2>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {related.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                canOrder={settings.mode === "ordering"}
              />
            ))}
          </div>
        </section>
      ) : null}

      <div className="mt-8 rounded-2xl border border-border bg-muted px-4 py-4 text-sm text-muted-foreground sm:flex sm:items-center sm:justify-between">
        <p>Need a custom design or bulk order?</p>
        <a
          href={profile.facebookUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 font-semibold text-primary-foreground sm:mt-0"
        >
          <MessageCircle className="size-4" aria-hidden="true" />
          Message us on Facebook
        </a>
      </div>
    </div>
  );
}
