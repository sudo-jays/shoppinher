import Image from "next/image";
import Link from "next/link";
import { MessageCircle } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { siteConfig } from "@/lib/site";
import { cn } from "@/lib/utils";

const offerings = ["Bouquets", "Dried arrangements", "Balloons", "Personalized gifts"];

// storefront_mode = "coming_soon" (docs/DESIGN.md FR-WEB-01). Catalog-only mode arrives in Phase 1A.
export default function HomePage() {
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
            {siteConfig.name}
          </h1>
          <p className="mt-4 max-w-md text-base text-muted-foreground text-balance sm:text-lg">
            {siteConfig.tagline}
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
              We&apos;re putting the finishing touches on our online shop. For now, message us on
              Facebook to order.
            </p>
          </div>

          <div className="mt-6 flex w-full justify-center">
            <a
              href={siteConfig.facebookUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonVariants({ size: "lg" }), "min-h-12 w-full px-6 text-base sm:w-auto")}
            >
              <MessageCircle className="size-5" aria-hidden="true" />
              Message us on Facebook
            </a>
          </div>
        </div>
      </section>

      <footer className="border-t border-border bg-muted/60">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-sm text-muted-foreground sm:flex-row sm:px-6">
          <p>© Shoppinher</p>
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
