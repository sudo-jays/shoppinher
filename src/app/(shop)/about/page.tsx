import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { HeartHandshake, MessageCircle, Sparkles, Truck } from "lucide-react";

import { readStorefrontContext } from "@/lib/storefront/data";

export const instant = false;
export const metadata = { title: "About Shoppinher" };

export default async function AboutPage() {
  await connection();
  const { settings, profile } = await readStorefrontContext();
  const heroImage = "/brand/shoppinher-logo.jpg";
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="grid items-center gap-8 lg:grid-cols-[1.1fr_0.9fr]">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-plum">About us</p>
          <h1 className="mt-2 font-heading text-3xl font-semibold tracking-tight sm:text-4xl">
            {settings.aboutTitle}
          </h1>
          <p className="mt-4 whitespace-pre-wrap text-base leading-relaxed text-muted-foreground">
            {settings.aboutBody}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/shop"
              className="inline-flex min-h-12 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
            >
              Browse the shop
            </Link>
            <a
              href={profile.facebookUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-border px-5 text-sm font-semibold hover:bg-secondary"
            >
              <MessageCircle className="size-4 text-brand-plum" aria-hidden="true" />
              Message us
            </a>
          </div>
        </div>
        <div className="flex items-center justify-center rounded-3xl border border-border bg-secondary p-10">
          <Image
            src={heroImage}
            alt={`${profile.name} logo`}
            width={220}
            height={220}
            unoptimized
            className="size-44 rounded-full object-cover shadow-sm sm:size-56"
          />
        </div>
      </div>

      <div className="mt-10 grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <Sparkles className="size-5 text-brand-plum" aria-hidden="true" />
          <h2 className="mt-3 font-heading text-lg font-semibold">Handmade with care</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Every bouquet and arrangement is prepared by hand using fresh, carefully chosen
            materials.
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <Truck className="size-5 text-brand-plum" aria-hidden="true" />
          <h2 className="mt-3 font-heading text-lg font-semibold">Pickup or delivery</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Pick up at our Roxas City shop or have your gift delivered to someone special.
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <HeartHandshake className="size-5 text-brand-plum" aria-hidden="true" />
          <h2 className="mt-3 font-heading text-lg font-semibold">Personal service</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Have a custom idea? Message us and we will help you plan the perfect arrangement.
          </p>
        </div>
      </div>
    </div>
  );
}
