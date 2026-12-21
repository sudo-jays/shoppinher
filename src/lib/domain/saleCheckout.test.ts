import { describe, expect, it } from "vitest";

import { resolveSaleCheckoutPayment } from "./saleCheckout";

describe("Sale checkout payment rules (D-59)", () => {
  it("requires full payment for Take away", () => {
    expect(
      resolveSaleCheckoutPayment({
        fulfillment: "takeaway",
        total: 500,
        received: 300,
        isCash: true,
      }),
    ).toEqual({
      ok: false,
      error: "Take away requires full payment — enter at least ₱500.00.",
    });
  });

  it("records full total for Take away and gives cash change on overpay", () => {
    expect(
      resolveSaleCheckoutPayment({
        fulfillment: "takeaway",
        total: 500,
        received: 600,
        isCash: true,
      }),
    ).toEqual({ ok: true, paymentAmount: 500, change: 100, balance: 0 });

    expect(
      resolveSaleCheckoutPayment({
        fulfillment: "takeaway",
        total: 500,
        received: 500,
        isCash: false,
      }),
    ).toEqual({ ok: true, paymentAmount: 500, change: 0, balance: 0 });
  });

  it("rejects non-cash overpayment for every fulfillment type", () => {
    expect(
      resolveSaleCheckoutPayment({
        fulfillment: "takeaway",
        total: 500,
        received: 510,
        isCash: false,
      }),
    ).toMatchObject({ ok: false });
    expect(
      resolveSaleCheckoutPayment({
        fulfillment: "pickup",
        total: 500,
        received: 510,
        isCash: false,
      }),
    ).toMatchObject({ ok: false });
    expect(
      resolveSaleCheckoutPayment({
        fulfillment: "delivery",
        total: 500,
        received: 510,
        isCash: false,
      }),
    ).toMatchObject({ ok: false });
  });

  it("allows partial or zero payment for pickup and delivery", () => {
    expect(
      resolveSaleCheckoutPayment({
        fulfillment: "pickup",
        total: 500,
        received: 0,
        isCash: false,
      }),
    ).toEqual({ ok: true, paymentAmount: 0, change: 0, balance: 500 });

    expect(
      resolveSaleCheckoutPayment({
        fulfillment: "pickup",
        total: 500,
        received: 200,
        isCash: true,
      }),
    ).toEqual({ ok: true, paymentAmount: 200, change: 0, balance: 300 });

    expect(
      resolveSaleCheckoutPayment({
        fulfillment: "delivery",
        total: 650,
        received: 250,
        isCash: false,
      }),
    ).toEqual({ ok: true, paymentAmount: 250, change: 0, balance: 400 });

    expect(
      resolveSaleCheckoutPayment({
        fulfillment: "delivery",
        total: 650,
        received: 650,
        isCash: true,
      }),
    ).toEqual({ ok: true, paymentAmount: 650, change: 0, balance: 0 });
  });

  it("gives cash change for pickup/delivery overpay without touching balance", () => {
    expect(
      resolveSaleCheckoutPayment({
        fulfillment: "delivery",
        total: 650,
        received: 700,
        isCash: true,
      }),
    ).toEqual({ ok: true, paymentAmount: 650, change: 50, balance: 0 });
  });

  it("rejects negative/invalid received amounts and rounds centavos", () => {
    expect(
      resolveSaleCheckoutPayment({
        fulfillment: "pickup",
        total: 500,
        received: -1,
        isCash: true,
      }),
    ).toMatchObject({ ok: false });
    expect(
      resolveSaleCheckoutPayment({
        fulfillment: "pickup",
        total: 500,
        received: Number.NaN,
        isCash: true,
      }),
    ).toMatchObject({ ok: false });
    expect(
      resolveSaleCheckoutPayment({
        fulfillment: "pickup",
        total: 500.005,
        received: 100.004,
        isCash: true,
      }),
    ).toEqual({ ok: true, paymentAmount: 100, change: 0, balance: 400.01 });
  });

  it("handles a zero total safely", () => {
    expect(
      resolveSaleCheckoutPayment({
        fulfillment: "takeaway",
        total: 0,
        received: 0,
        isCash: true,
      }),
    ).toEqual({ ok: true, paymentAmount: 0, change: 0, balance: 0 });
    expect(
      resolveSaleCheckoutPayment({
        fulfillment: "pickup",
        total: 0,
        received: 0,
        isCash: false,
      }),
    ).toEqual({ ok: true, paymentAmount: 0, change: 0, balance: 0 });
  });
});
