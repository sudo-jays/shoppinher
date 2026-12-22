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

/**
 * Website/first-order awaiting orders must have the minimum downpayment
 * verified before a customer can choose Cash on Pickup / Cash on Delivery.
 * Cash preferences remain available for the remaining balance afterwards.
 */
export function requiresMinimumDownpaymentBeforeCash(input: {
  status: string;
  minPaymentRequired: number;
  verifiedPaid: number;
}): boolean {
  if (input.status !== "awaiting_payment") return false;
  const min = Number.isFinite(input.minPaymentRequired) ? input.minPaymentRequired : 0;
  if (min <= 0) return false;
  const paid = Number.isFinite(input.verifiedPaid) ? input.verifiedPaid : 0;
  return paid < min;
}
