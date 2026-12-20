import "server-only";

import { requireOwner } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/db/admin";
import { createClient } from "@/lib/db/server";
import { publicEnv } from "@/lib/env";
import { STAFF_ROLES, type StaffRole } from "@/lib/domain/roles";
import { validateStaffAccess } from "@/lib/domain/staff";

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

function inviteErrorMessage(message: string | undefined): string {
  const text = (message ?? "").toLowerCase();
  if (text.includes("already") || text.includes("registered") || text.includes("exists")) {
    return "An account with this email already exists. Update that staff member below instead.";
  }
  if (text.includes("rate") || text.includes("too many")) {
    return "Too many invites were sent recently. Try again later.";
  }
  if (text.includes("invalid") && text.includes("email")) {
    return "Enter a valid email address.";
  }
  return `Could not send the invite: ${message || "unknown error"}`;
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

/** Owner-only staff list. Emails come from Auth after the caller is authorized. */
export async function getStaffDirectory(): Promise<StaffDirectory> {
  const owner = await requireOwner();
  const supabase = await createClient();

  const [profilesRes, rolesRes, staffBranchesRes, branchesRes] = await Promise.all([
    supabase
      .from("staff_profiles")
      .select("user_id, full_name, mobile, is_active")
      .order("created_at"),
    supabase.from("staff_roles").select("user_id, role"),
    supabase.from("staff_branches").select("user_id, branch_id"),
    supabase.from("branches").select("id, code, name, is_active").order("code"),
  ]);

  for (const result of [profilesRes, rolesRes, staffBranchesRes, branchesRes]) {
    if (result.error) throw new Error(result.error.message);
  }

  const branches: BranchOption[] = (branchesRes.data ?? []).map((b) => ({
    id: b.id,
    code: b.code,
    name: b.name,
    isActive: b.is_active,
  }));

  const emails = new Map<string, string>();
  let warning: string | undefined;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (error) {
      warning = `Could not load staff emails from Auth: ${error.message}`;
    } else {
      for (const user of data.users) {
        if (user.email) emails.set(user.id, user.email);
      }
    }
  } catch (error) {
    warning = `Could not load staff emails from Auth: ${
      error instanceof Error ? error.message : "unknown error"
    }`;
  }

  const rolesByUser = new Map<string, StaffRole[]>();
  for (const row of rolesRes.data ?? []) {
    if (!isStaffRole(row.role)) continue;
    const list = rolesByUser.get(row.user_id) ?? [];
    list.push(row.role);
    rolesByUser.set(row.user_id, list);
  }

  const branchesByUser = new Map<string, string[]>();
  for (const row of staffBranchesRes.data ?? []) {
    const list = branchesByUser.get(row.user_id) ?? [];
    list.push(row.branch_id);
    branchesByUser.set(row.user_id, list);
  }

  const members: StaffMember[] = (profilesRes.data ?? [])
    .map((profile) => ({
      userId: profile.user_id,
      email: emails.get(profile.user_id) ?? "",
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

  return { members, branches, warning };
}

/** Invite a new staff account and assign its roles/branches atomically. */
export async function inviteStaffMember(input: StaffInviteInput): Promise<StaffMutationResult> {
  await requireOwner();

  const validation = validateStaffAccess(
    { roles: input.roles, branchIds: input.branchIds, isActive: true },
    { targetIsActiveOwner: false, hasOtherActiveOwner: false },
  );
  if (!validation.ok) return validation;

  const supabase = await createClient();
  const { data: branches, error: branchError } = await supabase
    .from("branches")
    .select("id")
    .in("id", validation.branchIds);
  if (branchError) return { ok: false, message: `Could not verify branches: ${branchError.message}` };
  if ((branches ?? []).length !== validation.branchIds.length) {
    return { ok: false, message: "One or more selected branches no longer exist." };
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Could not start the invite.",
    };
  }

  const fullName = input.fullName.trim();
  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(
    input.email.trim().toLowerCase(),
    {
      data: { full_name: fullName },
      redirectTo: `${publicEnv.siteUrl}/accept-invite`,
    },
  );
  if (inviteError || !invited.user) {
    return { ok: false, message: inviteErrorMessage(inviteError?.message) };
  }

  const userId = invited.user.id;
  const { error: accessError } = await supabase.rpc("set_staff_access", {
    p_user_id: userId,
    p_full_name: fullName,
    p_mobile: input.mobile.trim(),
    p_roles: validation.roles,
    p_branch_ids: validation.branchIds,
    p_is_active: true,
  });

  if (accessError) {
    // Roll back the Auth invite so a half-created account is not left behind.
    await admin.auth.admin.deleteUser(userId, false);
    return { ok: false, message: staffMutationErrorMessage(accessError.message) };
  }

  return { ok: true };
}

/** Update an existing staff member's profile, roles, branches and active state. */
export async function updateStaffAccess(input: StaffAccessInput): Promise<StaffMutationResult> {
  await requireOwner();

  if (!input.userId) return { ok: false, message: "Staff member not found." };

  const supabase = await createClient();
  const [activeProfilesRes, ownerRolesRes] = await Promise.all([
    supabase.from("staff_profiles").select("user_id").eq("is_active", true),
    supabase.from("staff_roles").select("user_id").eq("role", "owner"),
  ]);
  for (const result of [activeProfilesRes, ownerRolesRes]) {
    if (result.error) return { ok: false, message: `Could not check staff access: ${result.error.message}` };
  }

  const activeIds = new Set((activeProfilesRes.data ?? []).map((p) => p.user_id));
  const ownerRoles = ownerRolesRes.data ?? [];
  const targetIsActiveOwner =
    activeIds.has(input.userId) && ownerRoles.some((r) => r.user_id === input.userId);
  const hasOtherActiveOwner = ownerRoles.some(
    (r) => r.user_id !== input.userId && activeIds.has(r.user_id),
  );

  const validation = validateStaffAccess(
    { roles: input.roles, branchIds: input.branchIds, isActive: input.isActive },
    { targetIsActiveOwner, hasOtherActiveOwner },
  );
  if (!validation.ok) return validation;

  const { error } = await supabase.rpc("set_staff_access", {
    p_user_id: input.userId,
    p_full_name: input.fullName.trim(),
    p_mobile: input.mobile.trim(),
    p_roles: validation.roles,
    p_branch_ids: validation.branchIds,
    p_is_active: input.isActive,
  });
  if (error) return { ok: false, message: staffMutationErrorMessage(error.message) };

  return { ok: true };
}
