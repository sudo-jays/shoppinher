"use client";

import { useActionState } from "react";
import { ArrowLeft, LockKeyhole } from "lucide-react";

import {
  riderLoginAction,
  setupRiderPinAction,
  type RiderAuthActionState,
} from "@/lib/rider/actions";

const FIELD =
  "min-h-13 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30";
const LABEL = "text-sm font-medium text-foreground";

export function RiderLoginForm({
  riderId,
  fullName,
}: {
  riderId: string;
  fullName: string;
}) {
  const [state, formAction, isPending] = useActionState<RiderAuthActionState | null, FormData>(
    riderLoginAction,
    null,
  );
  return (
    <form action={formAction} className="flex min-w-0 flex-col gap-4">
      <input type="hidden" name="rider_id" value={riderId} />
      <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
        <p className="text-sm text-muted-foreground">Signing in as</p>
        <p className="mt-0.5 text-xl font-semibold">{fullName}</p>
      </div>
      {state?.error ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm font-medium text-destructive"
        >
          {state.error}
        </p>
      ) : null}
      <label className="flex min-w-0 flex-col gap-2">
        <span className={LABEL}>Enter your PIN</span>
        <input
          name="pin"
          type="password"
          inputMode="numeric"
          pattern="[0-9]*"
          minLength={4}
          maxLength={6}
          required
          autoComplete="off"
          autoFocus
          placeholder="••••"
          className={`${FIELD} text-center text-2xl tracking-[0.4em]`}
        />
      </label>
      <button
        type="submit"
        disabled={isPending}
        className="flex min-h-13 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
      >
        <LockKeyhole className="size-5" aria-hidden="true" />
        {isPending ? "Checking…" : "Open rider portal"}
      </button>
      <p className="text-center text-xs text-muted-foreground">
        Forgot your PIN? Ask the shop owner or staff to reset it for you.
      </p>
    </form>
  );
}

export function RiderSetupPinForm({
  riderId,
  fullName,
  backHref,
}: {
  riderId: string;
  fullName: string;
  backHref: string;
}) {
  const [state, formAction, isPending] = useActionState<RiderAuthActionState | null, FormData>(
    setupRiderPinAction,
    null,
  );
  return (
    <form action={formAction} className="flex min-w-0 flex-col gap-4">
      <input type="hidden" name="rider_id" value={riderId} />
      <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
        <p className="text-sm text-muted-foreground">First time signing in as</p>
        <p className="mt-0.5 text-xl font-semibold">{fullName}</p>
        <p className="mt-2 text-sm text-muted-foreground">
          Create a 4–6 digit PIN. To protect your account, enter the last 4 digits of the
          mobile number the shop has on your rider record.
        </p>
      </div>
      {state?.error ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm font-medium text-destructive"
        >
          {state.error}
        </p>
      ) : null}
      <label className="flex min-w-0 flex-col gap-1">
        <span className={LABEL}>Last 4 digits of your mobile number</span>
        <input
          name="mobile_last4"
          inputMode="numeric"
          pattern="[0-9]*"
          minLength={4}
          maxLength={4}
          required
          autoComplete="off"
          className={`${FIELD} text-center font-mono text-xl tracking-[0.3em]`}
        />
      </label>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="flex min-w-0 flex-col gap-1">
          <span className={LABEL}>Create PIN (4–6 digits)</span>
          <input
            name="pin"
            type="password"
            inputMode="numeric"
            pattern="[0-9]*"
            minLength={4}
            maxLength={6}
            required
            autoComplete="new-password"
            className={`${FIELD} text-center text-xl tracking-[0.3em]`}
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className={LABEL}>Confirm PIN</span>
          <input
            name="pin_confirm"
            type="password"
            inputMode="numeric"
            pattern="[0-9]*"
            minLength={4}
            maxLength={6}
            required
            autoComplete="new-password"
            className={`${FIELD} text-center text-xl tracking-[0.3em]`}
          />
        </label>
      </div>
      <button
        type="submit"
        disabled={isPending}
        className="min-h-13 w-full rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
      >
        {isPending ? "Creating PIN…" : "Create PIN & continue"}
      </button>
      <a
        href={backHref}
        className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-4 text-sm font-medium hover:bg-muted"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Choose another rider
      </a>
    </form>
  );
}
