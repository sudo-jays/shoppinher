"use client";

import { useEffect } from "react";

import { backFromStorageKey, safeInternalPath } from "@/lib/domain/navigation";

/**
 * Records the current page behind every ordinary in-app link click so the
 * shared BackButton can return to where the user actually came from (e.g.
 * Payments → Order → Back returns to Payments) instead of a hard-coded parent.
 * BackButton links themselves are ignored to avoid back/forward loops.
 */
export function BackNavigationTracker() {
  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.target as Element | null;
      const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.dataset.backButton === "true") return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      const hrefAttr = anchor.getAttribute("href") ?? "";
      if (
        !hrefAttr ||
        hrefAttr.startsWith("#") ||
        hrefAttr.startsWith("mailto:") ||
        hrefAttr.startsWith("tel:") ||
        hrefAttr.startsWith("javascript:")
      ) {
        return;
      }

      let url: URL;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      const currentPath = safeInternalPath(window.location.pathname + window.location.search);
      if (!currentPath) return;
      if (url.pathname + url.search === currentPath) return;

      try {
        sessionStorage.setItem(backFromStorageKey(url.pathname + url.search), currentPath);
        if (!sessionStorage.getItem(backFromStorageKey(url.pathname))) {
          sessionStorage.setItem(backFromStorageKey(url.pathname), currentPath);
        }
      } catch {
        // Storage unavailable (private mode/quota) — BackButton falls back to href.
      }
    }

    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  return null;
}
