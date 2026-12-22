import { describe, expect, it } from "vitest";

import {
  availableStatusActions,
  canChangeFulfillmentType,
  gateBlockReason,
  orderPipeline,
  orderStage,
  STATUS_TRANSITIONS,
  type StatusActionContext,
 statusActionRequiresConfirm,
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
    expect(ready.map((a) => a.to)).toEqual(["in_production"]);
  });

  it("blocks dispatch until fee and carrier are satisfied; balance becomes COD", () => {
    const ctx: StatusActionContext = { ...base, status: "ready", fulfillmentType: "delivery" };
    expect(gateBlockReason(ctx, "out_for_delivery")).toMatch(/Delivery fee/);
    expect(
      gateBlockReason({ ...ctx, deliveryFeeStatus: "set", balance: 100 }, "out_for_delivery"),
    ).toMatch(/rider or courier/);
    expect(
      gateBlockReason(
        { ...ctx, deliveryFeeStatus: "set", balance: 0 },
        "out_for_delivery",
      ),
    ).toMatch(/rider or courier/);
    expect(
      gateBlockReason(
        { ...ctx, deliveryFeeStatus: "set", balance: 100, hasCarrier: true },
        "out_for_delivery",
      ),
    ).toBeNull();
  });

  it("hard-guards pickup completion when balance remains (no override)", () => {
    const ctx: StatusActionContext = {
      ...base,
      status: "ready",
      fulfillmentType: "pickup",
      balance: 50,
    };
    expect(gateBlockReason(ctx, "completed")).toMatch(/Balance/);
    const actions = availableStatusActions(ctx);
    const complete = actions.find((a) => a.to === "completed");
    expect(complete?.blockedBy).toMatch(/Balance/);
    expect(complete?.canOverride).toBe(false);
    expect(gateBlockReason({ ...ctx, balance: 0 }, "completed")).toBeNull();
  });

  it("hard-guards the minimum downpayment before confirming (no override)", () => {
    const ctx: StatusActionContext = {
      ...base,
      status: "awaiting_payment",
      minPaymentRequired: 500,
      amountPaid: 200,
    };
    expect(gateBlockReason(ctx, "confirmed")).toMatch(/Minimum downpayment/);
    const actions = availableStatusActions(ctx);
    const confirm = actions.find((a) => a.to === "confirmed");
    expect(confirm?.blockedBy).toMatch(/Minimum downpayment/);
    expect(confirm?.canOverride).toBe(false);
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

  it("only allows cancelling from quote stages so quotes go through quote actions", () => {
    expect(STATUS_TRANSITIONS.quote_pending).toEqual(["cancelled"]);
    expect(STATUS_TRANSITIONS.quoted).toEqual(["cancelled"]);
    const pending = availableStatusActions({
      ...base,
      status: "quote_pending",
    });
    expect(pending.map((action) => action.to)).toEqual(["cancelled"]);
    const quoted = availableStatusActions({ ...base, status: "quoted" });
    expect(quoted.map((action) => action.to)).toEqual(["cancelled"]);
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

  it("allows undoing Ready back to In production and flags high-impact confirmations", () => {
    const undo = availableStatusActions({
      status: "ready",
      roles: ["florist"],
      fulfillmentType: "pickup",
      deliveryFeeStatus: "not_applicable",
      balance: 0,
      minPaymentRequired: 0,
      amountPaid: 0,
      hasCarrier: false,
      hasVerifiedPayments: false,
    });
    const undoAction = undo.find((action) => action.to === "in_production");
    expect(undoAction?.label).toBe("Undo Ready");
    expect(statusActionRequiresConfirm("ready", { to: "in_production" })).toBe(true);
    expect(statusActionRequiresConfirm("confirmed", { to: "ready" })).toBe(true);
    expect(statusActionRequiresConfirm("ready", { to: "out_for_delivery" })).toBe(true);
    expect(statusActionRequiresConfirm("ready", { to: "completed" })).toBe(true);
    expect(statusActionRequiresConfirm("ready", { to: "cancelled" })).toBe(true);
    expect(statusActionRequiresConfirm("confirmed", { to: "in_production" })).toBe(false);
  });
});