"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  Info,
  MessageCircle,
  Minus,
  Plus,
  ShoppingBag,
  Sparkles,
  Truck,
  X,
} from "lucide-react";

import { CustomOrderWorkflow } from "@/components/shop/custom-order-workflow";
import { useCart } from "@/components/shop/cart-provider";
import { Badge } from "@/components/ui/badge";
import { formatPeso, formatPriceRange } from "@/lib/domain/costing";
import type {
  StoreAddonProduct,
  StoreProduct,
  StoreProductImage,
  StoreVariant,
} from "@/lib/shop/products";
import { cn } from "@/lib/utils";

interface SelectedAddon {
  variantId: string;
  qty: number;
}

export function ProductDetailClient({
  product,
  images,
  variants,
  addons,
  canOrder,
  customOrdersEnabled,
  facebookUrl,
}: {
  product: StoreProduct;
  images: StoreProductImage[];
  variants: StoreVariant[];
  addons: StoreAddonProduct[];
  canOrder: boolean;
  customOrdersEnabled: boolean;
  facebookUrl: string;
}) {
  const { addItem, openCart } = useCart();
  const [selectedVariantId, setSelectedVariantId] = useState(variants[0]?.id ?? "");
  const [activeImage, setActiveImage] = useState(0);
  const [qty, setQty] = useState(1);
  const [selectedAddons, setSelectedAddons] = useState<Record<string, SelectedAddon>>({});
  const [notes, setNotes] = useState("");
  const customizeDialogRef = useRef<HTMLDialogElement>(null);
  const canCustomize = canOrder && customOrdersEnabled && product.is_customizable;
  const [error, setError] = useState<string | null>(null);

  const selectedVariant = variants.find((variant) => variant.id === selectedVariantId) ?? variants[0];
  const unitPrice = Number(selectedVariant?.price ?? product.min_price);
  const gallery = useMemo(() => {
    if (images.length > 0) return images.map((image) => image.path_full);
    return product.image_path ? [product.image_path] : [];
  }, [images, product.image_path]);

  const addonPerUnit = useMemo(() => {
    let total = 0;
    for (const addon of addons) {
      const selected = selectedAddons[addon.id];
      if (!selected) continue;
      const variant = addon.variants.find((item) => item.id === selected.variantId);
      if (variant) total += Number(variant.price) * selected.qty;
    }
    return total;
  }, [addons, selectedAddons]);

  const lineEstimate = (unitPrice + addonPerUnit) * qty;

  const toggleAddon = (addon: StoreAddonProduct) => {
    setError(null);
    setSelectedAddons((current) => {
      const next = { ...current };
      if (next[addon.id]) {
        delete next[addon.id];
      } else {
        next[addon.id] = { variantId: addon.variants[0].id, qty: 1 };
      }
      return next;
    });
  };

  const updateAddon = (addon: StoreAddonProduct, patch: Partial<SelectedAddon>) => {
    setSelectedAddons((current) => {
      const existing = current[addon.id];
      if (!existing) return current;
      return { ...current, [addon.id]: { ...existing, ...patch } };
    });
  };

  const handleAdd = () => {
    setError(null);
    if (!selectedVariant) {
      setError("This product is not available right now.");
      return;
    }
    if (product.is_sold_out) {
      setError("This product is sold out.");
      return;
    }
    const addonLines = [];
    for (const addon of addons) {
      const selected = selectedAddons[addon.id];
      if (!selected) continue;
      const variant = addon.variants.find((item) => item.id === selected.variantId);
      if (!variant) continue;
      addonLines.push({
        variantId: variant.id,
        productName: addon.name,
        variantName: variant.name,
        unitPrice: Number(variant.price),
        qty: selected.qty,
      });
    }
    addItem({
      variantId: selectedVariant.id,
      productId: product.id,
      slug: product.slug,
      productName: product.name,
      variantName: selectedVariant.name,
      sku: selectedVariant.sku,
      unitPrice,
      imagePath: gallery[0] ?? null,
      qty,
      addons: addonLines,
      options: [],
      customizationNotes: notes.trim() || null,
    });
    openCart();
  };

  return (
    <div className="pb-28 lg:pb-0">
      <div className="grid gap-6 lg:grid-cols-2 lg:gap-10">
        <div className="min-w-0">
          <div className="relative aspect-square overflow-hidden rounded-3xl border border-border bg-secondary">
            {gallery[activeImage] ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/files/${gallery[activeImage]}`}
                alt={product.name}
                className="size-full object-cover"
              />
            ) : (
              <div className="flex size-full items-center justify-center">
                <Image
                  src="/brand/shoppinher-logo.jpg"
                  alt=""
                  width={180}
                  height={180}
                  unoptimized
                  className="size-32 rounded-full object-cover opacity-60"
                />
              </div>
            )}
            <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
              {product.is_sold_out ? <Badge variant="destructive">Sold out</Badge> : null}
              {product.is_featured_online && !product.is_sold_out ? (
                <Badge variant="default">Featured</Badge>
              ) : null}
              {product.is_customizable ? <Badge variant="outline">Customizable</Badge> : null}
            </div>
          </div>
          {gallery.length > 1 ? (
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
              {gallery.map((path, index) => (
                <button
                  key={`${path}-${index}`}
                  type="button"
                  onClick={() => setActiveImage(index)}
                  className={cn(
                    "size-16 shrink-0 overflow-hidden rounded-xl border-2 bg-secondary",
                    activeImage === index ? "border-primary" : "border-transparent opacity-70",
                  )}
                  aria-label={`View image ${index + 1}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/files/${path}`} alt="" className="size-full object-cover" />
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-plum">
            {product.category_name}
          </p>
          <h1 className="mt-1 font-heading text-3xl font-semibold tracking-tight sm:text-4xl">
            {product.name}
          </h1>
          {product.short_desc ? (
            <p className="mt-2 text-base text-muted-foreground">{product.short_desc}</p>
          ) : null}
          <p className="mt-4 font-heading text-2xl font-semibold text-brand-plum-strong">
            {selectedVariant
              ? formatPriceRange(
                  Number(selectedVariant.price),
                  selectedVariant.price_max === null ? null : Number(selectedVariant.price_max),
                )
              : formatPriceRange(Number(product.min_price), Number(product.max_price))}
          </p>

          {variants.length > 1 ? (
            <div className="mt-5">
              <p className="text-sm font-semibold">Choose a size</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {variants.map((variant) => (
                  <button
                    key={variant.id}
                    type="button"
                    onClick={() => setSelectedVariantId(variant.id)}
                    className={cn(
                      "min-h-11 rounded-xl border px-3 text-sm font-medium transition-colors",
                      selectedVariantId === variant.id
                        ? "border-primary bg-primary/10 text-brand-plum-strong"
                        : "border-border bg-background hover:bg-secondary",
                    )}
                  >
                    {variant.name} · {formatPeso(Number(variant.price))}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold">Quantity</span>
            <div className="inline-flex items-center rounded-xl border border-border bg-background">
              <button
                type="button"
                onClick={() => setQty((value) => Math.max(1, value - 1))}
                className="inline-flex size-11 items-center justify-center hover:bg-secondary"
                aria-label="Decrease quantity"
              >
                <Minus className="size-4" aria-hidden="true" />
              </button>
              <span className="min-w-10 text-center text-base font-semibold">{qty}</span>
              <button
                type="button"
                onClick={() => setQty((value) => Math.min(100, value + 1))}
                className="inline-flex size-11 items-center justify-center hover:bg-secondary"
                aria-label="Increase quantity"
              >
                <Plus className="size-4" aria-hidden="true" />
              </button>
            </div>
            <p className="text-sm text-muted-foreground">
              Estimate: <strong className="text-foreground">{formatPeso(lineEstimate)}</strong>
            </p>
          </div>

          {canCustomize ? (
            <>
              <button
                type="button"
                onClick={() => {
                  customizeDialogRef.current?.showModal();
                }}
                className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-primary bg-primary/5 px-4 text-sm font-semibold text-brand-plum-strong hover:bg-primary/10"
              >
                <Sparkles className="size-4" aria-hidden="true" />
                Customize this design — request a quote
              </button>
              <dialog
                ref={customizeDialogRef}
                aria-labelledby="customize-prompt-title"
                className="m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto rounded-2xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/50"
                onClick={(event) => {
                  if (event.target === customizeDialogRef.current) {
                    customizeDialogRef.current?.close();
                  }
                }}
              >
                <div className="flex flex-col gap-4 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 id="customize-prompt-title" className="font-heading text-xl font-semibold">
                        Customize this design
                      </h2>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Custom arrangements are made to order and quoted by our team.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => customizeDialogRef.current?.close()}
                      aria-label="Close customize prompt"
                      className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary"
                    >
                      <X className="size-5" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm text-warning">
                    <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <p>
                      <strong>Customizations may come with a different price.</strong> No price is
                      shown and no payment is needed when you submit your request. Our staff will
                      review it and send you a quote; your order is only confirmed after you accept
                      the quote and pay at least the minimum downpayment.
                    </p>
                  </div>

                  <div>
                    <p className="text-sm font-semibold">How customized orders work</p>
                    <CustomOrderWorkflow className="mt-2" />
                  </div>

                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Link
                      href={`/customize?product=${encodeURIComponent(product.slug)}`}
                      className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
                    >
                      Continue to customize
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => customizeDialogRef.current?.close()}
                      className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-secondary"
                    >
                      Not now
                    </button>
                  </div>
                </div>
              </dialog>
            </>
          ) : null}

          {addons.length > 0 ? (
            <div className="mt-6">
              <p className="text-sm font-semibold">Add something extra</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Add-ons apply to each bouquet/item.
              </p>
              <div className="mt-3 flex flex-col gap-2.5">
                {addons.map((addon) => {
                  const selected = selectedAddons[addon.id];
                  const variant = selected
                    ? addon.variants.find((item) => item.id === selected.variantId)
                    : null;
                  return (
                    <div
                      key={addon.id}
                      className={cn(
                        "rounded-2xl border p-3 transition-colors",
                        selected ? "border-primary bg-primary/5" : "border-border bg-background",
                      )}
                    >
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          onClick={() => toggleAddon(addon)}
                          aria-pressed={Boolean(selected)}
                          className={cn(
                            "mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-md border",
                            selected
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-input bg-background",
                          )}
                          aria-label={`${selected ? "Remove" : "Add"} ${addon.name}`}
                        >
                          {selected ? <Check className="size-4" aria-hidden="true" /> : null}
                        </button>
                        <div className="size-12 shrink-0 overflow-hidden rounded-lg border border-border bg-secondary">
                          {addon.image_path ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={`/api/files/${addon.image_path}`}
                              alt=""
                              className="size-full object-cover"
                            />
                          ) : null}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold">{addon.name}</p>
                          {addon.short_desc ? (
                            <p className="text-xs text-muted-foreground">{addon.short_desc}</p>
                          ) : null}
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <select
                              value={selected?.variantId ?? addon.variants[0].id}
                              onChange={(event) =>
                                updateAddon(addon, { variantId: event.target.value })
                              }
                              disabled={!selected}
                              className="h-10 rounded-lg border border-input bg-background px-2 text-sm disabled:opacity-60"
                              aria-label={`${addon.name} option`}
                            >
                              {addon.variants.map((item) => (
                                <option key={item.id} value={item.id}>
                                  {item.name} · {formatPeso(Number(item.price))}
                                </option>
                              ))}
                            </select>
                            {selected ? (
                              <>
                                <div className="inline-flex items-center rounded-lg border border-border bg-background">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateAddon(addon, { qty: Math.max(1, selected.qty - 1) })
                                    }
                                    className="inline-flex size-9 items-center justify-center"
                                    aria-label={`Decrease ${addon.name} quantity`}
                                  >
                                    <Minus className="size-3.5" aria-hidden="true" />
                                  </button>
                                  <span className="min-w-7 text-center text-sm font-semibold">
                                    {selected.qty}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateAddon(addon, {
                                        qty: Math.min(100, selected.qty + 1),
                                      })
                                    }
                                    className="inline-flex size-9 items-center justify-center"
                                    aria-label={`Increase ${addon.name} quantity`}
                                  >
                                    <Plus className="size-3.5" aria-hidden="true" />
                                  </button>
                                </div>
                                {variant ? (
                                  <span className="text-xs font-medium text-muted-foreground">
                                    +{formatPeso(Number(variant.price))} each
                                  </span>
                                ) : null}
                              </>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="mt-6">
            <label htmlFor="product-notes" className="text-sm font-semibold">
              Card message or customization notes (optional)
            </label>
            <textarea
              id="product-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={500}
              rows={3}
              placeholder="e.g. Happy birthday! Write on the card: …"
              className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2 text-base sm:text-sm"
            />
          </div>

          {error ? (
            <p
              role="alert"
              className="mt-4 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </p>
          ) : null}

          <div className="mt-5 hidden gap-3 lg:flex">
            {canOrder ? (
              <button
                type="button"
                onClick={handleAdd}
                disabled={product.is_sold_out}
                className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ShoppingBag className="size-5" aria-hidden="true" />
                {product.is_sold_out ? "Sold out" : `Add to cart · ${formatPeso(lineEstimate)}`}
              </button>
            ) : (
              <a
                href={facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground"
              >
                <MessageCircle className="size-5" aria-hidden="true" />
                Order via Messenger
              </a>
            )}
          </div>

          <div className="mt-6 grid gap-2 rounded-2xl border border-border bg-muted/60 p-4 text-xs text-muted-foreground sm:grid-cols-3">
            <p className="flex items-center gap-1.5">
              <Sparkles className="size-4 text-brand-plum" aria-hidden="true" />
              Handmade per order
            </p>
            <p className="flex items-center gap-1.5">
              <Truck className="size-4 text-brand-plum" aria-hidden="true" />
              Pickup or delivery
            </p>
            <p className="flex items-center gap-1.5">
              <Check className="size-4 text-brand-plum" aria-hidden="true" />
              Tracked order updates
            </p>
          </div>

          {product.description ? (
            <div className="mt-6 border-t border-border pt-5">
              <h2 className="font-heading text-lg font-semibold">Details</h2>
              <p className="mt-2 text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground">
                {product.description}
              </p>
            </div>
          ) : null}
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 px-4 py-3 shadow-[0_-4px_18px_rgba(0,0,0,0.08)] backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <div className="min-w-0">
            <p className="truncate text-xs text-muted-foreground">
              {selectedVariant?.name ?? product.name}
              {product.is_sold_out ? " · Sold out" : ""}
            </p>
            <p className="font-heading text-lg font-semibold">{formatPeso(lineEstimate)}</p>
          </div>
          {canOrder ? (
            <button
              type="button"
              onClick={handleAdd}
              disabled={product.is_sold_out}
              className="ml-auto inline-flex min-h-12 shrink-0 items-center gap-2 rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground disabled:opacity-50"
            >
              <ShoppingBag className="size-5" aria-hidden="true" />
              {product.is_sold_out ? "Sold out" : "Add to cart"}
            </button>
          ) : (
            <a
              href={facebookUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="ml-auto inline-flex min-h-12 shrink-0 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
            >
              <MessageCircle className="size-4" aria-hidden="true" />
              Order via Messenger
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
