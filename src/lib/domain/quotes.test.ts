import { describe, expect, it } from "vitest";

import {
  canCustomerPayOrder,
  formatQuoteVersion,
  isQuoteStage,
  parseQuoteExpiryHours,
  validateQuoteResponse,
} from "./quotes";

describe("quote rules", () => {
  it("formats versions and defaults expiry to 24 hours", () => {
    expect(formatQuoteVersion(1)).toBe("v1");
    expect(formatQuoteVersion(3)).toBe("v3");
    expect(parseQuoteExpiryHours("")).toEqual({ ok: true, value: 24 });
    expect(parseQuoteExpiryHours("48")).toEqual({ ok: true, value: 48 });
  });

  it("rejects invalid or out-of-range quote expiry hours", () => {
    expect(parseQuoteExpiryHours("0").ok).toBe(false);
    expect(parseQuoteExpiryHours("-4").ok).toBe(false);
    expect(parseQuoteExpiryHours("2.5").ok).toBe(false);
    expect(parseQuoteExpiryHours("721").ok).toBe(false);
  });

  it("requires a change note and accepts other quote responses", () => {
    expect(validateQuoteResponse("request_changes", "  ").ok).toBe(false);
    expect(validateQuoteResponse("request_changes", "More pink please")).toEqual({
      ok: true,
      action: "request_changes",
      note: "More pink please",
    });
    expect(validateQuoteResponse("accept", "")).toEqual({
      ok: true,
      action: "accept",
      note: null,
    });
    expect(validateQuoteResponse("decline", "Found another shop")).toEqual({
      ok: true,
      action: "decline",
      note: "Found another shop",
    });
    expect(validateQuoteResponse("bogus", "").ok).toBe(false);
  });

  it("blocks payments and the pay UI during quote stages", () => {
    expect(isQuoteStage("quote_pending")).toBe(true);
    expect(isQuoteStage("quoted")).toBe(true);
    expect(isQuoteStage("awaiting_payment")).toBe(false);
    expect(canCustomerPayOrder("quoted")).toBe(false);
    expect(canCustomerPayOrder("quote_pending")).toBe(false);
    expect(canCustomerPayOrder("awaiting_payment")).toBe(true);
    expect(canCustomerPayOrder("confirmed")).toBe(true);
    expect(canCustomerPayOrder("completed")).toBe(false);
  });
});
