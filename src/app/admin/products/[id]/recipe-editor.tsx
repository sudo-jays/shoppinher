"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { saveRecipeAction } from "@/lib/catalog/actions";
import {
  formatPercent,
  formatPeso,
  isLowMargin,
  marginPercent,
  markupPercent,
  variantUnitCost,
} from "@/lib/domain/costing";

interface MaterialOption {
  id: string;
  name: string;
  stockUnit: string;
  unitCost: number;
}

export function RecipeEditor({
  variantId,
  productId,
  isAddon,
  price,
  miscCost,
  manualUnitCost,
  materials,
  initialRecipe,
  lowMarginThreshold,
}: {
  variantId: string;
  productId: string;
  isAddon: boolean;
  price: number;
  miscCost: number;
  manualUnitCost: number | null;
  materials: MaterialOption[];
  initialRecipe: { materialId: string; quantity: number }[];
  lowMarginThreshold: number;
}) {
  const [quantities, setQuantities] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      initialRecipe.map((item) => [item.materialId, String(item.quantity)]),
    ),
  );

  if (isAddon) {
    return (
      <div className="rounded-xl border border-border bg-muted/60 p-3 text-sm">
        <p className="font-medium">Add-on product</p>
        <p className="mt-1 text-muted-foreground">
          No recipe required. Cost uses manual unit cost
          {manualUnitCost !== null ? ` (${formatPeso(manualUnitCost)})` : " (not set yet)"} plus
          misc cost.
        </p>
      </div>
    );
  }

  const recipeLines = materials
    .map((material) => ({
      quantity: Number(quantities[material.id] ?? "0"),
      unitCost: material.unitCost,
      materialId: material.id,
    }))
    .filter((line) => Number.isFinite(line.quantity) && line.quantity > 0);

  const cost = variantUnitCost({
    isAddon: false,
    miscCost,
    manualUnitCost,
    recipe: recipeLines,
  });
  const margin = marginPercent(price, cost);
  const markup = markupPercent(price, cost);
  const low = isLowMargin(price, cost, lowMarginThreshold);

  return (
    <form action={saveRecipeAction} className="flex flex-col gap-3">
      <input type="hidden" name="variant_id" value={variantId} />
      <input type="hidden" name="product_id" value={productId} />

      <div className="rounded-xl border border-border bg-muted/60 px-3 py-2 text-sm">
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          <span>
            Unit cost: <strong>{formatPeso(cost)}</strong>
          </span>
          <span>
            Margin: <strong>{formatPercent(margin)}</strong>
          </span>
          <span>
            Markup: <strong>{formatPercent(markup)}</strong>
          </span>
        </div>
        {low ? (
          <p className="mt-1 text-xs font-medium text-warning">
            Margin is below your {lowMarginThreshold}% low-margin threshold.
          </p>
        ) : null}
        {recipeLines.length === 0 ? (
          <p className="mt-1 text-xs font-medium text-destructive">
            Recipe is required for non-add-on products. Tick materials and enter quantities.
          </p>
        ) : null}
      </div>

      <div className="grid max-h-80 gap-2 overflow-y-auto rounded-xl border border-border p-3 sm:grid-cols-2">
        {materials.map((material) => (
          <label key={material.id} className="flex items-center gap-2 text-sm">
            <input
              type="number"
              min="0"
              step="0.001"
              value={quantities[material.id] ?? ""}
              onChange={(event) =>
                setQuantities((prev) => ({ ...prev, [material.id]: event.target.value }))
              }
              aria-label={`${material.name} quantity`}
              className="h-8 w-20 rounded-lg border border-input bg-background px-2 text-sm"
            />
            <span className="min-w-0 flex-1 truncate">
              {material.name}
              <span className="text-xs text-muted-foreground">
                {" "}
                ({material.stockUnit} · {formatPeso(material.unitCost)})
              </span>
            </span>
            <input
              type="hidden"
              name={`qty_${material.id}`}
              value={quantities[material.id] ?? ""}
            />
          </label>
        ))}
      </div>

      <div>
        <Button type="submit" size="sm">
          Save recipe
        </Button>
      </div>
    </form>
  );
}
