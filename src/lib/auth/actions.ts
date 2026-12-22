"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { query, withTransaction } from "@/lib/db/server";
import {
  canManageStaff,
  homePathForRoles,
  normalizeEmail,
  parseRoleSelection,
  resolveDefaultBranchId,
  type StaffRole,
} from "@/lib/domain/access";
import { serverEnv } from "@/lib/env";
import { hashPassword, validatePassword, verifyPassword } from "./password";
import {
  createStaffSession,
  destroyCurrentSession,
  getSession,
  setWorkingBranchCookie,
} from "./session";
import { INVITE_TTL_MS, generateInviteToken, hashToken } from "./session-token";

export interface ActionState {
  error?: string;
  ok?: boolean;
}

export interface InviteState extends ActionState {
  inviteUrl?: string;
  invitedEmail?: string;
  expiresAt?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function errorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = String((error as { message?: unknown }).message ?? "");
    if (
      message.startsWith("Cannot ") ||
      message.startsWith("Staff profiles cannot") ||
      message.startsWith("This invite")
    ) {
      return message;
    }
  }
  return fallback;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    !!error &&
    typeof error === "object" &&
    "code" in error &&
    (error as { code?: string }).code === "23505"
  );
}

async function setAuditContext(
  client: { query: (text: string, params?: unknown[]) => Promise<unknown> },
  actorUserId: string,
  branchId: string | null,
): Promise<void> {
  await client.query(`select set_config('app.actor_user_id', $1, true)`, [actorUserId]);
  await client.query(`select set_config('app.actor_kind', 'staff', true)`);
  if (branchId) {
    await client.query(`select set_config('app.branch_id', $1, true)`, [branchId]);
  }
}

export async function loginAction(
  _prev: ActionState | null,
  formData: FormData,
): Promise<ActionState> {
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const password = String(formData.get("password") ?? "");
  if (!email || !password) {
    return { error: "Enter your email and password." };
  }

  const { rows } = await query<{
    user_id: string;
    password_hash: string | null;
    is_active: boolean;
  }>(
    `select user_id, password_hash, is_active
     from staff_profiles
     where lower(email) = $1`,
    [email],
  );
  const profile = rows[0];
  if (!profile || !profile.is_active || !profile.password_hash) {
    return { error: "Invalid email or password." };
  }

  const valid = await verifyPassword(password, profile.password_hash);
  if (!valid) {
    return { error: "Invalid email or password." };
  }

  await createStaffSession(profile.user_id);
  redirect("/select-branch");
}

export async function logoutAction(): Promise<void> {
  await destroyCurrentSession();
  redirect("/login");
}

export async function selectBranchAction(formData: FormData): Promise<void> {
  const session = await getSession();
  if (!session) redirect("/login");

  const branchId = String(formData.get("branchId") ?? "");
  const branch = session.branches.find((b) => b.id === branchId && b.isActive);
  if (!branch) redirect("/select-branch?error=invalid_branch");

  await setWorkingBranchCookie(branch.id);
  redirect(homePathForRoles(session.roles));
}

async function activeBranchIds(
  client: { query: (text: string, params?: unknown[]) => Promise<{ rows: { id: string }[] }> },
  branchIds: readonly string[],
): Promise<Set<string>> {
  if (branchIds.length === 0) return new Set();
  const result = await client.query(
    `select id from branches where id = any($1::uuid[]) and is_active`,
    [branchIds],
  );
  return new Set(result.rows.map((row) => row.id));
}

