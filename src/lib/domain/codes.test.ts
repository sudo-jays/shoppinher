import { describe, expect, it } from "vitest";
import {
  dateKey,
  formatDailyCode,
  formatShelfCode,
  formatSku,
  normalizeScan,
  parseCode,
} from "./codes";

describe("dateKey", () => {
  it("uses Asia/Manila, not UTC", () => {
    // 2027-02-13 17:30 UTC is already Feb 14 01:30 in Manila (UTC+8).
    expect(dateKey(new Date("2027-02-13T17:30:00Z"))).toBe("270214");
    expect(dateKey(new Date("2027-02-13T15:59:00Z"))).toBe("270213");
  });
});

describe("formatDailyCode", () => {
  it("pads to the minimum width per kind", () => {
    expect(formatDailyCode("order", "270210", 42)).toBe("SH-270210-042");
    expect(formatDailyCode("unit", "270212", 31)).toBe("PU-270212-0031");
  });

  it("grows beyond the minimum width instead of truncating", () => {
    expect(formatDailyCode("order", "270214", 1000)).toBe("SH-270214-1000");
  });

  it("rejects invalid input", () => {
    expect(() => formatDailyCode("order", "2702", 1)).toThrow();
    expect(() => formatDailyCode("order", "270214", 0)).toThrow();
  });
});

describe("formatSku", () => {
  it("formats category, product and variant numbers", () => {
    expect(formatSku("DF", 7, 2)).toBe("DF-0007-02");
  });

  it("rejects reserved category codes", () => {
    expect(() => formatSku("SH", 1, 1)).toThrow(/reserved/);
  });
});

describe("formatShelfCode", () => {
  it("formats slot letter and shelf number", () => {
    expect(formatShelfCode("B", 17)).toBe("B-17");
    expect(formatShelfCode("A", 3)).toBe("A-03");
    expect(formatShelfCode("D", 120)).toBe("D-120");
  });
});

describe("normalizeScan / parseCode", () => {
  it("extracts codes from QR URLs and normalizes case", () => {
    expect(normalizeScan("https://shoppinher.vercel.app/q/sh-270210-042")).toBe("SH-270210-042");
    expect(normalizeScan("  dl-270214-017 \n")).toBe("DL-270214-017");
    expect(normalizeScan("   ")).toBeNull();
  });

  it("recognizes every daily code kind", () => {
    expect(parseCode("SH-270210-042")).toMatchObject({ kind: "order", dateKey: "270210", sequence: 42 });
    expect(parseCode("DL-270214-017")).toMatchObject({ kind: "delivery" });
    expect(parseCode("PU-270212-0031")).toMatchObject({ kind: "unit", sequence: 31 });
    expect(parseCode("PY-270210-0108")).toMatchObject({ kind: "payment" });
    expect(parseCode("CA-270214-003")).toMatchObject({ kind: "cashAdvance" });
    expect(parseCode("TR-270213-002")).toMatchObject({ kind: "transfer" });
    expect(parseCode("SH-270214-1000")).toMatchObject({ kind: "order", sequence: 1000 });
  });

  it("recognizes SKUs", () => {
    expect(parseCode("https://x.test/q/DF-0007-02")).toEqual({
      kind: "sku",
      code: "DF-0007-02",
      categoryCode: "DF",
      productNo: 7,
      variantNo: 2,
    });
  });

  it("rejects malformed or ambiguous codes", () => {
    expect(parseCode("SH-270210-42")).toBeNull(); // too short
    expect(parseCode("XX-270210-042")).toBeNull(); // unknown prefix
    expect(parseCode("SH-0007-02")).toBeNull(); // reserved prefix as SKU
    expect(parseCode("DF-0000-01")).toBeNull();
    expect(parseCode("hello")).toBeNull();
  });
});
