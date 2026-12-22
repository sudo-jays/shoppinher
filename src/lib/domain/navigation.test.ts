import { describe, expect, it } from "vitest";

import { backFromStorageKey, backLabelForPath, safeInternalPath } from "./navigation";

describe("navigation helpers", () => {
  it("accepts only safe internal paths", () => {
    expect(safeInternalPath("/staff/payments")).toBe("/staff/payments");
    expect(safeInternalPath("/staff/orders/abc?notice=x")).toBe("/staff/orders/abc?notice=x");
    expect(safeInternalPath("//evil.example")).toBeNull();
    expect(safeInternalPath("https://evil.example")).toBeNull();
    expect(safeInternalPath("javascript:alert(1)")).toBeNull();
    expect(safeInternalPath("/bad path")).toBeNull();
    expect(safeInternalPath("")).toBeNull();
  });

  it("derives readable back labels from the most specific route prefix", () => {
    expect(backLabelForPath("/staff/payments")).toBe("Payments");
    expect(backLabelForPath("/staff/payments?notice=x")).toBe("Payments");
    expect(backLabelForPath("/staff/orders/123")).toBe("Orders");
    expect(backLabelForPath("/admin/storefront/options")).toBe("Custom option groups");
    expect(backLabelForPath("/q/SH-261222-001")).toBe("Order quick view");
    expect(backLabelForPath("/print/order-form")).toBe("Order forms");
    expect(backLabelForPath("/admin")).toBe("Admin portal");
    expect(backLabelForPath("/unknown", "Orders")).toBe("Orders");
  });

  it("builds per-destination storage keys", () => {
    expect(backFromStorageKey("/staff/payments")).toBe("shx_back_from:/staff/payments");
  });
});
