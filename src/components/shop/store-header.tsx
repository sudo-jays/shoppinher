"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MessageCircle, Search, ShoppingBag } from "lucide-react";

import { useCart } from "@/components/shop/cart-provider";
import { cn } from "@/lib/utils";

export interface StoreHeaderProfile {
  name: string;
  address: string;
  phone: string;
  facebookUrl: string;
  hours: string;
}

const NAV_LINKS = [
  { href: "/shop", label: "Shop" },
  { href: "/customize", label: "Custom" },
  { href: "/about", label: "About" },
  { href: "/faqs", label: "FAQs" },
  { href: "/contact", label: "Contact" },
  { href: "/my-orders", label: "Find my orders" },
];

export function StoreHeader({
  profile,
  announcement,
  announcementActive,
  peakMode,
  customOrdersEnabled,
}: {
  profile: StoreHeaderProfile;
  announcement: string;
  announcementActive: boolean;
  peakMode: boolean;
  customOrdersEnabled: boolean;
}) {
  const { count, openCart } = useCart();
  const pathname = usePathname();
  const bannerText = announcementActive ? announcement.trim() : "";
  const peakText = peakMode
    ? "Peak season: orders may need extra lead time and email updates are limited."
    : "";
  const showBanner = Boolean(bannerText || peakText);
  const navLinks = customOrdersEnabled
    ? NAV_LINKS
    : NAV_LINKS.filter((link) => link.href !== "/customize");

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur">
      {showBanner ? (
        <div className="bg-brand-gradient px-4 py-2 text-center text-xs font-medium text-white sm:text-sm">
          {[bannerText, peakText].filter(Boolean).join(" · ")}
        </div>
      ) : null}
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 sm:px-6">
        <Link href="/" className="flex min-w-0 shrink-0 items-center gap-2">
          <Image
            src="/brand/shoppinher-logo.jpg"
            alt=""
            width={40}
            height={40}
            unoptimized
            className="size-9 rounded-full object-cover sm:size-10"
          />
          <div className="min-w-0">
            <p className="truncate font-heading text-base font-semibold leading-tight sm:text-lg">
              {profile.name}
            </p>
            {profile.hours ? (
              <p className="hidden truncate text-[11px] text-muted-foreground sm:block">
                {profile.hours}
              </p>
            ) : null}
          </div>
        </Link>

        <nav aria-label="Storefront" className="ml-4 hidden items-center gap-1 md:flex">
          {navLinks.map((link) => {
            const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-10 items-center rounded-full px-3 text-sm font-medium transition-colors",
                  active
                    ? "bg-primary/10 text-brand-plum-strong"
                    : "text-foreground/75 hover:bg-secondary hover:text-foreground",
                )}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        <form action="/shop" method="get" className="ml-auto hidden min-w-0 flex-1 sm:block sm:max-w-xs">
          <label className="relative block">
            <span className="sr-only">Search products</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              name="q"
              type="search"
              placeholder="Search bouquets, gifts…"
              className="h-10 w-full rounded-full border border-input bg-background pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-ring"
            />
          </label>
        </form>

        <div className="ml-auto flex items-center gap-2 sm:ml-0">
          <Link
            href="/shop"
            className="inline-flex size-10 items-center justify-center rounded-full border border-border bg-background text-foreground hover:bg-secondary sm:hidden"
            aria-label="Search products"
          >
            <Search className="size-5" aria-hidden="true" />
          </Link>
          {profile.facebookUrl ? (
            <a
              href={profile.facebookUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden size-10 items-center justify-center rounded-full border border-border bg-background text-brand-plum hover:bg-secondary lg:inline-flex"
              aria-label="Message us on Facebook"
            >
              <MessageCircle className="size-5" aria-hidden="true" />
            </a>
          ) : null}
          <button
            type="button"
            onClick={openCart}
            className="relative inline-flex min-h-10 items-center gap-1.5 rounded-full bg-primary px-3 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
            aria-label={`Open cart (${count} items)`}
          >
            <ShoppingBag className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">Cart</span>
            {count > 0 ? (
              <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-white px-1.5 text-[11px] font-bold text-brand-plum-strong">
                {count}
              </span>
            ) : null}
          </button>
        </div>
      </div>
      <nav
        aria-label="Storefront mobile"
        className="flex items-center gap-1 overflow-x-auto border-t border-border/70 px-4 py-1.5 md:hidden"
      >
        {navLinks.map((link) => {
          const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex min-h-9 shrink-0 items-center rounded-full px-3 text-xs font-medium",
                active ? "bg-primary/10 text-brand-plum-strong" : "text-muted-foreground",
              )}
            >
              {link.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
