/** Pure rider portal rules: PIN setup/login guards, scan classification, remittance helpers. */

export const RIDER_PIN_MIN_LENGTH = 4;
export const RIDER_PIN_MAX_LENGTH = 6;
export const RIDER_PIN_MAX_ATTEMPTS = 5;
export const RIDER_PIN_LOCK_MINUTES = 15;

export type RiderScanDecision =
  | { kind: "blocked"; message: string }
  | { kind: "mine" }
  | {
      kind: "confirm";
      reason: "unassigned" | "different_rider";
      message: string;
      existingRiderName: string | null;
    };

export interface RiderScanContext {
  fulfillmentType: string;
  orderStatus: string;
  carrierType: string | null;
  assignedRiderId: string | null;
  assignedRiderName: string | null;
  courierName?: string | null;
  currentRiderId: string;
}

function isSequentialPin(pin: string): boolean {
  if (pin.length < 4) return false;
  let ascending = true;
  let descending = true;
  for (let index = 1; index < pin.length; index += 1) {
    const previous = pin.charCodeAt(index - 1);
    const current = pin.charCodeAt(index);
    if (current - previous !== 1) ascending = false;
    if (previous - current !== 1) descending = false;
  }
  return ascending || descending;
}

/** Returns an error message, or null when the PIN is acceptable. */
export function validateRiderPin(pin: string): string | null {
  if (!/^\d+$/.test(pin)) return "PIN must contain numbers only.";
  if (pin.length < RIDER_PIN_MIN_LENGTH || pin.length > RIDER_PIN_MAX_LENGTH) {
    return `PIN must be ${RIDER_PIN_MIN_LENGTH} to ${RIDER_PIN_MAX_LENGTH} digits.`;
  }
  if (/^(\d)\1+$/.test(pin)) return "Choose a less obvious PIN.";
  if (isSequentialPin(pin)) return "Choose a PIN that is not sequential.";
  return null;
}

/** First-time setup requires the last 4 digits of the rider's registered mobile. */
export function mobileLast4Matches(
  mobile: string | null | undefined,
  last4: string,
): boolean {
  if (!mobile) return false;
  const mobileDigits = mobile.replace(/\D/g, "");
  const candidate = last4.replace(/\D/g, "");
  if (candidate.length !== 4 || mobileDigits.length < 4) return false;
  return mobileDigits.endsWith(candidate);
}

/** Minutes left on a PIN lock, or 0 when not locked / expired. */
export function pinLockRemainingMinutes(
  lockedUntil: string | Date | null | undefined,
  now: Date = new Date(),
): number {
  if (!lockedUntil) return 0;
  const until = new Date(lockedUntil).getTime();
  if (!Number.isFinite(until)) return 0;
  const remainingMs = until - now.getTime();
  if (remainingMs <= 0) return 0;
  return Math.ceil(remainingMs / 60000);
}

export function isCashPaymentMethodCode(code: string | null | undefined): boolean {
  return (code ?? "").toLowerCase() === "cash";
}

export type RemittanceKind = "cash" | "transfer";

export function remittanceKindForMethodCode(code: string | null | undefined): RemittanceKind {
  return isCashPaymentMethodCode(code) ? "cash" : "transfer";
}

export const REMITTANCE_STATUS_LABELS: Record<string, string> = {
  submitted: "Waiting for staff verification",
  verified: "Verified",
  rejected: "Rejected — can resubmit",
};

export function remittanceStatusLabel(status: string): string {
  return REMITTANCE_STATUS_LABELS[status] ?? status.replaceAll("_", " ");
}

/**
 * Classify what a rider should see after scanning an order/delivery code.
 * Pickup orders are hard-blocked; deliveries assigned to another rider or no
 * rider require explicit confirmation with staff before taking over.
 */
export function classifyRiderScan(context: RiderScanContext): RiderScanDecision {
  if (context.fulfillmentType !== "delivery") {
    return {
      kind: "blocked",
      message:
        "This is a pickup order — it should be collected at the shop, not delivered by a rider.",
    };
  }
  if (["cancelled", "expired"].includes(context.orderStatus)) {
    return { kind: "blocked", message: "This order is closed." };
  }
  if (["quote_pending", "quoted", "awaiting_payment"].includes(context.orderStatus)) {
    return {
      kind: "blocked",
      message: "This order is not confirmed yet — staff must confirm the payment first.",
    };
  }
  if (context.orderStatus === "completed") {
    return { kind: "blocked", message: "This order has already been delivered." };
  }
  if (context.carrierType === "courier") {
    return {
      kind: "blocked",
      message: `This delivery is assigned to a third-party courier${
        context.courierName ? ` (${context.courierName})` : ""
      } — ask staff to reassign.`,
    };
  }
  if (context.carrierType === "rider" && context.assignedRiderId === context.currentRiderId) {
    return { kind: "mine" };
  }
  if (context.carrierType === "rider" && context.assignedRiderId) {
    return {
      kind: "confirm",
      reason: "different_rider",
      message: `This delivery is assigned to ${
        context.assignedRiderName ?? "another rider"
      }. Confirm with staff before taking it.`,
      existingRiderName: context.assignedRiderName,
    };
  }
  return {
    kind: "confirm",
    reason: "unassigned",
    message: "No rider is assigned yet. Confirm with staff before taking this delivery.",
    existingRiderName: null,
  };
}

export interface RiderPickupContext {
  addressComplete: boolean;
  deliveryFeeStatus: string;
  riderFeeStatus: string;
}

/** Mirrors SQL rider_start_delivery guards for rider pickup UI. */
export function riderPickupBlockReason(context: RiderPickupContext): string | null {
  if (!context.addressComplete) {
    return "Delivery address is incomplete — ask staff to complete the address before pickup.";
  }
  if (context.deliveryFeeStatus !== "set") {
    return "Delivery fee is not set yet — ask staff before picking up.";
  }
  if (context.riderFeeStatus !== "accepted") {
    return "Accept your rider fee above before picking up this delivery.";
  }
  return null;
}
