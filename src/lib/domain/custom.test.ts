import { describe, expect, it } from "vitest";

import {
  CUSTOM_SIZE_TIERS,
  isCustomSizeTier,
  normalizeCustomSizeTier,
  validateCustomOptionSelection,
  validateCustomQty,
} from "./custom";

const groups = [
  {
    id: "g-main",
    name: "Main flower",
    input_type: "single" as const,
    is_required: true,
    option_ids: ["o-rose", "o-lily"],
  },
  {
    id: "g-fillers",
    name: "Fillers",
    input_type: "multi" as const,
    is_required: false,
    option_ids: ["o-baby", "o-gyp"],
  },
];

describe("custom request rules", () => {
  it("offers the approved build-your-own size tiers", () => {
    expect(CUSTOM_SIZE_TIERS).toEqual(["Small", "Medium", "Large", "Extra Large"]);
    expect(isCustomSizeTier("Medium")).toBe(true);
    expect(isCustomSizeTier("Giant")).toBe(false);
    expect(normalizeCustomSizeTier("  Large ")).toBe("Large");
    expect(normalizeCustomSizeTier("")).toBeNull();
  });

  it("validates required single and optional multi option groups", () => {
    expect(validateCustomOptionSelection(groups, [])).toMatch(/Main flower/);
    expect(validateCustomOptionSelection(groups, ["o-rose"])).toBeNull();
    expect(validateCustomOptionSelection(groups, ["o-rose", "o-lily"])).toMatch(/only one/);
    expect(validateCustomOptionSelection(groups, ["o-baby"])).toMatch(/Main flower/);
    expect(validateCustomOptionSelection(groups, ["o-rose", "o-baby", "o-gyp"])).toBeNull();
    expect(validateCustomOptionSelection(groups, ["o-rose", "o-rose"])).toMatch(/twice/);
    expect(validateCustomOptionSelection(groups, ["o-rose", "o-unknown"])).toMatch(
      /no longer available/,
    );
  });

  it("accepts whole-number custom quantities in range", () => {
    expect(validateCustomQty(1)).toBe(true);
    expect(validateCustomQty(20)).toBe(true);
    expect(validateCustomQty(0)).toBe(false);
    expect(validateCustomQty(2.5)).toBe(false);
    expect(validateCustomQty(21)).toBe(false);
  });
});
