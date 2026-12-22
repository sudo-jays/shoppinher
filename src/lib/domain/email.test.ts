import { describe, expect, it } from "vitest";

import {
  buildEmailContext,
  missingPlaceholders,
  renderSubject,
  renderTemplate,
} from "./email";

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

  it("exposes the tracking code and tracker URL in email context", () => {
    const context = buildEmailContext(
      { order_no: "SH-261224-001", tracking_token: "7kq4m2x9p3rt" },
      {
        trackerUrlForToken: (token) => `https://tracker.shoppinher.app/${token}`,
        siteUrl: "https://shoppinher.app/",
      },
    );
    expect(context.tracking_code).toBe("7KQ4M2X9P3RT");
    expect(context.tracking_url).toBe("https://tracker.shoppinher.app/7KQ4M2X9P3RT");
    expect(context.site_url).toBe("https://shoppinher.app");
    expect(renderTemplate("Code: {{tracking_code}} · {{tracking_url}}", context)).toBe(
      "Code: 7KQ4M2X9P3RT · https://tracker.shoppinher.app/7KQ4M2X9P3RT",
    );
  });

  it("keeps an explicit tracking code/url and ignores empty tokens", () => {
    expect(
      buildEmailContext({
        tracking_token: "AAAA1111BBBB",
        tracking_code: "CUSTOMCODE12",
        tracking_url: "https://example.test/custom",
      }),
    ).toMatchObject({
      tracking_code: "CUSTOMCODE12",
      tracking_url: "https://example.test/custom",
    });
    expect(buildEmailContext({ order_no: "SH-1" }).tracking_code).toBeUndefined();
  });
});
