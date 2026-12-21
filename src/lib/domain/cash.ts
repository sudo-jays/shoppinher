/** Pure cash drawer, expense and cash-advance helpers (FR-FIN-01..06, §7.11). */

import { roundMoney } from "./costing";

export const CASH_ADVANCE_TYPES = [
  "owner_withdrawal",
  "owner_cash_in",
  "staff_advance",
  "staff_advance_repayment",
] as const;

export type CashAdvanceType = (typeof CASH_ADVANCE_TYPES)[number];

export interface CashAdvanceTypeMeta {
  label: string;
  /** Cash effect on the branch drawer: -1 cash out, +1 cash in. */
  direction: 1 | -1;
  counterparty: "owner" | "staff";
  description: string;
}

export const CASH_ADVANCE_TYPE_META: Record<CashAdvanceType, CashAdvanceTypeMeta> = {
  owner_withdrawal: {
    label: "Owner withdrawal",
    direction: -1,
    counterparty: "owner",
    description: "Owner takes cash from the drawer",
  },
  owner_cash_in: {
    label: "Owner cash in",
    direction: 1,
    counterparty: "owner",
    description: "Owner adds cash / change fund to the drawer",
  },
  staff_advance: {
    label: "Staff advance",
    direction: -1,
    counterparty: "staff",
    description: "Staff member borrows cash from the drawer",
  },
  staff_advance_repayment: {
    label: "Staff advance repayment",
    direction: 1,
    counterparty: "staff",
    description: "Staff member repays an advance (cash or salary deduction)",
  },
};

export function isCashAdvanceType(value: string): value is CashAdvanceType {
  return (CASH_ADVANCE_TYPES as readonly string[]).includes(value);
}

export const CASH_ADVANCE_STATUSES = [
  "recorded",
  "acknowledged",
  "disputed",
  "voided",
] as const;

export type CashAdvanceStatus = (typeof CASH_ADVANCE_STATUSES)[number];

export const CASH_ADVANCE_STATUS_LABELS: Record<CashAdvanceStatus, string> = {
  recorded: "Waiting for acknowledgement",
  acknowledged: "Acknowledged",
  disputed: "Disputed",
  voided: "Voided",
};

export const CASH_MOVEMENT_TYPE_LABELS: Record<string, string> = {
  sale: "Cash sale",
  refund: "Cash refund",
  expense: "Expense",
  purchase: "Purchase",
  rider_payout: "Rider payout",
  owner_withdrawal: "Owner withdrawal",
  owner_cash_in: "Owner cash in",
  staff_advance: "Staff advance",
  staff_advance_repayment: "Staff advance repayment",
  adjustment: "Adjustment",
  void: "Void reversal",
};

export type MoneyInputResult =
  | { ok: true; value: number }
  | { ok: false; error: string };

/**
 * Parse a peso input. Blank is never treated as 0; an explicit 0 is allowed
 * only for cash counts (`allowZero`). Values are rounded to centavos.
 */
export function parseMoneyInput(
  raw: string | number | null | undefined,
  options: { allowZero?: boolean; label?: string } = {},
): MoneyInputResult {
  const label = options.label ?? "amount";
  const allowZero = options.allowZero ?? false;
  const text = raw === null || raw === undefined ? "" : String(raw).trim();
  if (!text) {
    return {
      ok: false,
      error: allowZero
        ? `Enter the ${label} (enter 0 if none).`
        : `Enter the ${label} greater than 0.`,
    };
  }
  const cleaned = text.replace(/,/g, "");
  const value = Number(cleaned);
  if (!Number.isFinite(value)) {
    return {
      ok: false,
      error: allowZero
        ? `Enter a valid ${label} (0 or more).`
        : `Enter a valid ${label} greater than 0.`,
    };
  }
  if (value < 0 || (!allowZero && value <= 0)) {
    return {
      ok: false,
      error: allowZero
        ? `Enter a valid ${label} (0 or more).`
        : `Enter a valid ${label} greater than 0.`,
    };
  }
  return { ok: true, value: roundMoney(value) };
}

export interface CashMovementLike {
  amount: number | string;
}

function movementAmount(value: number | string): number {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
}

/** Expected drawer cash = opening cash + Σ cash movements in the session. */
export function computeExpectedCash(
  openingCash: number,
  movements: readonly CashMovementLike[],
): number {
  const opening = Number.isFinite(openingCash) ? openingCash : 0;
  return roundMoney(
    opening + movements.reduce((sum, movement) => sum + movementAmount(movement.amount), 0),
  );
}

