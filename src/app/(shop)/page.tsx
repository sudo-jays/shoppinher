import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { ArrowRight, Gift, HeartHandshake, MessageCircle, Sparkles, Truck } from "lucide-react";

import { ProductCard } from "@/components/shop/product-card";
import { buttonVariants } from "@/components/ui/button";
import {
  loadFeaturedProducts,
  loadStoreTags,
  loadVisibleCategories,
  loadVisibleProducts,
} from "@/lib/shop/products";
import { readStorefrontContext } from "@/lib/storefront/data";
import { cn } from "@/lib/utils";

export const instant = false;

export const metadata = {
  title: "Shoppinher — Floral crafts & personalized gifts",
  description:
    "Handcrafted bouquets, dried arrangements, balloons and personalized gifts in Roxas City, Capiz. Order online for pickup or delivery.",
};

const OFFERINGS = ["Bouquets", "Dried arrangements", "Balloons", "Personalized gifts"];

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  await connection();
  const params = await searchParams;
  if (typeof params.category === "string" && params.category.trim()) {
    redirect(`/shop?category=${encodeURIComponent(params.category.trim())}`);
  }
  const [{ settings, profile }, categories, featured, allProducts, tags] = await Promise.all([
    readStorefrontContext(),
    loadVisibleCategories(),
    loadFeaturedProducts(),
    loadVisibleProducts(),
    loadStoreTags(),
  ]);

  if (settings.mode === "coming_soon") {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col items-center px-4 py-14 text-center sm:py-20">
        <div className="rounded-full bg-brand-gradient p-[3px] shadow-sm">
          <div className="rounded-full bg-white p-1.5">
            <Image
              src="/brand/shoppinher-logo.jpg"
              alt=""
              width={160}
              height={160}
              unoptimized
              priority
              className="size-24 rounded-full object-cover sm:size-32"
            />
          </div>
        </div>
        <h1 className="mt-8 font-heading text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
          {profile.name}
        </h1>
        <p className="mt-4 max-w-md text-base text-muted-foreground text-balance sm:text-lg">
          Floral crafts &amp; personalized gifts — Roxas City, Capiz
        </p>
        <ul className="mt-6 flex flex-wrap justify-center gap-2 text-xs text-muted-foreground sm:text-sm">
          {OFFERINGS.map((item) => (
            <li key={item} className="rounded-full border border-border bg-background px-3 py-1">
              {item}
            </li>
          ))}
        </ul>
        <div className="mt-8 w-full rounded-2xl border border-border bg-muted px-5 py-5 sm:max-w-md sm:px-6 sm:py-6">
          <p className="flex items-center justify-center gap-2 text-sm font-medium text-brand-plum">
            <span aria-hidden="true" className="size-2 rounded-full bg-brand-gradient" />
            Online ordering is coming soon
          </p>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            We&apos;re putting the finishing touches on our online shop. For now, message us on
            Facebook to order.
          </p>
        </div>
        <a
          href={profile.facebookUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(buttonVariants({ size: "lg" }), "mt-6 min-h-12 w-full text-base sm:w-auto")}
        >
          <MessageCircle className="size-5" aria-hidden="true" />
          Message us on Facebook
        </a>
        {profile.address || profile.hours ? (
          <p className="mt-6 text-xs text-muted-foreground">
            {[profile.address, profile.hours].filter(Boolean).join(" · ")}
          </p>
        ) : null}
      </div>
    );
  }

  const canOrder = settings.mode === "ordering";
  const featuredList = featured.length > 0 ? featured : allProducts.slice(0, 4);
  const heroImage = featuredList[0]?.image_path ?? categories.find((c) => c.image_path)?.image_path;

  return (
    <div>
      <section className="relative overflow-hidden bg-surface">
        <div className="mx-auto grid max-w-6xl items-center gap-8 px-4 py-10 sm:px-6 sm:py-16 lg:grid-cols-[1.05fr_0.95fr]">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-plum">
              {settings.heroEyebrow}
            </p>
            <h1 className="mt-3 font-heading text-4xl font-semibold tracking-tight text-balance sm:text-5xl lg:text-6xl">
              {settings.heroTitle}
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              {settings.heroSubtitle}
            </p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <Link
                href="/shop"
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-6 text-base font-semibold text-primary-foreground shadow-sm hover:bg-primary-hover"
              >
                {settings.heroCta}
                <ArrowRight className="size-5" aria-hidden="true" />
              </Link>
              <a
                href={profile.facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border bg-background px-6 text-base font-semibold hover:bg-secondary"
              >
                <MessageCircle className="size-5 text-brand-plum" aria-hidden="true" />
                Message us on Facebook
              </a>
            </div>
            <div className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground sm:text-sm">
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="size-4 text-brand-plum" aria-hidden="true" />
                Handmade daily
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Truck className="size-4 text-brand-plum" aria-hidden="true" />
                Pickup or delivery
              </span>
              <span className="inline-flex items-center gap-1.5">
                <HeartHandshake className="size-4 text-brand-plum" aria-hidden="true" />
                Friendly local shop
              </span>
            </div>
          </div>
          <div className="relative min-w-0">
            <div className="aspect-[4/3] overflow-hidden rounded-3xl border border-border bg-secondary shadow-sm sm:aspect-[5/4]">
              {heroImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`/api/files/${heroImage}`}
                  alt="Shoppinher floral arrangement"
                  className="size-full object-cover"
                />
              ) : (
                <div className="flex size-full items-center justify-center">
                  <Image
                    src="/brand/shoppinher-logo.jpg"
                    alt=""
                    width={180}
                    height={180}
                    unoptimized
                    className="size-32 rounded-full object-cover opacity-70"
                  />
                </div>
              )}
            </div>
            {canOrder ? (
              <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between gap-3 rounded-2xl border border-border bg-background/95 px-4 py-3 shadow-md backdrop-blur sm:left-auto sm:right-4 sm:w-64">
                <div>
                  <p className="text-xs text-muted-foreground">Ready to order?</p>
                  <p className="text-sm font-semibold">Pickup or delivery</p>
                </div>
                <Link
                  href="/shop"
                  className="inline-flex min-h-10 items-center rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground"
                >
                  Shop now
                </Link>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-brand-plum">Collections</p>
            <h2 className="mt-1 font-heading text-2xl font-semibold tracking-tight sm:text-3xl">
              Shop by category
            </h2>
          </div>
          <Link
            href="/shop"
            className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-brand-plum hover:underline"
          >
            View all products <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {categories.map((category) => (
            <Link
              key={category.id}
              href={`/shop?category=${category.slug}`}
              className="group relative flex min-h-28 flex-col justify-end overflow-hidden rounded-2xl border border-border bg-secondary p-4 shadow-sm transition-shadow hover:shadow-md"
            >
              {category.image_path ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/files/${category.image_path}`}
                    alt=""
                    className="absolute inset-0 size-full object-cover opacity-45 transition-transform duration-300 group-hover:scale-105 motion-reduce:transition-none"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-black/10 to-transparent" />
                </>
              ) : null}
              <div className="relative">
                <p className="font-heading text-base font-semibold text-white drop-shadow sm:text-lg">
                  {category.name}
                </p>
                <p className="text-xs text-white/85">{category.product_count} design(s)</p>
              </div>
            </Link>
          ))}
        </div>
        {tags.length > 0 ? (
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">Occasions:</span>
            {tags.slice(0, 10).map((tag) => (
              <Link
                key={tag}
                href={`/shop?tag=${encodeURIComponent(tag)}`}
                className="inline-flex min-h-9 items-center rounded-full border border-border bg-background px-3 text-xs font-medium text-foreground/80 hover:border-primary hover:text-brand-plum"
              >
                {tag}
              </Link>
            ))}
          </div>
        ) : null}
      </section>

      <section className="bg-surface py-8 sm:py-12">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-brand-plum">
                Featured
              </p>
              <h2 className="mt-1 font-heading text-2xl font-semibold tracking-tight sm:text-3xl">
                Thoughtful picks for someone special
              </h2>
            </div>
            <Link
              href="/shop?sort=featured"
              className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-brand-plum hover:underline"
            >
              Browse the shop <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
          {featuredList.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-border bg-background p-8 text-center text-sm text-muted-foreground">
              Products are being prepared. Message us on Facebook for custom orders.
            </div>
          ) : (
            <>
              <div
                aria-label="Featured products"
                className="-mx-4 mt-5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:thin] sm:mx-0 sm:gap-4 sm:px-0"
              >
                {featuredList.map((product) => (
                  <div
                    key={product.id}
                    className="w-[72%] shrink-0 snap-start sm:w-[45%] lg:w-[calc((100%-3rem)/4)]"
                  >
                    <ProductCard product={product} canOrder={canOrder} />
                  </div>
                ))}
              </div>
              {featuredList.length > 4 ? (
                <p className="mt-1 text-xs text-muted-foreground sm:hidden">
                  Swipe the featured row to see more.
                </p>
              ) : null}
            </>
          )}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <span className="inline-flex size-10 items-center justify-center rounded-full bg-secondary text-brand-plum">
              <Gift className="size-5" aria-hidden="true" />
            </span>
            <h3 className="mt-3 font-heading text-lg font-semibold">Pick your bouquet</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Browse designs, choose a size, and add a card message or special request.
            </p>
          </div>
          <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <span className="inline-flex size-10 items-center justify-center rounded-full bg-secondary text-brand-plum">
              <Truck className="size-5" aria-hidden="true" />
            </span>
            <h3 className="mt-3 font-heading text-lg font-semibold">Pickup or delivery</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Choose your branch, date and time slot. Delivery fees are confirmed by our staff.
            </p>
          </div>
          <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <span className="inline-flex size-10 items-center justify-center rounded-full bg-secondary text-brand-plum">
              <HeartHandshake className="size-5" aria-hidden="true" />
            </span>
            <h3 className="mt-3 font-heading text-lg font-semibold">Track every step</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Follow your order from payment to production and pickup or delivery.
            </p>
          </div>
        </div>
        <div className="mt-8 flex flex-col items-center gap-3 rounded-3xl bg-brand-gradient px-6 py-8 text-center text-white sm:px-10">
          <h2 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">
            Ready to make someone&apos;s day?
          </h2>
          <p className="max-w-xl text-sm text-white/90 sm:text-base">
            Order online for pickup or delivery, or message us for a custom arrangement.
          </p>
          <div className="mt-2 flex flex-wrap justify-center gap-3">
            <Link
              href="/shop"
              className="inline-flex min-h-12 items-center rounded-xl bg-white px-5 text-sm font-semibold text-brand-plum-strong shadow-sm hover:bg-white/90"
            >
              Shop the collection
            </Link>
            <a
              href={profile.facebookUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-12 items-center rounded-xl border border-white/50 bg-white/10 px-5 text-sm font-semibold text-white hover:bg-white/20"
            >
              Message us
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
