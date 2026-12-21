import { describe, expect, it } from "vitest";

import {
  computeMinPaymentRequired,
  derivePaymentStatus,
  formatShelfCode,
  lineTotal,
  normalizeMobile,
  orderBalance,
  orderTotal,
  parseShelfCode,
  validatePriceOverride,
} from "./pricing";

describe("pricing", () => {
  it("computes line totals with add-ons", () => {
    expect(lineTotal(2, 500)).toBe(1000);
    expect(lineTotal(1, 500, [{ qty: 2, unitPrice: 50 }])).toBe(600);
  });

  it("computes order totals and balance", () => {
    expect(
      orderTotal({
        subtotal: 1000,
        discountTotal: 100,
        deliveryFee: 80,
        deliveryFeeStatus: "set",
        otherCharges: 20,
      }),
    ).toBe(1000);
    expect(
      orderTotal({
        subtotal: 1000,
        discountTotal: 0,
        deliveryFee: 80,
        deliveryFeeStatus: "pending",
        otherCharges: 0,
      }),
    ).toBe(1000);
    expect(orderBalance(1000, 400)).toBe(600);
  });

  it("derives payment status", () => {
    expect(derivePaymentStatus(1000, 0, 0)).toBe("unpaid");
    expect(derivePaymentStatus(1000, 500, 0)).toBe("partially_paid");
    expect(derivePaymentStatus(1000, 1000, 0)).toBe("paid");
    expect(derivePaymentStatus(1000, 1200, 0)).toBe("overpaid");
    expect(derivePaymentStatus(1000, 0, 500)).toBe("refunded");
    expect(derivePaymentStatus(0, 0, 0)).toBe("paid");
    expect(derivePaymentStatus(1000, 0, 0, 1000)).toBe("to_collect_from_rider");
    expect(derivePaymentStatus(1000, 500, 0, 500)).toBe("to_collect_from_rider");
    expect(derivePaymentStatus(1000, 0, 0, 500)).toBe("partially_paid");
    expect(derivePaymentStatus(1000, 500, 0, 400)).toBe("partially_paid");
    expect(derivePaymentStatus(1000, 0, 0, 0)).toBe("unpaid");
  });

  it("validates price overrides", () => {
    expect(validatePriceOverride(500, 500, null, null)).toBeNull();
    expect(validatePriceOverride(500, 450, "discount", null)).toBeNull();
    expect(validatePriceOverride(500, 450, null, null)).toMatch(/reason/);
    expect(validatePriceOverride(500, 450, "other", "")).toMatch(/note/);
    expect(validatePriceOverride(500, 0, null, null)).toMatch(/greater than 0/);
    expect(validatePriceOverride(500, 5000.01, null, null)).toMatch(/10×/);
    expect(validatePriceOverride(500, 5000, null, null)).toMatch(/reason/);
    expect(validatePriceOverride(500, 5000, "negotiated", null)).toBeNull();
  });

  it("computes minimum payment rules", () => {
    expect(
      computeMinPaymentRequired({
        source: "facebook",
        fulfillmentType: "delivery",
        total: 1000,
        pickupMinDownpaymentPct: 50,
      }),
    ).toBe(0);
    expect(
      computeMinPaymentRequired({
        source: "website",
        fulfillmentType: "delivery",
        total: 1000,
        pickupMinDownpaymentPct: 50,
      }),
    ).toBe(1000);
    expect(
      computeMinPaymentRequired({
        source: "website",
        fulfillmentType: "pickup",
        total: 1001,
        pickupMinDownpaymentPct: 50,
      }),
    ).toBe(501);
    expect(
      computeMinPaymentRequired({
        source: "website",
        fulfillmentType: "pickup",
        total: 1000,
        pickupMinDownpaymentPct: 50,
        staffOverrideAmount: 200,
      }),
    ).toBe(200);
  });

  it("normalizes PH mobile numbers", () => {
    expect(normalizeMobile("0917 123 4567")).toBe("+639171234567");
    expect(normalizeMobile("639171234567")).toBe("+639171234567");
    expect(normalizeMobile("9171234567")).toBe("+639171234567");
    expect(normalizeMobile("+63 917 123 4567")).toBe("+639171234567");
    expect(normalizeMobile("12345")).toBeNull();
    expect(normalizeMobile(null)).toBeNull();
  });

  it("formats and parses shelf codes", () => {
    expect(formatShelfCode("b", 17)).toBe("B-17");
    expect(parseShelfCode("B-17")).toEqual({ letter: "B", number: 17 });
    expect(parseShelfCode("b-17")).toBeNull();
    expect(parseShelfCode("B-0")).toBeNull();
  });
});
