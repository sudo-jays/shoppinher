import { describe, expect, it } from "vitest";

import {
  TRANSACTION_CODE_FORMATS,
  formatCode,
  formatCodeAt,
  extractScanCode,
  formatSku,
  isDateKey,
  isReservedCategoryCode,
  isValidCode,
  isValidSku,
  manilaDateKey,
  parseCode,
  parseSku,
} from "./codes";

describe("manilaDateKey", () => {
  it("uses Asia/Manila (UTC+8) date boundaries", () => {
    // 2027-02-10 15:59 UTC = 2027-02-10 23:59 Manila
    expect(manilaDateKey(new Date("2027-02-10T15:59:00Z"))).toBe("270210");
    // 2027-02-10 16:00 UTC = 2027-02-11 00:00 Manila
    expect(manilaDateKey(new Date("2027-02-10T16:00:00Z"))).toBe("270211");
    // 2026-12-31 16:30 UTC = 2027-01-01 00:30 Manila (year rollover)
    expect(manilaDateKey(new Date("2026-12-31T16:30:00Z"))).toBe("270101");
  });
});

describe("isDateKey", () => {
  it("accepts valid YYMMDD and rejects malformed months/days", () => {
    expect(isDateKey("270210")).toBe(true);
    expect(isDateKey("271399")).toBe(false);
    expect(isDateKey("270001")).toBe(false);
    expect(isDateKey("27021")).toBe(false);
    expect(isDateKey("27021a")).toBe(false);
  });
});

describe("formatCode / parseCode", () => {
  it("formats every transactional prefix at its minimum width", () => {
    expect(formatCode("SH", "270210", 42)).toBe("SH-270210-042");
    expect(formatCode("DL", "270214", 17)).toBe("DL-270214-017");
    expect(formatCode("PU", "270212", 31)).toBe("PU-270212-0031");
    expect(formatCode("PY", "270210", 108)).toBe("PY-270210-0108");
    expect(formatCode("CA", "270214", 3)).toBe("CA-270214-003");
    expect(formatCode("TR", "270213", 2)).toBe("TR-270213-002");
    expect(formatCode("SL", "270210", 31)).toBe("SL-270210-0031");
    expect(formatCode("RP", "270214", 3)).toBe("RP-270214-003");
    expect(formatCode("RM", "270214", 4)).toBe("RM-270214-004");
  });

  it("grows the sequence beyond the minimum width without truncating", () => {
    expect(formatCode("SH", "270210", 1000)).toBe("SH-270210-1000");
    expect(formatCode("SH", "270210", 12345)).toBe("SH-270210-12345");
    expect(formatCode("PU", "270212", 10000)).toBe("PU-270212-10000");
  });

  it("formats using the Manila date of the given instant", () => {
    expect(formatCodeAt("SH", new Date("2027-02-10T16:30:00Z"), 7)).toBe("SH-270211-007");
  });

  it("round-trips parsed values", () => {
    expect(parseCode("SH-270210-042")).toEqual({
      kind: "order",
      prefix: "SH",
      dateKey: "270210",
      sequence: 42,
      sequenceText: "042",
    });
    expect(parseCode("PU-270212-0031")).toMatchObject({
      kind: "product_unit",
      prefix: "PU",
      sequence: 31,
    });
    expect(parseCode("SH-270210-1000")).toMatchObject({
      sequence: 1000,
      sequenceText: "1000",
    });
    expect(parseCode("RP-270214-003")).toMatchObject({
      kind: "rider_payout",
      prefix: "RP",
      sequence: 3,
    });
    expect(parseCode("RM-270214-004")).toMatchObject({
      kind: "rider_remittance",
      prefix: "RM",
      sequence: 4,
    });
  });

  it.each(TRANSACTION_CODE_FORMATS)("accepts generated codes for $prefix", (format) => {
    const code = formatCode(format.prefix, "270214", 1);
    expect(isValidCode(code)).toBe(true);
    expect(parseCode(code)?.kind).toBe(format.kind);
  });

  it("rejects codes below the minimum width, lowercase, or wrong shape", () => {
    expect(parseCode("SH-270210-42")).toBeNull();
    expect(parseCode("PU-270212-031")).toBeNull();
    expect(parseCode("sh-270210-042")).toBeNull();
    expect(parseCode("SH-270210-0042")).toBeNull(); // no extra leading zero beyond min width
    expect(parseCode("SH-270210-000")).toBeNull(); // sequence must be positive
    expect(parseCode("SH-270210")).toBeNull();
    expect(parseCode("XX-270210-001")).toBeNull();
    expect(parseCode("SH-271399-001")).toBeNull();
    expect(parseCode("DF-0007-02")).toBeNull();
  });

  it("rejects invalid inputs to formatCode", () => {
    expect(() => formatCode("SH", "270210", 0)).toThrow();
    expect(() => formatCode("SH", "270210", 1.5)).toThrow();
    expect(() => formatCode("SH", "27021", 1)).toThrow();
    expect(() => formatCode("XX" as never, "270210", 1)).toThrow();
  });
});

describe("extractScanCode", () => {
  it("accepts raw codes from keyboard-wedge scanners", () => {
    expect(extractScanCode("sl-261221-0001")).toBe("SL-261221-0001");
    expect(extractScanCode("  SH-261221-001 ")).toBe("SH-261221-001");
    expect(extractScanCode("FF-0001-01")).toBe("FF-0001-01");
    expect(extractScanCode("B-17")).toBe("B-17");
  });

  it("extracts the code from full QR URLs", () => {
    expect(extractScanCode("https://shoppinher.app/q/SL-261221-0001")).toBe("SL-261221-0001");
    expect(extractScanCode("https://shoppinher.app/q/PU-261221-0001?src=tag")).toBe(
      "PU-261221-0001",
    );
    expect(extractScanCode("https://shoppinher.app/q/FF-0001-01#top")).toBe("FF-0001-01");
  });

  it("rejects non-Shoppinher or malformed input", () => {
    expect(extractScanCode("")).toBeNull();
    expect(extractScanCode("https://example.com/hello")).toBeNull();
    expect(extractScanCode("not a code")).toBeNull();
  });
});

describe("SKU", () => {
  it("formats and parses valid SKUs", () => {
    expect(formatSku("DF", 7, 2)).toBe("DF-0007-02");
    expect(parseSku("DF-0007-02")).toEqual({
      categoryCode: "DF",
      productNo: 7,
      variantNo: 2,
    });
    expect(isValidSku("FF-0001-08")).toBe(true);
  });

  it("rejects reserved category codes and malformed SKUs", () => {
    expect(isReservedCategoryCode("SH")).toBe(true);
    expect(isReservedCategoryCode("dl")).toBe(true);
    expect(isReservedCategoryCode("RP")).toBe(true);
    expect(isReservedCategoryCode("RM")).toBe(true);
    expect(isReservedCategoryCode("FF")).toBe(false);
    expect(() => formatSku("SH", 1, 1)).toThrow();
    expect(parseSku("SH-0001-01")).toBeNull();
    expect(parseSku("DF-0000-02")).toBeNull();
    expect(parseSku("DF-0007-00")).toBeNull();
    expect(parseSku("df-0007-02")).toBeNull();
    expect(parseSku("DF-7-2")).toBeNull();
    expect(isValidSku("DF-0007-02")).toBe(true);
    expect(() => formatSku("FF", 10000, 1)).toThrow();
    expect(() => formatSku("FF", 1, 100)).toThrow();
  });
});
