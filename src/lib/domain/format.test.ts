import { describe, expect, it } from "vitest";

import { displayName, formatManilaDate, maskMobile } from "./format";

describe("format helpers", () => {
  it("formats customer display names per D-09", () => {
    expect(displayName("Maria Santos")).toBe("Maria S.");
    expect(displayName("Juan Dela Cruz")).toBe("Juan C.");
    expect(displayName("Cher")).toBe("Cher");
    expect(displayName("")).toBe("Customer");
    expect(displayName(null)).toBe("Customer");
  });

  it("formats business dates in Asia/Manila", () => {
    expect(formatManilaDate("2027-02-10")).toBe("Feb 10, 2027");
  });

  it("masks mobile numbers for public pages", () => {
    expect(maskMobile("+639171234567")).toBe("••••••4567");
    expect(maskMobile("09171234567")).toBe("••••••4567");
    expect(maskMobile(null)).toBe("—");
  });
});
