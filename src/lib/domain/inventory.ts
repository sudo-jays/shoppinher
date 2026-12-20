/** Pure inventory/ledger helpers (DESIGN §11.3, FR-INV-01..10). */

import { roundMoney, roundQty } from "./costing";

export interface LedgerEntry {
  qty: number;
}

/** On-hand quantity = Σ movements (signed). */
export function sumOnHand(movements: readonly LedgerEntry[]): number {
  return roundQty(movements.reduce((sum, entry) => sum + entry.qty, 0));
}

export function isLowStock(onHand: number, reorderLevel: number): boolean {
  return reorderLevel > 0 && onHand <= reorderLevel;
}

/** Cost per stock unit from a purchase line: line cost ÷ (qty × units per purchase). */
export function costPerStockUnit(
  lineCost: number,
  qtyPurchaseUnit: number,
  unitsPerPurchase: number,
): number | null {
  const qtyStock = qtyPurchaseUnit * unitsPerPurchase;
  if (!Number.isFinite(qtyStock) || qtyStock <= 0 || !Number.isFinite(lineCost)) return null;
  return roundMoney(lineCost / qtyStock);
}

/**
 * Moving-average unit cost on purchase:
 * new = (onHand × oldCost + qty × newCost) / (onHand + qty);
 * if onHand ≤ 0 → purchase cost.
 */
export function movingAverageCost(
  onHand: number,
  oldCost: number,
  qty: number,
  newCost: number,
): number {
  if (onHand <= 0 || onHand + qty <= 0) return roundMoney(newCost);
  return roundMoney((onHand * oldCost + qty * newCost) / (onHand + qty));
}

export function inventoryValue(movements: readonly LedgerEntry[], unitCost: number): number {
  return roundMoney(Math.max(0, sumOnHand(movements)) * unitCost);
}
