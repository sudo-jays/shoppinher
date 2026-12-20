"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/db/server";
import { defaultHomePath, safeNextPath } from "@/lib/domain/roles";
import { WORKING_BRANCH_COOKIE, requireStaff } from "@/lib/auth/session";

export type SignInState = { error?: string; email?: string };

const signInSchema = z.object({
  email: z.email("Enter a valid email address."),
  password: z.string().min(1, "Enter your password."),
});

export async function signIn(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const parsed = signInSchema.safeParse({
    email: String(formData.get("email") ?? "").trim().toLowerCase(),
    password: String(formData.get("password") ?? ""),
  });
  const email = String(formData.get("email") ?? "");
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check your details.", email };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    return { error: "Wrong email or password.", email };
  }

  const next = safeNextPath(String(formData.get("next") ?? ""));
  redirect(next ? `/select-branch?next=${encodeURIComponent(next)}` : "/select-branch");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

export async function selectBranch(formData: FormData) {
  const ctx = await requireStaff();
  const branchId = String(formData.get("branchId") ?? "");
  if (!ctx.branches.some((b) => b.id === branchId)) {
    redirect("/select-branch");
  }

  (await cookies()).set(WORKING_BRANCH_COOKIE, branchId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 180,
  });

  redirect(safeNextPath(String(formData.get("next") ?? "")) ?? defaultHomePath(ctx.roles));
}
