import "server-only";

import { cookies } from "next/headers";
import { query } from "@/lib/db/server";
import {
  STAFF_SESSION_COOKIE,
  STAFF_SESSION_MAX_AGE_SECONDS,
  createOpaqueToken,
  hashOpaqueToken,
} from "@/lib/auth/session-token";

export async function createSessionForUser(userId: string): Promise<void> {
  const token = createOpaqueToken();
  const tokenHash = hashOpaqueToken(token);

  await query("delete from public.staff_sessions where expires_at <= now()");
  await query(
    `insert into public.staff_sessions (token_hash, user_id, expires_at)
     values ($1, $2, now() + ($3 * interval '1 second'))`,
    [tokenHash, userId, STAFF_SESSION_MAX_AGE_SECONDS],
  );

  (await cookies()).set(STAFF_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: STAFF_SESSION_MAX_AGE_SECONDS,
  });
}

export async function clearSession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(STAFF_SESSION_COOKIE)?.value;
  if (token) {
    await query("delete from public.staff_sessions where token_hash = $1", [hashOpaqueToken(token)]);
  }
  cookieStore.delete(STAFF_SESSION_COOKIE);
}
