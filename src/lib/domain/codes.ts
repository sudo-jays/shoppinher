/**
 * Identifier formats from DESIGN §9.1 (pure helpers; SQL `next_code()` issues).
 *
 * Transactional codes: `<PREFIX>-<YYMMDD>-<sequence>` where the sequence is
 * at least `minWidth` digits and grows beyond it without truncating.
 * SKU: `<CAT>-<PPPP>-<VV>` where CAT is 2 uppercase letters, not one of the
 * reserved transactional prefixes.
 */

import { isTrackingToken, parseTrackerInput } from "./tracking";

export const TRANSACTION_CODE_PREFIXES = ["SH", "DL", "PU", "PY", "CA", "TR", "SL", "RP", "RM"] as const;
export type TransactionCodePrefix = (typeof TRANSACTION_CODE_PREFIXES)[number];

export type TransactionCodeKind =
  | "order"
  | "delivery"
  | "product_unit"
  | "payment"
  | "cash_advance"
  | "transfer"
  | "sku_label"
  | "rider_payout"
  | "rider_remittance";

export interface TransactionCodeFormat {
  kind: TransactionCodeKind;
  prefix: TransactionCodePrefix;
  minWidth: number;
}

export const TRANSACTION_CODE_FORMATS: readonly TransactionCodeFormat[] = [
  { kind: "order", prefix: "SH", minWidth: 3 },
  { kind: "delivery", prefix: "DL", minWidth: 3 },
  { kind: "product_unit", prefix: "PU", minWidth: 4 },
  { kind: "payment", prefix: "PY", minWidth: 4 },
  { kind: "cash_advance", prefix: "CA", minWidth: 3 },
  { kind: "transfer", prefix: "TR", minWidth: 3 },
  { kind: "sku_label", prefix: "SL", minWidth: 4 },
  { kind: "rider_payout", prefix: "RP", minWidth: 3 },
  { kind: "rider_remittance", prefix: "RM", minWidth: 3 },
];

const FORMAT_BY_PREFIX = new Map<TransactionCodePrefix, TransactionCodeFormat>(
  TRANSACTION_CODE_FORMATS.map((format) => [format.prefix, format]),
);

const RESERVED_PREFIXES = new Set<string>(TRANSACTION_CODE_PREFIXES);

const TRANSACTION_CODE_RE = /^(SH|DL|PU|PY|CA|TR|SL|RP|RM)-(\d{6})-(\d+)$/;
const SKU_RE = /^([A-Z]{2})-(\d{4})-(\d{2})$/;
const DATE_KEY_RE = /^\d{6}$/;

export interface ParsedTransactionCode {
  kind: TransactionCodeKind;
  prefix: TransactionCodePrefix;
  /** YYMMDD creation/business date key in Asia/Manila. */
  dateKey: string;
  /** Sequence as written (grows past the minimum width). */
  sequence: number;
  /** Zero-padded sequence digits as written. */
  sequenceText: string;
}

export interface ParsedSku {
  categoryCode: string;
  productNo: number;
  variantNo: number;
}

export function getCodeFormat(prefix: TransactionCodePrefix): TransactionCodeFormat {
  const format = FORMAT_BY_PREFIX.get(prefix);
  if (!format) {
    throw new Error(`Unknown transaction code prefix: ${prefix}`);
  }
  return format;
}

/** Current Asia/Manila YYMMDD key for a given instant (defaults to now). */
export function manilaDateKey(at: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return `${year}${month}${day}`;
}

export function isDateKey(value: string): boolean {
  if (!DATE_KEY_RE.test(value)) return false;
  const month = Number(value.slice(2, 4));
  const day = Number(value.slice(4, 6));
  return month >= 1 && month <= 12 && day >= 1 && day <= 31;
}

/**
 * Format a transactional code from its parts. `day` is a YYMMDD key;
 * `sequence` must be a positive integer. The result matches the SQL
 * `next_code()` format.
 */
export function formatCode(
  prefix: TransactionCodePrefix,
  day: string,
  sequence: number,
): string {
  if (!FORMAT_BY_PREFIX.has(prefix)) {
    throw new Error(`Unknown transaction code prefix: ${prefix}`);
  }
  if (!isDateKey(day)) {
    throw new Error(`Invalid YYMMDD date key: ${day}`);
  }
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new Error(`Sequence must be a positive integer, got ${sequence}`);
  }
  const { minWidth } = getCodeFormat(prefix);
  const digits = String(sequence).padStart(minWidth, "0");
  return `${prefix}-${day}-${digits}`;
}

