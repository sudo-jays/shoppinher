import { createHash, randomBytes } from "node:crypto";

export const SESSION_COOKIE = "shx_session";
export const BRANCH_COOKIE = "shx_branch";

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const BRANCH_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
export const INVITE_TTL_MS = 48 * 60 * 60 * 1000;

/** Opaque session cookie token (>= 128 bits, URL-safe). */
export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Opaque single-use invite token (>= 128 bits, URL-safe). */
export function generateInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

/** SHA-256 hex digest stored in staff_sessions.token_hash / staff_invites.token_hash. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}