export async function inviteStaffAction(
  _prev: InviteState | null,
  formData: FormData,
): Promise<InviteState> {
  const session = await getSession();
  if (!session) return { error: "You must be signed in." };
  if (!canManageStaff(session.roles)) return { error: "Only owners can invite staff." };

  const fullName = String(formData.get("fullName") ?? "").trim();
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const roles: StaffRole[] = parseRoleSelection(formData.getAll("roles").map(String));
  const branchIds = [...new Set(formData.getAll("branches").map(String).filter(Boolean))];
  const defaultBranchId = resolveDefaultBranchId(
    branchIds,
    String(formData.get("defaultBranch") ?? ""),
  );

  if (!fullName) return { error: "Enter the staff member's full name." };
  if (fullName.length > 120) return { error: "Full name is too long." };
  if (!EMAIL_RE.test(email)) return { error: "Enter a valid email address." };
  if (roles.length === 0) return { error: "Choose at least one role." };
  if (branchIds.length === 0 || !defaultBranchId) {
    return { error: "Assign at least one branch." };
  }

  try {
    const result = await withTransaction(async (client) => {
      const validBranches = await activeBranchIds(client, branchIds);
      if (validBranches.size !== branchIds.length) {
        throw new Error("One of the selected branches is not active.");
      }

      await setAuditContext(client, session.userId, defaultBranchId);

      const profileResult = await client.query<{ user_id: string }>(
        `insert into staff_profiles (email, full_name, default_branch_id, password_hash, is_active, created_by)
         values ($1, $2, $3, null, true, $4)
         returning user_id`,
        [email, fullName, defaultBranchId, session.userId],
      );
      const userId = profileResult.rows[0].user_id;

      for (const role of roles) {
        await client.query(
          `insert into staff_roles (user_id, role, created_by) values ($1, $2, $3)`,
          [userId, role, session.userId],
        );
      }
      for (const branchId of branchIds) {
        await client.query(
          `insert into staff_branches (user_id, branch_id, created_by) values ($1, $2, $3)`,
          [userId, branchId, session.userId],
        );
      }

      const token = generateInviteToken();
      const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
      await client.query(
        `insert into staff_invites (user_id, token_hash, expires_at, created_by)
         values ($1, $2, $3, $4)`,
        [userId, hashToken(token), expiresAt, session.userId],
      );
      return { token, expiresAt };
    });

    revalidatePath("/admin/staff");
    const siteUrl = serverEnv.siteUrl.replace(/\/$/, "");
    return {
      ok: true,
      invitedEmail: email,
      inviteUrl: `${siteUrl}/invite/${result.token}`,
      expiresAt: result.expiresAt.toISOString(),
    };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { error: "A staff account with that email already exists." };
    }
    return { error: errorMessage(error, "Could not create the invite. Please try again.") };
  }
}

export async function createInviteForStaffAction(
  _prev: InviteState | null,
  formData: FormData,
): Promise<InviteState> {
  const session = await getSession();
  if (!session) return { error: "You must be signed in." };
  if (!canManageStaff(session.roles)) return { error: "Only owners can invite staff." };

  const userId = String(formData.get("userId") ?? "");
  if (!userId) return { error: "Missing staff member." };

  const { rows } = await query<{ email: string; password_hash: string | null; is_active: boolean }>(
    `select email, password_hash, is_active from staff_profiles where user_id = $1`,
    [userId],
  );
  const profile = rows[0];
  if (!profile) return { error: "Staff member not found." };
  if (!profile.is_active) return { error: "This account is inactive." };

  try {
    const token = generateInviteToken();
    const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
    await withTransaction(async (client) => {
      await setAuditContext(client, session.userId, session.defaultBranchId);
      // Only the newest link should work; expire any earlier unused links.
      await client.query(
        `update staff_invites set expires_at = now()
         where user_id = $1 and used_at is null and expires_at > now()`,
        [userId],
      );
      await client.query(
        `insert into staff_invites (user_id, token_hash, expires_at, created_by)
         values ($1, $2, $3, $4)`,
        [userId, hashToken(token), expiresAt, session.userId],
      );
    });
    revalidatePath(`/admin/staff/${userId}`);
    const siteUrl = serverEnv.siteUrl.replace(/\/$/, "");
    return {
      ok: true,
      invitedEmail: profile.email,
      inviteUrl: `${siteUrl}/invite/${token}`,
      expiresAt: expiresAt.toISOString(),
    };
  } catch (error) {
    return { error: errorMessage(error, "Could not create a new invite or reset link. Please try again.") };
  }
}

