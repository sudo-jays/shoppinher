import { describe, expect, it } from "vitest";

import {
  cashIntentForFulfillment,
  convertPaymentIntentForFulfillment,
  isCashIntent,
  isPaymentIntent,
  paymentIntentLabel,
  requiresMinimumDownpaymentBeforeCash,
} from "./paymentIntent";

describe("payment intent helpers", () => {
  it("validates known intents", () => {
    expect(isPaymentIntent("unspecified")).toBe(true);
    expect(isPaymentIntent("cash_on_delivery")).toBe(true);
    expect(isPaymentIntent("cash_on_pickup")).toBe(true);
    expect(isPaymentIntent("online")).toBe(true);
    expect(isPaymentIntent("cash")).toBe(false);
    expect(isPaymentIntent(null)).toBe(false);
  });

  it("chooses cash intent based on fulfillment type", () => {
    expect(cashIntentForFulfillment("delivery")).toBe("cash_on_delivery");
    expect(cashIntentForFulfillment("pickup")).toBe("cash_on_pickup");
  });

  it("converts cash preferences when fulfillment type changes", () => {
    expect(convertPaymentIntentForFulfillment("cash_on_pickup", "delivery")).toBe(
      "cash_on_delivery",
    );
    expect(convertPaymentIntentForFulfillment("cash_on_delivery", "pickup")).toBe(
      "cash_on_pickup",
    );
    expect(convertPaymentIntentForFulfillment("online", "pickup")).toBe("online");
    expect(convertPaymentIntentForFulfillment("unspecified", "delivery")).toBe(
      "unspecified",
    );
    expect(convertPaymentIntentForFulfillment("bogus", "delivery")).toBe("unspecified");
  });

  it("requires the minimum downpayment before a cash preference while awaiting", () => {
    expect(
      requiresMinimumDownpaymentBeforeCash({
        status: "awaiting_payment",
        minPaymentRequired: 500,
        verifiedPaid: 0,
      }),
    ).toBe(true);
    expect(
      requiresMinimumDownpaymentBeforeCash({
        status: "awaiting_payment",
        minPaymentRequired: 500,
        verifiedPaid: 200,
      }),
    ).toBe(true);
    expect(
      requiresMinimumDownpaymentBeforeCash({
        status: "awaiting_payment",
        minPaymentRequired: 500,
        verifiedPaid: 500,
      }),
    ).toBe(false);
    expect(
      requiresMinimumDownpaymentBeforeCash({
        status: "confirmed",
        minPaymentRequired: 500,
        verifiedPaid: 500,
      }),
    ).toBe(false);
    expect(
      requiresMinimumDownpaymentBeforeCash({
        status: "awaiting_payment",
        minPaymentRequired: 0,
        verifiedPaid: 0,
      }),
    ).toBe(false);
  });

  it("formats labels and cash detection", () => {
    expect(paymentIntentLabel("cash_on_delivery")).toBe("Cash on Delivery");
    expect(paymentIntentLabel("cash_on_pickup")).toBe("Cash on Pickup");
    expect(paymentIntentLabel("online")).toBe("Online payment");
    expect(paymentIntentLabel("unspecified")).toBe("Not specified");
    expect(isCashIntent("cash_on_pickup")).toBe(true);
    expect(isCashIntent("online")).toBe(false);
  });
});
