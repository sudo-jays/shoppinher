import "server-only";

import { query } from "@/lib/db/server";
import { normalizeCheckoutEmail } from "@/lib/domain/checkout";
import { generateOtpCode, hashOtp, isValidOtpFormat, otpMatches } from "@/lib/domain/security";
import { serverEnv } from "@/lib/env";

export type OtpPurpose = "checkout" | "find_orders";

export interface OtpResult {
  ok: boolean;
  error?: string;
  retryAfterSeconds?: number;
}

export async function requestEmailOtp(input: {
  email: string;
  purpose: OtpPurpose;
  ip: string;
  userAgent: string;
}): Promise<OtpResult> {
  const email = normalizeCheckoutEmail(input.email);
  if (!email) return { ok: false, error: "Enter a valid email address." };
  if (!serverEnv.smtpConfigured) {
    return {
      ok: false,
      error:
        "Email verification is temporarily unavailable because the shop's email service is not configured yet. Please message us on Facebook and we will help you order.",
    };
  }

  const recent = await query<{ created_at: Date | string }>(
    `select created_at from public.email_verifications
      where lower(email) = $1 and purpose = $2 and verified_at is null
      order by created_at desc limit 1`,
    [email, input.purpose],
  );
  if (recent.rows[0]) {
    const created = new Date(recent.rows[0].created_at).getTime();
    const waitMs = created + 60_000 - Date.now();
    if (waitMs > 0) {
      const seconds = Math.ceil(waitMs / 1000);
      return {
        ok: false,
        error: `Please wait ${seconds} second${seconds === 1 ? "" : "s"} before requesting another code.`,
        retryAfterSeconds: seconds,
      };
    }
  }

  const ipEmail = await query<{ allowed: boolean }>(
    `select public.hit_rate_limit($1, 5, 3600) as allowed`,
    [`otp:hour:email:${email}`, 5, 3600],
  );
  if (!ipEmail.rows[0]?.allowed) {
    return { ok: false, error: "Too many verification codes requested. Please try again later." };
  }
  const ipLimit = await query<{ allowed: boolean }>(
    `select public.hit_rate_limit($1, 5, 3600) as allowed`,
    [`otp:hour:ip:${input.ip || "unknown"}`, 5, 3600],
  );
  if (!ipLimit.rows[0]?.allowed) {
    return { ok: false, error: "Too many verification codes requested. Please try again later." };
  }

  const finalCode = generateOtpCode();
  const codeHash = hashOtp(finalCode, serverEnv.otpSecret);
  await query(
    `insert into public.email_verifications (email, code_hash, purpose, expires_at, ip, user_agent)
     values ($1, $2, $3, now() + interval '10 minutes', $4, $5)`,
    [email, codeHash, input.purpose, input.ip.slice(0, 100), input.userAgent.slice(0, 300)],
  );
  const queued = await query<{ id: string | null }>(
    `select public.enqueue_email($1, 'otp', $2::jsonb, null) as id`,
    [
      email,
      JSON.stringify({
        code: finalCode,
        expires_minutes: 10,
        purpose: input.purpose,
        email,
      }),
    ],
  );
  if (!queued.rows[0]?.id) {
    return {
      ok: false,
      error: "Email verification is temporarily unavailable. Please try again later.",
    };
  }
  return { ok: true };
}

export async function verifyEmailOtp(input: {
  email: string;
  code: string;
  purpose: OtpPurpose;
  ip: string;
}): Promise<OtpResult> {
  const email = normalizeCheckoutEmail(input.email);
  const code = input.code.trim();
  if (!email) return { ok: false, error: "Enter a valid email address." };
  if (!isValidOtpFormat(code)) return { ok: false, error: "Enter the 6-digit code." };

  const ipLimit = await query<{ allowed: boolean }>(
    `select public.hit_rate_limit($1, 20, 600) as allowed`,
    [`otp:verify:ip:${input.ip || "unknown"}`, 20, 600],
  );
  if (!ipLimit.rows[0]?.allowed) {
    return { ok: false, error: "Too many attempts. Please wait a few minutes and try again." };
  }

  const result = await query<{
    id: string;
    code_hash: string;
    attempts: number;
    expires_at: Date | string;
  }>(
    `select id, code_hash, attempts, expires_at
       from public.email_verifications
      where lower(email) = $1 and purpose = $2 and verified_at is null
      order by created_at desc limit 1`,
    [email, input.purpose],
  );
  const row = result.rows[0];
  if (!row) return { ok: false, error: "Request a verification code first." };
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    return { ok: false, error: "That code has expired. Request a new code." };
  }
  if (row.attempts >= 5) {
    return { ok: false, error: "Too many incorrect attempts. Request a new code." };
  }
  if (!otpMatches(code, row.code_hash, serverEnv.otpSecret)) {
    const nextAttempts = row.attempts + 1;
    await query(`update public.email_verifications set attempts = $2 where id = $1`, [
      row.id,
      nextAttempts,
    ]);
    const left = Math.max(0, 5 - nextAttempts);
    return {
      ok: false,
      error:
        left > 0
          ? `Incorrect code. ${left} attempt${left === 1 ? "" : "s"} left.`
          : "Too many incorrect attempts. Request a new code.",
    };
  }
  await query(`update public.email_verifications set verified_at = now() where id = $1`, [row.id]);
  return { ok: true };
}
