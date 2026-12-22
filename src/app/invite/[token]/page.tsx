import Image from "next/image";
import Link from "next/link";

import { query } from "@/lib/db/server";
import { hashToken } from "@/lib/auth/session-token";
import { AcceptInviteForm } from "./accept-invite-form";

export const instant = false;

export default async function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const { rows } = await query<{
    email: string;
    full_name: string;
    is_active: boolean;
    used_at: Date | string | null;
    has_password: boolean;
  }>(
    `select sp.email, sp.full_name, sp.is_active, si.used_at,
            (sp.password_hash is not null) as has_password
     from staff_invites si
     join staff_profiles sp on sp.user_id = si.user_id
     where si.token_hash = $1 and si.expires_at > now()`,
    [hashToken(token)],
  );
  const invite = rows[0];
  const valid = Boolean(invite && !invite.used_at && invite.is_active);
  const isReset = Boolean(invite?.has_password);

  return (
    <main className="flex flex-1 flex-col bg-background">
      <div aria-hidden="true" className="h-1 w-full bg-brand-gradient" />
      <section className="flex flex-1 items-center justify-center px-4 py-10 sm:py-16">
        <div className="w-full max-w-sm">
          <div className="flex flex-col items-center text-center">
            <div className="rounded-full bg-brand-gradient p-[3px] shadow-sm">
              <div className="rounded-full bg-white p-1">
                <Image
                  src="/brand/shoppinher-logo.jpg"
                  alt=""
                  width={96}
                  height={96}
                  unoptimized
                  priority
                  className="size-14 rounded-full object-cover"
                />
              </div>
            </div>
            <h1 className="mt-4 font-heading text-2xl font-semibold tracking-tight">
              {isReset ? "Reset your password" : "Accept your invite"}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {isReset
                ? "Choose a new password for your Shoppinher staff account."
                : "Set your password to activate your Shoppinher staff account."}
            </p>
          </div>

          <div className="mt-6 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
            {valid && invite ? (
              <AcceptInviteForm
                token={token}
                email={invite.email}
                fullName={invite.full_name}
                mode={isReset ? "reset" : "invite"}
              />
            ) : (
              <div className="flex flex-col gap-3 text-center">
                <p className="font-medium">This invite link is invalid or has expired.</p>
                <p className="text-sm text-muted-foreground">
                  Ask an owner to send you a new invite or password reset link.
                </p>
                <Link
                  href="/login"
                  className="text-sm text-brand-plum underline-offset-4 hover:underline"
                >
                  Go to sign in
                </Link>
              </div>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