/** Format using the Asia/Manila date key of `at`. */
export function formatCodeAt(
  prefix: TransactionCodePrefix,
  at: Date,
  sequence: number,
): string {
  return formatCode(prefix, manilaDateKey(at), sequence);
}

/** Parse a transactional code, enforcing the minimum sequence width. */
export function parseCode(code: string): ParsedTransactionCode | null {
  const match = TRANSACTION_CODE_RE.exec(code);
  if (!match) return null;

  const [, prefixValue, dateKey, sequenceText] = match;
  const prefix = prefixValue as TransactionCodePrefix;
  const format = FORMAT_BY_PREFIX.get(prefix);
  if (!format) return null;
  if (!isDateKey(dateKey)) return null;

  // No leading zeros beyond the minimum width; sequence is positive.
  if (sequenceText.length > format.minWidth && sequenceText.startsWith("0")) return null;
  if (sequenceText.length < format.minWidth) return null;

  const sequence = Number(sequenceText);
  if (!Number.isSafeInteger(sequence) || sequence < 1) return null;

  return {
    kind: format.kind,
    prefix,
    dateKey,
    sequence,
    sequenceText,
  };
}

export function isValidCode(code: string): boolean {
  return parseCode(code) !== null;
}

export function isReservedCategoryCode(categoryCode: string): boolean {
  return RESERVED_PREFIXES.has(categoryCode.toUpperCase());
}

/** Format a variant SKU from category code + numbers. */
export function formatSku(categoryCode: string, productNo: number, variantNo: number): string {
  if (!/^[A-Z]{2}$/.test(categoryCode)) {
    throw new Error(`Category code must be two uppercase letters, got ${categoryCode}`);
  }
  if (isReservedCategoryCode(categoryCode)) {
    throw new Error(`Category code ${categoryCode} is reserved for transactional codes`);
  }
  if (!Number.isInteger(productNo) || productNo < 1 || productNo > 9999) {
    throw new Error(`Product number must be 1–9999, got ${productNo}`);
  }
  if (!Number.isInteger(variantNo) || variantNo < 1 || variantNo > 99) {
    throw new Error(`Variant number must be 1–99, got ${variantNo}`);
  }
  return `${categoryCode}-${String(productNo).padStart(4, "0")}-${String(variantNo).padStart(2, "0")}`;
}

export function parseSku(sku: string): ParsedSku | null {
  const match = SKU_RE.exec(sku);
  if (!match) return null;
  const [, categoryCode, productNoText, variantNoText] = match;
  if (isReservedCategoryCode(categoryCode)) return null;

  const productNo = Number(productNoText);
  const variantNo = Number(variantNoText);
  if (productNo < 1 || variantNo < 1) return null;

  return { categoryCode, productNo, variantNo };
}

export function isValidSku(sku: string): boolean {
  return parseSku(sku) !== null;
}

/**
 * Extract a Shoppinher code from scanner input. Handles both raw codes typed by
 * a keyboard-wedge scanner and full QR URLs like
 * `https://shoppinher.app/q/SL-261221-0001` scanned by a phone camera.
 */
export function extractScanCode(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;

  // Canonical tracker URLs, /t/<token>, /pay/<token> and raw short tokens.
  const tracker = parseTrackerInput(raw);
  if (tracker && (tracker.kind !== "token" || isTrackingToken(raw))) {
    return tracker.token;
  }

  let candidate = raw;
  if (/^https?:\/\//i.test(raw) || raw.includes("/q/")) {
    const pathMatch = /\/q\/([^/?#\s]+)/i.exec(raw);
    if (!pathMatch) return null;
    try {
      candidate = decodeURIComponent(pathMatch[1]);
    } catch {
      candidate = pathMatch[1];
    }
  }

  const normalized = candidate.trim().toUpperCase();
  if (isTrackingToken(normalized)) return normalized;
  if (parseCode(normalized) !== null) return normalized;
  if (parseSku(normalized) !== null) return normalized;
  // Shelf codes (B-17) and other short internal codes are accepted as-is.
  if (/^[A-Z]-\d+$/.test(normalized)) return normalized;
  return null;
}
