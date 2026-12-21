"use client";

import { useState } from "react";

import {
  CASH_FIELD,
  CASH_HELPER,
  CASH_LABEL,
  CASH_PRIMARY_BTN,
  rolesText,
} from "@/components/cash/styles";
import { recordCashAdvanceAction } from "@/lib/cash/actions";
import {
  CASH_ADVANCE_TYPES,
  CASH_ADVANCE_TYPE_META,
  type CashAdvanceType,
} from "@/lib/domain/cash";

export interface CashCounterparty {
  user_id: string;
  full_name: string;
  roles: string[];
}

export function CashAdvanceForm({
  branchId,
  ownerCounterparties,
  staffCounterparties,
}: {
  branchId: string;
  ownerCounterparties: CashCounterparty[];
  staffCounterparties: CashCounterparty[];
}) {
  const [type, setType] = useState<CashAdvanceType>("staff_advance");
  const meta = CASH_ADVANCE_TYPE_META[type];
  const people = meta.counterparty === "owner" ? ownerCounterparties : staffCounterparties;
  const noPeople = people.length === 0;

  return (
    <form action={recordCashAdvanceAction} className="flex min-w-0 flex-col gap-4">
      <input type="hidden" name="branch_id" value={branchId} />

      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className={CASH_LABEL}>What happened? *</legend>
        <div className="grid min-w-0 gap-2 sm:grid-cols-2">
          {CASH_ADVANCE_TYPES.map((value) => {
            const item = CASH_ADVANCE_TYPE_META[value];
            const selected = type === value;
            return (
              <label
                key={value}
                className={
                  selected
                    ? "flex min-h-14 min-w-0 cursor-pointer flex-col justify-center rounded-xl border-2 border-primary bg-primary/5 px-3 py-2"
                    : "flex min-h-14 min-w-0 cursor-pointer flex-col justify-center rounded-xl border border-border bg-background px-3 py-2 hover:bg-secondary"
                }
              >
                <input
                  type="radio"
                  name="type"
                  value={value}
                  checked={selected}
                  onChange={() => setType(value)}
                  className="sr-only"
                />
                <span className="break-words text-sm font-semibold">{item.label}</span>
                <span className="break-words text-xs text-muted-foreground">{item.description}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {noPeople ? (
        <p className="rounded-xl border border-border bg-card p-3 text-sm text-muted-foreground">
          {meta.counterparty === "owner"
            ? "Another owner assigned to this branch is needed as the counter-party. Ask a cashier to record this entry for you."
            : "No other active staff assigned to this branch for the counter-party."}
        </p>
      ) : (
        <>
          <label className="flex min-w-0 flex-col gap-1">
            <span className={CASH_LABEL}>
              {meta.counterparty === "owner" ? "Which owner? *" : "Which staff member? *"}
            </span>
            <select
              key={type}
              name="counterparty_user_id"
              required
              defaultValue=""
              className={CASH_FIELD}
            >
              <option value="">
                {meta.counterparty === "owner" ? "Choose owner…" : "Choose staff member…"}
              </option>
              {people.map((person) => (
                <option key={person.user_id} value={person.user_id}>
                  {person.full_name}
                  {person.roles.length > 0 ? ` (${rolesText(person.roles)})` : ""}
                </option>
              ))}
            </select>
            <span className={CASH_HELPER}>
              They must acknowledge this entry on their own login.
            </span>
          </label>

          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <label className="flex min-w-0 flex-col gap-1">
              <span className={CASH_LABEL}>Amount *</span>
              <input
                name="amount"
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                required
                placeholder="0.00"
                className={CASH_FIELD}
              />
            </label>
            <label className="flex min-w-0 flex-col gap-1">
              <span className={CASH_LABEL}>Purpose *</span>
              <input
                name="purpose"
                required
                placeholder="e.g. Change fund, lunch advance"
                className={CASH_FIELD}
              />
            </label>
          </div>

          <button type="submit" className={`${CASH_PRIMARY_BTN} w-full sm:w-auto`}>
            Record cash entry
          </button>
        </>
      )}
    </form>
  );
}
