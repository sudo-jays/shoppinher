"use client";

import Link from "next/link";

export default function ShopError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center px-4 py-16 text-center">
      <h1 className="font-heading text-2xl font-semibold">We couldn&apos;t load the shop</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Something went wrong while loading products. Please try again.
      </p>
      <div className="mt-5 flex gap-2">
        <button
          type="button"
          onClick={() => reset()}
          className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
        >
          Try again
        </button>
        <Link
          href="/"
          className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm font-semibold"
        >
          Go home
        </Link>
      </div>
    </div>
  );
}
