import { describe, expect, it } from "vitest";

import {
  costPerStockUnit,
  forecastShortfall,
  inventoryValue,
  isLowStock,
  movingAverageCost,
  purchaseUnitsForShortfall,
  sumOnHand,
} from "./inventory";

describe("inventory", () => {
  it("sums signed movements into on-hand quantity", () => {
    expect(
      sumOnHand([{ qty: 100 }, { qty: -12.5 }, { qty: -3 }, { qty: 5.25 }]),
    ).toBe(89.75);
    expect(sumOnHand([])).toBe(0);
  });

  it("flags low stock at or below reorder level", () => {
    expect(isLowStock(10, 10)).toBe(true);
    expect(isLowStock(9, 10)).toBe(true);
    expect(isLowStock(11, 10)).toBe(false);
    expect(isLowStock(0, 0)).toBe(false);
  });

  it("computes cost per stock unit from purchase conversions", () => {
    expect(costPerStockUnit(350, 1, 1)).toBe(350);
    expect(costPerStockUnit(1000, 2, 20)).toBe(25);
    expect(costPerStockUnit(100, 0, 10)).toBeNull();
    expect(costPerStockUnit(100, 1, 0)).toBeNull();
  });

  it("computes moving average cost", () => {
    // 10 roses @ 40 + 10 @ 60 = 50 average
    expect(movingAverageCost(10, 40, 10, 60)).toBe(50);
    expect(movingAverageCost(0, 40, 10, 60)).toBe(60);
    expect(movingAverageCost(-5, 40, 10, 60)).toBe(60);
  });

  it("values positive inventory at unit cost", () => {
    expect(inventoryValue([{ qty: 10 }, { qty: -2 }], 40)).toBe(320);
    expect(inventoryValue([{ qty: -2 }], 40)).toBe(0);
  });

  it("computes forecast shortfall and suggested purchase units", () => {
    expect(forecastShortfall(120, 20)).toBe(100);
    expect(forecastShortfall(20, 20)).toBe(0);
    expect(forecastShortfall(10, 25)).toBe(0);
    expect(forecastShortfall(Number.NaN, 5)).toBe(0);
    expect(purchaseUnitsForShortfall(100, 20)).toBe(5);
    expect(purchaseUnitsForShortfall(101, 20)).toBe(6);
    expect(purchaseUnitsForShortfall(0, 20)).toBe(0);
    expect(purchaseUnitsForShortfall(10, 0)).toBe(0);
  });
});
