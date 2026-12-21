/** Pure public-storefront security helpers: OTP hashing, signed device cookies, IP extraction. */

import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

export const OTP_LENGTH = 6;
export const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_RESEND_MS = 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_MAX_PER_HOUR = 5;
export const VERIFIED_EMAIL_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function generateOtpCode(randomIntFn: (min: number, max: number) => number = randomInt): string {
  return String(randomIntFn(0, 1_000_000)).padStart(OTP_LENGTH, "0");
}

export function isValidOtpFormat(code: string): boolean {
  return /^\d{6}$/.test(code.trim());
}

/** HMAC-SHA256 hex digest stored in email_verifications.code_hash. */
export function hashOtp(code: string, secret: string): string {
  return createHmac("sha256", secret).update(code.trim(), "utf8").digest("hex");
}

export function otpMatches(code: string, expectedHash: string, secret: string): boolean {
  const actual = Buffer.from(hashOtp(code, secret), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

function sign(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value, "utf8").digest("base64url");
}

/** Signed 30-day verified-email device cookie value. */
export function signVerifiedEmail(email: string, expiresAtMs: number, secret: string): string {
  const payload = Buffer.from(`${email.trim().toLowerCase()}|${Math.trunc(expiresAtMs)}`).toString(
    "base64url",
  );
  return `${payload}.${sign(payload, secret)}`;
}

export function verifyVerifiedEmailCookie(
  cookieValue: string | null | undefined,
  secret: string,
  nowMs: number = Date.now(),
): string | null {
  if (!cookieValue) return null;
  const [payload, signature] = cookieValue.split(".");
  if (!payload || !signature) return null;
  const expected = sign(payload, secret);
  const actualBuf = Buffer.from(signature);
  const expectedBuf = Buffer.from(expected);
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    return null;
  }
  let decoded: string;
  try {
    decoded = Buffer.from(payload, "base64url").toString("utf8");
  } catch {
    return null;
  }
  const [email, expiresText] = decoded.split("|");
  const expiresAt = Number(expiresText);
  if (!email || !Number.isFinite(expiresAt) || expiresAt <= nowMs) return null;
  return email.toLowerCase();
}

/** Extract the client IP from proxy headers (first X-Forwarded-For entry). */
export function pickClientIp(forwardedFor: string | null | undefined): string {
  const first = (forwardedFor ?? "").split(",")[0]?.trim() ?? "";
  if (!first) return "unknown";
  return first.slice(0, 64);
}

export function rateLimitIpKey(scope: string, ip: string): string {
  return `${scope}:ip:${ip || "unknown"}`;
}

export function rateLimitEmailKey(scope: string, email: string): string {
  return `${scope}:email:${email.trim().toLowerCase()}`;
}
