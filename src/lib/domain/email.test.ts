import { describe, expect, it } from "vitest";

import { missingPlaceholders, renderSubject, renderTemplate } from "./email";

describe("email template rendering", () => {
  it("replaces known placeholders and blanks missing values", () => {
    const template = "Hi {{display_name}}, order {{order_no}} balance {{balance}}. {{unknown}}";
    expect(
      renderTemplate(template, {
        display_name: "Maria S.",
        order_no: "SH-261223-001",
        balance: "500.00",
      }),
    ).toBe("Hi Maria S., order SH-261223-001 balance 500.00. ");
  });

  it("renders subjects as single-line text", () => {
    expect(renderSubject("Order {{order_no}}\n  received", { order_no: "SH-1" })).toBe(
      "Order SH-1 received",
    );
  });

  it("reports missing placeholders", () => {
    expect(missingPlaceholders("{{a}} {{b}} {{a}}", { a: "set", b: "" })).toEqual(["b"]);
  });
});
