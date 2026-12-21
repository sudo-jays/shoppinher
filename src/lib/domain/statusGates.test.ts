import { describe, expect, it } from "vitest";

import {
  availableStatusActions,
  canChangeFulfillmentType,
  gateBlockReason,
  orderPipeline,
  orderStage,
  STATUS_TRANSITIONS,
  type StatusActionContext,
} from "./statusGates";

const base: StatusActionContext = {
  status: "confirmed",
  roles: ["owner"],
  fulfillmentType: "pickup",
  deliveryFeeStatus: "not_applicable",
  balance: 0,
  minPaymentRequired: 0,
  amountPaid: 0,
  hasCarrier: false,
  hasVerifiedPayments: false,
};

describe("status gates", () => {
  it("allows florist to start and mark Ready but not dispatch/complete/cancel", () => {
    const ops = availableStatusActions({ ...base, roles: ["florist"] });
    expect(ops.map((a) => a.to)).toEqual(["in_production", "ready"]);
    const ready = availableStatusActions({ ...base, status: "ready", roles: ["florist"] });
    expect(ready.map((a) => a.to)).toEqual([]);
  });

  it("blocks dispatch until fee, balance and carrier are satisfied", () => {
    const ctx: StatusActionContext = { ...base, status: "ready", fulfillmentType: "delivery" };
    expect(gateBlockReason(ctx, "out_for_delivery")).toMatch(/Delivery fee/);
    expect(
      gateBlockReason({ ...ctx, deliveryFeeStatus: "set", balance: 100 }, "out_for_delivery"),
    ).toMatch(/Balance/);
    expect(
      gateBlockReason({ ...ctx, deliveryFeeStatus: "set", balance: 100 }, "out_for_delivery"),
    ).toMatch(/Balance/);
    expect(
      gateBlockReason(
        { ...ctx, deliveryFeeStatus: "set", balance: 0 },
        "out_for_delivery",
      ),
    ).toMatch(/rider or courier/);
    expect(
      gateBlockReason(
        { ...ctx, deliveryFeeStatus: "set", balance: 0, hasCarrier: true },
        "out_for_delivery",
      ),
    ).toBeNull();
  });

  it("blocks completing pickup with balance and marks override availability", () => {
    const ctx: StatusActionContext = {
      ...base,
      status: "ready",
      balance: 50,
    };
    expect(gateBlockReason(ctx, "completed")).toMatch(/Balance/);
    const actions = availableStatusActions(ctx);
    const complete = actions.find((a) => a.to === "completed");
    expect(complete?.blockedBy).toMatch(/Balance/);
    expect(complete?.canOverride).toBe(true);
  });

  it("enforces payment minimum on website confirmation", () => {
    const ctx: StatusActionContext = {
      ...base,
      status: "awaiting_payment",
      minPaymentRequired: 500,
      amountPaid: 200,
    };
    expect(gateBlockReason(ctx, "confirmed")).toMatch(/Minimum payment/);
    expect(gateBlockReason({ ...ctx, amountPaid: 500 }, "confirmed")).toBeNull();
  });

  it("offers fulfillment actions only for the matching fulfillment type", () => {
    const pickupReady = availableStatusActions({
      ...base,
      status: "ready",
      fulfillmentType: "pickup",
    });
    expect(pickupReady.map((a) => a.to)).toContain("completed");
    expect(pickupReady.map((a) => a.to)).not.toContain("out_for_delivery");

    const deliveryReady = availableStatusActions({
      ...base,
      status: "ready",
      fulfillmentType: "delivery",
    });
    expect(deliveryReady.map((a) => a.to)).toContain("out_for_delivery");
    expect(deliveryReady.map((a) => a.to)).not.toContain("completed");

    const confirmedActions = availableStatusActions({ ...base, status: "confirmed" });
    expect(confirmedActions.map((a) => a.to)).not.toContain("completed");
  });

  it("only owners see cancel when payments are verified", () => {
    const ctx: StatusActionContext = {
      ...base,
      roles: ["cashier"],
      hasVerifiedPayments: true,
    };
    expect(availableStatusActions(ctx).some((a) => a.to === "cancelled")).toBe(false);
    expect(
      availableStatusActions({ ...ctx, roles: ["owner"] }).some((a) => a.to === "cancelled"),
    ).toBe(true);
  });

  it("has no transitions from terminal statuses", () => {
    expect(STATUS_TRANSITIONS.completed).toHaveLength(0);
    expect(STATUS_TRANSITIONS.cancelled).toHaveLength(0);
  });

  it("labels one adaptive stage pill per fulfillment type", () => {
    expect(orderStage("confirmed")).toEqual({ label: "Not started", tone: "warning" });
    expect(orderStage("in_production")).toEqual({ label: "In production", tone: "info" });
    expect(orderStage("ready", "pickup")).toEqual({ label: "Ready for pickup", tone: "success" });
    expect(orderStage("ready", "delivery")).toEqual({
      label: "Ready for delivery",
      tone: "success",
    });
    expect(orderStage("completed", "pickup").label).toBe("Completed");
    expect(orderStage("completed", "delivery").label).toBe("Delivered");
    expect(orderStage("cancelled")).toEqual({ label: "Cancelled", tone: "danger" });
  });

  it("allows fulfillment changes only before dispatch/completion", () => {
    expect(canChangeFulfillmentType("confirmed")).toBe(true);
    expect(canChangeFulfillmentType("in_production")).toBe(true);
    expect(canChangeFulfillmentType("ready")).toBe(true);
    expect(canChangeFulfillmentType("out_for_delivery")).toBe(false);
    expect(canChangeFulfillmentType("completed")).toBe(false);
    expect(canChangeFulfillmentType("cancelled")).toBe(false);
  });

  it("builds a 4-step pickup pipeline and 5-step delivery pipeline", () => {
    expect(orderPipeline("pickup").map((s) => s.status)).toEqual([
      "confirmed",
      "in_production",
      "ready",
      "completed",
    ]);
    expect(orderPipeline("delivery").map((s) => s.status)).toEqual([
      "confirmed",
      "in_production",
      "ready",
      "out_for_delivery",
      "completed",
    ]);
  });
});
