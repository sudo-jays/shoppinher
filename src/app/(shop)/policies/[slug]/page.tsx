import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import { readStorefrontSettings } from "@/lib/storefront/data";
import { cn } from "@/lib/utils";

export const instant = false;

const POLICY_PAGES = [
  { slug: "delivery", title: "Delivery policy" },
  { slug: "refund", title: "Refund policy" },
  { slug: "substitution", title: "Substitution policy" },
  { slug: "privacy", title: "Privacy policy" },
] as const;

type PolicySlug = (typeof POLICY_PAGES)[number]["slug"];

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const page = POLICY_PAGES.find((item) => item.slug === slug);
  return { title: page?.title ?? "Policies" };
}

export default async function PolicyPage({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  const { slug } = await params;
  if (!POLICY_PAGES.some((page) => page.slug === slug)) notFound();
  const settings = await readStorefrontSettings();
  const policySlug = slug as PolicySlug;
  const active = POLICY_PAGES.find((page) => page.slug === policySlug)!;
  const content = settings.policies[policySlug];

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
      <p className="text-xs font-semibold uppercase tracking-wide text-brand-plum">Policies</p>
      <h1 className="mt-2 font-heading text-3xl font-semibold tracking-tight sm:text-4xl">
        {active.title}
      </h1>
      <div className="mt-5 flex flex-wrap gap-2">
        {POLICY_PAGES.map((page) => (
          <Link
            key={page.slug}
            href={`/policies/${page.slug}`}
            className={cn(
              "inline-flex min-h-10 items-center rounded-full border px-3.5 text-sm font-medium",
              page.slug === slug
                ? "border-primary bg-primary/10 text-brand-plum-strong"
                : "border-border bg-background text-muted-foreground hover:bg-secondary",
            )}
          >
            {page.title}
          </Link>
        ))}
      </div>
      <div className="mt-6 rounded-2xl border border-border bg-card p-5 text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground shadow-sm sm:p-6 sm:text-base">
        {content}
      </div>
      <div className="mt-6 flex flex-wrap gap-2 text-sm">
        <Link href="/faqs" className="text-brand-plum hover:underline">
          Read FAQs
        </Link>
        <span className="text-muted-foreground">·</span>
        <Link href="/contact" className="text-brand-plum hover:underline">
          Contact us
        </Link>
      </div>
    </div>
  );
}
