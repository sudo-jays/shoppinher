import "server-only";

import { cookies } from "next/headers";

import {
  VERIFIED_EMAIL_TTL_MS,
  signVerifiedEmail,
  verifyVerifiedEmailCookie,
} from "@/lib/domain/security";
import { serverEnv } from "@/lib/env";

export const VERIFIED_EMAIL_COOKIE = "shx_verified_email";

function secureCookie(): boolean {
  return serverEnv.siteUrl.startsWith("https://");
}

/** Read the verified customer email (30-day signed device cookie), if valid. */
export async function readVerifiedEmail(): Promise<string | null> {
  const store = await cookies();
  return verifyVerifiedEmailCookie(store.get(VERIFIED_EMAIL_COOKIE)?.value, serverEnv.otpSecret);
}

export async function setVerifiedEmailCookie(email: string): Promise<void> {
  const expiresAt = Date.now() + VERIFIED_EMAIL_TTL_MS;
  const store = await cookies();
  store.set(VERIFIED_EMAIL_COOKIE, signVerifiedEmail(email, expiresAt, serverEnv.otpSecret), {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookie(),
    path: "/",
    maxAge: Math.floor(VERIFIED_EMAIL_TTL_MS / 1000),
  });
}

export function emailMatchesVerifiedCookie(
  email: string,
  verifiedEmail: string | null,
): boolean {
  return Boolean(verifiedEmail && verifiedEmail.toLowerCase() === email.trim().toLowerCase());
}
