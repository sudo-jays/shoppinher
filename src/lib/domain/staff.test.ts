import { describe, expect, it } from "vitest";
import { normalizeBranchSelections, normalizeRoleSelections, validateStaffAccess } from "./staff";

const ownerContext = { targetIsActiveOwner: true, hasOtherActiveOwner: false };

describe("staff selection normalization", () => {
  it("keeps known roles in canonical order and drops unknown or duplicate values", () => {
    expect(normalizeRoleSelections(["florist", "admin", "owner", "florist"])).toEqual([
      "owner",
      "florist",
    ]);
  });

  it("trims branch ids, removes blanks and deduplicates", () => {
    expect(normalizeBranchSelections([" b1 ", "", "b2", "b1"])).toEqual(["b1", "b2"]);
  });
});

describe("validateStaffAccess", () => {
  it("requires at least one role", () => {
    const result = validateStaffAccess(
      { roles: [], branchIds: ["b1"], isActive: true },
      { targetIsActiveOwner: false, hasOtherActiveOwner: false },
    );
    expect(result).toEqual({ ok: false, message: "Select at least one role." });
  });

  it("requires at least one branch", () => {
    const result = validateStaffAccess(
      { roles: ["cashier"], branchIds: [], isActive: true },
      { targetIsActiveOwner: false, hasOtherActiveOwner: false },
    );
    expect(result).toEqual({ ok: false, message: "Select at least one branch." });
  });

  it("blocks deactivating the last active owner", () => {
    const result = validateStaffAccess(
      { roles: ["owner"], branchIds: ["b1"], isActive: false },
      ownerContext,
    );
    expect(result).toEqual({
      ok: false,
      message: "Cannot remove or deactivate the last active owner.",
    });
  });

  it("blocks removing the owner role from the last active owner", () => {
    const result = validateStaffAccess(
      { roles: ["cashier"], branchIds: ["b1"], isActive: true },
      ownerContext,
    );
    expect(result.ok).toBe(false);
  });

  it("allows keeping the last active owner active with the owner role", () => {
    const result = validateStaffAccess(
      { roles: ["owner", "cashier"], branchIds: ["b1"], isActive: true },
      ownerContext,
    );
    expect(result).toEqual({ ok: true, roles: ["owner", "cashier"], branchIds: ["b1"] });
  });

  it("allows removing owner access when another active owner exists", () => {
    const result = validateStaffAccess(
      { roles: ["cashier"], branchIds: ["b1"], isActive: true },
      { targetIsActiveOwner: true, hasOtherActiveOwner: true },
    );
    expect(result.ok).toBe(true);
  });

  it("allows deactivating a non-owner", () => {
    const result = validateStaffAccess(
      { roles: ["florist"], branchIds: ["b1"], isActive: false },
      { targetIsActiveOwner: false, hasOtherActiveOwner: false },
    );
    expect(result.ok).toBe(true);
  });

  it("allows cleaning up an inactive owner account", () => {
    const result = validateStaffAccess(
      { roles: ["cashier"], branchIds: ["b1"], isActive: false },
      { targetIsActiveOwner: false, hasOtherActiveOwner: false },
    );
    expect(result.ok).toBe(true);
  });
});
