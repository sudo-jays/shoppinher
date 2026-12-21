"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Minus, Plus, ShoppingBag, Trash2, X } from "lucide-react";

import { checkoutLineTotal } from "@/lib/domain/checkout";
import { formatPeso } from "@/lib/domain/costing";
import { cn } from "@/lib/utils";

export interface CartAddon {
  variantId: string;
  productName: string;
  variantName: string;
  unitPrice: number;
  qty: number;
}

export interface CartOption {
  optionId: string;
  name: string;
}

export interface CartItem {
  id: string;
  variantId: string;
  productId: string;
  slug: string;
  productName: string;
  variantName: string;
  sku: string;
  unitPrice: number;
  imagePath: string | null;
  qty: number;
  addons: CartAddon[];
  options: CartOption[];
  customizationNotes: string | null;
}

interface CartContextValue {
  items: CartItem[];
  count: number;
  subtotal: number;
  mode: "coming_soon" | "catalog_only" | "ordering";
  addItem: (item: Omit<CartItem, "id">) => void;
  updateQty: (id: string, qty: number) => void;
  removeItem: (id: string) => void;
  clearCart: () => void;
  openCart: () => void;
  closeCart: () => void;
  cartOpen: boolean;
}

const STORAGE_KEY = "shoppinher_cart_v1";
const CartContext = createContext<CartContextValue | null>(null);

function buildLineId(item: Omit<CartItem, "id">): string {
  const addons = [...item.addons]
    .sort((a, b) => a.variantId.localeCompare(b.variantId))
    .map((addon) => `${addon.variantId}:${addon.qty}`)
    .join(",");
  const options = [...item.options]
    .sort((a, b) => a.optionId.localeCompare(b.optionId))
    .map((option) => option.optionId)
    .join(",");
  return `${item.variantId}|${addons}|${options}|${item.customizationNotes ?? ""}`;
}

function sanitizeStoredItems(value: unknown): CartItem[] {
  if (!Array.isArray(value)) return [];
  const result: CartItem[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Partial<CartItem>;
    if (
      typeof item.variantId !== "string" ||
      typeof item.productName !== "string" ||
      typeof item.variantName !== "string" ||
      typeof item.unitPrice !== "number" ||
      typeof item.qty !== "number" ||
      item.qty < 1
    ) {
      continue;
    }
    result.push({
      id: typeof item.id === "string" ? item.id : buildLineId(item as Omit<CartItem, "id">),
      variantId: item.variantId,
      productId: typeof item.productId === "string" ? item.productId : "",
      slug: typeof item.slug === "string" ? item.slug : "",
      productName: item.productName,
      variantName: item.variantName,
      sku: typeof item.sku === "string" ? item.sku : "",
      unitPrice: item.unitPrice,
      imagePath: typeof item.imagePath === "string" ? item.imagePath : null,
      qty: Math.min(100, Math.trunc(item.qty)),
      addons: Array.isArray(item.addons)
        ? item.addons
            .filter((addon): addon is CartAddon => Boolean(addon && typeof addon.variantId === "string"))
            .map((addon) => ({
              variantId: addon.variantId,
              productName: addon.productName ?? "",
              variantName: addon.variantName ?? "",
              unitPrice: Number(addon.unitPrice) || 0,
              qty: Math.max(1, Math.trunc(Number(addon.qty) || 1)),
            }))
        : [],
      options: Array.isArray(item.options)
        ? item.options
            .filter((option): option is CartOption => Boolean(option && typeof option.optionId === "string"))
            .map((option) => ({ optionId: option.optionId, name: option.name ?? "" }))
        : [],
      customizationNotes:
        typeof item.customizationNotes === "string" ? item.customizationNotes : null,
    });
  }
  return result;
}

