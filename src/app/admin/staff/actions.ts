"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireOwner } from "@/lib/auth/session";
import { inviteStaffMember, updateStaffAccess } from "@/lib/admin/staff-data";

export type StaffFormState = { error?: string; success?: string };

const nameSchema = z
  .string()
  .min(1, "Enter the staff member's name.")
  .max(120, "Name is too long.");
const mobileSchema = z.string().max(40, "Mobile number is too long.");
const emailSchema = z.email("Enter a valid email address.");

function parseProfileFields(formData: FormData) {
  const fullName = String(formData.get("fullName") ?? "").trim();
  const mobile = String(formData.get("mobile") ?? "").trim();
  const name = nameSchema.safeParse(fullName);
  if (!name.success) return { ok: false as const, message: name.error.issues[0]?.message ?? "Check the name." };
  const mobileParsed = mobileSchema.safeParse(mobile);
  if (!mobileParsed.success) {
    return { ok: false as const, message: mobileParsed.error.issues[0]?.message ?? "Check the mobile number." };
  }
  return { ok: true as const, fullName: name.data, mobile: mobileParsed.data };
}

export async function inviteStaffAction(
  _prev: StaffFormState,
  formData: FormData,
): Promise<StaffFormState> {
  await requireOwner();

  const emailParsed = emailSchema.safeParse(
    String(formData.get("email") ?? "").trim().toLowerCase(),
  );
  if (!emailParsed.success) {
    return { error: emailParsed.error.issues[0]?.message ?? "Enter a valid email address." };
  }

  const profile = parseProfileFields(formData);
  if (!profile.ok) return { error: profile.message };

  const result = await inviteStaffMember({
    email: emailParsed.data,
    fullName: profile.fullName,
    mobile: profile.mobile,
    roles: formData.getAll("roles").map(String),
    branchIds: formData.getAll("branchIds").map(String),
  });
  if (!result.ok) return { error: result.message };

  revalidatePath("/admin/staff");
  return { success: `Invite sent to ${emailParsed.data}.` };
}

export async function updateStaffAction(
  _prev: StaffFormState,
  formData: FormData,
): Promise<StaffFormState> {
  await requireOwner();

  const userId = String(formData.get("userId") ?? "");
  if (!userId) return { error: "Staff member not found." };

  const profile = parseProfileFields(formData);
  if (!profile.ok) return { error: profile.message };

  const result = await updateStaffAccess({
    userId,
    fullName: profile.fullName,
    mobile: profile.mobile,
    roles: formData.getAll("roles").map(String),
    branchIds: formData.getAll("branchIds").map(String),
    isActive: formData.get("isActive") === "on",
  });
  if (!result.ok) return { error: result.message };

  revalidatePath("/admin/staff");
  return { success: "Staff access saved." };
}
