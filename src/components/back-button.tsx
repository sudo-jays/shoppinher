"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { ArrowLeft } from "lucide-react";

import { backFromStorageKey, backLabelForPath, safeInternalPath } from "@/lib/domain/navigation";
import { cn } from "@/lib/utils";

const subscribeNoop = () => () => {};

function readContextualBackPath(): string | null {
  if (typeof window === "undefined") return null;
  const path = safeInternalPath(window.location.pathname + window.location.search);
  const pathname = safeInternalPath(window.location.pathname);
  if (!path) return null;
  try {
    const candidates = [
      sessionStorage.getItem(backFromStorageKey(path)),
      pathname ? sessionStorage.getItem(backFromStorageKey(pathname)) : null,
    ];
    for (const raw of candidates) {
      const previous = safeInternalPath(raw);
      if (!previous || previous === path) continue;
      if (previous.split(/[?#]/)[0] === window.location.pathname) continue;
      return previous;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Consistent, visible back navigation button used across modules/pages.
 * Returns to the previous in-app page when the user navigated here by a link
 * (tracked by BackNavigationTracker), otherwise falls back to `href`. The
 * contextual destination is always validated as an internal path.
 */
export function BackButton({
  href,
  label = "Back",
  className,
}: {
  href: string;
  label?: string;
  className?: string;
}) {
  const contextualPath = useSyncExternalStore(
    subscribeNoop,
    readContextualBackPath,
    () => null,
  );
  const effectiveHref = contextualPath ?? href;
  const effectiveLabel = contextualPath ? backLabelForPath(contextualPath, label) : label;

  return (
    <Link
      href={effectiveHref}
      data-back-button="true"
      aria-label={`Back to ${effectiveLabel}`}
      className={cn(
        "inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-sm font-semibold text-foreground shadow-sm transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        className,
      )}
    >
      <ArrowLeft className="size-4 text-brand-plum" aria-hidden="true" />
      {effectiveLabel}
    </Link>
  );
}
