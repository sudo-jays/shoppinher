/** Pure storefront checkout pricing, availability, lead-time and capacity helpers (D-69). */

import { evaluateSlotCapacity, type CapacityRuleSnapshot } from "./capacity";
import { roundMoney } from "./costing";
import { computeMinPaymentRequired } from "./pricing";

export const MAX_CART_QTY = 100;

export interface CheckoutAddonSelection {
  variantId: string;
  qty: number;
}

export interface CheckoutOptionSelection {
  optionId: string;
}

export interface CheckoutItemInput {
  variantId: string;
  qty: number;
  addons?: CheckoutAddonSelection[];
  options?: CheckoutOptionSelection[];
  customizationNotes?: string | null;
}

export interface PricedAddon {
  variantId: string;
  productName: string;
  variantName: string;
  unitPrice: number;
  qty: number;
}

export interface PricedCheckoutItem {
  variantId: string;
  productId: string;
  slug: string;
  productName: string;
  variantName: string;
  sku: string;
  imagePath: string | null;
  unitPrice: number;
  qty: number;
  addons: PricedAddon[];
  options: { optionId: string; name: string }[];
  customizationNotes: string | null;
  addonTotalPerUnit: number;
  lineTotal: number;
  leadTimeHours: number;
  availableFrom: string | null;
  availableTo: string | null;
  isSoldOut: boolean;
}

export interface CheckoutTotals {
  subtotal: number;
  pickupMinPayment: number;
  deliveryMinPayment: number;
  deliveryFeeNote: "To be confirmed by staff";
  amountDueNowPickup: number;
  amountDueNowDelivery: number;
}

export function isValidCheckoutQty(qty: number): boolean {
  return Number.isInteger(qty) && qty > 0 && qty <= MAX_CART_QTY;
}

export function normalizeAddonSelection(
  addons: CheckoutAddonSelection[] | undefined,
): CheckoutAddonSelection[] {
  const merged = new Map<string, number>();
  for (const addon of addons ?? []) {
    if (!addon || typeof addon.variantId !== "string" || !addon.variantId.trim()) continue;
    const qty = Number(addon.qty);
    if (!Number.isInteger(qty) || qty <= 0 || qty > MAX_CART_QTY) continue;
    const key = addon.variantId.trim();
    merged.set(key, Math.min(MAX_CART_QTY, (merged.get(key) ?? 0) + qty));
  }
  return Array.from(merged.entries()).map(([variantId, qty]) => ({ variantId, qty }));
}

/** Per-unit add-on cost + main unit price, multiplied by main qty. */
export function checkoutLineTotal(
  unitPrice: number,
  qty: number,
  addons: readonly { qty: number; unitPrice: number }[] = [],
): number {
  const addonPerUnit = addons.reduce((sum, addon) => sum + addon.qty * addon.unitPrice, 0);
  return roundMoney(qty * unitPrice + qty * addonPerUnit);
}

/**
 * Compute cart totals from server-priced lines. Delivery fee is pending until
 * staff set it, so the initial total is the items subtotal.
 */
export function computeCheckoutTotals(input: {
  lines: readonly { unitPrice: number; qty: number; addons: readonly { qty: number; unitPrice: number }[] }[];
  pickupMinDownpaymentPct: number;
}): CheckoutTotals {
  const subtotal = roundMoney(
    input.lines.reduce(
      (sum, line) => sum + checkoutLineTotal(line.unitPrice, line.qty, line.addons),
      0,
    ),
  );
  const pct = Number.isFinite(input.pickupMinDownpaymentPct)
    ? Math.max(0, Math.min(100, input.pickupMinDownpaymentPct))
    : 50;
  const pickupMinPayment = computeMinPaymentRequired({
    source: "website",
    fulfillmentType: "pickup",
    total: subtotal,
    pickupMinDownpaymentPct: pct,
  });
  const deliveryMinPayment = computeMinPaymentRequired({
    source: "website",
    fulfillmentType: "delivery",
    total: subtotal,
    pickupMinDownpaymentPct: pct,
  });
  return {
    subtotal,
    pickupMinPayment,
    deliveryMinPayment,
    deliveryFeeNote: "To be confirmed by staff",
    amountDueNowPickup: pickupMinPayment,
    amountDueNowDelivery: deliveryMinPayment,
  };
}

/** Earliest fulfillment date (YYYY-MM-DD in Asia/Manila) given max product lead hours. */
export function earliestFulfillmentDate(now: Date, maxLeadTimeHours: number): string {
  const hours = Number.isFinite(maxLeadTimeHours) && maxLeadTimeHours > 0 ? maxLeadTimeHours : 0;
  const target = new Date(now.getTime() + hours * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(target);
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return `${year}-${month}-${day}`;
}

/** Product availability window + sold-out check for a chosen fulfillment date. */
export function productAvailabilityError(input: {
  productName: string;
  isSoldOut: boolean;
  availableFrom: string | null;
  availableTo: string | null;
  fulfillmentDate: string;
}): string | null {
  if (input.isSoldOut) return `${input.productName} is sold out.`;
  if (input.availableFrom && input.fulfillmentDate < input.availableFrom) {
    return `${input.productName} is not available on the selected date.`;
  }
  if (input.availableTo && input.fulfillmentDate > input.availableTo) {
    return `${input.productName} is not available on the selected date.`;
  }
  return null;
}

/**
 * Storefront capacity enforcement: unlike staff flows (which warn and allow),
 * online checkout blocks a date/slot at or over its limit.
 */
export function isSlotBookable(
  rule: CapacityRuleSnapshot | null | undefined,
): boolean {
  if (!rule) return true;
  return !evaluateSlotCapacity(rule.maxOrders, rule.currentCount).atOrOver;
}

export function slotAvailabilityMessage(
  rule: CapacityRuleSnapshot | null | undefined,
): string | null {
  if (!rule) return null;
  const check = evaluateSlotCapacity(rule.maxOrders, rule.currentCount);
  if (!check.limited || !check.atOrOver) return null;
  return check.overBy > 0
    ? `This slot is fully booked (${check.currentCount}/${check.maxOrders}).`
    : `This slot is fully booked (${check.currentCount}/${check.maxOrders}).`;
}

/** Compute the maximum lead time among priced lines. */
export function maxLeadTimeHours(lines: readonly { leadTimeHours: number }[]): number {
  return lines.reduce(
    (max, line) => (Number.isFinite(line.leadTimeHours) && line.leadTimeHours > max ? line.leadTimeHours : max),
    0,
  );
}

/** Validate a buyer email address for checkout/OTP/lookup. */
export function normalizeCheckoutEmail(raw: string | null | undefined): string | null {
  const email = (raw ?? "").trim().toLowerCase();
  if (!email || email.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}
