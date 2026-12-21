/** Pure owner sales report helpers (DESIGN FR-RPT-02/04/05, D-56). */

import { marginPercent, roundMoney } from "./costing";
import { isValidIsoDate } from "./format";

export const REPORT_PRESETS = [
  { key: "today", label: "Today" },
  { key: "7d", label: "Last 7 days" },
  { key: "month", label: "This month" },
  { key: "last_month", label: "Last month" },
  { key: "custom", label: "Custom" },
] as const;

export type ReportPreset = (typeof REPORT_PRESETS)[number]["key"];

const PRESET_KEYS = REPORT_PRESETS.map((preset) => preset.key) as readonly string[];

export function isReportPreset(value: string): value is ReportPreset {
  return PRESET_KEYS.includes(value);
}

/** Add/subtract calendar days on a YYYY-MM-DD date without local-timezone drift. */
export function shiftIsoDate(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  date.setUTCDate(date.getUTCDate() + Math.trunc(days));
  return date.toISOString().slice(0, 10);
}

function monthRange(today: string): { from: string; to: string } {
  return { from: `${today.slice(0, 7)}-01`, to: today };
}

function lastMonthRange(today: string): { from: string; to: string } {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const first = new Date(Date.UTC(year, month - 2, 1));
  const last = new Date(Date.UTC(year, month - 1, 0));
  return {
    from: first.toISOString().slice(0, 10),
    to: last.toISOString().slice(0, 10),
  };
}

export interface ReportRange {
  from: string;
  to: string;
  preset: ReportPreset;
}

/**
 * Resolve preset/custom date-range filters to inclusive Asia/Manila business dates.
 * Defaults to "This month". Invalid custom dates fall back to this month.
 */
export function resolveReportRange(input: {
  preset?: string | null;
  from?: string | null;
  to?: string | null;
  today: string;
}): ReportRange {
  const today = isValidIsoDate(input.today)
    ? input.today
    : new Date().toISOString().slice(0, 10);
  const requested =
    input.preset && isReportPreset(input.preset) ? input.preset : ("month" as const);

  if (requested === "today") {
    return { from: today, to: today, preset: "today" };
  }
  if (requested === "7d") {
    return { from: shiftIsoDate(today, -6), to: today, preset: "7d" };
  }
  if (requested === "last_month") {
    return { ...lastMonthRange(today), preset: "last_month" };
  }
  if (requested === "custom") {
    const from = (input.from ?? "").trim();
    const to = (input.to ?? "").trim();
    if (isValidIsoDate(from) && isValidIsoDate(to)) {
      return from <= to
        ? { from, to, preset: "custom" }
        : { from: to, to: from, preset: "custom" };
    }
    return { ...monthRange(today), preset: "month" };
  }
  return { ...monthRange(today), preset: "month" };
}

export interface ProfitMetricsInput {
  grossSales: number;
  refunds?: number;
  cogs: number;
}

export interface ProfitMetrics {
  grossSales: number;
  refunds: number;
  netSales: number;
  cogs: number;
  grossProfit: number;
  grossMarginPct: number | null;
}

/**
 * Sales report formulas (D-56):
 * net sales = gross completed-order sales − verified refunds;
 * gross profit = net sales − COGS; gross margin % = gross profit / net sales.
 */
export function computeProfitMetrics(input: ProfitMetricsInput): ProfitMetrics {
  const grossSales = roundMoney(Number.isFinite(input.grossSales) ? input.grossSales : 0);
  const refunds = roundMoney(
    Math.max(0, Number.isFinite(input.refunds ?? 0) ? (input.refunds ?? 0) : 0),
  );
  const cogs = roundMoney(Math.max(0, Number.isFinite(input.cogs) ? input.cogs : 0));
  const netSales = roundMoney(grossSales - refunds);
  const grossProfit = roundMoney(netSales - cogs);
  return {
    grossSales,
    refunds,
    netSales,
    cogs,
    grossProfit,
    grossMarginPct: marginPercent(netSales, cogs),
  };
}

/** Average order value = net sales / completed orders (0 when there are no orders). */
export function averageOrderValue(netSales: number, orderCount: number): number {
  if (!Number.isFinite(netSales) || !Number.isFinite(orderCount) || orderCount <= 0) return 0;
  return roundMoney(netSales / orderCount);
}

export function escapeCsvValue(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

/** Build RFC-4180-style CSV text (CRLF line endings). */
export function rowsToCsv(
  rows: readonly (readonly (string | number | null | undefined)[])[],
): string {
  return `${rows.map((row) => row.map(escapeCsvValue).join(",")).join("\r\n")}\r\n`;
}
