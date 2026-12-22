/** Pure pricing, mobile normalization and payment rules (DESIGN §11.3, FR-ORD-04, FR-PAY-03). */

import { roundMoney } from "./costing";

export const OVERRIDE_REASONS = [
  "discount",
  "promo",
  "regular_customer",
  "damaged",
  "negotiated",
  "other",
] as const;
export type OverrideReason = (typeof OVERRIDE_REASONS)[number];

export function isOverrideReason(value: string): value is OverrideReason {
  return (OVERRIDE_REASONS as readonly string[]).includes(value);
}

export interface AddonLine {
  qty: number;
  unitPrice: number;
}

/** line_total = qty × unit_price + Σ addon (qty × unit_price) */
export function lineTotal(qty: number, unitPrice: number, addons: readonly AddonLine[] = []): number {
  const addonTotal = addons.reduce((sum, addon) => sum + addon.qty * addon.unitPrice, 0);
  return roundMoney(qty * unitPrice + addonTotal);
}

export interface OrderTotalInput {
  subtotal: number;
  discountTotal: number;
  deliveryFee: number;
  deliveryFeeStatus: "not_applicable" | "pending" | "set";
  otherCharges: number;
}

/** total = subtotal − discount_total + (delivery_fee if set else 0) + other_charges */
export function orderTotal(input: OrderTotalInput): number {
  const fee = input.deliveryFeeStatus === "set" ? input.deliveryFee : 0;
  const total = input.subtotal - input.discountTotal + fee + input.otherCharges;
  return total < 0 ? 0 : roundMoney(total);
}

export function orderBalance(total: number, amountPaid: number): number {
  return roundMoney(total - amountPaid);
}

export type PaymentStatus =
  | "unpaid"
  | "partially_paid"
  | "paid"
  | "overpaid"
  | "refunded"
  | "to_collect_from_rider";

/**
 * Derive payment status (matches recalc_order_totals in SQL).
 * `riderCollectDue` is cash collected by a rider from the customer but not
 * yet remitted/verified by the shop: customer is settled, shop must collect.
 */
export function derivePaymentStatus(
  total: number,
  verifiedPayments: number,
  verifiedRefunds: number,
  riderCollectDue = 0,
): PaymentStatus {
  const paid = verifiedPayments - verifiedRefunds;
  const riderDue = Math.max(0, riderCollectDue);
  const customerPaid = paid + riderDue;
  if (riderDue > 0 && customerPaid >= total) return "to_collect_from_rider";
  if (total > 0 && customerPaid <= 0) {
    return verifiedRefunds > 0 ? "refunded" : "unpaid";
  }
  if (customerPaid < total) return "partially_paid";
  if (customerPaid === total) return "paid";
  return "overpaid";
}

/**
 * FR-ORD-04 price override validation:
 * price > 0, ≤ 10 × catalog price; when different from catalog price a reason is required.
 */
export function validatePriceOverride(
  catalogPrice: number,
  unitPrice: number,
  reason: string | null,
  note: string | null,
): string | null {
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
    return "Unit price must be greater than 0.";
  }
  if (unitPrice > roundMoney(catalogPrice * 10)) {
    return "Unit price cannot be more than 10× the catalog price.";
  }
  const overridden = roundMoney(unitPrice) !== roundMoney(catalogPrice);
  if (overridden) {
    if (!reason || !isOverrideReason(reason)) {
      return "Choose a reason for the price override.";
    }
    if (reason === "other" && (!note || note.trim() === "")) {
      return "Add a note for the price override.";
    }
  }
  return null;
}

/**
 * FR-PAY-03 / D-71: minimum downpayment required before an order is confirmed.
 * One configurable peso amount (default 500) applies to online orders and staff
 * New Order alike; amounts never exceed the order total.
 */
export function computeMinPaymentRequired(input: {
  total: number;
  minimumDownpaymentAmount: number;
  staffOverrideAmount?: number | null;
}): number {
  const total = roundMoney(Math.max(0, Number.isFinite(input.total) ? input.total : 0));
  if (total <= 0) return 0;
  if (input.staffOverrideAmount !== null && input.staffOverrideAmount !== undefined) {
    if (!Number.isFinite(input.staffOverrideAmount)) return 0;
    return roundMoney(Math.max(0, Math.min(total, input.staffOverrideAmount)));
  }
  const configured = Number.isFinite(input.minimumDownpaymentAmount)
    ? Math.max(0, input.minimumDownpaymentAmount)
    : 0;
  return roundMoney(Math.min(total, roundMoney(configured)));
}

/**
 * Normalize a PH mobile number to +639XXXXXXXXX. Returns null if it does not
 * look like a PH mobile number.
 */
export function normalizeMobile(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("63")) return `+${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `+63${digits.slice(1)}`;
  if (digits.length === 10 && digits.startsWith("9")) return `+63${digits}`;
  return null;
}

export function formatShelfCode(letter: string, number: number): string {
  return `${letter.toUpperCase()}-${String(number).padStart(2, "0")}`;
}

export function parseShelfCode(code: string): { letter: string; number: number } | null {
  const match = /^([A-Z])-(\d+)$/.exec(code);
  if (!match) return null;
  const number = Number(match[2]);
  if (!Number.isInteger(number) || number < 1) return null;
  return { letter: match[1], number };
}
