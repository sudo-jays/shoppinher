"use client";

import { Scanner, type IDetectedBarcode } from "@yudiel/react-qr-scanner";
import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff } from "lucide-react";

import { extractScanCode } from "@/lib/domain/codes";

/**
 * Reusable camera QR scanner. Decodes Shoppinher QR URLs or raw codes and
 * reports the canonical code. Debounces duplicate reads of the same code.
 */
export function ScanCamera({
  onScan,
  paused = false,
  compact = false,
}: {
  onScan: (code: string, rawValue: string) => void;
  paused?: boolean;
  compact?: boolean;
}) {
  const [cameraOn, setCameraOn] = useState(true);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const lastScan = useRef<{ raw: string; at: number }>({ raw: "", at: 0 });

  useEffect(() => {
    lastScan.current = { raw: "", at: 0 };
  }, [paused]);

  function handleScan(codes: IDetectedBarcode[]) {
    const raw = codes[0]?.rawValue;
    if (!raw) return;
    const now = Date.now();
    if (raw === lastScan.current.raw && now - lastScan.current.at < 1500) return;
    lastScan.current = { raw, at: now };

    const code = extractScanCode(raw);
    if (!code) {
      setScanError("That QR code is not a Shoppinher code.");
      return;
    }
    setScanError(null);
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate?.(50);
    }
    onScan(code, raw);
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {cameraOn
            ? "Point the back camera at the QR code"
            : "Camera is off — use manual entry or a wedge scanner"}
        </p>
        <button
          type="button"
          onClick={() => {
            setCameraOn((on) => !on);
            setCameraError(null);
          }}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium hover:bg-muted"
        >
          {cameraOn ? (
            <>
              <CameraOff className="size-4" aria-hidden="true" />
              Stop camera
            </>
          ) : (
            <>
              <Camera className="size-4" aria-hidden="true" />
              Start camera
            </>
          )}
        </button>
      </div>

      {cameraOn ? (
        <div
          className={`overflow-hidden rounded-2xl border border-border bg-black ${
            compact ? "max-h-56" : "aspect-square w-full"
          }`}
        >
          <Scanner
            onScan={handleScan}
            onError={() => {
              setCameraError(
                "Camera unavailable. Allow camera permission or use manual entry below.",
              );
            }}
            paused={paused}
            components={{ finder: true, torch: true, onOff: false, zoom: false }}
            formats={["qr_code"]}
            sound
          />
        </div>
      ) : null}

      {cameraError ? (
        <p role="alert" className="rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-xs text-warning">
          {cameraError}
        </p>
      ) : null}
      {scanError ? (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {scanError}
        </p>
      ) : null}
    </div>
  );
}
