import { STAFF_ROLES, type StaffRole } from "./roles";

export type StaffAccessDraft = {
  roles: readonly string[];
  branchIds: readonly string[];
  isActive: boolean;
};

export type StaffAccessContext = {
  /** Whether the target currently has the owner role and an active profile. */
  targetIsActiveOwner: boolean;
  /** Whether some other active staff profile has the owner role. */
  hasOtherActiveOwner: boolean;
};

export type StaffAccessValidation =
  | { ok: true; roles: StaffRole[]; branchIds: string[] }
  | { ok: false; message: string };

/** Keep only known roles, deduplicated, in the canonical role order. */
export function normalizeRoleSelections(raw: readonly string[]): StaffRole[] {
  const selected = new Set(raw);
  return STAFF_ROLES.filter((role) => selected.has(role));
}

/** Trim branch ids, drop blanks, and deduplicate while preserving input order. */
export function normalizeBranchSelections(raw: readonly string[]): string[] {
  return [...new Set(raw.map((id) => id.trim()).filter(Boolean))];
}

/**
 * Enforce FR-SET-03 access rules (docs/DESIGN.md §4, §7.15).
 * The database function set_staff_access() mirrors these checks atomically.
 */
export function validateStaffAccess(
  draft: StaffAccessDraft,
  context: StaffAccessContext,
): StaffAccessValidation {
  const roles = normalizeRoleSelections(draft.roles);
  const branchIds = normalizeBranchSelections(draft.branchIds);

  if (roles.length === 0) {
    return { ok: false, message: "Select at least one role." };
  }
  if (branchIds.length === 0) {
    return { ok: false, message: "Select at least one branch." };
  }

  const remainsActiveOwner = draft.isActive && roles.includes("owner");
  if (context.targetIsActiveOwner && !remainsActiveOwner && !context.hasOtherActiveOwner) {
    return { ok: false, message: "Cannot remove or deactivate the last active owner." };
  }

  return { ok: true, roles, branchIds };
}
