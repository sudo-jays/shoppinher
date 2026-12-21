import { describe, expect, it } from "vitest";

import {
  deliveryAddressText,
  googleMapsUrl,
  normalizePlateNo,
  paidStubMessage,
  parseCoordinates,
  parseCustomerDeliveryFee,
  payoutTotal,
  riderPayoutBlockReason,
  type RiderPayoutCandidate,
} from "./delivery";

const base: RiderPayoutCandidate = {
  status: "delivered",
  carrierType: "rider",
  riderId: "rider-1",
  riderPayStatus: "unpaid",
  controlNo: "DL-261221-001",
  riderFee: 60,
  riderFeeStatus: "accepted",
};

describe("rider payout rules", () => {
  it("allows a delivered, unpaid in-house rider delivery with a DL control no.", () => {
    expect(riderPayoutBlockReason(base)).toBeNull();
  });

  it("blocks couriers, missing control numbers, undelivered and already-paid stubs", () => {
    expect(riderPayoutBlockReason({ ...base, carrierType: "courier" })).toMatch(/in-house rider/);
    expect(riderPayoutBlockReason({ ...base, riderId: null })).toMatch(/in-house rider/);
    expect(riderPayoutBlockReason({ ...base, controlNo: null })).toMatch(/control number/);
    expect(riderPayoutBlockReason({ ...base, status: "out_for_delivery" })).toMatch(/delivered/);
    expect(riderPayoutBlockReason({ ...base, riderPayStatus: "paid" })).toMatch(/Already paid/);
    expect(riderPayoutBlockReason({ ...base, riderFee: -1 })).toMatch(/rider fee/);
    expect(riderPayoutBlockReason({ ...base, riderFeeStatus: "pending" })).toMatch(/accept/);
    expect(riderPayoutBlockReason({ ...base, riderFeeStatus: "change_requested" })).toMatch(
      /accept/,
    );
    expect(riderPayoutBlockReason({ ...base, riderCollectDue: 100 })).toMatch(
      /COD remittance/,
    );
  });

  it("sums rider fees safely with centavo rounding", () => {
    expect(payoutTotal([60, 45.5, 100])).toBe(205.5);
    expect(payoutTotal([19.995, 20])).toBe(40);
    expect(payoutTotal([])).toBe(0);
    expect(payoutTotal([Number.NaN, -5, 30])).toBe(30);
  });

  it("formats the paid-stub warning with date and staff name", () => {
    const message = paidStubMessage({
      paidAt: "2026-12-21T04:00:00Z",
      paidBy: "Maria Santos",
    });
    expect(message).toContain("PAID on");
    expect(message).toContain("by Maria Santos");
    expect(paidStubMessage({ paidAt: null, paidBy: null })).toBe(
      "PAID on an unknown date by staff",
    );
  });
});

describe("customer delivery fee validation", () => {
  it("accepts explicit positive and zero fees with centavo rounding", () => {
    expect(parseCustomerDeliveryFee("150")).toEqual({ ok: true, value: 150 });
    expect(parseCustomerDeliveryFee(" 120.456 ")).toEqual({ ok: true, value: 120.46 });
    expect(parseCustomerDeliveryFee("0")).toEqual({ ok: true, value: 0 });
    expect(parseCustomerDeliveryFee(75)).toEqual({ ok: true, value: 75 });
  });

  it("rejects blank, negative and non-numeric fees", () => {
    for (const raw of ["", "   ", null, undefined]) {
      const result = parseCustomerDeliveryFee(raw);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/customer delivery fee/i);
    }
    for (const raw of ["-1", "-0.01", "abc", "Infinity", "NaN"]) {
      const result = parseCustomerDeliveryFee(raw);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/valid customer delivery fee/i);
    }
  });
});

describe("delivery form helpers", () => {
  it("builds Google Maps links only for valid coordinates", () => {
    expect(googleMapsUrl(11.5853, 122.7511)).toBe(
      "https://www.google.com/maps?q=11.5853,122.7511",
    );
    expect(googleMapsUrl("11.5853", "122.7511")).toBe(
      "https://www.google.com/maps?q=11.5853,122.7511",
    );
    expect(googleMapsUrl(null, 122)).toBeNull();
    expect(googleMapsUrl("", "")).toBeNull();
    expect(googleMapsUrl(91, 0)).toBeNull();
    expect(googleMapsUrl(0, 181)).toBeNull();
    expect(googleMapsUrl("abc", "def")).toBeNull();
  });

  it("validates and rounds optional coordinates", () => {
    expect(parseCoordinates("", "")).toBeNull();
    expect(parseCoordinates("11.5853456", "122.7511345")).toEqual({
      lat: 11.585346,
      lng: 122.751135,
    });
    expect(parseCoordinates("11.5", "")).toBe("invalid");
    expect(parseCoordinates("95", "122")).toBe("invalid");
  });

  it("joins address parts for cards and the delivery form", () => {
    expect(
      deliveryAddressText({
        addressLine: "12 Rizal St.",
        barangay: "Baybay",
        municipality: "Roxas City",
        landmark: "near chapel",
      }),
    ).toBe("12 Rizal St., Brgy. Baybay, Roxas City (near chapel)");
    expect(deliveryAddressText({ addressLine: "12 Rizal St." })).toBe("12 Rizal St.");
    expect(deliveryAddressText({})).toBe("");
  });

  it("normalizes motorcycle plate numbers", () => {
    expect(normalizePlateNo(" abc-1234 ")).toBe("ABC-1234");
    expect(normalizePlateNo("")).toBeNull();
    expect(normalizePlateNo(null)).toBeNull();
  });
});
