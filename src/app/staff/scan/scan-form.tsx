"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ScanLine } from "lucide-react";

import { ScanCamera } from "@/components/scan-camera";
import { extractScanCode } from "@/lib/domain/codes";

export function ScanForm({ defaultNext }: { defaultNext?: string }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  function open(input: string) {
    const extracted = extractScanCode(input);
    if (!extracted) {
      setError("That doesn't look like a Shoppinher code. Try again.");
      return;
    }
    setError(null);
    const query = defaultNext ? `?next=${encodeURIComponent(defaultNext)}` : "";
    router.push(`/q/${encodeURIComponent(extracted)}${query}`);
  }

  return (
    <div className="flex flex-col gap-4">
      <ScanCamera
        onScan={(scanned) => {
          setCode(scanned);
          open(scanned);
        }}
      />

      <form
        onSubmit={(event) => {
          event.preventDefault();
          open(code);
        }}
        className="flex flex-col gap-2"
      >
        <label htmlFor="scan-code" className="text-sm font-medium">
          Or enter / scan with a USB-Bluetooth scanner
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
            autoComplete="off"
            autoCapitalize="characters"
            placeholder="SL-… / SH-… / SKU"
            className="min-h-12 w-full rounded-xl border border-input bg-background pl-10 pr-3 font-mono text-base"
          />
        </div>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          className="min-h-12 rounded-xl border border-border bg-background px-4 text-base font-medium hover:bg-muted"
        >
          Open code
        </button>
      </form>
    </div>
  );
}
