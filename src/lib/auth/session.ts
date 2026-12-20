import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/db/server";
import { STAFF_ROLES, type StaffRole } from "@/lib/domain/roles";

export const WORKING_BRANCH_COOKIE = "shx_branch";

export type Branch = {
  id: string;
  code: string;
  name: string;
};

export type StaffContext = {
  userId: string;
  email: string;
  fullName: string;
  roles: StaffRole[];
  branches: Branch[];
};

/** The signed-in staff member, or null when signed out. Deduplicated per request. */
export const getStaffContext = cache(async (): Promise<StaffContext | null> => {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const claims = claimsData?.claims;
  if (!claims?.sub) return null;

  const userId = claims.sub;
  const [profileRes, rolesRes] = await Promise.all([
    supabase.from("staff_profiles").select("full_name, is_active").eq("user_id", userId).maybeSingle(),
    supabase.from("staff_roles").select("role").eq("user_id", userId),
  ]);

  const profile = profileRes.data;
  const roles = profile?.is_active
    ? (rolesRes.data ?? []).map((r) => r.role).filter((r): r is StaffRole => STAFF_ROLES.includes(r))
    : [];

  let branches: Branch[] = [];
  if (roles.length > 0) {
    if (roles.includes("owner")) {
      const { data } = await supabase
        .from("branches")
        .select("id, code, name")
        .eq("is_active", true)
        .order("code");
      branches = data ?? [];
    } else {
      const { data } = await supabase
        .from("staff_branches")
        .select("branch:branches!inner(id, code, name, is_active)")
        .eq("user_id", userId);
      branches = (data ?? [])
        .map((row) => row.branch)
        .filter((b) => b.is_active)
        .map(({ id, code, name }) => ({ id, code, name }))
        .sort((a, b) => a.code.localeCompare(b.code));
    }
  }

  return {
    userId,
    email: typeof claims.email === "string" ? claims.email : "",
    fullName: profile?.full_name ?? "",
    roles,
    branches,
  };
});

/** Signed-in staff with at least one role, otherwise redirects. */
export async function requireStaff(): Promise<StaffContext> {
  const ctx = await getStaffContext();
  if (!ctx) redirect("/login");
  if (ctx.roles.length === 0) redirect("/no-access");
  return ctx;
}

/** Owner-only pages and actions; redirects non-owners to the staff portal. */
export async function requireOwner(): Promise<StaffContext> {
  const ctx = await requireStaff();
  if (!ctx.roles.includes("owner")) redirect("/staff");
  return ctx;
}

/** Staff context plus the branch chosen on this device; redirects to the picker if unset. */
export async function requireWorkingBranch(): Promise<StaffContext & { branch: Branch }> {
  const ctx = await requireStaff();
  const branchId = (await cookies()).get(WORKING_BRANCH_COOKIE)?.value;
  const branch = ctx.branches.find((b) => b.id === branchId);
  if (!branch) redirect("/select-branch");
  return { ...ctx, branch };
}
