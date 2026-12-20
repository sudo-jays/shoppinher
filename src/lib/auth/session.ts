import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { query } from "@/lib/db/server";
import { STAFF_ROLES, type StaffRole } from "@/lib/domain/roles";
import { STAFF_SESSION_COOKIE, hashOpaqueToken } from "@/lib/auth/session-token";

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

function isStaffRole(value: string): value is StaffRole {
  return (STAFF_ROLES as readonly string[]).includes(value);
}

/** The signed-in staff member, or null when signed out. Deduplicated per request. */
export const getStaffContext = cache(async (): Promise<StaffContext | null> => {
  const token = (await cookies()).get(STAFF_SESSION_COOKIE)?.value;
  if (!token) return null;

  const sessionResult = await query<{
    user_id: string;
    email: string;
    full_name: string;
    is_active: boolean;
  }>(
    `select p.user_id, p.email, p.full_name, p.is_active
     from public.staff_sessions s
     join public.staff_profiles p on p.user_id = s.user_id
     where s.token_hash = $1
       and s.expires_at > now()`,
    [hashOpaqueToken(token)],
  );
  const profile = sessionResult.rows[0];
  if (!profile || !profile.is_active) return null;

  const rolesResult = await query<{ role: string }>(
    "select role from public.staff_roles where user_id = $1",
    [profile.user_id],
  );
  const roles = rolesResult.rows.map((row) => row.role).filter(isStaffRole);

  let branches: Branch[] = [];
  if (roles.length > 0) {
    if (roles.includes("owner")) {
      const branchResult = await query<Branch>(
        `select id, code, name
         from public.branches
         where is_active
         order by code`,
      );
      branches = branchResult.rows;
    } else {
      const branchResult = await query<Branch>(
        `select b.id, b.code, b.name
         from public.staff_branches sb
         join public.branches b on b.id = sb.branch_id
         where sb.user_id = $1
           and b.is_active
         order by b.code`,
        [profile.user_id],
      );
      branches = branchResult.rows;
    }
  }

  return {
    userId: profile.user_id,
    email: profile.email,
    fullName: profile.full_name,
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
