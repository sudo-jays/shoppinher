/** Pure delivery, rider payout and delivery-form helpers (FR-DLV-01..11). */

import { roundMoney } from "./costing";
import { formatManilaDateTime } from "./format";

export type RiderPayStatus = "unpaid" | "paid";
export type PayoutMode = "on_the_spot" | "end_of_day";

export type CustomerDeliveryFeeResult =
  | { ok: true; value: number }
  | { ok: false; error: string };

/**
 * FR-DLV-02 / D-55: the customer delivery fee must be explicitly entered when a
 * delivery order is created or the fee is set. Blank is never treated as 0;
 * an explicit 0 is allowed only when free delivery is intended.
 */
export function parseCustomerDeliveryFee(
  raw: string | number | null | undefined,
): CustomerDeliveryFeeResult {
  const text = raw === null || raw === undefined ? "" : String(raw).trim();
  if (!text) {
    return {
      ok: false,
      error: "Enter the customer delivery fee (enter 0 for free delivery).",
    };
  }
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) {
    return { ok: false, error: "Enter a valid customer delivery fee (0 or more)." };
  }
  return { ok: true, value: roundMoney(value) };
}

export const PAYOUT_MODE_LABELS: Record<PayoutMode, string> = {
  on_the_spot: "On the spot",
  end_of_day: "End of day",
};

export interface RiderPayoutCandidate {
  status: string;
  carrierType: string | null;
  riderId: string | null;
  riderPayStatus: string;
  controlNo: string | null;
  riderFee: number;
  riderFeeStatus?: string | null;
  riderCollectDue?: number;
}

/**
 * Mirrors the SQL `pay_riders` guards so the UI never offers a payout that
 * the database will reject (FR-DLV-07..09).
 */
export function riderPayoutBlockReason(candidate: RiderPayoutCandidate): string | null {
  if (candidate.carrierType !== "rider" || !candidate.riderId) {
    return "Only deliveries assigned to an in-house rider can be paid.";
  }
  if (candidate.riderPayStatus === "paid") {
    return "Already paid — do not pay again.";
  }
  if (!candidate.controlNo) {
    return "Assign a rider first so the delivery has a DL control number.";
  }
  if (candidate.status !== "delivered") {
    return "Mark the order delivered before paying the rider.";
  }
  if (candidate.riderPayStatus !== "unpaid") {
    return "This delivery cannot be paid.";
  }
  if (!Number.isFinite(candidate.riderFee) || candidate.riderFee < 0) {
    return "Set a valid rider fee before paying.";
  }
  if (candidate.riderFeeStatus && candidate.riderFeeStatus !== "accepted") {
    return "The rider must accept the rider fee before payout.";
  }
  if ((candidate.riderCollectDue ?? 0) > 0) {
    return "Verify the rider's COD remittance before paying rider fees.";
  }
  return null;
}

/** Total for a payout (sum of rider fees, rounded to centavos). */
export function payoutTotal(fees: readonly number[]): number {
  return roundMoney(
    fees.reduce((sum, fee) => (Number.isFinite(fee) && fee > 0 ? sum + fee : sum), 0),
  );
}

export interface PaidStubInfo {
  paidAt: string | Date | null;
  paidBy: string | null;
  payoutNo?: string | null;
}

/**
 * FR-DLV-09: the exact wording shown when scanning an already-paid claim stub.
 * Kept as one pure helper so the QR resolver and payout scanner stay consistent.
 */
export function paidStubMessage(info: PaidStubInfo): string {
  const when = info.paidAt ? formatManilaDateTime(info.paidAt) : "an unknown date";
  const by = info.paidBy?.trim() || "staff";
  return `PAID on ${when} by ${by}`;
}

export interface DeliveryAddressParts {
  addressLine?: string | null;
  barangay?: string | null;
  municipality?: string | null;
  landmark?: string | null;
}

/** Whether the delivery address is complete enough for a rider pickup. */
export function deliveryAddressComplete(parts: DeliveryAddressParts): boolean {
  return Boolean(
    parts.addressLine?.trim() && parts.barangay?.trim() && parts.municipality?.trim(),
  );
}

/** Single-line address for cards and delivery forms. */
export function deliveryAddressText(parts: DeliveryAddressParts): string {
  const segments: string[] = [];
  if (parts.addressLine?.trim()) segments.push(parts.addressLine.trim());
  if (parts.barangay?.trim()) segments.push(`Brgy. ${parts.barangay.trim()}`);
  if (parts.municipality?.trim()) segments.push(parts.municipality.trim());
  const base = segments.join(", ");
  if (parts.landmark?.trim()) {
    return base ? `${base} (${parts.landmark.trim()})` : parts.landmark.trim();
  }
  return base;
}

/**
 * FR-DLV-11: Google Maps deep link used for the delivery-form QR. Returns null
 * when the pin is missing or outside valid latitude/longitude bounds.
 */
export function googleMapsUrl(
  lat: number | string | null | undefined,
  lng: number | string | null | undefined,
): string | null {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return null;
  const latText = typeof lat === "string" ? lat.trim() : String(lat);
  const lngText = typeof lng === "string" ? lng.trim() : String(lng);
  if (!latText || !lngText) return null;
  const latNumber = Number(latText);
  const lngNumber = Number(lngText);
  if (!Number.isFinite(latNumber) || !Number.isFinite(lngNumber)) return null;
  if (latNumber < -90 || latNumber > 90 || lngNumber < -180 || lngNumber > 180) return null;
  return `https://www.google.com/maps?q=${latNumber},${lngNumber}`;
}

/** Validate and normalize an optional map pin from a form/action. */
export function parseCoordinates(
  latRaw: string | number | null | undefined,
  lngRaw: string | number | null | undefined,
): { lat: number; lng: number } | null | "invalid" {
  const latText = latRaw === null || latRaw === undefined ? "" : String(latRaw).trim();
  const lngText = lngRaw === null || lngRaw === undefined ? "" : String(lngRaw).trim();
  if (!latText && !lngText) return null;
  if (!latText || !lngText) return "invalid";
  const lat = Number(latText);
  const lng = Number(lngText);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return "invalid";
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return "invalid";
  return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
}

export function normalizePlateNo(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim().toUpperCase();
  return trimmed || null;
}
