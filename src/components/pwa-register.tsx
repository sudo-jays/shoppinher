"use client";

import { useEffect } from "react";

/** Register the minimal service worker so the app can be installed to a homescreen. */
export function PwaRegister() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .catch(() => undefined);
  }, []);
  return null;
}
