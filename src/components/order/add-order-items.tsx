"use client";

import { useMemo, useRef, useState } from "react";
import { Camera, Plus, Search, X } from "lucide-react";

import { ScanCamera } from "@/components/scan-camera";
import { Button } from "@/components/ui/button";
import { formatPeso } from "@/lib/domain/costing";
import { OVERRIDE_REASONS } from "@/lib/domain/pricing";
import { addOrderItemAction } from "@/lib/orders/actions";
import { lookupSaleCodeAction } from "@/lib/pos/actions";
import type { SaleStockUnitOption, SaleVariantOption } from "@/lib/pos/types";

interface SelectedItem {
  kind: "unit" | "variant";
  unitId: string | null;
  variantId: string;
  sku: string;
  productName: string;
  variantName: string;
  catalogPrice: number;
  code: string;
  isAddon: boolean;
}

export function AddOrderItems({
  orderId,
  branchId,
  orderStatus,
  variants,
  stockUnits,
}: {
  orderId: string;
  branchId: string;
  orderStatus: string;
  variants: SaleVariantOption[];
  stockUnits: SaleStockUnitOption[];
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [search, setSearch] = useState("");
  const [scanCode, setScanCode] = useState("");
  const [scanBusy, setScanBusy] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<SelectedItem | null>(null);
  const [qty, setQty] = useState("1");
  const [unitPrice, setUnitPrice] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [overrideNote, setOverrideNote] = useState("");

  const query = search.trim().toLowerCase();
  const filteredUnits = useMemo(
    () =>
      stockUnits.filter((unit) =>
        matchesValue(query, [unit.unitCode, unit.labelCode, unit.sku, unit.productName, unit.variantName]),
      ),
    [query, stockUnits],
  );
  const filteredVariants = useMemo(
    () =>
      variants.filter((variant) =>
        matchesValue(query, [variant.productName, variant.name, variant.sku]),
      ),
    [query, variants],
  );

  function selectUnit(unit: SaleStockUnitOption) {
    setError(null);
    setSelected({
      kind: "unit",
      unitId: unit.unitId,
      variantId: unit.variantId,
      sku: unit.sku,
      productName: unit.productName,
      variantName: unit.variantName,
      catalogPrice: unit.price,
      code: unit.labelCode ? `${unit.labelCode} (${unit.unitCode})` : unit.unitCode,
      isAddon: false,
    });
    setQty("1");
    setUnitPrice(String(unit.price));
    setOverrideReason("");
    setOverrideNote("");
  }

  function selectVariant(variant: SaleVariantOption) {
    setError(null);
    setSelected({
      kind: "variant",
      unitId: null,
      variantId: variant.id,
      sku: variant.sku,
      productName: variant.productName,
      variantName: variant.name,
      catalogPrice: variant.price,
      code: variant.sku,
      isAddon: variant.isAddon,
    });
    setQty("1");
    setUnitPrice(String(variant.price));
    setOverrideReason("");
    setOverrideNote("");
  }

  async function lookupCode(raw: string) {
    const code = raw.trim();
    if (!code) return;
    setScanBusy(true);
    setError(null);
    const lookup = await lookupSaleCodeAction(code, branchId);
    setScanBusy(false);
    if (!lookup.ok) {
      setError(lookup.error);
      return;
    }
    const item = lookup.item;
    setSelected({
      kind: item.kind,
      unitId: item.unitId,
      variantId: item.variantId,
      sku: item.sku,
      productName: item.productName,
      variantName: item.variantName,
      catalogPrice: item.price,
      code:
        item.kind === "unit" && item.labelCode
          ? `${item.labelCode} (${item.unitCode ?? ""})`
          : item.unitCode ?? item.sku,
      isAddon: item.isAddon,
    });
    setQty("1");
    setUnitPrice(String(item.price));
    setOverrideReason("");
    setOverrideNote("");
    setScanCode("");
  }

  function openDialog() {
    setSearch("");
    setScanCode("");
    setError(null);
    setSelected(null);
    setCameraOpen(true);
    requestAnimationFrame(() => dialogRef.current?.showModal());
  }

  function closeDialog() {
    dialogRef.current?.close();
    setCameraOpen(false);
  }

  const priceChanged =
    selected !== null &&
    Number.isFinite(Number(unitPrice)) &&
    Math.round(Number(unitPrice) * 100) !== Math.round(selected.catalogPrice * 100);

  return (
    <>
      <button
        type="button"
        onClick={openDialog}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-sm font-semibold hover:bg-secondary"
      >
        <Plus className="size-4 text-brand-plum" aria-hidden="true" />
        Add items
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby="add-order-items-title"
        className="m-auto w-[calc(100%-1.5rem)] max-w-2xl rounded-2xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/40"
        onClose={() => setCameraOpen(false)}
        onClick={(event) => {
          if (event.target === dialogRef.current) closeDialog();
        }}
      >
        <div className="flex max-h-[90vh] flex-col overflow-y-auto p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="add-order-items-title" className="text-lg font-semibold">
                Add items to order
              </h2>
              <p className="text-sm text-muted-foreground">
                Search product/unit stock or scan a SKU, PU code or SL label.
              </p>
              {orderStatus === "ready" ? (
                <p className="mt-1 rounded-lg border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-xs text-warning">
                  This order is Ready. Adding an item moves it back to In production and reverses
                  Ready consumption so it can be produced again.
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={closeDialog}
              aria-label="Close add items"
              className="flex size-10 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-4 rounded-2xl border border-border bg-background p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Portable scanner
              </p>
              <button
                type="button"
                onClick={() => setCameraOpen((value) => !value)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-semibold"
              >
                <Camera className="size-4" aria-hidden="true" />
                {cameraOpen ? "Hide camera" : "Start camera"}
              </button>
            </div>
            {cameraOpen ? (
              <div className="mt-2">
                <ScanCamera
                  compact
                  paused={scanBusy}
                  onScan={(scanned) => {
                    setScanCode(scanned);
                    void lookupCode(scanned);
                  }}
                />
              </div>
            ) : null}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void lookupCode(scanCode);
              }}
              className="mt-2 flex min-w-0 gap-2"
            >
              <input
                value={scanCode}
                onChange={(event) => setScanCode(event.target.value)}
                placeholder="Type code (SKU / PU / SL)…"
                className="min-h-11 min-w-0 flex-1 rounded-xl border border-input bg-card px-3 font-mono text-sm"
              />
              <Button type="submit" className="min-h-11 px-4" disabled={scanBusy}>
                {scanBusy ? "…" : "Find"}
              </Button>
            </form>
          </div>

          <div className="relative mt-4">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search available units, products or SKU…"
              className="min-h-11 w-full rounded-xl border border-input bg-background pl-9 pr-3 text-sm"
            />
          </div>

          {error ? (
            <p role="alert" className="mt-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          ) : null}

          {selected ? (
            <form
              action={addOrderItemAction}
              className="mt-3 flex flex-col gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-3"
            >
              <input type="hidden" name="order_id" value={orderId} />
              <input type="hidden" name="item_kind" value={selected.kind} />
              <input type="hidden" name="unit_id" value={selected.unitId ?? ""} />
              <input type="hidden" name="variant_id" value={selected.variantId} />
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold">
                    {selected.productName} — {selected.variantName}
                  </p>
                  <p className="font-mono text-xs text-muted-foreground">
                    {selected.code} · {selected.kind === "unit" ? "from stock unit" : "made to order"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="text-xs font-semibold text-destructive underline-offset-4 hover:underline"
                >
                  Clear
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
                  Quantity
                  <input
                    name="qty"
                    type="number"
                    min={1}
                    step={1}
                    required
                    disabled={selected.kind === "unit"}
                    value={qty}
                    onChange={(event) => setQty(event.target.value)}
                    className="min-h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-sm disabled:opacity-60"
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
                  Unit price ₱
                  <input
                    name="unit_price"
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={unitPrice}
                    onChange={(event) => setUnitPrice(event.target.value)}
                    className="min-h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-sm"
                  />
                </label>
              </div>
              {selected.kind === "unit" ? (
                <input type="hidden" name="qty" value="1" />
              ) : null}
              {priceChanged ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
                    Override reason *
                    <select
                      name="override_reason"
                      required
                      value={overrideReason}
                      onChange={(event) => setOverrideReason(event.target.value)}
                      className="min-h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-sm"
                    >
                      <option value="">Choose reason…</option>
                      {OVERRIDE_REASONS.map((reason) => (
                        <option key={reason} value={reason}>
                          {reason}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
                    Override note
                    <input
                      name="override_note"
                      value={overrideNote}
                      onChange={(event) => setOverrideNote(event.target.value)}
                      className="min-h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-sm"
                    />
                  </label>
                  <p className="text-xs text-muted-foreground sm:col-span-2">
                    Catalog price {formatPeso(selected.catalogPrice)}. Price overrides are logged.
                  </p>
                </div>
              ) : null}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">
                  {formatPeso(Number(unitPrice || 0) * (selected.kind === "unit" ? 1 : Number(qty || 0)))}
                </p>
                <button
                  type="submit"
                  className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
                >
                  Add item to order
                </button>
              </div>
            </form>
          ) : null}

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Available stock units ({filteredUnits.length})
              </p>
              <div className="mt-1.5 flex max-h-44 flex-col gap-1.5 overflow-y-auto pr-1">
                {filteredUnits.length === 0 ? (
                  <p className="rounded-xl border border-border bg-background p-3 text-xs text-muted-foreground">
                    No available stock units match.
                  </p>
                ) : (
                  filteredUnits.map((unit) => (
                    <button
                      key={unit.unitId}
                      type="button"
                      onClick={() => selectUnit(unit)}
                      className="flex min-h-12 items-center justify-between gap-2 rounded-xl border border-border bg-background px-2.5 py-2 text-left text-xs hover:bg-secondary"
                    >
                      <span className="min-w-0">
                        <span className="block font-mono font-semibold text-brand-plum-strong">
                          {unit.labelCode ?? unit.unitCode}
                        </span>
                        <span className="block truncate text-muted-foreground">
                          {unit.productName} — {unit.variantName} · {unit.sku}
                        </span>
                      </span>
                      <span className="shrink-0 font-semibold">{formatPeso(unit.price)}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Products &amp; variants ({filteredVariants.length})
              </p>
              <div className="mt-1.5 flex max-h-44 flex-col gap-1.5 overflow-y-auto pr-1">
                {filteredVariants.length === 0 ? (
                  <p className="rounded-xl border border-border bg-background p-3 text-xs text-muted-foreground">
                    No products match.
                  </p>
                ) : (
                  filteredVariants.map((variant) => (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => selectVariant(variant)}
                      className="flex min-h-12 items-center justify-between gap-2 rounded-xl border border-border bg-background px-2.5 py-2 text-left text-xs hover:bg-secondary"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">
                          {variant.productName} — {variant.name}
                        </span>
                        <span className="block font-mono text-muted-foreground">
                          {variant.sku} · {variant.availableCount}{" "}
                          {variant.isAddon ? "on hand" : "in stock"}
                        </span>
                      </span>
                      <span className="shrink-0 font-semibold">{formatPeso(variant.price)}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </dialog>
    </>
  );
}

function matchesValue(query: string, values: (string | null | undefined)[]): boolean {
  if (!query) return true;
  return values.some((value) => (value ?? "").toLowerCase().includes(query));
}
