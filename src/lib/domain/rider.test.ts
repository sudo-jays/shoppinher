import { describe, expect, it } from "vitest";

import { deliveryAddressComplete } from "./delivery";
import {
  classifyRiderScan,
  isCashPaymentMethodCode,
  mobileLast4Matches,
  pinLockRemainingMinutes,
  remittanceKindForMethodCode,
  remittanceStatusLabel,
  riderPickupBlockReason,
  validateRiderPin,
  type RiderScanContext,
} from "./rider";

const baseScan: RiderScanContext = {
  fulfillmentType: "delivery",
  orderStatus: "ready",
  carrierType: "rider",
  assignedRiderId: "rider-a",
  assignedRiderName: "Rider A",
  currentRiderId: "rider-a",
};

describe("rider PIN rules", () => {
  it("accepts 4–6 digit non-trivial PINs", () => {
    expect(validateRiderPin("4829")).toBeNull();
    expect(validateRiderPin("260417")).toBeNull();
  });

  it("rejects wrong shape, repeated and sequential PINs", () => {
    expect(validateRiderPin("123")).toMatch(/4 to 6/);
    expect(validateRiderPin("1234567")).toMatch(/4 to 6/);
    expect(validateRiderPin("12a4")).toMatch(/numbers only/);
    expect(validateRiderPin("1111")).toMatch(/less obvious/);
    expect(validateRiderPin("000000")).toMatch(/less obvious/);
    expect(validateRiderPin("1234")).toMatch(/not sequential/);
    expect(validateRiderPin("98765")).toMatch(/not sequential/);
  });

  it("matches the registered mobile last 4 digits", () => {
    expect(mobileLast4Matches("09171234567", "4567")).toBe(true);
    expect(mobileLast4Matches("+639171234567", "4567")).toBe(true);
    expect(mobileLast4Matches("09171234567", "9999")).toBe(false);
    expect(mobileLast4Matches("", "4567")).toBe(false);
    expect(mobileLast4Matches(null, "4567")).toBe(false);
    expect(mobileLast4Matches("09171234567", "456")).toBe(false);
  });

  it("computes remaining lock minutes", () => {
    const now = new Date("2027-02-10T00:00:00Z");
    expect(pinLockRemainingMinutes("2027-02-10T00:05:00Z", now)).toBe(5);
    expect(pinLockRemainingMinutes("2027-02-09T23:59:00Z", now)).toBe(0);
    expect(pinLockRemainingMinutes(null, now)).toBe(0);
  });
});

describe("rider remittance helpers", () => {
  it("classifies cash vs transfer methods", () => {
    expect(isCashPaymentMethodCode("cash")).toBe(true);
    expect(isCashPaymentMethodCode("gcash")).toBe(false);
    expect(remittanceKindForMethodCode("cash")).toBe("cash");
    expect(remittanceKindForMethodCode("maribank")).toBe("transfer");
    expect(remittanceStatusLabel("submitted")).toMatch(/Waiting/);
    expect(remittanceStatusLabel("rejected")).toMatch(/resubmit/);
  });
});

describe("rider scan classification", () => {
  it("hard-blocks pickup orders", () => {
    expect(classifyRiderScan({ ...baseScan, fulfillmentType: "pickup" })).toMatchObject({
      kind: "blocked",
      message: expect.stringMatching(/pickup order/),
    });
  });

  it("opens a rider's own delivery", () => {
    expect(classifyRiderScan(baseScan)).toEqual({ kind: "mine" });
  });

  it("asks confirmation when unassigned or assigned to another rider", () => {
    expect(
      classifyRiderScan({ ...baseScan, carrierType: null, assignedRiderId: null }),
    ).toMatchObject({ kind: "confirm", reason: "unassigned" });
    expect(
      classifyRiderScan({
        ...baseScan,
        assignedRiderId: "rider-b",
        assignedRiderName: "Rider B",
      }),
    ).toMatchObject({
      kind: "confirm",
      reason: "different_rider",
      message: expect.stringContaining("Rider B"),
    });
  });

  it("blocks courier, cancelled and completed deliveries", () => {
    expect(
      classifyRiderScan({ ...baseScan, carrierType: "courier", courierName: "Lalamove" }),
    ).toMatchObject({ kind: "blocked" });
    expect(classifyRiderScan({ ...baseScan, orderStatus: "cancelled" })).toMatchObject({
      kind: "blocked",
    });
    expect(classifyRiderScan({ ...baseScan, orderStatus: "completed" })).toMatchObject({
      kind: "blocked",
    });
    expect(classifyRiderScan({ ...baseScan, orderStatus: "awaiting_payment" })).toMatchObject({
      kind: "blocked",
      message: expect.stringMatching(/not confirmed/),
    });
  });

  it("guards rider pickup by address, fee and fee acceptance", () => {
    expect(
      riderPickupBlockReason({
        addressComplete: true,
        deliveryFeeStatus: "set",
        riderFeeStatus: "accepted",
      }),
    ).toBeNull();
    expect(
      riderPickupBlockReason({
        addressComplete: false,
        deliveryFeeStatus: "set",
        riderFeeStatus: "accepted",
      }),
    ).toMatch(/address is incomplete/);
    expect(
      riderPickupBlockReason({
        addressComplete: true,
        deliveryFeeStatus: "pending",
        riderFeeStatus: "accepted",
      }),
    ).toMatch(/Delivery fee is not set/);
    expect(
      riderPickupBlockReason({
        addressComplete: true,
        deliveryFeeStatus: "set",
        riderFeeStatus: "pending",
      }),
    ).toMatch(/Accept your rider fee/);
    expect(
      deliveryAddressComplete({
        addressLine: "123 St",
        barangay: "Pueblo",
        municipality: "Roxas City",
      }),
    ).toBe(true);
    expect(deliveryAddressComplete({ addressLine: "123 St", barangay: "", municipality: "Roxas" })).toBe(false);
  });
});
