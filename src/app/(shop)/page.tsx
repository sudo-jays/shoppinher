import Link from "next/link";

// storefront_mode = "coming_soon" (docs/DESIGN.md FR-WEB-01). Catalog-only mode arrives in Phase 1A.
export default function HomePage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 bg-rose-50 px-6 py-16 text-center">
      <p className="text-sm font-medium uppercase tracking-[0.3em] text-rose-500">Roxas City, Capiz</p>
      <h1 className="font-heading text-5xl font-semibold tracking-tight text-rose-950 sm:text-6xl">
        Shoppinher
      </h1>
      <p className="max-w-md text-lg text-rose-900/80">
        Floral crafts &amp; personalized gifts — bouquets, dried &amp; fresh flower arrangements, balloons and more.
      </p>
      <div className="rounded-2xl bg-white/80 px-6 py-4 shadow-sm ring-1 ring-rose-100">
        <p className="font-medium text-rose-950">Online ordering is coming soon.</p>
        <p className="text-sm text-rose-900/70">For now, message us on our Facebook page to order.</p>
      </div>
      <Link href="/login" className="mt-8 text-xs text-rose-900/50 underline-offset-4 hover:underline">
        Staff login
      </Link>
    </main>
  );
}
