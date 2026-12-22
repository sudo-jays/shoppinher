import Image from "next/image";
import { BackButton } from "@/components/back-button";
import { redirect } from "next/navigation";

import { getSession } from "@/lib/auth/session";
import { LoginForm } from "./login-form";

export const instant = false;

const NOTICES: Record<string, string> = {
  invite_accepted: "Your password is set. Sign in to continue.",
  logged_out: "You have been signed out.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; next?: string }>;
}) {
  const session = await getSession();
  if (session) redirect("/select-branch");

  const params = await searchParams;
  const notice = params.notice ? NOTICES[params.notice] : undefined;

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
              Staff sign in
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Shoppinher back office &amp; staff portal
            </p>
          </div>

          <div className="mt-6 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
            {notice ? (
              <p
                role="status"
                className="mb-4 rounded-lg border border-success/30 bg-success/5 px-3 py-2 text-sm text-success"
              >
                {notice}
              </p>
            ) : null}
            <LoginForm />
          </div>

          <p className="mt-4 text-center text-xs text-muted-foreground">
            Forgot your password? Ask an owner to create a password reset link from Staff &amp;
            access.
          </p>

          <div className="mt-5 text-center text-sm">
            <BackButton href="/" label="Storefront" className="mt-2" />
          </div>
        </div>
      </section>
    </main>
  );
}