export function CartProvider({
  mode,
  children,
}: {
  mode: "coming_soon" | "catalog_only" | "ordering";
  children: ReactNode;
}) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pathname = usePathname();

  useEffect(() => {
    queueMicrotask(() => {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) setItems(sanitizeStoredItems(JSON.parse(raw)));
      } catch {
        // Ignore corrupt localStorage; cart starts empty.
      }
      setHydrated(true);
    });
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Storage may be unavailable (private mode); cart still works in-memory.
    }
  }, [items, hydrated]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (cartOpen && !dialog.open) dialog.showModal();
    if (!cartOpen && dialog.open) dialog.close();
  }, [cartOpen]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2200);
  }, []);

  const addItem = useCallback(
    (item: Omit<CartItem, "id">) => {
      const id = buildLineId(item);
      setItems((current) => {
        const existing = current.find((line) => line.id === id);
        if (existing) {
          return current.map((line) =>
            line.id === id ? { ...line, qty: Math.min(100, line.qty + item.qty) } : line,
          );
        }
        return [...current, { ...item, id }];
      });
      showToast(`${item.productName} — ${item.variantName} added to cart`);
    },
    [showToast],
  );

  const updateQty = useCallback((id: string, qty: number) => {
    setItems((current) =>
      current
        .map((line) =>
          line.id === id ? { ...line, qty: Math.max(1, Math.min(100, Math.trunc(qty) || 1)) } : line,
        )
        .filter((line) => line.qty > 0),
    );
  }, []);

  const removeItem = useCallback((id: string) => {
    setItems((current) => current.filter((line) => line.id !== id));
  }, []);

  const clearCart = useCallback(() => setItems([]), []);

  const count = useMemo(() => items.reduce((sum, item) => sum + item.qty, 0), [items]);
  const subtotal = useMemo(
    () =>
      items.reduce(
        (sum, item) =>
          sum +
          checkoutLineTotal(
            item.unitPrice,
            item.qty,
            item.addons.map((addon) => ({ qty: addon.qty, unitPrice: addon.unitPrice })),
          ),
        0,
      ),
    [items],
  );

  const value = useMemo<CartContextValue>(
    () => ({
      items,
      count,
      subtotal,
      mode,
      addItem,
      updateQty,
      removeItem,
      clearCart,
      openCart: () => setCartOpen(true),
      closeCart: () => setCartOpen(false),
      cartOpen,
    }),
    [items, count, subtotal, mode, addItem, updateQty, removeItem, clearCart, cartOpen],
  );

  const hideBar = pathname === "/cart" || pathname === "/checkout";

  return (
    <CartContext.Provider value={value}>
      {children}
      <dialog
        ref={dialogRef}
        onClose={() => setCartOpen(false)}
        onClick={(event) => {
          if (event.target === dialogRef.current) setCartOpen(false);
        }}
        className="cart-drawer m-0 ml-auto h-full max-h-none w-full max-w-md bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/40"
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="flex items-center gap-2 font-heading text-lg font-semibold">
              <ShoppingBag className="size-5 text-brand-plum" aria-hidden="true" />
              Your cart {count > 0 ? `(${count})` : ""}
            </h2>
            <button
              type="button"
              onClick={() => setCartOpen(false)}
              className="inline-flex size-11 items-center justify-center rounded-full border border-border bg-background hover:bg-secondary"
              aria-label="Close cart"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
          {items.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
              <ShoppingBag className="size-10 text-muted-foreground/60" aria-hidden="true" />
              <p className="font-medium">Your cart is empty</p>
              <p className="text-sm text-muted-foreground">
                Browse our bouquets and add something lovely.
              </p>
              <Link
                href="/shop"
                onClick={() => setCartOpen(false)}
                className="mt-2 inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
              >
                Shop flowers
              </Link>
            </div>
          ) : (
            <>
              <ul className="flex-1 divide-y divide-border overflow-y-auto px-4">
                {items.map((item) => (
                  <li key={item.id} className="flex gap-3 py-3">
                    <div className="size-16 shrink-0 overflow-hidden rounded-lg border border-border bg-secondary">
                      {item.imagePath ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={`/api/files/${item.imagePath}`}
                          alt=""
                          className="size-full object-cover"
                        />
                      ) : null}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{item.productName}</p>
                      <p className="truncate text-xs text-muted-foreground">{item.variantName}</p>
                      {item.addons.length > 0 ? (
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          + {item.addons.map((addon) => `${addon.qty}× ${addon.productName}`).join(", ")}
                        </p>
                      ) : null}
                      {item.options.length > 0 ? (
                        <p className="text-[11px] text-muted-foreground">
                          {item.options.map((option) => option.name).join(", ")}
                        </p>
                      ) : null}
                      <div className="mt-1.5 flex items-center justify-between gap-2">
                        <div className="inline-flex items-center rounded-lg border border-border">
                          <button
                            type="button"
                            onClick={() => updateQty(item.id, item.qty - 1)}
                            className="inline-flex size-9 items-center justify-center hover:bg-secondary"
                            aria-label={`Decrease ${item.productName} quantity`}
                          >
                            <Minus className="size-4" aria-hidden="true" />
                          </button>
                          <span className="min-w-8 text-center text-sm font-medium">{item.qty}</span>
                          <button
                            type="button"
                            onClick={() => updateQty(item.id, item.qty + 1)}
                            className="inline-flex size-9 items-center justify-center hover:bg-secondary"
                            aria-label={`Increase ${item.productName} quantity`}
                          >
                            <Plus className="size-4" aria-hidden="true" />
                          </button>
                        </div>
                        <p className="text-sm font-semibold text-brand-plum-strong">
                          {formatPeso(
                            checkoutLineTotal(
                              item.unitPrice,
                              item.qty,
                              item.addons.map((addon) => ({
                                qty: addon.qty,
                                unitPrice: addon.unitPrice,
                              })),
                            ),
                          )}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      aria-label={`Remove ${item.productName}`}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="border-t border-border px-4 py-4">
                <div className="mb-3 flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span className="font-heading text-lg font-semibold">{formatPeso(subtotal)}</span>
                </div>
                <p className="mb-3 text-[11px] text-muted-foreground">
                  Final total, minimum payment and delivery fee are confirmed at checkout.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    href="/cart"
                    onClick={() => setCartOpen(false)}
                    className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border bg-background px-3 text-sm font-semibold hover:bg-secondary"
                  >
                    View cart
                  </Link>
                  <Link
                    href={mode === "ordering" ? "/checkout" : "/cart"}
                    onClick={() => setCartOpen(false)}
                    className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-3 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
                  >
                    {mode === "ordering" ? "Checkout" : "Review cart"}
                  </Link>
                </div>
              </div>
            </>
          )}
        </div>
      </dialog>

      {!hideBar && items.length > 0 && mode === "ordering" ? (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 px-4 py-3 shadow-[0_-4px_18px_rgba(0,0,0,0.08)] backdrop-blur lg:hidden">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
            <div>
              <p className="text-xs text-muted-foreground">{count} item{count === 1 ? "" : "s"}</p>
              <p className="font-heading text-lg font-semibold">{formatPeso(subtotal)}</p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                className="inline-flex min-h-12 items-center rounded-xl border border-border px-3 text-sm font-semibold"
              >
                Cart
              </button>
              <Link
                href="/checkout"
                className="inline-flex min-h-12 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
              >
                Checkout
              </Link>
            </div>
          </div>
        </div>
      ) : null}

      <div
        aria-live="polite"
        className={cn(
          "pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4 transition-all duration-200 motion-reduce:transition-none",
          toast ? "bottom-24 opacity-100 lg:bottom-8" : "-bottom-16 opacity-0",
        )}
      >
        {toast ? (
          <div className="max-w-sm rounded-full border border-success/30 bg-background px-4 py-2.5 text-sm font-medium text-success shadow-lg">
            {toast}
          </div>
        ) : null}
      </div>
    </CartContext.Provider>
  );
}

export function useCart(): CartContextValue {
  const context = useContext(CartContext);
  if (!context) throw new Error("useCart must be used inside CartProvider");
  return context;
}
