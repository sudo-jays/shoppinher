import { describe, expect, it } from "vitest";

import {
  evaluateSlotCapacity,
  slotCapacityKey,
  slotCapacityWarning,
} from "./capacity";

describe("slot capacity (FR-ORD-09)", () => {
  it("treats missing/negative limits as off", () => {
    expect(evaluateSlotCapacity(null, 5)).toEqual({
      limited: false,
      maxOrders: null,
      currentCount: 5,
      remaining: null,
      atOrOver: false,
      overBy: 0,
    });
    expect(evaluateSlotCapacity(undefined, 5).limited).toBe(false);
    expect(evaluateSlotCapacity(-1, 5).limited).toBe(false);
    expect(slotCapacityWarning(evaluateSlotCapacity(null, 99))).toBeNull();
  });

  it("computes remaining capacity and at/over states", () => {
    const room = evaluateSlotCapacity(5, 3);
    expect(room).toEqual({
      limited: true,
      maxOrders: 5,
      currentCount: 3,
      remaining: 2,
      atOrOver: false,
      overBy: 0,
    });
    expect(slotCapacityWarning(room)).toBeNull();

    const full = evaluateSlotCapacity(5, 5);
    expect(full.atOrOver).toBe(true);
    expect(full.remaining).toBe(0);
    expect(slotCapacityWarning(full)).toContain("at capacity (5/5 orders booked)");

    const over = evaluateSlotCapacity(5, 7);
    expect(over.atOrOver).toBe(true);
    expect(over.overBy).toBe(2);
    expect(slotCapacityWarning(over)).toContain("over capacity (7/5 orders booked)");

    const closed = evaluateSlotCapacity(0, 0);
    expect(closed.limited).toBe(true);
    expect(closed.atOrOver).toBe(true);
    expect(slotCapacityWarning(closed)).toContain("at capacity (0/0 orders booked)");
  });

  it("normalizes invalid counts and builds stable date/slot keys", () => {
    expect(evaluateSlotCapacity(2, -4).currentCount).toBe(0);
    expect(evaluateSlotCapacity(2, Number.NaN).currentCount).toBe(0);
    expect(slotCapacityKey("2027-02-14", "slot-1")).toBe("2027-02-14|slot-1");
  });
});
