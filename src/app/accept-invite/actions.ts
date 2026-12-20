"use server";

import { redirect } from "next/navigation";
import { acceptStaffInvite } from "@/lib/auth/invites";
import { createSessionForUser } from "@/lib/auth/session-store";

export type AcceptInviteState = { error?: string };

export async function acceptInviteAction(
  _prev: AcceptInviteState,
  formData: FormData,
): Promise<AcceptInviteState> {
  const token = String(formData.get("token") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");

  if (!token) return { error: "This invite link is missing its token." };
  if (password.length < 8) return { error: "Use at least 8 characters." };
  if (password !== confirm) return { error: "Passwords do not match." };

  const result = await acceptStaffInvite(token, password);
  if (!result.ok) return { error: result.message };

  await createSessionForUser(result.userId);
  redirect("/select-branch");
}
