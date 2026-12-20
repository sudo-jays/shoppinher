import "server-only";

import { requireOwner } from "@/lib/auth/session";
import { query, withActorTransaction } from "@/lib/db/server";
import { serverEnv } from "@/lib/env";
import { STAFF_ROLES, type StaffRole } from "@/lib/domain/roles";
import { validateStaffAccess } from "@/lib/domain/staff";
import {
  STAFF_INVITE_TTL_DAYS,
  createOpaqueToken,
  hashOpaqueToken,
} from "@/lib/auth/session-token";
import { sendStaffInviteEmail } from "@/lib/mail";

export type BranchOption = {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
};

export type StaffMember = {
  userId: string;
  email: string;
  fullName: string;
  mobile: string;
  isActive: boolean;
  roles: StaffRole[];
  branchIds: string[];
  isSelf: boolean;
};

export type StaffDirectory = {
  members: StaffMember[];
  branches: BranchOption[];
  warning?: string;
};

export type StaffMutationResult = { ok: true } | { ok: false; message: string };

export type StaffAccessInput = {
  userId: string;
  fullName: string;
  mobile: string;
  roles: readonly string[];
  branchIds: readonly string[];
  isActive: boolean;
};

export type StaffInviteInput = {
  email: string;
  fullName: string;
  mobile: string;
  roles: readonly string[];
  branchIds: readonly string[];
};

function isStaffRole(value: string): value is StaffRole {
  return (STAFF_ROLES as readonly string[]).includes(value);
}

function staffMutationErrorMessage(message: string): string {
  if (/last active owner/i.test(message)) {
    return "Cannot remove or deactivate the last active owner.";
  }
  if (/only an owner/i.test(message)) {
    return "Only an owner can manage staff.";
  }
  if (/select at least|unknown branch|staff member not found/i.test(message)) {
    return message;
  }
  return `Could not save staff access: ${message}`;
}

/** Owner-only staff list against local PostgreSQL. */
export async function getStaffDirectory(): Promise<StaffDirectory> {
  const owner = await requireOwner();

  const [profilesResult, rolesResult, staffBranchesResult, branchesResult] = await Promise.all([
    query<{
      user_id: string;
      email: string;
      full_name: string;
      mobile: string | null;
      is_active: boolean;
    }>(
      `select user_id, email, full_name, mobile, is_active
       from public.staff_profiles
       order by created_at`,
    ),
    query<{ user_id: string; role: string }>("select user_id, role from public.staff_roles"),
    query<{ user_id: string; branch_id: string }>(
      "select user_id, branch_id from public.staff_branches",
    ),
    query<{ id: string; code: string; name: string; is_active: boolean }>(
      "select id, code, name, is_active from public.branches order by code",
    ),
  ]);

  const branches: BranchOption[] = branchesResult.rows.map((branch) => ({
    id: branch.id,
    code: branch.code,
    name: branch.name,
    isActive: branch.is_active,
  }));

  const rolesByUser = new Map<string, StaffRole[]>();
  for (const row of rolesResult.rows) {
    if (!isStaffRole(row.role)) continue;
    const list = rolesByUser.get(row.user_id) ?? [];
    list.push(row.role);
    rolesByUser.set(row.user_id, list);
  }

  const branchesByUser = new Map<string, string[]>();
  for (const row of staffBranchesResult.rows) {
    const list = branchesByUser.get(row.user_id) ?? [];
    list.push(row.branch_id);
    branchesByUser.set(row.user_id, list);
  }

  const members: StaffMember[] = profilesResult.rows
    .map((profile) => ({
      userId: profile.user_id,
      email: profile.email,
      fullName: profile.full_name,
      mobile: profile.mobile ?? "",
      isActive: profile.is_active,
      roles: rolesByUser.get(profile.user_id) ?? [],
      branchIds: branchesByUser.get(profile.user_id) ?? [],
      isSelf: profile.user_id === owner.userId,
    }))
    .sort((a, b) => {
      const aOwner = a.roles.includes("owner") ? 0 : 1;
      const bOwner = b.roles.includes("owner") ? 0 : 1;
      if (aOwner !== bOwner) return aOwner - bOwner;
      return (a.fullName || a.email).localeCompare(b.fullName || b.email);
    });

  return { members, branches };
}

