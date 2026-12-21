import { isStaffRole, ROLE_LABELS } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";

export const CASH_FIELD =
  "min-h-12 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30";
export const CASH_LABEL = "text-sm font-medium text-foreground";
export const CASH_HELPER = "text-xs text-muted-foreground";
export const CASH_PRIMARY_BTN =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary-hover disabled:opacity-50";
export const CASH_SECONDARY_BTN =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-secondary";
export const CASH_DANGER_BTN =
  "inline-flex min-h-12 items-center justify-center rounded-xl border border-destructive/30 bg-destructive/10 px-4 text-sm font-semibold text-destructive hover:bg-destructive/20";

export function signedPeso(amount: number): string {
  if (amount === 0) return formatPeso(0);
  return `${amount > 0 ? "+" : "−"}${formatPeso(Math.abs(amount))}`;
}

export function rolesText(roles: readonly string[]): string {
  return roles
    .filter(isStaffRole)
    .map((role) => ROLE_LABELS[role])
    .join(" · ");
}
