import { describe, expect, it } from "vitest";

import { customerPaymentMethodLabel } from "./payments";

describe("customerPaymentMethodLabel", () => {
  it("uses explicit snapshots and rider cash fallback, never the remittance bank", () => {
    expect(
      customerPaymentMethodLabel({
        submittedByKind: "rider",
        methodName: "Maribank",
        customerMethodLabel: "Cash on delivery",
      }),
    ).toBe("Cash on delivery");
    expect(
      customerPaymentMethodLabel({ submittedByKind: "rider", methodName: "Maribank" }),
    ).toBe("Cash on delivery");
    expect(
      customerPaymentMethodLabel({ submittedByKind: "customer", methodName: "GCash" }),
    ).toBe("GCash");
  });
});
