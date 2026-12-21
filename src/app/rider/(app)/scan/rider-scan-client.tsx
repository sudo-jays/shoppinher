"use client";

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { AlertTriangle, ScanLine } from "lucide-react";

import { ScanCamera } from "@/components/scan-camera";
import {
  riderConfirmClaimAction,
  riderScanAction,
  type RiderScanState,
} from "@/lib/rider/actions";

export function RiderScanClient() {
  const [state, formAction, isPending] = useActionState<RiderScanState | null, FormData>(
    riderScanAction,
    null,
  );
  const [claimState, claimAction, claimPending] = useActionState<
    RiderScanState | null,
    FormData
  >(riderConfirmClaimAction, null);
  const [code, setCode] = useState("");
  const [isTransitioning, startTransition] = useTransition();

  function submitCode(raw: string) {
    const value = raw.trim();
    if (!value) return;
    const data = new FormData();
    data.set("code", value);
    startTransition(() => {
      formAction(data);
    });
  }

  const busy = isPending || isTransitioning || claimPending;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <ScanLine className="size-5 text-brand-plum" aria-hidden="true" />
          Scan order or DL stub
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Scan the QR on the order tag or delivery form, or type the code below.
        </p>
        <div className="mt-3">
          <ScanCamera
            onScan={(scanned) => {
              setCode(scanned);
              submitCode(scanned);
            }}
            paused={busy}
          />
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submitCode(code);
          }}
          className="mt-3 flex min-w-0 flex-col gap-2"
        >
          <label htmlFor="rider-scan-code" className="text-xs font-medium text-muted-foreground">
            Or enter code
          </label>
          <div className="flex min-w-0 gap-2">
            <input
              id="rider-scan-code"
              name="code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              placeholder="SH-… or DL-…"
              className="min-h-13 min-w-0 flex-1 rounded-xl border border-input bg-background px-3 font-mono text-base uppercase"
            />
            <button
              type="submit"
              disabled={busy}
              className="min-h-13 shrink-0 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
            >
              {busy ? "Checking…" : "Open"}
            </button>
          </div>
        </form>
      </div>

      {state?.error ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-3 text-sm font-medium text-destructive"
        >
          {state.error}
        </p>
      ) : null}

      {state?.caution ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border-2 border-warning/60 bg-warning/5 p-4 text-sm"
        >
          <p className="flex items-start gap-2 font-semibold text-warning">
            <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
            Confirm with staff first
          </p>
          <p className="text-foreground">
            <span className="font-mono font-semibold">{state.caution.orderNo}</span> —{" "}
            {state.caution.message}
          </p>
          <form action={claimAction} className="flex flex-col gap-3">
            <input type="hidden" name="order_id" value={state.caution.orderId} />
            <label className="flex items-start gap-3 rounded-xl border border-warning/40 bg-background p-3">
              <input
                type="checkbox"
                name="confirm"
                required
                className="mt-0.5 size-5 shrink-0 accent-primary"
              />
              <span className="text-sm">
                I confirmed with staff that I can take this delivery.
              </span>
            </label>
            {claimState?.error ? (
              <p role="alert" className="text-sm font-medium text-destructive">
                {claimState.error}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={claimPending}
              className="min-h-13 w-full rounded-xl bg-primary px-4 text-base font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
            >
              {claimPending ? "Assigning…" : "Assign to me"}
            </button>
          </form>
          <Link
            href="/rider/deliveries"
            className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border bg-background px-4 text-sm font-medium hover:bg-muted"
          >
            Cancel
          </Link>
        </div>
      ) : null}
    </div>
  );
}

