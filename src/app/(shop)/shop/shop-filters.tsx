"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Search, SlidersHorizontal, X } from "lucide-react";

import { cn } from "@/lib/utils";

export interface ShopFilterCategory {
  id: string;
  name: string;
  slug: string;
}

export function ShopFilters({
  categories,
  tags,
  initial,
}: {
  categories: ShopFilterCategory[];
  tags: string[];
  initial: {
    q: string;
    category: string;
    tag: string;
    min: string;
    max: string;
    sort: string;
  };
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(initial.q);
  const [min, setMin] = useState(initial.min);
  const [max, setMax] = useState(initial.max);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const apply = (patch: Partial<typeof initial>) => {
    const next = { ...initial, q, min, max, ...patch };
    const params = new URLSearchParams();
    if (next.q.trim()) params.set("q", next.q.trim());
    if (next.category) params.set("category", next.category);
    if (next.tag) params.set("tag", next.tag);
    if (next.min.trim()) params.set("min", next.min.trim());
    if (next.max.trim()) params.set("max", next.max.trim());
    if (next.sort && next.sort !== "featured") params.set("sort", next.sort);
    startTransition(() => {
      router.replace(params.size > 0 ? `/shop?${params.toString()}` : "/shop", { scroll: false });
    });
  };

  const schedule = (patch: Partial<typeof initial>) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => apply(patch), 280);
  };

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const hasFilters = Boolean(
    initial.q || initial.category || initial.tag || initial.min || initial.max || (initial.sort && initial.sort !== "featured"),
  );

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search products</span>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            value={q}
            onChange={(event) => {
              setQ(event.target.value);
              schedule({ q: event.target.value });
            }}
            type="search"
            placeholder="Search by name, occasion or category…"
            className="h-11 w-full rounded-xl border border-input bg-background pl-9 pr-9 text-base outline-none focus:ring-2 focus:ring-ring sm:text-sm"
          />
          {q ? (
            <button
              type="button"
              onClick={() => {
                setQ("");
                apply({ q: "" });
              }}
              className="absolute right-2 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary"
              aria-label="Clear search"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          ) : null}
        </label>
        <div className="flex items-center gap-2">
          <label htmlFor="shop-sort" className="sr-only">
            Sort products
          </label>
          <select
            id="shop-sort"
            value={initial.sort || "featured"}
            onChange={(event) => apply({ sort: event.target.value })}
            className="h-11 rounded-xl border border-input bg-background px-3 text-sm"
          >
            <option value="featured">Featured first</option>
            <option value="price_asc">Price: low to high</option>
            <option value="price_desc">Price: high to low</option>
            <option value="name">Name A–Z</option>
            <option value="newest">Newest</option>
          </select>
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => apply({ category: "" })}
          className={cn(
            "inline-flex min-h-10 shrink-0 items-center rounded-full border px-3.5 text-sm font-medium",
            !initial.category
              ? "border-primary bg-primary/10 text-brand-plum-strong"
              : "border-border bg-background text-muted-foreground hover:bg-secondary",
          )}
        >
          All
        </button>
        {categories.map((category) => (
          <button
            key={category.id}
            type="button"
            onClick={() => apply({ category: category.slug })}
            className={cn(
              "inline-flex min-h-10 shrink-0 items-center rounded-full border px-3.5 text-sm font-medium",
              initial.category === category.slug
                ? "border-primary bg-primary/10 text-brand-plum-strong"
                : "border-border bg-background text-muted-foreground hover:bg-secondary",
            )}
          >
            {category.name}
          </button>
        ))}
      </div>

      <details className="rounded-2xl border border-border bg-card px-4 py-3 shadow-sm" open={Boolean(initial.min || initial.max || initial.tag)}>
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium">
          <span className="inline-flex items-center gap-2">
            <SlidersHorizontal className="size-4 text-brand-plum" aria-hidden="true" />
            More filters
          </span>
          <span className="text-xs text-muted-foreground">
            {pending ? "Updating…" : hasFilters ? "Filters active" : "Price & occasion"}
          </span>
        </summary>
        <div className="mt-3 flex flex-col gap-3 border-t border-border/70 pt-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              Min price ₱
              <input
                value={min}
                onChange={(event) => {
                  setMin(event.target.value);
                  schedule({ min: event.target.value });
                }}
                inputMode="decimal"
                type="number"
                min={0}
                step="1"
                className="h-10 w-28 rounded-xl border border-input bg-background px-2 text-base text-foreground sm:text-sm"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              Max price ₱
              <input
                value={max}
                onChange={(event) => {
                  setMax(event.target.value);
                  schedule({ max: event.target.value });
                }}
                inputMode="decimal"
                type="number"
                min={0}
                step="1"
                className="h-10 w-28 rounded-xl border border-input bg-background px-2 text-base text-foreground sm:text-sm"
              />
            </label>
            {initial.tag ? (
              <button
                type="button"
                onClick={() => apply({ tag: "" })}
                className="inline-flex min-h-10 items-center gap-1 rounded-full border border-primary bg-primary/10 px-3 text-xs font-semibold text-brand-plum-strong"
              >
                {initial.tag} <X className="size-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          {tags.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => apply({ tag: initial.tag === tag ? "" : tag })}
                  className={cn(
                    "inline-flex min-h-9 items-center rounded-full border px-3 text-xs font-medium",
                    initial.tag === tag
                      ? "border-primary bg-primary/10 text-brand-plum-strong"
                      : "border-border bg-background text-muted-foreground hover:bg-secondary",
                  )}
                >
                  {tag}
                </button>
              ))}
            </div>
          ) : null}
          {hasFilters ? (
            <div>
              <button
                type="button"
                onClick={() => {
                  setQ("");
                  setMin("");
                  setMax("");
                  startTransition(() => router.replace("/shop", { scroll: false }));
                }}
                className="text-xs font-semibold text-brand-plum underline-offset-4 hover:underline"
              >
                Clear all filters
              </button>
            </div>
          ) : null}
        </div>
      </details>
    </div>
  );
}
