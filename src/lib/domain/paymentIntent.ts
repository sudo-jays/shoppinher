/** Pure customer payment-preference helpers (cash on delivery/pickup, online). */

export const PAYMENT_INTENTS = [
  "unspecified",
  "online",
  "cash_on_delivery",
  "cash_on_pickup",
] as const;

export type PaymentIntent = (typeof PAYMENT_INTENTS)[number];

export function isPaymentIntent(value: string | null | undefined): value is PaymentIntent {
  return (PAYMENT_INTENTS as readonly string[]).includes(value ?? "");
}

export function cashIntentForFulfillment(
  fulfillmentType: "pickup" | "delivery",
): "cash_on_delivery" | "cash_on_pickup" {
  return fulfillmentType === "delivery" ? "cash_on_delivery" : "cash_on_pickup";
}

/** When staff convert pickup ↔ delivery, keep a cash preference consistent. */
export function convertPaymentIntentForFulfillment(
  intent: string | null | undefined,
  fulfillmentType: "pickup" | "delivery",
): PaymentIntent {
  if (intent === "cash_on_delivery" || intent === "cash_on_pickup") {
    return cashIntentForFulfillment(fulfillmentType);
  }
  if (intent === "online" || intent === "unspecified") return intent;
  return "unspecified";
}

export function paymentIntentLabel(intent: string | null | undefined): string {
  switch (intent) {
    case "cash_on_delivery":
      return "Cash on Delivery";
    case "cash_on_pickup":
      return "Cash on Pickup";
    case "online":
      return "Online payment";
    default:
      return "Not specified";
  }
}

export function isCashIntent(intent: string | null | undefined): boolean {
  return intent === "cash_on_delivery" || intent === "cash_on_pickup";
}
