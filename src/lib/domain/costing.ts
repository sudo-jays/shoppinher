/** Pure costing & margin helpers (DESIGN §11.3, FR-CAT-04/08/10). */

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function roundQty(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

export interface RecipeLine {
  quantity: number;
  unitCost: number;
}

/** Unit cost from recipe: Σ(qty × material unit cost) + misc_cost. */
export function unitCostFromRecipe(lines: readonly RecipeLine[], miscCost: number): number {
  const materials = lines.reduce((sum, line) => sum + line.quantity * line.unitCost, 0);
  return roundMoney(materials + (Number.isFinite(miscCost) ? miscCost : 0));
}

export interface VariantCostInput {
  isAddon: boolean;
  miscCost: number;
  manualUnitCost: number | null;
  recipe: readonly RecipeLine[];
}

/**
 * Variant cost:
 * - add-ons use manual_unit_cost (no recipe required);
 * - other products use Σ(recipe qty × material unit cost) + misc_cost.
 */
export function variantUnitCost(input: VariantCostInput): number {
  const misc = Number.isFinite(input.miscCost) ? input.miscCost : 0;
  if (input.isAddon) {
    const manual = input.manualUnitCost;
    return roundMoney((manual !== null && Number.isFinite(manual) ? manual : 0) + misc);
  }
  return unitCostFromRecipe(input.recipe, misc);
}

/** Gross margin % = (price − cost) / price × 100; null when price ≤ 0. */
export function marginPercent(price: number, cost: number): number | null {
  if (!Number.isFinite(price) || price <= 0) return null;
  return ((price - cost) / price) * 100;
}

/** Markup % = (price − cost) / cost × 100; null when cost ≤ 0. */
export function markupPercent(price: number, cost: number): number | null {
  if (!Number.isFinite(cost) || cost <= 0) return null;
  return ((price - cost) / cost) * 100;
}

export function isLowMargin(price: number, cost: number, thresholdPct: number): boolean {
  const margin = marginPercent(price, cost);
  if (margin === null) return true;
  return margin < thresholdPct;
}

export function formatPeso(amount: number): string {
  return `₱${new Intl.NumberFormat("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)}`;
}

export function formatPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(1)}%`;
}

/** Display price or range: ₱1,500.00 or ₱1,500.00–₱1,900.00. */
export function formatPriceRange(price: number, priceMax: number | null): string {
  if (priceMax !== null && priceMax > price) {
    return `${formatPeso(price)}–${formatPeso(priceMax)}`;
  }
  return formatPeso(price);
}