/** Variance = counted − expected (negative = shortage, positive = overage). */
export function computeCashVariance(countedCash: number, expectedCash: number): number {
  return roundMoney(countedCash - expectedCash);
}

export function varianceNoteRequired(variance: number): boolean {
  return roundMoney(variance) !== 0;
}

export interface SessionCloseInput {
  expectedCash: number;
  countedCash: number;
  varianceNote?: string | null;
}

export type SessionCloseCheck =
  | { ok: true; variance: number; note: string | null }
  | { ok: false; error: string };

/** Mirrors the SQL `close_cash_session` rules: variance ≠ 0 requires a note. */
export function checkSessionClose(input: SessionCloseInput): SessionCloseCheck {
  if (!Number.isFinite(input.countedCash) || input.countedCash < 0) {
    return { ok: false, error: "Enter a valid counted cash amount (0 or more)." };
  }
  const variance = computeCashVariance(input.countedCash, input.expectedCash);
  const note = (input.varianceNote ?? "").trim();
  if (varianceNoteRequired(variance) && !note) {
    return { ok: false, error: "Enter a note explaining the cash variance." };
  }
  return { ok: true, variance, note: note || null };
}

/** Signed cash effect of an advance type on the drawer. */
export function cashAdvanceCashEffect(
  type: CashAdvanceType,
  amount: number,
): { type: CashAdvanceType; amount: number } {
  const meta = CASH_ADVANCE_TYPE_META[type];
  return { type, amount: roundMoney(meta.direction * (Number.isFinite(amount) ? amount : 0)) };
}

export interface AdvanceBalanceEntry {
  type: string;
  amount: number | string;
  status: string;
  reverses_id?: string | null;
}

/**
 * FR-FIN-06: staff advance balance = Σ staff_advance − Σ staff_advance_repayment,
 * excluding voided entries and void/reversal rows.
 */
export function advanceBalance(entries: readonly AdvanceBalanceEntry[]): number {
  let balance = 0;
  for (const entry of entries) {
    if (entry.status === "voided" || entry.reverses_id) continue;
    const amount = movementAmount(entry.amount);
    if (entry.type === "staff_advance") balance += amount;
    else if (entry.type === "staff_advance_repayment") balance -= amount;
  }
  return roundMoney(balance);
}

/** Two-party rule: the counter-party must be present and different from the recorder. */
export function validateAdvanceCounterparty(
  actorId: string | null | undefined,
  counterpartyId: string | null | undefined,
): string | null {
  const counterparty = (counterpartyId ?? "").trim();
  if (!counterparty) return "Choose the counter-party who receives or gives the cash.";
  if (counterparty === actorId) return "The counter-party must be a different staff member.";
  return null;
}

export interface AdvanceActionEntry {
  status: string;
  counterpartyUserId?: string | null;
  reverses_id?: string | null;
}

/** Only the counter-party can acknowledge/dispute a still-pending entry. */
export function canAcknowledgeAdvance(
  entry: AdvanceActionEntry,
  actorId: string,
): boolean {
  return entry.status === "recorded" && entry.counterpartyUserId === actorId;
}

export function canDisputeAdvance(entry: AdvanceActionEntry, actorId: string): boolean {
  return canAcknowledgeAdvance(entry, actorId);
}

export function canVoidAdvance(
  roles: readonly string[],
  entry: AdvanceActionEntry,
): boolean {
  return (
    roles.includes("owner") &&
    entry.status !== "voided" &&
    !entry.reverses_id
  );
}

/** FR-FIN-04: unacknowledged entries older than 24 h surface to the owner. */
export const ADVANCE_ACK_OVERDUE_MS = 24 * 60 * 60 * 1000;

export function isAdvanceAcknowledgementOverdue(
  entry: { status: string; created_at?: string | Date | null },
  now: Date = new Date(),
): boolean {
  if (entry.status !== "recorded" || !entry.created_at) return false;
  const created = new Date(entry.created_at).getTime();
  if (!Number.isFinite(created)) return false;
  return now.getTime() - created > ADVANCE_ACK_OVERDUE_MS;
}

export function movementTypeLabel(type: string): string {
  return CASH_MOVEMENT_TYPE_LABELS[type] ?? type;
}

export function advanceTypeLabel(type: string): string {
  return isCashAdvanceType(type) ? CASH_ADVANCE_TYPE_META[type].label : type;
}

export function advanceStatusLabel(status: string): string {
  return (
    CASH_ADVANCE_STATUS_LABELS[status as CashAdvanceStatus] ?? status
  );
}
