"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Check, Minus, Plus, ScanLine, Search, Trash2, X } from "lucide-react";

import { ScanCamera } from "@/components/scan-camera";
import { Button } from "@/components/ui/button";
import { formatPeso, roundMoney } from "@/lib/domain/costing";
import { parseCustomerDeliveryFee } from "@/lib/domain/delivery";
import { OVERRIDE_REASONS } from "@/lib/domain/pricing";
import { completeSaleAction, lookupSaleCodeAction } from "@/lib/pos/actions";
import type {
  SaleCheckoutResult,
  SaleLookupResult,
  SalePaymentMethodOption,
  SaleSlotOption,
  SaleVariantOption,
} from "@/lib/pos/types";
import { cn } from "@/lib/utils";

interface CartItem {
  key: string;
  kind: "variant" | "unit";
  variantId: string;
  unitId: string | null;
  unitCode: string | null;
  sku: string;
  productName: string;
  variantName: string;
  catalogPrice: number;
  qty: number;
  unitPrice: string;
  overrideReason: string;
  overrideNote: string;
}

export function SaleTerminal({
  layout,
  branchId,
  variants,
  slots,
  methods,
  today,
  initialScanCode,
}: {
  layout: "mobile" | "desktop";
  branchId: string;
  variants: SaleVariantOption[];
  slots: SaleSlotOption[];
  methods: SalePaymentMethodOption[];
  today: string;
  initialScanCode?: string;
}) {
  const [cart, setCart] = useState<CartItem[]>([]);
  const [scanCode, setScanCode] = useState("");
  const [scanBusy, setScanBusy] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [allOpen, setAllOpen] = useState(false);
  const [dialogSearch, setDialogSearch] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerMobile, setCustomerMobile] = useState("");
  const [fulfillment, setFulfillment] = useState<"takeaway" | "pickup" | "delivery">("takeaway");
  const [slotId, setSlotId] = useState(slots[0]?.id ?? "");
  const [pickupDate, setPickupDate] = useState(today);
  const [recipientName, setRecipientName] = useState("");
  const [recipientMobile, setRecipientMobile] = useState("");
  const [addressLine, setAddressLine] = useState("");
  const [barangay, setBarangay] = useState("");
  const [municipality, setMunicipality] = useState("");
  const [landmark, setLandmark] = useState("");
  const [deliveryFee, setDeliveryFee] = useState("");
  const [discount, setDiscount] = useState("0");
  const [methodId, setMethodId] = useState(methods[0]?.id ?? "");
  const [amountTouched, setAmountTouched] = useState(false);
  const [amountReceived, setAmountReceived] = useState("");
  const [referenceNo, setReferenceNo] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<SaleCheckoutResult | null>(null);
  const keyCounter = useRef(1);
  const initialRan = useRef(false);

  const addLookupItem = useCallback((item: Extract<SaleLookupResult, { ok: true }>["item"]) => {
    setCart((prev) => {
      if (item.kind === "unit") {
        if (prev.some((line) => line.unitId === item.unitId)) {
          setError(`Unit ${item.unitCode} is already in the cart.`);
          return prev;
        }
        const key = `line-${keyCounter.current++}`;
        return [
          ...prev,
          {
            key,
            kind: "unit",
            variantId: item.variantId,
            unitId: item.unitId,
            unitCode: item.unitCode,
            sku: item.sku,
            productName: item.productName,
            variantName: item.variantName,
            catalogPrice: item.price,
            qty: 1,
            unitPrice: String(item.price),
            overrideReason: "",
            overrideNote: "",
          },
        ];
      }
      const existingIndex = prev.findIndex(
        (line) =>
          line.kind === "variant" &&
          line.variantId === item.variantId &&
          Number(line.unitPrice) === item.price &&
          !line.overrideReason,
      );
      if (existingIndex >= 0) {
        return prev.map((line, index) =>
          index === existingIndex ? { ...line, qty: line.qty + 1 } : line,
        );
      }
      const key = `line-${keyCounter.current++}`;
      return [
        ...prev,
        {
          key,
          kind: "variant",
          variantId: item.variantId,
          unitId: null,
          unitCode: null,
          sku: item.sku,
          productName: item.productName,
          variantName: item.variantName,
          catalogPrice: item.price,
          qty: 1,
          unitPrice: String(item.price),
          overrideReason: "",
          overrideNote: "",
        },
      ];
    });
  }, []);

  const addCode = useCallback(
    async (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) return;
      setScanBusy(true);
      setError(null);
      const lookup = await lookupSaleCodeAction(trimmed, branchId);
      setScanBusy(false);
      if (!lookup.ok) {
        setError(lookup.error);
        return;
      }
      addLookupItem(lookup.item);
      setScanCode("");
      setAmountTouched(false);
    },
    [addLookupItem, branchId],
  );

  useEffect(() => {
    if (!initialScanCode || initialRan.current) return;
    initialRan.current = true;
    const timer = setTimeout(() => {
      void addCode(initialScanCode);
    }, 0);
    return () => clearTimeout(timer);
  }, [addCode, initialScanCode]);

  const subtotal = roundMoney(
    cart.reduce((sum, line) => {
      const price = Number(line.unitPrice);
      return sum + (Number.isFinite(price) ? price * line.qty : 0);
    }, 0),
  );
  const discountNumber = Number(discount) || 0;
  const parsedDeliveryFee = parseCustomerDeliveryFee(deliveryFee);
  const deliveryFeeValue =
    fulfillment === "delivery" && parsedDeliveryFee.ok ? parsedDeliveryFee.value : 0;
  const total = roundMoney(Math.max(0, subtotal - discountNumber) + deliveryFeeValue);
  const effectiveAmount = amountTouched ? amountReceived : String(total);
  const changePreview =
    Number(effectiveAmount) >= total ? roundMoney(Number(effectiveAmount) - total) : 0;

  const searchQuery = search.trim().toLowerCase();
  const filteredVariants = searchQuery
    ? variants.filter((variant) =>
        [variant.productName, variant.name, variant.sku].some((text) =>
          text.toLowerCase().includes(searchQuery),
        ),
      )
    : [];
  const dialogQuery = dialogSearch.trim().toLowerCase();
  const dialogVariants = dialogQuery
    ? variants.filter((variant) =>
        [variant.productName, variant.name, variant.sku].some((text) =>
          text.toLowerCase().includes(dialogQuery),
        ),
      )
    : variants;

  useEffect(() => {
    if (!allOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setAllOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [allOpen]);

  function addVariant(variant: SaleVariantOption) {
    addLookupItem({
      kind: "variant",
      variantId: variant.id,
      unitId: null,
      unitCode: null,
      sku: variant.sku,
      productName: variant.productName,
      variantName: variant.name,
      price: variant.price,
      isAddon: variant.isAddon,
    });
    setAmountTouched(false);
  }

  function updateLine(key: string, patch: Partial<CartItem>) {
    setCart((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function removeLine(key: string) {
    setCart((prev) => prev.filter((line) => line.key !== key));
  }

  async function submitSale() {
    if (cart.length === 0) {
      setError("Add at least one item to the sale.");
      return;
    }
    if (!methodId) {
      setError("Choose a payment method.");
      return;
    }
    if (fulfillment === "delivery") {
      if (!recipientName.trim() || !recipientMobile.trim() || !addressLine.trim() || !barangay.trim() || !municipality.trim()) {
        setError("Complete the recipient name, mobile, street, barangay and municipality for delivery.");
        return;
      }
      if (!parsedDeliveryFee.ok) {
        setError(parsedDeliveryFee.error);
        return;
      }
    }
    setSubmitting(true);
    setError(null);
    const response = await completeSaleAction({
      branchId,
      items: cart.map((line) => ({
        kind: line.kind,
        variantId: line.variantId,
        unitId: line.unitId,
        qty: line.qty,
        unitPrice: Number(line.unitPrice),
        overrideReason: line.overrideReason || null,
        overrideNote: line.overrideNote || null,
      })),
      customerName: customerName.trim() || undefined,
      customerMobile: customerMobile.trim() || undefined,
      fulfillment,
      fulfillmentDate: pickupDate || today,
      slotId: slotId || undefined,
      recipientName: fulfillment === "delivery" ? recipientName.trim() : undefined,
      recipientMobile: fulfillment === "delivery" ? recipientMobile.trim() : undefined,
      addressLine: fulfillment === "delivery" ? addressLine.trim() : undefined,
      barangay: fulfillment === "delivery" ? barangay.trim() : undefined,
      municipality: fulfillment === "delivery" ? municipality.trim() : undefined,
      landmark: fulfillment === "delivery" ? landmark.trim() || undefined : undefined,
      deliveryFee: fulfillment === "delivery" ? deliveryFee.trim() : undefined,
      discountTotal: discountNumber,
      payment: {
        methodId,
        amount: Number(effectiveAmount),
        referenceNo: referenceNo.trim() || undefined,
      },
    });
    setSubmitting(false);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setResult(response);
    setCart([]);
    setCustomerName("");
    setCustomerMobile("");
    setDiscount("0");
    setAmountTouched(false);
    setAmountReceived("");
    setReferenceNo("");
    setFulfillment("takeaway");
    setRecipientName("");
    setRecipientMobile("");
    setAddressLine("");
    setBarangay("");
    setMunicipality("");
    setLandmark("");
    setDeliveryFee("");
  }

  if (result?.ok) {
    return (
      <div className="rounded-2xl border border-success/30 bg-card p-6 text-center shadow-sm">
        <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-success/10 text-success">
          <Check className="size-8" aria-hidden="true" />
        </div>
        <h2 className="mt-3 font-heading text-2xl font-semibold">Sale complete</h2>
        <p className="mt-1 font-mono text-sm">{result.orderNo}</p>
        <p className="mt-3 text-lg font-semibold">Total {formatPeso(result.total)}</p>
        {result.change > 0 ? (
          <p className="text-base">Change {formatPeso(result.change)}</p>
        ) : null}
        <div className="mt-4 flex flex-col gap-2">
          <Link
            href={`/print/receipt?order=${result.orderId}`}
            className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border px-4 text-base font-medium"
          >
            Print Acknowledgement Receipt
          </Link>
          <Button
            type="button"
            className="min-h-12 text-base"
            onClick={() => setResult(null)}
          >
            New sale
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[1fr_400px] lg:items-start lg:gap-6">
      {/* Left: scan + products */}
      <div className="flex flex-col gap-4">
        <div className="rounded-2xl border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <ScanLine className="size-4 text-brand-plum" aria-hidden="true" />
              Scan SKU / unit / label
            </p>
            <button
              type="button"
              onClick={() => setCameraOpen((open) => !open)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-medium"
            >
              <Camera className="size-4" aria-hidden="true" />
              {cameraOpen ? "Hide camera" : "Camera"}
            </button>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void addCode(scanCode);
            }}
            className="mt-2 flex gap-2"
          >
            <input
              value={scanCode}
              onChange={(event) => setScanCode(event.target.value)}
              placeholder="Scan or type code…"
              autoComplete="off"
              className="min-h-12 min-w-0 flex-1 rounded-xl border border-input bg-background px-3 font-mono text-base"
            />
            <Button type="submit" className="min-h-12 px-4" disabled={scanBusy}>
              {scanBusy ? "…" : "Add"}
            </Button>
          </form>
          {cameraOpen ? (
            <div className="mt-3">
              <ScanCamera
                compact
                paused={scanBusy || submitting}
                onScan={(code) => {
                  void addCode(code);
                }}
              />
            </div>
          ) : null}
          {error ? (
            <p
              role="alert"
              className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </p>
          ) : null}
        </div>

        <div className="rounded-2xl border border-border bg-card p-4">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search products or SKU…"
              className="min-h-11 w-full rounded-xl border border-input bg-background pl-9 pr-3 text-sm"
            />
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              {searchQuery
                ? `${filteredVariants.length} match${filteredVariants.length === 1 ? "" : "es"}`
                : "Type a product name or SKU to see matches, or browse all products."}
            </p>
            <button
              type="button"
              onClick={() => {
                setDialogSearch("");
                setAllOpen(true);
              }}
              disabled={variants.length === 0}
              className="min-h-10 rounded-xl border border-border bg-background px-3 text-sm font-semibold hover:bg-muted disabled:opacity-50"
            >
              View all products ({variants.length})
            </button>
          </div>

          {variants.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">
              No active products available in POS.
            </p>
          ) : searchQuery ? (
            filteredVariants.length === 0 ? (
              <p className="mt-3 rounded-xl border border-border bg-muted/50 px-3 py-3 text-sm text-muted-foreground">
                No products match “{search.trim()}”. Try another name or SKU.
              </p>
            ) : (
              <div
                className={cn(
                  "mt-3 grid gap-2",
                  layout === "desktop" ? "sm:grid-cols-2 xl:grid-cols-3" : "grid-cols-1 sm:grid-cols-2",
                )}
              >
                {filteredVariants.map((variant) => (
                  <ProductPickButton
                    key={variant.id}
                    variant={variant}
                    onPick={() => addVariant(variant)}
                  />
                ))}
              </div>
            )
          ) : null}
        </div>
      </div>

      {allOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="all-products-title"
          onClick={(event) => {
            if (event.target === event.currentTarget) setAllOpen(false);
          }}
        >
          <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl border border-border bg-card shadow-2xl sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <h2 id="all-products-title" className="text-base font-semibold">
                All products ({dialogVariants.length})
              </h2>
              <button
                type="button"
                onClick={() => setAllOpen(false)}
                aria-label="Close all products"
                className="flex size-10 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>
            <div className="border-b border-border p-3">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <input
                  value={dialogSearch}
                  onChange={(event) => setDialogSearch(event.target.value)}
                  autoFocus
                  placeholder="Search products or SKU…"
                  className="min-h-11 w-full rounded-xl border border-input bg-background pl-9 pr-3 text-base"
                />
              </div>
            </div>
            <div className="overflow-y-auto p-3">
              {dialogVariants.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  No products match your search.
                </p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {dialogVariants.map((variant) => (
                    <ProductPickButton
                      key={variant.id}
                      variant={variant}
                      onPick={() => {
                        addVariant(variant);
                        setAllOpen(false);
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Right: cart + payment */}
      <div className="flex flex-col gap-4">
        <div className="rounded-2xl border border-border bg-card p-4">
          <h2 className="text-sm font-semibold">Cart ({cart.length})</h2>
          {cart.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">
              Scan an item or tap a product to start.
            </p>
          ) : (
            <ul className="mt-3 flex flex-col gap-3">
              {cart.map((line) => {
                const price = Number(line.unitPrice);
                const overridden =
                  Number.isFinite(price) && roundMoney(price) !== roundMoney(line.catalogPrice);
                return (
                  <li key={line.key} className="rounded-xl border border-border/70 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium">
                          {line.productName} — {line.variantName}
                        </p>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          {line.sku}
                          {line.unitCode ? ` · unit ${line.unitCode}` : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeLine(line.key)}
                        aria-label={`Remove ${line.productName}`}
                        className="flex size-10 items-center justify-center rounded-lg text-destructive"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {line.kind === "variant" ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            aria-label="Decrease quantity"
                            onClick={() =>
                              updateLine(line.key, { qty: Math.max(1, line.qty - 1) })
                            }
                            className="flex size-10 items-center justify-center rounded-lg border border-border"
                          >
                            <Minus className="size-4" aria-hidden="true" />
                          </button>
                          <span className="w-8 text-center text-base font-semibold">
                            {line.qty}
                          </span>
                          <button
                            type="button"
                            aria-label="Increase quantity"
                            onClick={() => updateLine(line.key, { qty: line.qty + 1 })}
                            className="flex size-10 items-center justify-center rounded-lg border border-border"
                          >
                            <Plus className="size-4" aria-hidden="true" />
                          </button>
                        </div>
                      ) : (
                        <span className="rounded-lg bg-secondary px-2 py-1 text-xs">
                          1 unit
                        </span>
                      )}
                      <label className="flex items-center gap-1 text-xs">
                        <span className="text-muted-foreground">Price ₱</span>
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={line.unitPrice}
                          onChange={(event) =>
                            updateLine(line.key, { unitPrice: event.target.value })
                          }
                          className="h-10 w-24 rounded-lg border border-input bg-background px-2 text-sm"
                        />
                      </label>
                      <span className="ml-auto text-sm font-semibold">
                        {formatPeso(
                          Number.isFinite(price) ? roundMoney(price * line.qty) : 0,
                        )}
                      </span>
                    </div>
                    {overridden ? (
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <select
                          value={line.overrideReason}
                          onChange={(event) =>
                            updateLine(line.key, { overrideReason: event.target.value })
                          }
                          aria-label="Override reason"
                          className="h-10 rounded-lg border border-input bg-background px-2 text-sm"
                        >
                          <option value="">Reason (required)</option>
                          {OVERRIDE_REASONS.map((reason) => (
                            <option key={reason} value={reason}>
                              {reason}
                            </option>
                          ))}
                        </select>
                        <input
                          value={line.overrideNote}
                          onChange={(event) =>
                            updateLine(line.key, { overrideNote: event.target.value })
                          }
                          placeholder="Override note (if other)"
                          className="h-10 rounded-lg border border-input bg-background px-2 text-sm"
                        />
                        <p className="text-[11px] text-muted-foreground sm:col-span-2">
                          Catalog price {formatPeso(line.catalogPrice)}
                        </p>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}

          <div className="mt-3 border-t border-border pt-3 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Subtotal</span>
              <span>{formatPeso(subtotal)}</span>
            </div>
            <label className="mt-2 flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Discount ₱</span>
              <input
                type="number"
                min={0}
                step="0.01"
                value={discount}
                onChange={(event) => setDiscount(event.target.value)}
                className="h-10 w-28 rounded-lg border border-input bg-background px-2 text-right text-sm"
              />
            </label>
            {fulfillment === "delivery" ? (
              <div className="mt-2 flex justify-between">
                <span className="text-muted-foreground">Delivery fee</span>
                <span>{formatPeso(deliveryFeeValue)}</span>
              </div>
            ) : null}
            <div className="mt-2 flex justify-between text-base font-semibold">
              <span>Total</span>
              <span>{formatPeso(total)}</span>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4">
          <h2 className="text-sm font-semibold">Checkout</h2>
          <div className="mt-3 grid gap-3">
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ["takeaway", "Take away"],
                  ["pickup", "Pickup"],
                  ["delivery", "Delivery"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setFulfillment(value)}
                  className={cn(
                    "min-h-12 min-w-0 rounded-xl border px-1.5 text-xs font-semibold sm:text-sm",
                    fulfillment === value
                      ? "border-primary bg-primary/5 text-brand-plum-strong"
                      : "border-border bg-background",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            {fulfillment !== "takeaway" ? (
              <div className="grid min-w-0 grid-cols-2 gap-2">
                <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
                  {fulfillment === "delivery" ? "Delivery date" : "Pickup date"}
                  <input
                    type="date"
                    value={pickupDate}
                    min={today}
                    onChange={(event) => setPickupDate(event.target.value)}
                    className="min-h-11 min-w-0 rounded-xl border border-input bg-background px-3 text-sm text-foreground"
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
                  Delivery / pickup time
                  <select
                    value={slotId}
                    onChange={(event) => setSlotId(event.target.value)}
                    className="min-h-11 min-w-0 rounded-xl border border-input bg-background px-3 text-sm text-foreground"
                  >
                    {slots.map((slot) => (
                      <option key={slot.id} value={slot.id}>
                        {slot.label.toLowerCase() === "open time"
                          ? slot.label
                          : `${slot.letter} · ${slot.label}`}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            ) : null}

            <input
              value={customerName}
              onChange={(event) => setCustomerName(event.target.value)}
              placeholder={fulfillment === "delivery" ? "Buyer name (optional)" : "Customer name (optional)"}
              className="min-h-11 min-w-0 rounded-xl border border-input bg-background px-3 text-base"
            />
            <input
              value={customerMobile}
              onChange={(event) => setCustomerMobile(event.target.value)}
              placeholder="Mobile (optional, 09xx…)"
              inputMode="tel"
              className="min-h-11 min-w-0 rounded-xl border border-input bg-background px-3 text-base"
            />

            {fulfillment === "delivery" ? (
              <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-muted/40 p-3">
                <p className="text-sm font-semibold">Delivery details</p>
                <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                  <input
                    value={recipientName}
                    onChange={(event) => setRecipientName(event.target.value)}
                    placeholder="Recipient name *"
                    aria-label="Recipient name"
                    className="min-h-11 min-w-0 rounded-xl border border-input bg-background px-3 text-base sm:text-sm"
                  />
                  <input
                    value={recipientMobile}
                    onChange={(event) => setRecipientMobile(event.target.value)}
                    placeholder="Recipient mobile *"
                    aria-label="Recipient mobile"
                    inputMode="tel"
                    className="min-h-11 min-w-0 rounded-xl border border-input bg-background px-3 text-base sm:text-sm"
                  />
                  <input
                    value={addressLine}
                    onChange={(event) => setAddressLine(event.target.value)}
                    placeholder="Street address *"
                    aria-label="Street address"
                    className="min-h-11 min-w-0 rounded-xl border border-input bg-background px-3 text-base sm:col-span-2 sm:text-sm"
                  />
                  <input
                    value={barangay}
                    onChange={(event) => setBarangay(event.target.value)}
                    placeholder="Barangay *"
                    aria-label="Barangay"
                    className="min-h-11 min-w-0 rounded-xl border border-input bg-background px-3 text-base sm:text-sm"
                  />
                  <input
                    value={municipality}
                    onChange={(event) => setMunicipality(event.target.value)}
                    placeholder="Municipality / city *"
                    aria-label="Municipality or city"
                    className="min-h-11 min-w-0 rounded-xl border border-input bg-background px-3 text-base sm:text-sm"
                  />
                  <input
                    value={landmark}
                    onChange={(event) => setLandmark(event.target.value)}
                    placeholder="Landmark (optional)"
                    aria-label="Landmark"
                    className="min-h-11 min-w-0 rounded-xl border border-input bg-background px-3 text-base sm:col-span-2 sm:text-sm"
                  />
                  <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground sm:col-span-2">
                    Customer delivery fee ₱ *
                    <input
                      value={deliveryFee}
                      onChange={(event) => {
                        setDeliveryFee(event.target.value);
                        setAmountTouched(false);
                      }}
                      type="number"
                      min={0}
                      step="0.01"
                      placeholder="e.g. 150 (enter 0 for free delivery)"
                      aria-label="Customer delivery fee"
                      className="min-h-11 min-w-0 rounded-xl border border-input bg-background px-3 text-base text-foreground sm:text-sm"
                    />
                    <span className="text-[11px] text-muted-foreground">
                      Required for delivery; enter 0 only for free delivery. The rider fee is a shop
                      cost and is set later on the order.
                    </span>
                  </label>
                </div>
                <p className="text-xs text-muted-foreground">
                  The sale creates a confirmed delivery order and sets the shelf code. Payment now
                  covers the total including the customer delivery fee.
                </p>
              </div>
            ) : null}

            <div className="flex flex-col gap-1">
              <label htmlFor="sale-method" className="text-xs text-muted-foreground">
                Payment method
              </label>
              <select
                id="sale-method"
                value={methodId}
                onChange={(event) => setMethodId(event.target.value)}
                className="min-h-12 rounded-xl border border-input bg-background px-3 text-base"
              >
                {methods.map((method) => (
                  <option key={method.id} value={method.id}>
                    {method.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                Amount received ₱
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={effectiveAmount}
                  onChange={(event) => {
                    setAmountTouched(true);
                    setAmountReceived(event.target.value);
                  }}
                  className="min-h-12 rounded-xl border border-input bg-background px-3 text-base text-foreground"
                />
              </label>
              <div className="flex flex-col justify-end">
                <p className="text-xs text-muted-foreground">Change</p>
                <p className="text-lg font-semibold">{formatPeso(changePreview)}</p>
              </div>
            </div>

            <input
              value={referenceNo}
              onChange={(event) => setReferenceNo(event.target.value)}
              placeholder="Reference no. (GCash/bank)"
              className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm"
            />

            <Button
              type="button"
              className="min-h-14 text-base"
              onClick={() => void submitSale()}
              disabled={submitting || cart.length === 0}
            >
              {submitting ? "Saving sale…" : `Complete sale · ${formatPeso(total)}`}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ProductPickButton({
  variant,
  onPick,
}: {
  variant: SaleVariantOption;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onPick}
      className="flex min-h-16 items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2 text-left transition-colors hover:bg-secondary active:bg-secondary"
    >
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">
          {variant.productName} — {variant.name}
        </span>
        <span className="block font-mono text-[11px] text-muted-foreground">
          {variant.sku}
          {variant.isAddon ? " · add-on" : ""}
        </span>
      </span>
      <span className="whitespace-nowrap text-sm font-semibold">{formatPeso(variant.price)}</span>
    </button>
  );
}
