import Link from "next/link";
import { connection } from "next/server";

import { readStorefrontContext } from "@/lib/storefront/data";

export const instant = false;
export const metadata = { title: "FAQs" };

export default async function FaqsPage() {
  await connection();
  const { settings, profile } = await readStorefrontContext();
  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <p className="text-xs font-semibold uppercase tracking-wide text-brand-plum">Help</p>
      <h1 className="mt-2 font-heading text-3xl font-semibold tracking-tight sm:text-4xl">
        Frequently asked questions
      </h1>
      <div className="mt-6 flex flex-col gap-3">
        {settings.faqs.map((faq) => (
          <details
            key={faq.question}
            className="group rounded-2xl border border-border bg-card px-4 py-3 shadow-sm open:shadow-md"
          >
            <summary className="cursor-pointer list-none text-sm font-semibold marker:hidden sm:text-base">
              {faq.question}
            </summary>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{faq.answer}</p>
          </details>
        ))}
      </div>
      <div className="mt-8 rounded-2xl border border-border bg-muted p-5 text-sm">
        <p className="font-semibold">Still have a question?</p>
        <p className="mt-1 text-muted-foreground">
          We&apos;re happy to help with custom orders, delivery areas and more.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a
            href={profile.facebookUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
          >
            Message us on Facebook
          </a>
          <Link
            href="/policies/delivery"
            className="inline-flex min-h-11 items-center rounded-xl border border-border bg-background px-4 text-sm font-semibold"
          >
            Read our policies
          </Link>
        </div>
      </div>
    </div>
  );
}
