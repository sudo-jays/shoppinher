"use client";

import { useRef } from "react";
import { RotateCcw, ScanLine, X } from "lucide-react";

import { riderStartDeliveryAction, riderUndoPickupAction } from "@/lib/rider/actions";

export function RiderPickupConfirmForm({ orderId }: { orderId: string }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        onClick={() => dialogRef.current?.showModal()}
        className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground hover:bg-primary-hover"
      >
        <ScanLine className="size-5" aria-hidden="true" />
        Confirm pickup — start delivery
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby="rider-pickup-dialog-title"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/40"
        onClose={() => undefined}
        onClick={(event) => {
          if (event.target === dialogRef.current) dialogRef.current?.close();
        }}
      >
        <form action={riderStartDeliveryAction} className="flex flex-col gap-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <h2 id="rider-pickup-dialog-title" className="text-lg font-semibold">
              Confirm pickup?
            </h2>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="Close dialog"
              className="flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
          <p className="text-sm text-muted-foreground">
            This marks the order <strong>Out for delivery</strong> and snapshots any remaining
            balance as cash to collect. Only pick up when you have the order in hand. If you tap
            this by mistake, use <strong>Undo pickup</strong> before attaching delivery proof.
          </p>
          <input type="hidden" name="order_id" value={orderId} />
          <input type="hidden" name="confirm_pickup" value="yes" />
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="min-h-11 rounded-xl border border-border px-4 text-sm font-medium hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-11 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
            >
              Yes, confirm pickup
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}

export function RiderUndoPickupForm({ orderId }: { orderId: string }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        onClick={() => dialogRef.current?.showModal()}
        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-semibold text-muted-foreground hover:bg-secondary hover:text-foreground"
      >
        <RotateCcw className="size-4" aria-hidden="true" />
        Undo pickup (accidental tap)
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby="rider-undo-pickup-dialog-title"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/40"
        onClick={(event) => {
          if (event.target === dialogRef.current) dialogRef.current?.close();
        }}
      >
        <form action={riderUndoPickupAction} className="flex flex-col gap-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <h2 id="rider-undo-pickup-dialog-title" className="text-lg font-semibold">
              Undo pickup?
            </h2>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="Close dialog"
              className="flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
          <p className="text-sm text-muted-foreground">
            This returns the order to <strong>Ready</strong> and clears the dispatch timestamp.
            Allowed only before delivery proof, collected cash or remittance is recorded.
          </p>
          <input type="hidden" name="order_id" value={orderId} />
          <input type="hidden" name="confirm_undo" value="yes" />
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="min-h-11 rounded-xl border border-border px-4 text-sm font-medium hover:bg-muted"
            >
              Keep out for delivery
            </button>
            <button
              type="submit"
              className="min-h-11 rounded-xl bg-destructive px-4 text-sm font-semibold text-white hover:bg-destructive/90"
            >
              Yes, undo pickup
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
