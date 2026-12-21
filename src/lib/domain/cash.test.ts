import { describe, expect, it } from "vitest";

import {
  advanceBalance,
  advanceStatusLabel,
  advanceTypeLabel,
  canAcknowledgeAdvance,
  canDisputeAdvance,
  canVoidAdvance,
  cashAdvanceCashEffect,
  checkSessionClose,
  computeCashVariance,
  computeExpectedCash,
  describeCashMovement,
  isAdvanceAcknowledgementOverdue,
  isCashAdvanceType,
  movementTypeLabel,
  parseMoneyInput,
  summarizeCashMovements,
  validateAdvanceCounterparty,
  varianceNoteRequired,
} from "./cash";

describe("cash money input parsing", () => {
  it("rejects blank, non-numeric and negative amounts", () => {
    expect(parseMoneyInput("")).toMatchObject({ ok: false });
    expect(parseMoneyInput("   ")).toMatchObject({ ok: false });
    expect(parseMoneyInput("abc")).toMatchObject({ ok: false });
    expect(parseMoneyInput("-5")).toMatchObject({ ok: false });
  });

  it("rejects zero for expenses/advances but allows it for cash counts", () => {
    expect(parseMoneyInput("0")).toMatchObject({ ok: false });
    expect(parseMoneyInput("0", { allowZero: true, label: "opening cash count" })).toEqual({
      ok: true,
      value: 0,
    });
    expect(parseMoneyInput("", { allowZero: true, label: "counted cash" })).toMatchObject({
      ok: false,
    });
  });

  it("accepts commas and rounds to centavos", () => {
    expect(parseMoneyInput("1,250.5")).toEqual({ ok: true, value: 1250.5 });
    expect(parseMoneyInput("19.995")).toEqual({ ok: true, value: 20 });
  });
});

describe("cash session expected cash & closing variance", () => {
  it("computes expected cash = opening + signed movements, tolerating numeric strings", () => {
    expect(
      computeExpectedCash(1000, [
        { amount: "-200.00" },
        { amount: "500.00" },
        { amount: -50 },
      ]),
    ).toBe(1250);
    expect(computeExpectedCash(0, [])).toBe(0);
  });

  it("computes variance as counted − expected and requires a note when non-zero", () => {
    expect(computeCashVariance(600, 550)).toBe(50);
    expect(computeCashVariance(500, 550)).toBe(-50);
    expect(varianceNoteRequired(0)).toBe(false);
    expect(varianceNoteRequired(-0.01)).toBe(true);

    expect(
      checkSessionClose({ expectedCash: 600, countedCash: 600, varianceNote: "" }),
    ).toEqual({ ok: true, variance: 0, note: null });
    expect(
      checkSessionClose({ expectedCash: 600, countedCash: 590, varianceNote: " " }),
    ).toEqual({ ok: false, error: "Enter a note explaining the cash variance." });
    expect(
      checkSessionClose({
        expectedCash: 600,
        countedCash: 610,
        varianceNote: "  extra coins ",
      }),
    ).toEqual({ ok: true, variance: 10, note: "extra coins" });
    expect(checkSessionClose({ expectedCash: 600, countedCash: -1 })).toMatchObject({
      ok: false,
    });
  });
});

describe("cash advance types, direction and balance", () => {
  it("recognises the four advance types and their drawer direction", () => {
    expect(isCashAdvanceType("owner_withdrawal")).toBe(true);
    expect(isCashAdvanceType("sale")).toBe(false);
    expect(cashAdvanceCashEffect("owner_withdrawal", 500)).toEqual({
      type: "owner_withdrawal",
      amount: -500,
    });
    expect(cashAdvanceCashEffect("owner_cash_in", 200)).toEqual({
      type: "owner_cash_in",
      amount: 200,
    });
    expect(cashAdvanceCashEffect("staff_advance", 300)).toEqual({
      type: "staff_advance",
      amount: -300,
    });
    expect(cashAdvanceCashEffect("staff_advance_repayment", 100)).toEqual({
      type: "staff_advance_repayment",
      amount: 100,
    });
  });

  it("computes staff advance balance excluding voided/reversal rows", () => {
    expect(
      advanceBalance([
        { type: "staff_advance", amount: "300", status: "acknowledged" },
        { type: "staff_advance_repayment", amount: "100", status: "acknowledged" },
        { type: "staff_advance", amount: "50", status: "recorded" },
      ]),
    ).toBe(250);

    expect(
      advanceBalance([
        { type: "staff_advance", amount: 300, status: "voided" },
        { type: "staff_advance", amount: 300, status: "voided", reverses_id: "old-id" },
        { type: "owner_withdrawal", amount: 999, status: "acknowledged" },
      ]),
    ).toBe(0);

    expect(
      advanceBalance([
        { type: "staff_advance", amount: 300, status: "acknowledged" },
        { type: "staff_advance_repayment", amount: 400, status: "acknowledged" },
      ]),
    ).toBe(-100);
  });
});

