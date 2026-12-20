export const STAFF_ROLES = ["owner", "cashier", "florist"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const ROLE_LABELS: Record<StaffRole, string> = {
  owner: "Owner",
  cashier: "Cashier / Store Staff",
  florist: "Florist",
};

/** Where a staff member lands after choosing a branch (docs/DESIGN.md §4, §7.12). */
export function defaultHomePath(roles: readonly StaffRole[]): "/admin" | "/staff" {
  return roles.includes("owner") ? "/admin" : "/staff";
}

/** Only allow same-site relative paths as post-login redirects. */
export function safeNextPath(next: string | null | undefined): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return null;
  }
  return next;
}
