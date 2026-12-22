/** Pure custom quote helpers (FR-CUS-03..06). */

import type { OrderStatus } from "./statusGates";

export type QuoteStatus =
  | "draft"
  | "sent"
  | "accepted"
  | "changes_requested"
  | "declined"
  | "expired"
  | "superseded";

export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  draft: "Draft",
  sent: "Awaiting customer response",
  accepted: "Accepted",
  changes_requested: "Changes requested",
  declined: "Declined",
  expired: "Expired",
  superseded: "Superseded",
};

export type QuoteResponseAction = "accept" | "request_changes" | "decline";

export const MAX_QUOTE_MESSAGE = 1000;
export const MAX_QUOTE_RESPONSE_NOTE = 1000;
export const DEFAULT_QUOTE_EXPIRY_HOURS = 24;
export const MAX_QUOTE_EXPIRY_HOURS = 720;

export function formatQuoteVersion(version: number): string {
  return `v${version}`;
}

/** Parse/validate the staff-entered quote expiry hours (default 24). */
export function parseQuoteExpiryHours(
  raw: string | number | null | undefined,
): { ok: true; value: number } | { ok: false; error: string } {
  const text = raw === null || raw === undefined ? "" : String(raw).trim();
  if (!text) return { ok: true, value: DEFAULT_QUOTE_EXPIRY_HOURS };
  const parsed = Number(text);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 1) {
    return { ok: false, error: "Quote expiry must be a whole number of hours (at least 1)." };
  }
  if (parsed > MAX_QUOTE_EXPIRY_HOURS) {
    return {
      ok: false,
      error: `Quote expiry cannot be more than ${MAX_QUOTE_EXPIRY_HOURS} hours (30 days).`,
    };
  }
  return { ok: true, value: parsed };
}

/** Validate a customer quote response (note required for change requests). */
export function validateQuoteResponse(
  action: string,
  rawNote: string | null | undefined,
): { ok: true; action: QuoteResponseAction; note: string | null } | { ok: false; error: string } {
  if (action !== "accept" && action !== "request_changes" && action !== "decline") {
    return { ok: false, error: "Choose a valid quote response." };
  }
  const note = (rawNote ?? "").trim();
  if (note.length > MAX_QUOTE_RESPONSE_NOTE) {
    return {
      ok: false,
      error: `Keep your note under ${MAX_QUOTE_RESPONSE_NOTE} characters.`,
    };
  }
  if (action === "request_changes" && !note) {
    return { ok: false, error: "Tell us what you would like changed." };
  }
  return { ok: true, action, note: note || null };
}

/** Payments/submissions are not allowed until a custom quote is accepted. */
export function isQuoteStage(status: OrderStatus | string): boolean {
  return status === "quote_pending" || status === "quoted";
}

/** Customer-facing payment section only opens after a quote is accepted. */
export function canCustomerPayOrder(status: OrderStatus | string): boolean {
  return ![
    "quote_pending",
    "quoted",
    "cancelled",
    "expired",
    "completed",
  ].includes(status);
}

/** Staff might quote-pending lines that are still unpriced draft lines. */
export function isQuoteDraftLine(unitPrice: number): boolean {
  return !Number.isFinite(unitPrice) || unitPrice <= 0;
}
