"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Camera, PackageCheck, X } from "lucide-react";

import { ScanCamera } from "@/components/scan-camera";
import { fulfillItemFromUnitAction } from "@/lib/orders/actions";
import { cn } from "@/lib/utils";

export interface StockUnitOption {
  id: string;
  unitCode: string;
  producedAt: string;
  productName: string;
  variantName: string;
  sku: string;
}

export function FulfillFromStock({
  orderId,
  orderItemId,
  productName,
  variantName,
  units,
}: {
  orderId: string;
  orderItemId: string;
  productName: string;
  variantName: string;
  units: StockUnitOption[];
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [unitCode, setUnitCode] = useState("");
  const [query, setQuery] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);

  function open() {
    setUnitCode("");
    setQuery("");
    setCameraOpen(false);
    requestAnimationFrame(() => dialogRef.current?.showModal());
  }

  function close() {
    dialogRef.current?.close();
    setCameraOpen(false);
  }

  const q = query.trim().toLowerCase();
  const filtered = q
    ? units.filter((unit) =>
        [unit.unitCode, unit.productName, unit.variantName, unit.sku].some((text) =>
          text.toLowerCase().includes(q),
        ),
      )
    : units;

  return (
    <>
      <button
        type="button"
        onClick={open}
        className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-background px-3 text-sm font-semibold hover:bg-muted"
      >
        <PackageCheck className="size-4 text-brand-plum" aria-hidden="true" />
        Fulfill from stock
        <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
          {units.length}
        </span>
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby={`fulfill-title-${orderItemId}`}
        className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/40"
        onClose={() => setCameraOpen(false)}
        onClick={(event) => {
          if (event.target === dialogRef.current) close();
        }}
      >
        <form action={fulfillItemFromUnitAction} className="flex max-h-[88vh] flex-col overflow-y-auto p-5">
          <input type="hidden" name="order_id" value={orderId} />
          <input type="hidden" name="order_item_id" value={orderItemId} />

          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id={`fulfill-title-${orderItemId}`} className="text-lg font-semibold">
                Fulfill from stock
              </h2>
              <p className="text-sm text-muted-foreground">
                {productName} — {variantName}
              </p>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Close fulfill from stock"
              className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-4 rounded-xl border border-border bg-muted/40 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Scan unit QR or enter code
              </p>
              <button
                type="button"
                onClick={() => setCameraOpen((open) => !open)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium"
              >
                <Camera className="size-4" aria-hidden="true" />
                {cameraOpen ? "Hide camera" : "Camera"}
              </button>
            </div>
            <input
              name="unit_code"
              value={unitCode}
              onChange={(event) => setUnitCode(event.target.value)}
              required
              autoComplete="off"
              placeholder="PU-… / SL-…"
              aria-label="Unit or assigned label code"
              className="mt-2 min-h-11 w-full rounded-xl border border-input bg-background px-3 font-mono text-sm"
            />
            {cameraOpen ? (
              <div className="mt-3">
                <ScanCamera
                  compact
                  onScan={(code) => {
                    setUnitCode(code);
                    setCameraOpen(false);
                  }}
                />
              </div>
            ) : null}
          </div>

          <div className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Available stock for this variant ({units.length})
              </p>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search product, SKU or unit…"
                className="min-h-10 w-full rounded-xl border border-input bg-background px-3 text-sm sm:w-56"
              />
            </div>

            {units.length === 0 ? (
              <div className="mt-3 rounded-xl border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
                <p>No in-stock display units for this variant at this branch.</p>
                <Link
                  href="/staff/production/stock"
                  className="mt-2 inline-flex min-h-10 items-center text-sm font-medium text-brand-plum underline-offset-4 hover:underline"
                >
                  Make display pieces →
                </Link>
              </div>
            ) : filtered.length === 0 ? (
              <p className="mt-3 rounded-xl bg-muted/50 px-3 py-3 text-sm text-muted-foreground">
                No stock units match “{query.trim()}”. Only units of this same variant can fulfill
                this line.
              </p>
            ) : (
              <ul className="mt-2 grid max-h-60 gap-2 overflow-y-auto sm:grid-cols-2">
                {filtered.map((unit) => {
                  const selected = unitCode.trim().toUpperCase() === unit.unitCode;
                  return (
                    <li key={unit.id}>
                      <button
                        type="button"
                        onClick={() => setUnitCode(unit.unitCode)}
                        className={cn(
                          "flex min-h-14 w-full flex-col items-start rounded-xl border px-3 py-2 text-left transition-colors",
                          selected
                            ? "border-primary bg-primary/10"
                            : "border-border bg-background hover:bg-muted",
                        )}
                      >
                        <span className="font-mono text-sm font-semibold">{unit.unitCode}</span>
                        <span className="text-xs text-muted-foreground">
                          {unit.productName} — {unit.variantName} · {unit.sku}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          Produced {unit.producedAt}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-border pt-4">
            <button
              type="button"
              onClick={close}
              className="min-h-11 rounded-xl border border-border px-4 text-sm font-medium hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!unitCode.trim()}
              className="min-h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50"
            >
              Fulfill with this unit
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
