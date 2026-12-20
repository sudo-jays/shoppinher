/**
 * Identifier formats — docs/DESIGN.md §9.1.
 * The database (`next_code` SQL function) is the source of truth for issuing numbers;
 * these helpers format, parse and recognize codes (e.g. from QR scans).
 */

export const BUSINESS_TIMEZONE = "Asia/Manila";

export const DAILY_CODE_PREFIXES = {
  order: "SH",
  delivery: "DL",
  unit: "PU",
  payment: "PY",
  cashAdvance: "CA",
  transfer: "TR",
} as const;

export type DailyCodeKind = keyof typeof DAILY_CODE_PREFIXES;

/** Minimum digits for the running sequence; grows automatically when exceeded. */
export const DAILY_CODE_WIDTH: Record<DailyCodeKind, number> = {
  order: 3,
  delivery: 3,
  unit: 4,
  payment: 4,
  cashAdvance: 3,
  transfer: 3,
};

/** Category codes that would be confused with daily code prefixes. */
export const RESERVED_CATEGORY_CODES: readonly string[] = Object.values(DAILY_CODE_PREFIXES);

export type ParsedCode =
  | { kind: DailyCodeKind; code: string; dateKey: string; sequence: number }
  | { kind: "sku"; code: string; categoryCode: string; productNo: number; variantNo: number };

const PREFIX_TO_KIND = Object.fromEntries(
  Object.entries(DAILY_CODE_PREFIXES).map(([kind, prefix]) => [prefix, kind as DailyCodeKind]),
) as Record<string, DailyCodeKind>;

const DAILY_CODE_RE = /^([A-Z]{2})-(\d{6})-(\d+)$/;
const SKU_RE = /^([A-Z]{2})-(\d{4})-(\d{2})$/;

/** YYMMDD for the given instant in the business timezone. */
export function dateKey(at: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TIMEZONE,
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}${get("month")}${get("day")}`;
}

export function formatDailyCode(kind: DailyCodeKind, key: string, sequence: number): string {
  if (!/^\d{6}$/.test(key)) throw new Error(`Invalid date key: ${key}`);
  if (!Number.isInteger(sequence) || sequence < 1) throw new Error(`Invalid sequence: ${sequence}`);
  const seq = String(sequence).padStart(DAILY_CODE_WIDTH[kind], "0");
  return `${DAILY_CODE_PREFIXES[kind]}-${key}-${seq}`;
}

export function formatSku(categoryCode: string, productNo: number, variantNo: number): string {
  if (!/^[A-Z]{2}$/.test(categoryCode)) throw new Error(`Invalid category code: ${categoryCode}`);
  if (RESERVED_CATEGORY_CODES.includes(categoryCode)) {
    throw new Error(`Category code ${categoryCode} is reserved`);
  }
  if (!Number.isInteger(productNo) || productNo < 1 || productNo > 9999) {
    throw new Error(`Invalid product number: ${productNo}`);
  }
  if (!Number.isInteger(variantNo) || variantNo < 1 || variantNo > 99) {
    throw new Error(`Invalid variant number: ${variantNo}`);
  }
  return `${categoryCode}-${String(productNo).padStart(4, "0")}-${String(variantNo).padStart(2, "0")}`;
}

/** Shelf code printed on order tags, e.g. slot "B" + 17 => "B-17". */
export function formatShelfCode(slotLetter: string, shelfNo: number): string {
  if (!/^[A-Z]$/.test(slotLetter)) throw new Error(`Invalid slot letter: ${slotLetter}`);
  if (!Number.isInteger(shelfNo) || shelfNo < 1) throw new Error(`Invalid shelf number: ${shelfNo}`);
  return `${slotLetter}-${String(shelfNo).padStart(2, "0")}`;
}

/**
 * Accepts raw scanner/camera input: a bare code or a QR URL ending in /q/<CODE>.
 * Returns the uppercase code, or null when nothing usable was scanned.
 */
export function normalizeScan(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  const fromUrl = text.match(/\/q\/([^/?#\s]+)/i);
  const code = decodeURIComponent(fromUrl ? fromUrl[1] : text).trim().toUpperCase();
  return code || null;
}

export function parseCode(input: string): ParsedCode | null {
  const code = normalizeScan(input);
  if (!code) return null;

  const daily = code.match(DAILY_CODE_RE);
  if (daily) {
    const kind = PREFIX_TO_KIND[daily[1]];
    const sequence = Number(daily[3]);
    if (kind && daily[3].length >= DAILY_CODE_WIDTH[kind] && sequence >= 1) {
      return { kind, code, dateKey: daily[2], sequence };
    }
    return null;
  }

  const sku = code.match(SKU_RE);
  if (sku && !RESERVED_CATEGORY_CODES.includes(sku[1])) {
    const productNo = Number(sku[2]);
    const variantNo = Number(sku[3]);
    if (productNo >= 1 && variantNo >= 1) {
      return { kind: "sku", code, categoryCode: sku[1], productNo, variantNo };
    }
  }
  return null;
}
