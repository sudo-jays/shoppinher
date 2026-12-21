import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight, ShieldCheck } from "lucide-react";

import { PageNotice, firstParam } from "@/components/page-notice";
import { query } from "@/lib/db/server";
import { pinLockRemainingMinutes } from "@/lib/domain/rider";
import { serverEnv } from "@/lib/env";
import { getRiderSession } from "@/lib/rider/session";
import { RiderLoginForm, RiderSetupPinForm } from "./rider-login-forms";

export const instant = false;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface RiderOption {
  id: string;
  full_name: string;
  plate_no: string | null;
  pin_set: boolean;
  pin_locked_until: Date | string | null;
}

export default async function RiderLoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getRiderSession();
  if (session) redirect("/rider/home");

  const params = await searchParams;
  const selectedId =
    typeof params.rider === "string" && UUID_RE.test(params.rider) ? params.rider : null;

  const { rows: riders } = await query<RiderOption>(
    `select id, full_name, plate_no, (pin_hash is not null) as pin_set, pin_locked_until
       from riders
      where is_active
      order by full_name`,
  );
  const selected = selectedId ? riders.find((rider) => rider.id === selectedId) ?? null : null;
  const lockMinutes = selected ? pinLockRemainingMinutes(selected.pin_locked_until) : 0;
  const backHref = "/rider";

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-lg flex-col gap-5 bg-surface px-4 py-8">
      <div className="text-center">
        <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-brand-gradient text-white shadow-sm">
          <ShieldCheck className="size-6" aria-hidden="true" />
        </span>
        <p className="mt-3 text-xs font-semibold uppercase tracking-[0.18em] text-brand-plum">
          Shoppinher riders
        </p>
        <h1 className="mt-1 font-heading text-3xl font-semibold tracking-tight">
          {selected ? "Enter your PIN" : "Who is delivering?"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {selected
            ? "No account or email needed — just your PIN."
            : "Select your name to open your deliveries, scan pickups and remit cash."}
        </p>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      {selected ? (
        <>
          {!selected.pin_set ? (
            <RiderSetupPinForm
              riderId={selected.id}
              fullName={selected.full_name}
              backHref={backHref}
            />
          ) : lockMinutes > 0 ? (
            <div className="flex flex-col gap-3 rounded-2xl border border-warning/40 bg-warning/5 p-4 text-sm text-warning">
              <p className="font-semibold">
                {selected.full_name}&apos;s PIN is locked for about {lockMinutes} more minute(s).
              </p>
              <p>
                Wait for the lock to expire, or ask the shop owner to reset the PIN from the
                Admin portal.
              </p>
              <Link
                href={backHref}
                className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border bg-background px-4 text-sm font-medium text-foreground"
              >
                Choose another rider
              </Link>
            </div>
          ) : (
            <>
              <RiderLoginForm riderId={selected.id} fullName={selected.full_name} />
              <Link
                href={backHref}
                className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border bg-background px-4 text-sm font-medium hover:bg-muted"
              >
                Choose another rider
              </Link>
            </>
          )}
        </>
      ) : (
        <div className="flex flex-col gap-2.5">
          {selectedId ? (
            <p
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
            >
              That rider is not available. Choose your name below or ask shop staff.
            </p>
          ) : null}
          {riders.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
              No active riders yet. Ask shop staff to add riders in the Admin portal.
            </div>
          ) : (
            riders.map((rider) => (
              <Link
                key={rider.id}
                href={`/rider?rider=${rider.id}`}
                className="flex min-h-16 items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-sm transition-colors hover:bg-secondary active:bg-secondary"
              >
                <span className="min-w-0">
                  <span className="block truncate text-base font-semibold">
                    {rider.full_name}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {rider.plate_no ?? "No plate on record"}
                    {!rider.pin_set ? " · First time — create PIN" : ""}
                  </span>
                </span>
                <ChevronRight className="size-5 shrink-0 text-brand-plum" aria-hidden="true" />
              </Link>
            ))
          )}
          <p className="mt-2 text-center text-xs text-muted-foreground">
            Staff?{" "}
            <a
              href={`${serverEnv.siteUrl.replace(/\/$/, "")}/login`}
              className="text-brand-plum underline-offset-4 hover:underline"
            >
              Sign in to the staff portal
            </a>
          </p>
        </div>
      )}
    </main>
  );
}
