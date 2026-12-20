"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ScanLine } from "lucide-react";

export function ScanForm() {
  const router = useRouter();
  const [code, setCode] = useState("");

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const trimmed = code.trim();
        if (!trimmed) return;
        router.push(`/q/${encodeURIComponent(trimmed)}`);
      }}
      className="flex flex-col gap-3"
    >
      <label htmlFor="scan-code" className="text-sm font-medium">
        Scan QR / enter code
      </label>
      <div className="relative">
        <ScanLine
          className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-brand-plum"
          aria-hidden="true"
        />
        <input
          id="scan-code"
          name="code"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          autoFocus
          autoComplete="off"
          autoCapitalize="characters"
          placeholder="SL-… / SH-… / SKU"
          className="min-h-12 w-full rounded-xl border border-input bg-background pl-10 pr-3 font-mono text-base"
        />
      </div>
      <button
        type="submit"
        className="min-h-12 rounded-xl bg-primary px-4 text-base font-medium text-primary-foreground hover:bg-primary-hover"
      >
        Open code
      </button>
      <p className="text-xs text-muted-foreground">
        Works with a USB/Bluetooth keyboard scanner (it types the code and presses Enter) or
        manual entry. Camera scanning arrives with the scan/quick-view milestone.
      </p>
    </form>
  );
}
