import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { serverEnv } from "@/lib/env";
import { query } from "@/lib/db/server";
import { generateSessionToken, hashToken } from "@/lib/auth/session-token";

export const RIDER_SESSION_COOKIE = "shx_rider";
export const RIDER_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface RiderAuth {
  riderId: string;
  fullName: string;
  mobile: string | null;
  plateNo: string | null;
  photoPath: string | null;
}

function cookieIsSecure(): boolean {
  const riderUrl = serverEnv.riderUrl;
  return riderUrl.startsWith("https://") || serverEnv.siteUrl.startsWith("https://");
}

export const getRiderSession = cache(async (): Promise<RiderAuth | null> => {
  const cookieStore = await cookies();
  const token = cookieStore.get(RIDER_SESSION_COOKIE)?.value;
  if (!token) return null;

  const tokenHash = hashToken(token);
  const { rows } = await query<{
    rider_id: string;
    full_name: string;
    mobile: string | null;
    plate_no: string | null;
    photo_path: string | null;
    is_active: boolean;
    expires_at: Date | string;
  }>(
    `select rs.rider_id, r.full_name, r.mobile, r.plate_no, r.photo_path,
            r.is_active, rs.expires_at
       from rider_sessions rs
       join riders r on r.id = rs.rider_id
      where rs.token_hash = $1`,
    [tokenHash],
  );
  const row = rows[0];
  if (!row) return null;

  const expiresAt = new Date(row.expires_at).getTime();
  if (!row.is_active || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    await query(`delete from rider_sessions where token_hash = $1`, [tokenHash]).catch(
      () => undefined,
    );
    return null;
  }

  return {
    riderId: row.rider_id,
    fullName: row.full_name,
    mobile: row.mobile,
    plateNo: row.plate_no,
    photoPath: row.photo_path,
  };
});

export async function requireRider(): Promise<RiderAuth> {
  const session = await getRiderSession();
  if (!session) redirect("/rider");
  return session;
}

export async function createRiderSession(riderId: string): Promise<void> {
  const token = generateSessionToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + RIDER_SESSION_TTL_MS);

  await query(`delete from rider_sessions where expires_at <= now()`);
  await query(
    `insert into rider_sessions (token_hash, rider_id, expires_at)
     values ($1, $2, $3)`,
    [tokenHash, riderId, expiresAt],
  );

  const cookieStore = await cookies();
  cookieStore.set(RIDER_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: cookieIsSecure(),
    path: "/",
    expires: expiresAt,
  });
}

export async function destroyRiderSession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(RIDER_SESSION_COOKIE)?.value;
  if (token) {
    await query(`delete from rider_sessions where token_hash = $1`, [hashToken(token)]);
  }
  cookieStore.delete(RIDER_SESSION_COOKIE);
}
