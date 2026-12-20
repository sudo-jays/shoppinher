import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { MessageCircle } from "lucide-react";

import { ProductCard } from "@/components/shop/product-card";
import { buttonVariants } from "@/components/ui/button";
import { loadVisibleCategories, loadVisibleProducts } from "@/lib/shop/products";
import { readSettings, readShopProfile, settingString } from "@/lib/settings/read";
import { cn } from "@/lib/utils";

const offerings = ["Bouquets", "Dried arrangements", "Balloons", "Personalized gifts"];

export default function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
          Loading Shoppinher…
        </div>
      }
    >
      <StorefrontHome searchParams={searchParams} />
    </Suspense>
  );
}

async function StorefrontHome({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  await connection();
  const settings = await readSettings();
  const mode = settingString(settings, "storefront_mode", "coming_soon");
  const profile = await readShopProfile();
  const params = await searchParams;
  const categorySlug =
    typeof params.category === "string" && params.category.trim() ? params.category.trim() : null;

  const [categories, products] = await Promise.all([
    loadVisibleCategories(),
    loadVisibleProducts(categorySlug),
  ]);
  const showCatalog = mode === "catalog_only" || mode === "ordering";

  if (!showCatalog) {
    return (
      <main className="flex flex-1 flex-col bg-background">
        <div aria-hidden="true" className="h-1 w-full bg-brand-gradient" />

        <section className="flex flex-1 items-center justify-center px-4 py-14 sm:px-6 sm:py-24">
          <div className="flex w-full max-w-xl flex-col items-center text-center">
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
              {offerings.map((item) => (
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
                We&apos;re putting the finishing touches on our online shop. For now, message us
                on Facebook to order.
              </p>
            </div>

            <div className="mt-6 flex w-full justify-center">
              <a
                href={profile.facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  buttonVariants({ size: "lg" }),
                  "min-h-12 w-full px-6 text-base sm:w-auto",
                )}
              >
                <MessageCircle className="size-5" aria-hidden="true" />
                Message us on Facebook
              </a>
            </div>
          </div>
        </section>

        <footer className="border-t border-border bg-muted/60">
          <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-sm text-muted-foreground sm:flex-row sm:px-6">
            <p>© {profile.name}</p>
            <div className="flex items-center gap-4">
              <p>Roxas City, Capiz</p>
              <Link href="/login" className="text-brand-plum underline-offset-4 hover:underline">
                Staff login
              </Link>
            </div>
          </div>
        </footer>
      </main>
    );
  }

  return (
    <main className="flex flex-1 flex-col bg-background">
      <div aria-hidden="true" className="h-1 w-full bg-brand-gradient" />

      <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link href="/" className="flex min-w-0 items-center gap-2">
            <Image
              src="/brand/shoppinher-logo.jpg"
              alt=""
              width={40}
              height={40}
              unoptimized
              className="size-9 rounded-full object-cover"
            />
            <div className="min-w-0">
              <p className="truncate font-heading text-base font-semibold leading-tight">
                {profile.name}
              </p>
              {profile.hours ? (
                <p className="truncate text-[11px] text-muted-foreground">{profile.hours}</p>
              ) : null}
            </div>
          </Link>
          <a
            href={profile.facebookUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
          >
            <MessageCircle className="size-4" aria-hidden="true" />
            Order via Messenger
          </a>
        </div>
      </header>

      <section className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
        <div className="rounded-3xl bg-secondary px-5 py-8 sm:px-8">
          <p className="text-xs font-medium uppercase tracking-wide text-brand-plum">
            Roxas City, Capiz
          </p>
          <h1 className="mt-2 max-w-xl font-heading text-3xl font-semibold tracking-tight text-balance sm:text-5xl">
            Floral crafts &amp; personalized gifts
          </h1>
          <p className="mt-3 max-w-xl text-sm text-muted-foreground sm:text-base">
            Browse our designs and message us on Facebook to order. Online checkout is coming
            soon.
          </p>
        </div>

        <div className="mt-5 flex gap-2 overflow-x-auto pb-1">
          <Link
            href="/"
            className={cn(
              "flex min-h-10 shrink-0 items-center rounded-full border px-4 text-sm font-medium",
              !categorySlug
                ? "border-primary bg-primary/5 text-brand-plum-strong"
                : "border-border bg-background text-muted-foreground",
            )}
          >
            All
          </Link>
          {categories.map((category) => (
            <Link
              key={category.id}
              href={`/?category=${category.slug}`}
              className={cn(
                "flex min-h-10 shrink-0 items-center rounded-full border px-4 text-sm font-medium",
                categorySlug === category.slug
                  ? "border-primary bg-primary/5 text-brand-plum-strong"
                  : "border-border bg-background text-muted-foreground",
              )}
            >
              {category.name}
            </Link>
          ))}
        </div>

        {products.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-border bg-muted p-8 text-center text-sm text-muted-foreground">
            No products published yet. Message us on Facebook for custom orders.
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {products.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </section>

      <footer className="mt-auto border-t border-border bg-muted/60">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-sm text-muted-foreground sm:flex-row sm:px-6">
          <div>
            <p>© {profile.name}</p>
            {profile.address ? <p className="text-xs">{profile.address}</p> : null}
          </div>
          <div className="flex items-center gap-4">
            <a
              href={profile.facebookUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-brand-plum underline-offset-4 hover:underline"
            >
              Facebook
            </a>
            <Link href="/login" className="text-brand-plum underline-offset-4 hover:underline">
              Staff login
            </Link>
          </div>
        </div>
      </footer>
    </main>
  );
}
