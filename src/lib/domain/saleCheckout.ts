/** Pure Sale checkout payment rules (D-59, FR-POS-04/05, FR-PAY-03). */

import { formatPeso, roundMoney } from "./costing";

export type SaleFulfillment = "takeaway" | "pickup" | "delivery";

export interface SalePaymentRuleInput {
  fulfillment: SaleFulfillment;
  total: number;
  /** Amount physically received/paid now (0 = no payment at checkout). */
  received: number;
  isCash: boolean;
}

export interface SalePaymentRuleSuccess {
  ok: true;
  /** Amount to record as a verified payment (0 means no payment row). */
  paymentAmount: number;
  /** Cash change to give back (only when cash received exceeds total). */
  change: number;
  /** Remaining balance after this checkout payment. */
  balance: number;
}

export type SalePaymentRuleResult =
  | SalePaymentRuleSuccess
  | { ok: false; error: string };

/**
 * D-59: only Take away requires full payment at checkout. Pickup and delivery
 * may be saved with a partial payment or no payment; the balance is collected
 * later. Non-cash payments cannot exceed the total (no change on e-wallets/bank);
 * cash overpayment returns change.
 */
export function resolveSaleCheckoutPayment(
  input: SalePaymentRuleInput,
): SalePaymentRuleResult {
  const total = roundMoney(Number.isFinite(input.total) ? Math.max(input.total, 0) : 0);
  if (!Number.isFinite(input.received) || input.received < 0) {
    return { ok: false, error: "Enter a valid amount received (0 or more)." };
  }
  const received = roundMoney(input.received);

  if (received > total && !input.isCash) {
    return {
      ok: false,
      error: "Non-cash payments cannot exceed the total. Enter the exact amount or less.",
    };
  }

  if (input.fulfillment === "takeaway") {
    if (received < total) {
      return {
        ok: false,
        error: `Take away requires full payment — enter at least ${formatPeso(total)}.`,
      };
    }
    return {
      ok: true,
      paymentAmount: total,
      change: input.isCash ? roundMoney(received - total) : 0,
      balance: 0,
    };
  }

  if (received >= total) {
    return {
      ok: true,
      paymentAmount: total,
      change: input.isCash ? roundMoney(received - total) : 0,
      balance: 0,
    };
  }

  return {
    ok: true,
    paymentAmount: received,
    change: 0,
    balance: roundMoney(total - received),
  };
}