describe("cash advance two-party rules and labels", () => {
  it("requires a distinct counter-party", () => {
    expect(validateAdvanceCounterparty("user-1", "")).toMatch(/Choose the counter-party/);
    expect(validateAdvanceCounterparty("user-1", "user-1")).toMatch(/different staff member/);
    expect(validateAdvanceCounterparty("user-1", "user-2")).toBeNull();
  });

  it("lets only the counter-party acknowledge or dispute a recorded entry", () => {
    const pending = { status: "recorded", counterpartyUserId: "user-2" };
    expect(canAcknowledgeAdvance(pending, "user-2")).toBe(true);
    expect(canAcknowledgeAdvance(pending, "user-1")).toBe(false);
    expect(canDisputeAdvance(pending, "user-2")).toBe(true);
    expect(canDisputeAdvance({ ...pending, status: "acknowledged" }, "user-2")).toBe(false);
    expect(canAcknowledgeAdvance({ ...pending, status: "voided" }, "user-2")).toBe(false);
    expect(canAcknowledgeAdvance({ ...pending, status: "disputed" }, "user-2")).toBe(false);
  });

  it("only allows an owner to void non-voided original entries", () => {
    const active = { status: "acknowledged" };
    expect(canVoidAdvance(["owner"], active)).toBe(true);
    expect(canVoidAdvance(["cashier"], active)).toBe(false);
    expect(canVoidAdvance(["owner"], { status: "voided" })).toBe(false);
    expect(canVoidAdvance(["owner"], { status: "acknowledged", reverses_id: "orig" })).toBe(false);
  });

  it("flags recorded entries older than 24 h as overdue", () => {
    const now = new Date("2026-12-21T12:00:00Z");
    expect(
      isAdvanceAcknowledgementOverdue(
        { status: "recorded", created_at: "2026-12-20T11:00:00Z" },
        now,
      ),
    ).toBe(true);
    expect(
      isAdvanceAcknowledgementOverdue(
        { status: "recorded", created_at: "2026-12-21T00:00:00Z" },
        now,
      ),
    ).toBe(false);
    expect(
      isAdvanceAcknowledgementOverdue(
        { status: "acknowledged", created_at: "2026-12-19T00:00:00Z" },
        now,
      ),
    ).toBe(false);
  });

  it("labels types, statuses and movement types for the UI", () => {
    expect(advanceTypeLabel("owner_withdrawal")).toBe("Owner takes cash");
    expect(advanceTypeLabel("unknown")).toBe("unknown");
    expect(advanceStatusLabel("recorded")).toBe("Waiting for acknowledgement");
    expect(advanceStatusLabel("disputed")).toBe("Disputed");
    expect(movementTypeLabel("rider_payout")).toBe("Rider payout");
    expect(movementTypeLabel("void")).toBe("Void reversal");
    expect(movementTypeLabel("weird")).toBe("weird");
  });
});

describe("cash session movement summary (FR-RPT-03)", () => {
  it("groups cash-ins and cash-outs by movement type with signed net", () => {
    const summary = summarizeCashMovements([
      { type: "sale", amount: "500.00" },
      { type: "sale", amount: 250.5 },
      { type: "refund", amount: -100 },
      { type: "expense", amount: -80.25 },
      { type: "void", amount: 80.25 },
      { type: "owner_withdrawal", amount: -200 },
    ]);
    expect(summary.totalIn).toBe(830.75);
    expect(summary.totalOut).toBe(380.25);
    expect(summary.net).toBe(450.5);
    expect(summary.groups).toEqual([
      {
        type: "sale",
        label: "Cash sale",
        count: 2,
        cashIn: 750.5,
        cashOut: 0,
        net: 750.5,
      },
      {
        type: "refund",
        label: "Cash refund",
        count: 1,
        cashIn: 0,
        cashOut: 100,
        net: -100,
      },
      {
        type: "expense",
        label: "Expense",
        count: 1,
        cashIn: 0,
        cashOut: 80.25,
        net: -80.25,
      },
      {
        type: "owner_withdrawal",
        label: "Owner takes cash",
        count: 1,
        cashIn: 0,
        cashOut: 200,
        net: -200,
      },
      {
        type: "void",
        label: "Void reversal",
        count: 1,
        cashIn: 80.25,
        cashOut: 0,
        net: 80.25,
      },
    ]);
  });

  it("returns zero totals for an empty session", () => {
    expect(summarizeCashMovements([])).toEqual({
      totalIn: 0,
      totalOut: 0,
      net: 0,
      groups: [],
    });
  });

  it("describes movement references in plain language", () => {
    expect(
      describeCashMovement({ expense_category: "Meals", expense_note: "Lunch" }),
    ).toBe("Meals · Lunch");
    expect(
      describeCashMovement({ advance_entry_no: "CA-1", advance_purpose: "Change fund" }),
    ).toBe("CA-1 · Change fund");
    expect(describeCashMovement({ payment_no: "PY-1" })).toBe("PY-1");
    expect(describeCashMovement({ payout_no: "RP-1" })).toBe("RP-1");
    expect(describeCashMovement({ ref_type: "adjustment" })).toBe("adjustment");
    expect(describeCashMovement({})).toBe("");
  });
});
