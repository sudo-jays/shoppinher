"use client";

import Link from "next/link";
import { Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";

import { useCart } from "@/components/shop/cart-provider";
import { checkoutLineTotal } from "@/lib/domain/checkout";
import { formatPeso } from "@/lib/domain/costing";

export function CartPageClient({
  mode,
  pickupEnabled,
  deliveryEnabled,
}: {
  mode: "coming_soon" | "catalog_only" | "ordering";
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
}) {
  const { items, subtotal, updateQty, removeItem, count } = useCart();

  if (items.length === 0) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center px-4 py-16 text-center">
        <span className="inline-flex size-16 items-center justify-center rounded-full bg-secondary text-brand-plum">
          <ShoppingBag className="size-7" aria-hidden="true" />
        </span>
        <h1 className="mt-4 font-heading text-2xl font-semibold">Your cart is empty</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Explore our bouquets and gifts, then add your favorites here.
        </p>
        <Link
          href="/shop"
          className="mt-5 inline-flex min-h-12 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
        >
          Shop the collection
        </Link>
      </div>
    );
  }

  const orderingUnavailable = mode !== "ordering" || (!pickupEnabled && !deliveryEnabled);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-plum">Cart</p>
          <h1 className="mt-1 font-heading text-3xl font-semibold tracking-tight">
            Your cart ({count})
          </h1>
        </div>
        <Link href="/shop" className="text-sm font-semibold text-brand-plum hover:underline">
          Continue shopping
        </Link>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-card px-4 shadow-sm">
          {items.map((item) => {
            const lineTotal = checkoutLineTotal(
              item.unitPrice,
              item.qty,
              item.addons.map((addon) => ({ qty: addon.qty, unitPrice: addon.unitPrice })),
            );
            return (
              <li key={item.id} className="flex gap-3 py-4 sm:gap-4">
                <Link
                  href={`/p/${item.slug}`}
                  className="size-20 shrink-0 overflow-hidden rounded-xl border border-border bg-secondary sm:size-24"
                >
                  {item.imagePath ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/files/${item.imagePath}`}
                      alt=""
                      className="size-full object-cover"
                    />
                  ) : null}
                </Link>
                <div className="min-w-0 flex-1">
                  <Link href={`/p/${item.slug}`} className="font-semibold hover:text-brand-plum">
                    {item.productName}
                  </Link>
                  <p className="text-sm text-muted-foreground">{item.variantName}</p>
                  {item.addons.length > 0 ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Add-ons: {item.addons.map((addon) => `${addon.qty}× ${addon.productName} (${addon.variantName})`).join(", ")}
                    </p>
                  ) : null}
                  {item.options.length > 0 ? (
                    <p className="text-xs text-muted-foreground">
                      {item.options.map((option) => option.name).join(", ")}
                    </p>
                  ) : null}
                  {item.customizationNotes ? (
                    <p className="mt-1 rounded-lg bg-muted px-2 py-1 text-xs text-muted-foreground">
                      Note: {item.customizationNotes}
                    </p>
                  ) : null}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="inline-flex items-center rounded-xl border border-border bg-background">
                      <button
                        type="button"
                        onClick={() => updateQty(item.id, item.qty - 1)}
                        className="inline-flex size-11 items-center justify-center hover:bg-secondary"
                        aria-label={`Decrease ${item.productName} quantity`}
                      >
                        <Minus className="size-4" aria-hidden="true" />
                      </button>
                      <span className="min-w-9 text-center text-sm font-semibold">{item.qty}</span>
                      <button
                        type="button"
                        onClick={() => updateQty(item.id, item.qty + 1)}
                        className="inline-flex size-11 items-center justify-center hover:bg-secondary"
                        aria-label={`Increase ${item.productName} quantity`}
                      >
                        <Plus className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="flex items-center gap-3">
                      <p className="font-heading text-lg font-semibold text-brand-plum-strong">
                        {formatPeso(lineTotal)}
                      </p>
                      <button
                        type="button"
                        onClick={() => removeItem(item.id)}
                        className="inline-flex size-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        aria-label={`Remove ${item.productName}`}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>

        <aside className="h-fit rounded-2xl border border-border bg-card p-5 shadow-sm lg:sticky lg:top-24">
          <h2 className="font-heading text-lg font-semibold">Order summary</h2>
          <dl className="mt-3 flex flex-col gap-2 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Subtotal</dt>
              <dd className="font-semibold">{formatPeso(subtotal)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Delivery fee</dt>
              <dd className="text-right text-xs text-muted-foreground">Confirmed by staff</dd>
            </div>
            <div className="flex justify-between border-t border-border pt-2">
              <dt className="font-medium">Estimated total</dt>
              <dd className="font-heading text-xl font-semibold">{formatPeso(subtotal)}</dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">
            Final prices, minimum payment and delivery fee are checked on the server at checkout.
            Displayed subtotal is for reference only.
          </p>
          {orderingUnavailable ? (
            <div className="mt-4 rounded-xl border border-warning/40 bg-warning/10 px-3 py-3 text-sm text-warning">
              Online checkout is not available right now. You can still message us on Facebook to
              order.
            </div>
          ) : (
            <Link
              href="/checkout"
              className="mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground hover:bg-primary-hover"
            >
              Proceed to checkout
            </Link>
          )}
          <Link
            href="/shop"
            className="mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold hover:bg-secondary"
          >
            Continue shopping
          </Link>
        </aside>
      </div>
    </div>
  );
}
