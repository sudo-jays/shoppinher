/** Pure slot-capacity helpers (FR-ORD-09, D-64). */

export interface CapacityRuleSnapshot {
  maxOrders: number;
  currentCount: number;
}

export type CapacityRuleMap = Record<string, CapacityRuleSnapshot>;

export interface SlotCapacityCheck {
  limited: boolean;
  maxOrders: number | null;
  currentCount: number;
  remaining: number | null;
  atOrOver: boolean;
  overBy: number;
}

/** Stable map key for a branch date + time slot. */
export function slotCapacityKey(date: string, slotId: string): string {
  return `${date}|${slotId}`;
}

/**
 * Evaluate a slot limit against current booked orders (excluding cancelled/expired).
 * A missing/negative limit means "off" (no warning). `atOrOver` is true when
 * another order would exceed the limit (including an explicit 0 limit).
 */
export function evaluateSlotCapacity(
  maxOrders: number | null | undefined,
  currentCount: number,
): SlotCapacityCheck {
  const count =
    Number.isFinite(currentCount) && currentCount > 0 ? Math.trunc(currentCount) : 0;
  if (
    maxOrders === null ||
    maxOrders === undefined ||
    !Number.isFinite(maxOrders) ||
    maxOrders < 0
  ) {
    return {
      limited: false,
      maxOrders: null,
      currentCount: count,
      remaining: null,
      atOrOver: false,
      overBy: 0,
    };
  }
  const max = Math.trunc(maxOrders);
  return {
    limited: true,
    maxOrders: max,
    currentCount: count,
    remaining: Math.max(0, max - count),
    atOrOver: count >= max,
    overBy: Math.max(0, count - max),
  };
}

/** Plain staff warning when a slot is at or over capacity (they may proceed). */
export function slotCapacityWarning(check: SlotCapacityCheck): string | null {
  if (!check.limited || !check.atOrOver) return null;
  const counts = `${check.currentCount}/${check.maxOrders} orders booked`;
  if (check.overBy > 0) {
    return `This slot is over capacity (${counts}). You can still proceed.`;
  }
  return `This slot is at capacity (${counts}). You can still proceed.`;
}
