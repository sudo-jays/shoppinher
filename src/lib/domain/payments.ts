/** Customer-facing payment labels (separate from shop remittance/account method). */

export interface CustomerPaymentLabelInput {
  submittedByKind: string;
  methodName: string;
  customerMethodLabel?: string | null;
}

/**
 * Rider remittances are recorded with the shop's remittance method (cash,
 * Maribank, etc.) for accounting, but the customer actually paid cash on
 * delivery. Prefer the explicit customer-facing snapshot, then the rider
 * semantic fallback, then the normal payment method name.
 */
export function customerPaymentMethodLabel(input: CustomerPaymentLabelInput): string {
  const explicit = input.customerMethodLabel?.trim();
  if (explicit) return explicit;
  if (input.submittedByKind === "rider") return "Cash on delivery";
  return input.methodName;
}
