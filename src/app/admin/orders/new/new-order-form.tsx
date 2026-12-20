"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { createOrderAction } from "@/lib/orders/actions";
import { formatPeso, roundMoney } from "@/lib/domain/costing";
import { lineTotal, OVERRIDE_REASONS } from "@/lib/domain/pricing";

interface VariantOption {
  id: string;
  label: string;
  price: number;
  isAddon: boolean;
}

interface SlotOption {
  id: string;
  letter: string;
  label: string;
}

interface ItemRow {
  key: number;
  variantId: string;
  qty: string;
  unitPrice: string;
  overrideReason: string;
  overrideNote: string;
}

export function NewOrderForm({
  branchId,
  branchLabel,
  variants,
  slots,
  today,
  initialVariantId,
}: {
  branchId: string;
  branchLabel: string;
  variants: VariantOption[];
  slots: SlotOption[];
  today: string;
  initialVariantId?: string | null;
}) {
  const initialVariant =
    variants.find((variant) => variant.id === initialVariantId) ?? variants[0];
  const [items, setItems] = useState<ItemRow[]>([
    {
      key: 1,
      variantId: initialVariant?.id ?? "",
      qty: "1",
      unitPrice: String(initialVariant?.price ?? ""),
      overrideReason: "",
      overrideNote: "",
    },
  ]);
  const [nextKey, setNextKey] = useState(2);
  const [fulfillmentType, setFulfillmentType] = useState("pickup");

  const variantById = new Map(variants.map((v) => [v.id, v]));
  const subtotal = items.reduce((sum, item) => {
    const qty = Number(item.qty);
    const price = Number(item.unitPrice);
    if (!Number.isFinite(qty) || !Number.isFinite(price)) return sum;
    return sum + lineTotal(qty, price);
  }, 0);

  function updateItem(key: number, patch: Partial<ItemRow>) {
    setItems((prev) => prev.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }

  function changeVariant(key: number, variantId: string) {
    const variant = variantById.get(variantId);
    updateItem(key, {
      variantId,
      unitPrice: variant ? String(variant.price) : "",
      overrideReason: "",
      overrideNote: "",
    });
  }

  return (
    <form action={createOrderAction} className="flex flex-col gap-5">
      <input type="hidden" name="branch_id" value={branchId} />

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1">
          <label htmlFor="o-source" className="text-xs font-medium text-muted-foreground">
            Source
          </label>
          <select
            id="o-source"
            name="source"
            defaultValue="facebook"
            className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
          >
            <option value="facebook">Facebook</option>
            <option value="phone">Phone</option>
            <option value="walk_in">Walk-in</option>
            <option value="other">Other</option>
          </select>
        </div>
        <div className="flex flex-col gap-1 sm:col-span-2">
          <span className="text-xs font-medium text-muted-foreground">Branch</span>
          <p className="flex h-9 items-center rounded-lg border border-border bg-muted px-2 text-sm">
            {branchLabel}
          </p>
        </div>
      </div>

      <fieldset className="grid gap-3 rounded-xl border border-border p-3 sm:grid-cols-3">
        <legend className="px-1 text-sm font-medium">Buyer</legend>
        <div className="flex flex-col gap-1">
          <label htmlFor="o-buyer-name" className="text-xs font-medium text-muted-foreground">
            Full name
          </label>
          <input
            id="o-buyer-name"
            name="buyer_name"
            required
            className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="o-buyer-mobile" className="text-xs font-medium text-muted-foreground">
            Mobile
          </label>
          <input
            id="o-buyer-mobile"
            name="buyer_mobile"
            placeholder="0917 123 4567"
            className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="o-buyer-email" className="text-xs font-medium text-muted-foreground">
            Email (optional)
          </label>
          <input
            id="o-buyer-email"
            name="buyer_email"
            type="email"
            className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="o-fb-name" className="text-xs font-medium text-muted-foreground">
            Facebook name (optional)
          </label>
          <input
            id="o-fb-name"
            name="fb_name"
            className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
          />
        </div>
      </fieldset>

      <fieldset className="grid gap-3 rounded-xl border border-border p-3 sm:grid-cols-3">
        <legend className="px-1 text-sm font-medium">Fulfillment</legend>
        <div className="flex flex-col gap-1">
          <label htmlFor="o-type" className="text-xs font-medium text-muted-foreground">
            Type
          </label>
          <select
            id="o-type"
            name="fulfillment_type"
            value={fulfillmentType}
            onChange={(event) => setFulfillmentType(event.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
          >
            <option value="pickup">Pickup</option>
            <option value="delivery">Delivery</option>
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="o-date" className="text-xs font-medium text-muted-foreground">
            Fulfillment date
          </label>
          <input
            id="o-date"
            name="fulfillment_date"
            type="date"
            defaultValue={today}
            required
            className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="o-slot" className="text-xs font-medium text-muted-foreground">
            Slot (batch)
          </label>
          <select
            id="o-slot"
            name="slot_id"
            required
            className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
          >
            {slots.map((slot) => (
              <option key={slot.id} value={slot.id}>
                {slot.letter} · {slot.label}
              </option>
            ))}
          </select>
        </div>
        {fulfillmentType === "delivery" ? (
          <>
            <div className="flex flex-col gap-1">
              <label htmlFor="o-recipient" className="text-xs font-medium text-muted-foreground">
                Recipient name
              </label>
              <input
                id="o-recipient"
                name="recipient_name"
                required
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label
                htmlFor="o-recipient-mobile"
                className="text-xs font-medium text-muted-foreground"
              >
                Recipient mobile
              </label>
              <input
                id="o-recipient-mobile"
                name="recipient_mobile"
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
          </>
        ) : null}
        <div className="flex flex-col gap-1 sm:col-span-3">
          <label htmlFor="o-card" className="text-xs font-medium text-muted-foreground">
            Card message (optional)
          </label>
          <textarea
            id="o-card"
            name="card_message"
            rows={2}
            className="rounded-lg border border-input bg-background px-2 py-1.5 text-sm"
          />
        </div>
        <div className="flex flex-col gap-1 sm:col-span-3">
          <label htmlFor="o-special" className="text-xs font-medium text-muted-foreground">
            Special instructions (optional)
          </label>
          <textarea
            id="o-special"
            name="special_instructions"
            rows={2}
            className="rounded-lg border border-input bg-background px-2 py-1.5 text-sm"
          />
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-3 rounded-xl border border-border p-3">
        <legend className="px-1 text-sm font-medium">Items</legend>
        {items.map((item) => {
          const variant = variantById.get(item.variantId);
          return (
            <div key={item.key} className="grid gap-2 rounded-lg border border-border/70 p-3 sm:grid-cols-12">
              <div className="flex flex-col gap-1 sm:col-span-4">
                <label
                  htmlFor={`item-variant-${item.key}`}
                  className="text-xs font-medium text-muted-foreground"
                >
                  Product / variant
                </label>
                <select
                  id={`item-variant-${item.key}`}
                  name="variant_id"
                  value={item.variantId}
                  onChange={(event) => changeVariant(item.key, event.target.value)}
                  required
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                >
                  {variants.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1 sm:col-span-1">
                <label
                  htmlFor={`item-qty-${item.key}`}
                  className="text-xs font-medium text-muted-foreground"
                >
                  Qty
                </label>
                <input
                  id={`item-qty-${item.key}`}
                  name="qty"
                  type="number"
                  min="0.001"
                  step="0.001"
                  value={item.qty}
                  onChange={(event) => updateItem(item.key, { qty: event.target.value })}
                  required
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1 sm:col-span-2">
                <label
                  htmlFor={`item-price-${item.key}`}
                  className="text-xs font-medium text-muted-foreground"
                >
                  Unit price (catalog {variant ? formatPeso(variant.price) : "—"})
                </label>
                <input
                  id={`item-price-${item.key}`}
                  name="unit_price"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={item.unitPrice}
                  onChange={(event) => updateItem(item.key, { unitPrice: event.target.value })}
                  required
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1 sm:col-span-2">
                <label
                  htmlFor={`item-reason-${item.key}`}
                  className="text-xs font-medium text-muted-foreground"
                >
                  Override reason
                </label>
                <select
                  id={`item-reason-${item.key}`}
                  name="override_reason"
                  value={item.overrideReason}
                  onChange={(event) =>
                    updateItem(item.key, { overrideReason: event.target.value })
                  }
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                >
                  <option value="">—</option>
                  {OVERRIDE_REASONS.map((reason) => (
                    <option key={reason} value={reason}>
                      {reason}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1 sm:col-span-2">
                <label
                  htmlFor={`item-note-${item.key}`}
                  className="text-xs font-medium text-muted-foreground"
                >
                  Override note
                </label>
                <input
                  id={`item-note-${item.key}`}
                  name="override_note"
                  value={item.overrideNote}
                  onChange={(event) => updateItem(item.key, { overrideNote: event.target.value })}
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
              <div className="flex items-end justify-between gap-2 sm:col-span-1">
                <p className="text-xs font-medium">
                  {formatPeso(
                    lineTotal(Number(item.qty) || 0, Number(item.unitPrice) || 0),
                  )}
                </p>
                {items.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => setItems((prev) => prev.filter((row) => row.key !== item.key))}
                    className="text-xs text-destructive underline-offset-4 hover:underline"
                  >
                    Remove
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const first = variants[0];
              setItems((prev) => [
                ...prev,
                {
                  key: nextKey,
                  variantId: first?.id ?? "",
                  qty: "1",
                  unitPrice: String(first?.price ?? ""),
                  overrideReason: "",
                  overrideNote: "",
                },
              ]);
              setNextKey((key) => key + 1);
            }}
          >
            Add item
          </Button>
          <p className="text-sm">
            Subtotal: <strong>{formatPeso(roundMoney(subtotal))}</strong>
          </p>
        </div>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="o-discount" className="text-xs font-medium text-muted-foreground">
            Order discount (₱)
          </label>
          <input
            id="o-discount"
            name="discount_total"
            type="number"
            min={0}
            step="0.01"
            defaultValue={0}
            className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="o-notes" className="text-xs font-medium text-muted-foreground">
            Internal notes (optional)
          </label>
          <input
            id="o-notes"
            name="internal_notes"
            className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
          />
        </div>
      </div>

      <div>
        <Button type="submit" className="h-10 px-5">
          Create confirmed order
        </Button>
      </div>
    </form>
  );
}
