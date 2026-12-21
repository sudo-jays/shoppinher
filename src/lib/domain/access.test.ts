import { describe, expect, it } from "vitest";

import {
  canManageChecklists,
  canManageStaff,
  canViewAudit,
  hasAdminAccess,
  homePathForRoles,
  isStaffRole,
  normalizeEmail,
  parseRoleSelection,
  resolveDefaultBranchId,
  resolveWorkingBranch,
} from "./access";

describe("role helpers", () => {
  it("recognizes only the three staff roles", () => {
    expect(isStaffRole("owner")).toBe(true);
    expect(isStaffRole("cashier")).toBe(true);
    expect(isStaffRole("florist")).toBe(true);
    expect(isStaffRole("customer")).toBe(false);
    expect(isStaffRole("admin")).toBe(false);
  });

  it("grants admin access to owners and cashiers, not florists", () => {
    expect(hasAdminAccess(["owner"])).toBe(true);
    expect(hasAdminAccess(["cashier"])).toBe(true);
    expect(hasAdminAccess(["cashier", "florist"])).toBe(true);
    expect(hasAdminAccess(["florist"])).toBe(false);
    expect(hasAdminAccess([])).toBe(false);
  });

  it("limits staff management and audit to owners", () => {
    expect(canManageStaff(["owner"])).toBe(true);
    expect(canManageStaff(["owner", "cashier"])).toBe(true);
    expect(canManageStaff(["cashier", "florist"])).toBe(false);
    expect(canViewAudit(["owner"])).toBe(true);
    expect(canViewAudit(["cashier"])).toBe(false);
  });

  it("lets owners and cashiers manage checklist templates, not florists", () => {
    expect(canManageChecklists(["owner"])).toBe(true);
    expect(canManageChecklists(["cashier"])).toBe(true);
    expect(canManageChecklists(["cashier", "florist"])).toBe(true);
    expect(canManageChecklists(["florist"])).toBe(false);
    expect(canManageChecklists([])).toBe(false);
  });

  it("lands every role on the staff portal", () => {
    expect(homePathForRoles(["owner"])).toBe("/staff");
    expect(homePathForRoles(["cashier"])).toBe("/staff");
    expect(homePathForRoles(["florist"])).toBe("/staff");
    expect(homePathForRoles(["cashier", "florist"])).toBe("/staff");
    expect(homePathForRoles(["owner", "cashier"])).toBe("/staff");
  });

  it("normalizes email case and whitespace", () => {
    expect(normalizeEmail("  Owner@Example.COM ")).toBe("owner@example.com");
  });

  it("parses role selections in canonical order and drops invalid values", () => {
    expect(parseRoleSelection(["florist", "owner", "bogus", "owner"])).toEqual([
      "owner",
      "florist",
    ]);
    expect(parseRoleSelection([])).toEqual([]);
  });
});

describe("resolveWorkingBranch", () => {
  const branches = [
    { id: "main", isActive: true },
    { id: "pop1", isActive: true },
    { id: "old", isActive: false },
  ];

  it("prefers a valid active cookie branch", () => {
    expect(resolveWorkingBranch(branches, "pop1", "main")?.id).toBe("pop1");
  });

  it("falls back to the default branch when the cookie is missing or invalid", () => {
    expect(resolveWorkingBranch(branches, null, "pop1")?.id).toBe("pop1");
    expect(resolveWorkingBranch(branches, "unknown", "main")?.id).toBe("main");
    expect(resolveWorkingBranch(branches, "old", "main")?.id).toBe("main");
  });

  it("returns null when no active assignment exists", () => {
    expect(resolveWorkingBranch(branches, "unknown", "old")).toBeNull();
    expect(resolveWorkingBranch([{ id: "old", isActive: false }], "old", "old")).toBeNull();
    expect(resolveWorkingBranch([], null, null)).toBeNull();
  });
});

describe("resolveDefaultBranchId", () => {
  it("keeps the requested default when selected, otherwise uses the first selected branch", () => {
    expect(resolveDefaultBranchId(["a", "b"], "b")).toBe("b");
    expect(resolveDefaultBranchId(["a", "b"], "c")).toBe("a");
    expect(resolveDefaultBranchId(["a", "b"], null)).toBe("a");
    expect(resolveDefaultBranchId([], "a")).toBeNull();
  });
});
