"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { formatPeso, roundMoney } from "@/lib/domain/costing";
import { produceUnitsAction } from "@/lib/inventory/actions";

interface DisplayVariant {
  id: string;
  label: string;
  unitCost: number;
  recipe: { name: string; qty: number; unit: string; onHand: number }[];
}

export function MakeDisplayForm({
  branchId,
  variants,
}: {
  branchId: string;
  variants: DisplayVariant[];
}) {
  const [variantId, setVariantId] = useState(variants[0]?.id ?? "");
  const [qty, setQty] = useState("1");
  const variant = variants.find((v) => v.id === variantId);
  const numericQty = Number(qty);
  const quantity = Math.max(0, Number.isFinite(numericQty) ? numericQty : 0);
  const qtyValid = Number.isInteger(numericQty) && numericQty >= 1 && numericQty <= 200;
  const shortfalls =
    variant?.recipe.filter((item) => item.onHand < item.qty * quantity) ?? [];

  return (
    <form action={produceUnitsAction} className="flex flex-col gap-4">
      <input type="hidden" name="branch_id" value={branchId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="display-variant" className="text-xs font-medium text-muted-foreground">
            Product / variant
          </label>
          <select
            id="display-variant"
            name="variant_id"
            value={variantId}
            onChange={(event) => setVariantId(event.target.value)}
            required
            className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm"
          >
            {variants.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="display-qty" className="text-xs font-medium text-muted-foreground">
            Quantity to make
          </label>
          <input
            id="display-qty"
            name="qty"
            type="number"
            min={1}
            max={200}
            value={qty}
            onChange={(event) => setQty(event.target.value)}
            required
            className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm"
          />
        </div>
      </div>

      {variant ? (
        <div className="rounded-xl border border-border bg-muted/50 p-3 text-sm">
          <p className="font-medium">
            Materials needed · unit cost {formatPeso(variant.unitCost)} · total{" "}
            {formatPeso(roundMoney(variant.unitCost * quantity))}
          </p>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
            {variant.recipe.map((item) => {
              const needed = item.qty * quantity;
              const short = item.onHand < needed;
              return (
                <li key={item.name} className={short ? "text-destructive" : ""}>
                  {item.name}: {needed} {item.unit}{" "}
                  <span className="text-xs text-muted-foreground">
                    (on hand {item.onHand} {item.unit})
                  </span>
                </li>
              );
            })}
          </ul>
          {!qtyValid ? (
            <p className="mt-2 text-xs font-medium text-destructive">
              Enter a whole quantity from 1 to 200.
            </p>
          ) : shortfalls.length > 0 ? (
            <p className="mt-2 text-xs font-medium text-destructive">
              Not enough materials on hand for this quantity.
            </p>
          ) : null}
        </div>
      ) : null}

      <div>
        <Button
          type="submit"
          className="min-h-12 px-5"
          disabled={variants.length === 0 || !qtyValid || shortfalls.length > 0}
        >
          Make units &amp; print labels
        </Button>
      </div>
    </form>
  );
}
