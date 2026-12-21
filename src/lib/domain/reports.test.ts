import { describe, expect, it } from "vitest";

import {
  averageOrderValue,
  computeProfitMetrics,
  escapeCsvValue,
  resolveReportRange,
  rowsToCsv,
  shiftIsoDate,
} from "./reports";

describe("report date ranges", () => {
  const today = "2026-12-21";

  it("shifts calendar dates safely across month/year boundaries", () => {
    expect(shiftIsoDate("2026-12-21", 0)).toBe("2026-12-21");
    expect(shiftIsoDate("2026-12-21", -6)).toBe("2026-12-15");
    expect(shiftIsoDate("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftIsoDate("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("resolves built-in presets using Manila business dates", () => {
    expect(resolveReportRange({ preset: "today", today })).toEqual({
      from: "2026-12-21",
      to: "2026-12-21",
      preset: "today",
    });
    expect(resolveReportRange({ preset: "7d", today })).toEqual({
      from: "2026-12-15",
      to: "2026-12-21",
      preset: "7d",
    });
    expect(resolveReportRange({ preset: "month", today })).toEqual({
      from: "2026-12-01",
      to: "2026-12-21",
      preset: "month",
    });
    expect(resolveReportRange({ preset: "month", today: "2026-01-05" })).toEqual({
      from: "2026-01-01",
      to: "2026-01-05",
      preset: "month",
    });
    expect(resolveReportRange({ preset: "last_month", today: "2026-01-05" })).toEqual({
      from: "2025-12-01",
      to: "2025-12-31",
      preset: "last_month",
    });
    expect(resolveReportRange({ preset: "last_month", today: "2026-03-10" })).toEqual({
      from: "2026-02-01",
      to: "2026-02-28",
      preset: "last_month",
    });
  });

  it("resolves custom ranges, swaps reversed dates and falls back on invalid input", () => {
    expect(
      resolveReportRange({ preset: "custom", from: "2026-12-10", to: "2026-12-15", today }),
    ).toEqual({ from: "2026-12-10", to: "2026-12-15", preset: "custom" });
    expect(
      resolveReportRange({ preset: "custom", from: "2026-12-15", to: "2026-12-10", today }),
    ).toEqual({ from: "2026-12-10", to: "2026-12-15", preset: "custom" });
    expect(resolveReportRange({ preset: "custom", from: "bad", to: "", today })).toEqual({
      from: "2026-12-01",
      to: "2026-12-21",
      preset: "month",
    });
    expect(resolveReportRange({ preset: "bogus", today })).toEqual({
      from: "2026-12-01",
      to: "2026-12-21",
      preset: "month",
    });
  });
});

describe("sales & profit metrics", () => {
  it("computes net sales, gross profit and margin with centavo rounding", () => {
    expect(
      computeProfitMetrics({ grossSales: 1500.005, refunds: 50, cogs: 600.125 }),
    ).toEqual({
      grossSales: 1500.01,
      refunds: 50,
      netSales: 1450.01,
      cogs: 600.13,
      grossProfit: 849.88,
      grossMarginPct: ((1450.01 - 600.13) / 1450.01) * 100,
    });
  });

  it("handles zero/negative sales and guards invalid numbers", () => {
    expect(computeProfitMetrics({ grossSales: 0, refunds: 0, cogs: 0 })).toEqual({
      grossSales: 0,
      refunds: 0,
      netSales: 0,
      cogs: 0,
      grossProfit: 0,
      grossMarginPct: null,
    });
    expect(computeProfitMetrics({ grossSales: -10, refunds: -5, cogs: -1 })).toEqual({
      grossSales: -10,
      refunds: 0,
      netSales: -10,
      cogs: 0,
      grossProfit: -10,
      grossMarginPct: null,
    });
    expect(averageOrderValue(1000, 4)).toBe(250);
    expect(averageOrderValue(1000, 0)).toBe(0);
    expect(averageOrderValue(Number.NaN, 4)).toBe(0);
  });
});

describe("CSV export helpers", () => {
  it("escapes commas, quotes and newlines", () => {
    expect(escapeCsvValue("plain")).toBe("plain");
    expect(escapeCsvValue("a,b")).toBe('"a,b"');
    expect(escapeCsvValue('He said "hi"')).toBe('"He said ""hi"""');
    expect(escapeCsvValue("line1\nline2")).toBe('"line1\nline2"');
    expect(escapeCsvValue(null)).toBe("");
    expect(escapeCsvValue(125.5)).toBe("125.5");
  });

  it("builds CRLF CSV rows", () => {
    expect(
      rowsToCsv([
        ["Order No", "Total"],
        ["SH-1", 500],
        ["SH-2", "1,000"],
      ]),
    ).toBe('Order No,Total\r\nSH-1,500\r\nSH-2,"1,000"\r\n');
  });
});
