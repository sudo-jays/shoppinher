import "server-only";

import { withTransaction } from "@/lib/db/server";
import { hashOpaqueToken } from "@/lib/auth/session-token";
import { hashPassword } from "@/lib/auth/password";

export type AcceptInviteResult =
  | { ok: true; userId: string }
  | { ok: false; message: string };

export async function acceptStaffInvite(
  token: string,
  password: string,
): Promise<AcceptInviteResult> {
  return withTransaction(async (client) => {
    const inviteResult = await client.query<{ id: string; user_id: string }>(
      `select i.id, i.user_id
       from public.staff_invites i
       join public.staff_profiles p on p.user_id = i.user_id
       where i.token_hash = $1
         and i.used_at is null
         and i.expires_at > now()
         and p.is_active`,
      [hashOpaqueToken(token)],
    );
    const invite = inviteResult.rows[0];
    if (!invite) {
      return {
        ok: false,
        message: "This invite link is invalid or has expired. Ask the owner to send a new invite.",
      };
    }

    const passwordHash = await hashPassword(password);
    await client.query(
      "update public.staff_profiles set password_hash = $2 where user_id = $1",
      [invite.user_id, passwordHash],
    );
    await client.query(
      "update public.staff_invites set used_at = now() where user_id = $1 and used_at is null",
      [invite.user_id],
    );

    return { ok: true, userId: invite.user_id };
  });
}
