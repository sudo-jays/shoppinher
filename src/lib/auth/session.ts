import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { query } from "@/lib/db/server";
import {
  canAccessAdminPortal,
  canViewAudit,
  hasAdminAccess,
  homePathForRoles,
  isStaffRole,
  type StaffRole,
} from "@/lib/domain/access";
import { serverEnv } from "@/lib/env";
import {
  BRANCH_COOKIE,
  BRANCH_COOKIE_MAX_AGE_SECONDS,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  generateSessionToken,
  hashToken,
} from "./session-token";

export interface AuthBranch {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
}

export interface AuthStaff {
  userId: string;
  email: string;
  fullName: string;
  roles: StaffRole[];
  branches: AuthBranch[];
  defaultBranchId: string | null;
}

function cookieIsSecure(): boolean {
  return serverEnv.siteUrl.startsWith("https://");
}

/** Resolve the signed-in staff member from the opaque session cookie. */
export const getSession = cache(async (): Promise<AuthStaff | null> => {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const tokenHash = hashToken(token);
  const { rows } = await query<{
    user_id: string;
    email: string;
    full_name: string;
    default_branch_id: string | null;
    is_active: boolean;
    expires_at: Date | string;
  }>(
    `select sp.user_id, sp.email, sp.full_name, sp.default_branch_id, sp.is_active, ss.expires_at
     from staff_sessions ss
     join staff_profiles sp on sp.user_id = ss.user_id
     where ss.token_hash = $1`,
    [tokenHash],
  );
  const row = rows[0];
  if (!row) return null;

  const expiresAt = new Date(row.expires_at).getTime();
  if (!row.is_active || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    await query(
      `delete from staff_sessions where token_hash = $1 or expires_at <= now()`,
      [tokenHash],
    ).catch(() => undefined);
    return null;
  }

  const [rolesResult, branchesResult] = await Promise.all([
    query<{ role: string }>(`select role from staff_roles where user_id = $1`, [row.user_id]),
    query<{ id: string; code: string; name: string; is_active: boolean }>(
      `select b.id, b.code, b.name, b.is_active
       from staff_branches sb
       join branches b on b.id = sb.branch_id
       where sb.user_id = $1
       order by b.code`,
      [row.user_id],
    ),
  ]);

  return {
    userId: row.user_id,
    email: row.email,
    fullName: row.full_name,
    defaultBranchId: row.default_branch_id,
    roles: rolesResult.rows.map((r) => r.role).filter(isStaffRole),
    branches: branchesResult.rows.map((b) => ({
      id: b.id,
      code: b.code,
      name: b.name,
      isActive: b.is_active,
    })),
  };
});

/** Create a session row and set the opaque HttpOnly cookie. */
export async function createStaffSession(userId: string): Promise<void> {
  const token = generateSessionToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await query(`delete from staff_sessions where expires_at <= now()`);
  await query(
    `insert into staff_sessions (token_hash, user_id, expires_at) values ($1, $2, $3)`,
    [tokenHash, userId, expiresAt],
  );

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: cookieIsSecure(),
    path: "/",
    expires: expiresAt,
  });
  // Force the working-branch picker after a new login.
  cookieStore.delete(BRANCH_COOKIE);
}

/** Revoke the current session and clear cookies. */
export async function destroyCurrentSession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (token) {
    await query(`delete from staff_sessions where token_hash = $1`, [hashToken(token)]);
  }
  cookieStore.delete(SESSION_COOKIE);
  cookieStore.delete(BRANCH_COOKIE);
}

export async function setWorkingBranchCookie(branchId: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(BRANCH_COOKIE, branchId, {
    httpOnly: true,
    sameSite: "lax",
    secure: cookieIsSecure(),
    path: "/",
    maxAge: BRANCH_COOKIE_MAX_AGE_SECONDS,
  });
}

async function getWorkingBranchCookie(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get(BRANCH_COOKIE)?.value ?? null;
}

export async function requireStaff(): Promise<AuthStaff> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

/** Owner or cashier only (operational/admin permissions). */
export async function requireAdminStaff(): Promise<AuthStaff> {
  const session = await requireStaff();
  if (!hasAdminAccess(session.roles)) redirect("/staff");
  return session;
}

/** Admin portal access (administrative modules are filtered per role inside). */
export async function requireAdminPortal(): Promise<AuthStaff> {
  const session = await requireStaff();
  if (!canAccessAdminPortal(session.roles)) redirect("/staff");
  return session;
}

/** Owner only (staff management, audit log). */
export async function requireOwner(): Promise<AuthStaff> {
  const session = await requireStaff();
  if (!canViewAudit(session.roles)) redirect(homePathForRoles(session.roles));
  return session;
}

export interface WorkingBranchContext {
  staff: AuthStaff;
  branch: AuthBranch;
}

/** Require a signed-in staff member with a valid active working branch. */
export async function requireWorkingBranch(): Promise<WorkingBranchContext> {
  const staff = await requireStaff();
  const branchId = await getWorkingBranchCookie();
  const branch = staff.branches.find((b) => b.id === branchId && b.isActive) ?? null;
  if (!branch) redirect("/select-branch");
  return { staff, branch };
}
