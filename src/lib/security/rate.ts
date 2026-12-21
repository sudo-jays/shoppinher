import "server-only";

import { headers } from "next/headers";

import { query } from "@/lib/db/server";
import { pickClientIp } from "@/lib/domain/security";
import { serverEnv } from "@/lib/env";

/** Client IP from reverse-proxy headers (fallback: unknown). */
export async function clientIp(): Promise<string> {
  const headerStore = await headers();
  return pickClientIp(
    headerStore.get("x-forwarded-for") ??
      headerStore.get("cf-connecting-ip") ??
      headerStore.get("x-real-ip"),
  );
}

export async function userAgent(): Promise<string> {
  const headerStore = await headers();
  return (headerStore.get("user-agent") ?? "").slice(0, 300);
}

/** DB-backed fixed-window rate limit. Returns true when the hit is allowed. */
export async function rateLimit(
  bucket: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  try {
    const { rows } = await query<{ allowed: boolean }>(
      `select public.hit_rate_limit($1, $2, $3) as allowed`,
      [bucket, limit, windowSeconds],
    );
    return Boolean(rows[0]?.allowed);
  } catch {
    // Fail closed for public endpoints: never allow traffic when the limiter is unavailable.
    return false;
  }
}

export interface TurnstileResult {
  ok: boolean;
  configured: boolean;
  error?: string;
}

/**
 * Verify a Cloudflare Turnstile token when keys are configured. Without keys
 * the app relies on DB rate limits (documented prerequisite, no faking).
 */
export async function verifyTurnstile(
  token: string | null | undefined,
  ip: string,
): Promise<TurnstileResult> {
  const secret = serverEnv.turnstileSecretKey;
  if (!secret) return { ok: true, configured: false };
  const responseToken = (token ?? "").trim();
  if (!responseToken) {
    return { ok: false, configured: true, error: "Complete the human verification challenge." };
  }
  try {
    const form = new FormData();
    form.set("secret", secret);
    form.set("response", responseToken);
    if (ip && ip !== "unknown") form.set("remoteip", ip);
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(8000),
    });
    const data = (await response.json()) as { success?: boolean };
    if (data.success) return { ok: true, configured: true };
    return {
      ok: false,
      configured: true,
      error: "Human verification failed. Please refresh and try again.",
    };
  } catch {
    return {
      ok: false,
      configured: true,
      error: "Human verification is temporarily unavailable. Please try again.",
    };
  }
}
