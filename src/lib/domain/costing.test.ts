import { describe, expect, it } from "vitest";

import {
  formatPercent,
  formatPriceRange,
  formatPeso,
  isLowMargin,
  marginPercent,
  markupPercent,
  roundMoney,
  unitCostFromRecipe,
  variantUnitCost,
} from "./costing";

describe("costing", () => {
  it("computes unit cost from recipe quantities and misc cost", () => {
    expect(
      unitCostFromRecipe(
        [
          { quantity: 12, unitCost: 40 },
          { quantity: 1, unitCost: 70 },
          { quantity: 2, unitCost: 10 },
        ],
        5,
      ),
    ).toBe(575);
    expect(unitCostFromRecipe([], 0)).toBe(0);
    expect(unitCostFromRecipe([{ quantity: 1.5, unitCost: 3.33 }], 0)).toBe(5);
  });

  it("uses manual unit cost for add-ons", () => {
    expect(
      variantUnitCost({ isAddon: true, miscCost: 10, manualUnitCost: 150, recipe: [] }),
    ).toBe(160);
    expect(
      variantUnitCost({ isAddon: true, miscCost: 0, manualUnitCost: null, recipe: [] }),
    ).toBe(0);
    expect(
      variantUnitCost({
        isAddon: false,
        miscCost: 5,
        manualUnitCost: 999,
        recipe: [{ quantity: 10, unitCost: 40 }],
      }),
    ).toBe(405);
  });

  it("computes margin and markup", () => {
    expect(marginPercent(100, 60)).toBeCloseTo(40);
    expect(marginPercent(100, 100)).toBe(0);
    expect(marginPercent(0, 10)).toBeNull();
    expect(markupPercent(150, 100)).toBeCloseTo(50);
    expect(markupPercent(150, 0)).toBeNull();
  });

  it("flags low margin against a threshold", () => {
    expect(isLowMargin(100, 60, 40)).toBe(false);
    expect(isLowMargin(100, 61, 40)).toBe(true);
    expect(isLowMargin(0, 10, 40)).toBe(true);
  });

  it("formats money, percentages and price ranges", () => {
    expect(formatPeso(1234.5)).toBe("₱1,234.50");
    expect(formatPercent(39.456)).toBe("39.5%");
    expect(formatPercent(null)).toBe("—");
    expect(formatPriceRange(1500, null)).toBe("₱1,500.00");
    expect(formatPriceRange(1500, 1500)).toBe("₱1,500.00");
    expect(formatPriceRange(1500, 1900)).toBe("₱1,500.00–₱1,900.00");
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
  });
});