export async function acceptInviteAction(
  _prev: ActionState | null,
  formData: FormData,
): Promise<ActionState> {
  const token = String(formData.get("token") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");
  if (!token) return { error: "This link is invalid." };

  const passwordError = validatePassword(password);
  if (passwordError) return { error: passwordError };
  if (password !== confirmPassword) return { error: "Passwords do not match." };

  const tokenHash = hashToken(token);
  const { rows } = await query<{
    invite_id: string;
    user_id: string;
    email: string;
    full_name: string;
    is_active: boolean;
  }>(
    `select si.id as invite_id, si.user_id, sp.email, sp.full_name, sp.is_active
     from staff_invites si
     join staff_profiles sp on sp.user_id = si.user_id
     where si.token_hash = $1 and si.used_at is null and si.expires_at > now()`,
    [tokenHash],
  );
  const invite = rows[0];
  if (!invite) return { error: "This link is invalid or has expired." };
  if (!invite.is_active) return { error: "This account is inactive. Contact the owner." };

  const passwordHash = await hashPassword(password);

  try {
    await withTransaction(async (client) => {
      const locked = await client.query<{
        id: string;
        user_id: string;
        used_at: string | null;
        expires_at: Date | string;
      }>(
        `select id, user_id, used_at, expires_at
         from staff_invites
         where id = $1
         for update`,
        [invite.invite_id],
      );
      const current = locked.rows[0];
      if (
        !current ||
        current.used_at ||
        new Date(current.expires_at).getTime() <= Date.now()
      ) {
        throw new Error("This link is invalid or has expired.");
      }

      await setAuditContext(client, invite.user_id, null);
      await client.query(
        `update staff_profiles set password_hash = $2 where user_id = $1`,
        [invite.user_id, passwordHash],
      );
      await client.query(
        `update staff_invites set used_at = now() where id = $1`,
        [invite.invite_id],
      );
      await client.query(`delete from staff_sessions where user_id = $1`, [invite.user_id]);
    });
  } catch (error) {
    return { error: errorMessage(error, "Could not update your password. Please try again.") };
  }

  redirect("/login?notice=invite_accepted");
}

export async function updateStaffAction(
  _prev: ActionState | null,
  formData: FormData,
): Promise<ActionState> {
  const session = await getSession();
  if (!session) return { error: "You must be signed in." };
  if (!canManageStaff(session.roles)) return { error: "Only owners can edit staff." };

  const userId = String(formData.get("userId") ?? "");
  const fullName = String(formData.get("fullName") ?? "").trim();
  const roles: StaffRole[] = parseRoleSelection(formData.getAll("roles").map(String));
  const branchIds = [...new Set(formData.getAll("branches").map(String).filter(Boolean))];
  const defaultBranchId = resolveDefaultBranchId(
    branchIds,
    String(formData.get("defaultBranch") ?? ""),
  );
  const isActive = formData.get("isActive") === "on";

  if (!userId) return { error: "Missing staff member." };
  if (!fullName) return { error: "Enter the staff member's full name." };
  if (fullName.length > 120) return { error: "Full name is too long." };
  if (roles.length === 0) return { error: "Choose at least one role." };
  if (branchIds.length === 0 || !defaultBranchId) {
    return { error: "Assign at least one branch." };
  }

  try {
    await withTransaction(async (client) => {
      const validBranches = await activeBranchIds(client, branchIds);
      if (validBranches.size !== branchIds.length) {
        throw new Error("One of the selected branches is not active.");
      }

      await setAuditContext(client, session.userId, defaultBranchId);

      const updated = await client.query(
        `update staff_profiles
         set full_name = $2, default_branch_id = $3, is_active = $4
         where user_id = $1`,
        [userId, fullName, defaultBranchId, isActive],
      );
      if (updated.rowCount === 0) {
        throw new Error("Staff member not found.");
      }

      // Sync roles.
      const existingRoles = await client.query<{ role: string }>(
        `select role from staff_roles where user_id = $1`,
        [userId],
      );
      const currentRoles = new Set(existingRoles.rows.map((r) => r.role));
      const wantedRoles = new Set(roles);
      for (const role of currentRoles) {
        if (!wantedRoles.has(role as StaffRole)) {
          await client.query(`delete from staff_roles where user_id = $1 and role = $2`, [
            userId,
            role,
          ]);
        }
      }
      for (const role of roles) {
        if (!currentRoles.has(role)) {
          await client.query(
            `insert into staff_roles (user_id, role, created_by) values ($1, $2, $3)`,
            [userId, role, session.userId],
          );
        }
      }

      // Sync branches.
      const existingBranches = await client.query<{ branch_id: string }>(
        `select branch_id from staff_branches where user_id = $1`,
        [userId],
      );
      const currentBranches = new Set(existingBranches.rows.map((b) => b.branch_id));
      const wantedBranches = new Set(branchIds);
      for (const branchId of currentBranches) {
        if (!wantedBranches.has(branchId)) {
          await client.query(`delete from staff_branches where user_id = $1 and branch_id = $2`, [
            userId,
            branchId,
          ]);
        }
      }
      for (const branchId of branchIds) {
        if (!currentBranches.has(branchId)) {
          await client.query(
            `insert into staff_branches (user_id, branch_id, created_by) values ($1, $2, $3)`,
            [userId, branchId, session.userId],
          );
        }
      }
    });

    revalidatePath("/admin/staff");
    revalidatePath(`/admin/staff/${userId}`);
    return { ok: true };
  } catch (error) {
    return { error: errorMessage(error, "Could not update staff. Please try again.") };
  }
}
