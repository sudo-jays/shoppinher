import { describe, expect, it } from "vitest";

import {
  checkoutLineTotal,
  computeCheckoutTotals,
  earliestFulfillmentDate,
  isSlotBookable,
  isValidCheckoutQty,
  maxLeadTimeHours,
  normalizeAddonSelection,
  normalizeCheckoutEmail,
  productAvailabilityError,
  slotAvailabilityMessage,
} from "./checkout";

describe("checkout pricing & availability (D-69)", () => {
  it("computes line total with per-unit add-ons", () => {
    expect(checkoutLineTotal(500, 2, [{ qty: 1, unitPrice: 350 }])).toBe(1700);
    expect(checkoutLineTotal(500, 1, [])).toBe(500);
  });

  it("computes subtotal and one downpayment minimum for pickup & delivery", () => {
    const totals = computeCheckoutTotals({
      lines: [
        { unitPrice: 550, qty: 1, addons: [] },
        { unitPrice: 500, qty: 1, addons: [{ qty: 1, unitPrice: 350 }] },
      ],
      minDownpaymentAmount: 500,
    });
    expect(totals.subtotal).toBe(1400);
    expect(totals.minDownpayment).toBe(500);
    expect(totals.amountDueNowPickup).toBe(500);
    expect(totals.amountDueNowDelivery).toBe(500);
    expect(totals.deliveryFeeNote).toBe("To be confirmed by staff");
  });

  it("caps downpayment at the order total and respects config", () => {
    const small = computeCheckoutTotals({
      lines: [{ unitPrice: 350, qty: 1, addons: [] }],
      minDownpaymentAmount: 500,
    });
    expect(small.minDownpayment).toBe(350);
    const configured = computeCheckoutTotals({
      lines: [{ unitPrice: 1400, qty: 1, addons: [] }],
      minDownpaymentAmount: 750,
    });
    expect(configured.minDownpayment).toBe(750);
  });

  it("validates quantities", () => {
    expect(isValidCheckoutQty(1)).toBe(true);
    expect(isValidCheckoutQty(100)).toBe(true);
    expect(isValidCheckoutQty(0)).toBe(false);
    expect(isValidCheckoutQty(101)).toBe(false);
    expect(isValidCheckoutQty(1.5)).toBe(false);
  });

  it("merges addon selections and ignores invalid rows", () => {
    expect(
      normalizeAddonSelection([
        { variantId: "a", qty: 1 },
        { variantId: "a", qty: 2 },
        { variantId: "b", qty: 0 },
      ]),
    ).toEqual([{ variantId: "a", qty: 3 }]);
  });

  it("computes earliest fulfillment dates in Asia/Manila", () => {
    // 2026-12-23 09:00 Manila = 2026-12-23 01:00 UTC
    const now = new Date("2026-12-23T01:00:00Z");
    expect(earliestFulfillmentDate(now, 0)).toBe("2026-12-23");
    expect(earliestFulfillmentDate(now, 24)).toBe("2026-12-24");
    // 23:30 Manila + 2h crosses midnight Manila
    const late = new Date("2026-12-23T15:30:00Z");
    expect(earliestFulfillmentDate(late, 2)).toBe("2026-12-24");
  });

  it("checks product availability windows and sold-out flags", () => {
    expect(
      productAvailabilityError({
        productName: "Rose",
        isSoldOut: true,
        availableFrom: null,
        availableTo: null,
        fulfillmentDate: "2026-12-24",
      }),
    ).toContain("sold out");
    expect(
      productAvailabilityError({
        productName: "Rose",
        isSoldOut: false,
        availableFrom: "2026-12-25",
        availableTo: null,
        fulfillmentDate: "2026-12-24",
      }),
    ).toContain("not available");
    expect(
      productAvailabilityError({
        productName: "Rose",
        isSoldOut: false,
        availableFrom: null,
        availableTo: null,
        fulfillmentDate: "2026-12-24",
      }),
    ).toBeNull();
  });

  it("blocks storefront slots at or over capacity", () => {
    expect(isSlotBookable(undefined)).toBe(true);
    expect(isSlotBookable({ maxOrders: 2, currentCount: 1 })).toBe(true);
    expect(isSlotBookable({ maxOrders: 2, currentCount: 2 })).toBe(false);
    expect(isSlotBookable({ maxOrders: 0, currentCount: 0 })).toBe(false);
    expect(slotAvailabilityMessage({ maxOrders: 2, currentCount: 2 })).toBe(
      "This slot is fully booked (2/2).",
    );
    expect(slotAvailabilityMessage({ maxOrders: 2, currentCount: 1 })).toBeNull();
  });

  it("computes max lead time and normalizes emails", () => {
    expect(maxLeadTimeHours([{ leadTimeHours: 12 }, { leadTimeHours: 48 }, { leadTimeHours: 0 }])).toBe(48);
    expect(normalizeCheckoutEmail("  Buyer@Example.COM ")).toBe("buyer@example.com");
    expect(normalizeCheckoutEmail("not-an-email")).toBeNull();
  });
});
