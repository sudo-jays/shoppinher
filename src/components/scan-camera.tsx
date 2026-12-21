"use client";

import { Scanner, type IDetectedBarcode } from "@yudiel/react-qr-scanner";
import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff } from "lucide-react";

import { extractScanCode } from "@/lib/domain/codes";

type CameraPermission = "checking" | "granted" | "prompt" | "denied" | "unsupported";

/**
 * Reusable camera QR scanner. Decodes Shoppinher QR URLs or raw codes and
 * reports the canonical code. Debounces duplicate reads of the same code.
 *
 * D-67: the camera starts automatically once the scan UI opens (browser
 * permission prompt appears only on first use). Staff can still stop/restart
 * it with the button; denied/unsupported environments fall back to manual entry.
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
  const [cameraOn, setCameraOn] = useState(false);
  const [permission, setPermission] = useState<CameraPermission>("checking");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const lastScan = useRef<{ raw: string; at: number }>({ raw: "", at: 0 });

  useEffect(() => {
    lastScan.current = { raw: "", at: 0 };
  }, [paused]);

  useEffect(() => {
    let cancelled = false;
    let cleanup: (() => void) | undefined;

    async function init() {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) {
          setPermission("unsupported");
          setCameraOn(false);
        }
        return;
      }
      const permissions = navigator.permissions;
      if (!permissions?.query) {
        if (!cancelled) {
          setPermission("prompt");
          setCameraOn(true);
        }
        return;
      }
      try {
        const status = await permissions.query({ name: "camera" as PermissionName });
        if (cancelled) return;
        const apply = (state: PermissionState, initial = false) => {
          if (state === "denied") {
            setPermission("denied");
            setCameraOn(false);
          } else if (state === "granted") {
            setPermission("granted");
            if (initial) setCameraOn(true);
          } else {
            setPermission("prompt");
            if (initial) setCameraOn(true);
          }
        };
        apply(status.state, true);
        const onChange = () => apply(status.state);
        status.addEventListener?.("change", onChange);
        cleanup = () => status.removeEventListener?.("change", onChange);
      } catch {
        // Browser without camera permission query (e.g. iOS Safari): open and
        // let the browser prompt once.
        if (!cancelled) {
          setPermission("prompt");
          setCameraOn(true);
        }
      }
    }

    void init();
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, []);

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
            : permission === "denied"
              ? "Camera is blocked in your browser settings"
              : permission === "unsupported"
                ? "Camera not available here — use manual entry or a wedge scanner"
                : cameraError
                  ? "Camera unavailable — tap Start camera to try again"
                  : "Camera is off — tap Start camera"}
        </p>
        {permission !== "unsupported" && permission !== "denied" ? (
          <button
            type="button"
            onClick={() => {
              setCameraOn((on) => !on);
              setCameraError(null);
            }}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium hover:bg-muted"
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
        ) : null}
      </div>

      {cameraOn ? (
        <div
          className={`mx-auto w-full overflow-hidden rounded-2xl border border-border bg-black ${
            compact ? "max-h-56 max-w-sm" : "aspect-square max-w-sm"
          }`}
        >
          <Scanner
            onScan={handleScan}
            onError={() => {
              setCameraError(
                "Camera unavailable. Allow camera permission in your browser (or app settings) and tap Start camera, or use manual entry below.",
              );
              setCameraOn(false);
            }}
            paused={paused}
            components={{ finder: true, torch: true, onOff: false, zoom: false }}
            formats={["qr_code"]}
            sound
          />
        </div>
      ) : null}

      {cameraError ? (
        <p
          role="alert"
          className="rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-xs text-warning"
        >
          {cameraError}
        </p>
      ) : null}
      {scanError ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
        >
          {scanError}
        </p>
      ) : null}
    </div>
  );
}