/** Invite a new staff account and assign its roles/branches atomically. */
export async function inviteStaffMember(input: StaffInviteInput): Promise<StaffMutationResult> {
  const owner = await requireOwner();
  const email = input.email.trim().toLowerCase();
  const fullName = input.fullName.trim();
  const mobile = input.mobile.trim();

  const validation = validateStaffAccess(
    { roles: input.roles, branchIds: input.branchIds, isActive: true },
    { targetIsActiveOwner: false, hasOtherActiveOwner: false },
  );
  if (!validation.ok) return validation;

  const branchesResult = await query<{ id: string }>(
    "select id from public.branches where id = any($1::uuid[])",
    [validation.branchIds],
  );
  if (branchesResult.rows.length !== validation.branchIds.length) {
    return { ok: false, message: "One or more selected branches no longer exist." };
  }

  const existing = await query<{ user_id: string }>(
    "select user_id from public.staff_profiles where lower(email) = lower($1)",
    [email],
  );
  if (existing.rows.length > 0) {
    return {
      ok: false,
      message: "An account with this email already exists. Update that staff member below instead.",
    };
  }

  const token = createOpaqueToken();
  const tokenHash = hashOpaqueToken(token);
  const inviteUrl = `${serverEnv.siteUrl}/accept-invite?token=${encodeURIComponent(token)}`;

  try {
    await withActorTransaction(owner.userId, async (client) => {
      const inserted = await client.query<{ user_id: string }>(
        `insert into public.staff_profiles (email, full_name, mobile, is_active)
         values ($1, $2, $3, true)
         returning user_id`,
        [email, fullName, mobile || null],
      );
      const userId = inserted.rows[0].user_id;

      await client.query(
        `select public.set_staff_access($1, $2, $3, $4, $5::public.staff_role[], $6::uuid[], $7)`,
        [
          owner.userId,
          userId,
          fullName,
          mobile,
          validation.roles,
          validation.branchIds,
          true,
        ],
      );

      await client.query(
        `insert into public.staff_invites (user_id, token_hash, expires_at, created_by)
         values ($1, $2, now() + ($3 * interval '1 day'), $4)`,
        [userId, tokenHash, STAFF_INVITE_TTL_DAYS, owner.userId],
      );

      const mail = await sendStaffInviteEmail({ to: email, fullName, inviteUrl });
      if (!mail.ok) throw new Error(mail.message);
    });
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    if (/email is not configured|could not send the invite email/i.test(message)) {
      return { ok: false, message };
    }
    return { ok: false, message: staffMutationErrorMessage(message) };
  }
}

/** Update an existing staff member's profile, roles, branches and active state. */
export async function updateStaffAccess(input: StaffAccessInput): Promise<StaffMutationResult> {
  const owner = await requireOwner();
  if (!input.userId) return { ok: false, message: "Staff member not found." };

  const [activeProfilesResult, ownerRolesResult] = await Promise.all([
    query<{ user_id: string }>("select user_id from public.staff_profiles where is_active"),
    query<{ user_id: string }>("select user_id from public.staff_roles where role = 'owner'"),
  ]);

  const activeIds = new Set(activeProfilesResult.rows.map((row) => row.user_id));
  const targetIsActiveOwner =
    activeIds.has(input.userId) &&
    ownerRolesResult.rows.some((row) => row.user_id === input.userId);
  const hasOtherActiveOwner = ownerRolesResult.rows.some(
    (row) => row.user_id !== input.userId && activeIds.has(row.user_id),
  );

  const validation = validateStaffAccess(
    { roles: input.roles, branchIds: input.branchIds, isActive: input.isActive },
    { targetIsActiveOwner, hasOtherActiveOwner },
  );
  if (!validation.ok) return validation;

  try {
    await withActorTransaction(owner.userId, async (client) => {
      await client.query(
        `select public.set_staff_access($1, $2, $3, $4, $5::public.staff_role[], $6::uuid[], $7)`,
        [
          owner.userId,
          input.userId,
          input.fullName.trim(),
          input.mobile.trim(),
          validation.roles,
          validation.branchIds,
          input.isActive,
        ],
      );
    });
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      message: staffMutationErrorMessage(error instanceof Error ? error.message : "unknown error"),
    };
  }
}
