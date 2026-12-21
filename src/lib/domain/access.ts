/** Pure role/branch access rules (DESIGN §4, §5). */

export const STAFF_ROLES = ["owner", "cashier", "florist"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const ROLE_LABELS: Record<StaffRole, string> = {
  owner: "Owner",
  cashier: "Cashier / Store Staff",
  florist: "Florist",
};

export function isStaffRole(value: string): value is StaffRole {
  return (STAFF_ROLES as readonly string[]).includes(value);
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function hasRole(roles: readonly StaffRole[], role: StaffRole): boolean {
  return roles.includes(role);
}

/** Owner and cashier use the desktop back office; florists use the mobile portal. */
export function hasAdminAccess(roles: readonly StaffRole[]): boolean {
  return hasRole(roles, "owner") || hasRole(roles, "cashier");
}

export function canManageStaff(roles: readonly StaffRole[]): boolean {
  return hasRole(roles, "owner");
}

export function canViewAudit(roles: readonly StaffRole[]): boolean {
  return hasRole(roles, "owner");
}

/** Catalog pricing/recipes and materials CRUD are owner-only; cashiers can edit POS availability and sold-out. */
export function canManageCatalog(roles: readonly StaffRole[]): boolean {
  return hasRole(roles, "owner");
}

export function canToggleSoldOut(roles: readonly StaffRole[]): boolean {
  return hasRole(roles, "owner") || hasRole(roles, "cashier");
}

export function canManageMaterials(roles: readonly StaffRole[]): boolean {
  return hasRole(roles, "owner") || hasRole(roles, "cashier");
}

/** Checklist templates/items are manageable by owners and admin-portal cashiers (D-61). */
export function canManageChecklists(roles: readonly StaffRole[]): boolean {
  return hasRole(roles, "owner") || hasRole(roles, "cashier");
}

/**
 * Landing route after choosing a working branch (D-45): every staff member
 * lands on the adaptive staff portal; administrative functions live in a
 * separate Admin portal reached from the portal when the role allows it.
 */
export function homePathForRoles(roles: readonly StaffRole[]): "/admin" | "/staff" {
  void roles;
  return "/staff";
}

/** Owners and cashiers can open the Admin portal (modules are still filtered). */
export function canAccessAdminPortal(roles: readonly StaffRole[]): boolean {
  return hasAdminAccess(roles);
}

export interface BranchOption {
  id: string;
  isActive: boolean;
}

/**
 * Pick the working branch from the device cookie:
 * - only active branches assigned to the staff member are valid;
 * - falls back to the profile default branch when it is still an active assignment.
 */
export function resolveWorkingBranch<T extends BranchOption>(
  branches: readonly T[],
  cookieBranchId: string | null | undefined,
  defaultBranchId: string | null | undefined,
): T | null {
  const active = branches.filter((branch) => branch.isActive);
  if (cookieBranchId) {
    const fromCookie = active.find((branch) => branch.id === cookieBranchId);
    if (fromCookie) return fromCookie;
  }
  if (defaultBranchId) {
    const fromDefault = active.find((branch) => branch.id === defaultBranchId);
    if (fromDefault) return fromDefault;
  }
  return null;
}

/** Roles parsed from a form selection, deduplicated and in canonical order. */
export function parseRoleSelection(values: readonly string[]): StaffRole[] {
  const selected = new Set(values.filter(isStaffRole));
  return STAFF_ROLES.filter((role) => selected.has(role));
}

/** Branch default must be one of the selected branches. */
export function resolveDefaultBranchId(
  selectedBranchIds: readonly string[],
  requestedDefault: string | null | undefined,
): string | null {
  if (selectedBranchIds.length === 0) return null;
  if (requestedDefault && selectedBranchIds.includes(requestedDefault)) return requestedDefault;
  return selectedBranchIds[0];
}
