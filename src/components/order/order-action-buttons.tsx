"use client";

import { useRef, useState } from "react";
import { X } from "lucide-react";

import {
  statusActionRequiresConfirm,
  type OrderStatus,
  type StatusAction,
} from "@/lib/domain/statusGates";
import { setOrderStatusAction } from "@/lib/orders/actions";
import { cn } from "@/lib/utils";

function buttonClass(action: StatusAction): string {
  if (action.to === "cancelled") {
    return "min-h-11 rounded-xl border border-destructive/40 bg-destructive/5 px-4 text-sm font-semibold text-destructive hover:bg-destructive/10";
  }
  if (action.variant === "default") {
    return "min-h-11 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover";
  }
  return "min-h-11 rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-muted";
}

function confirmDescription(fromStatus: OrderStatus, action: StatusAction): string {
  if (action.to === "cancelled") {
    return "Cancelling releases capacity. Refunds are recorded separately as negative payments.";
  }
  if (action.to === "in_production" && fromStatus === "ready") {
    return "Undo Ready returns this order to In production and reverses the recipe materials / counted add-ons consumed for Ready.";
  }
  if (action.to === "ready") {
    return "Mark Ready consumes recipe materials and counted add-ons. Use Undo Ready later if this was a misclick.";
  }
  if (action.to === "out_for_delivery") {
    return "Dispatch marks this delivery Out for delivery and snapshots any remaining balance as COD.";
  }
  if (action.to === "completed") {
    return fromStatus === "ready"
      ? "Complete pickup closes this order as handed over to the customer."
      : "Mark delivered closes this delivery as received by the recipient.";
  }
  return "Confirm this status change.";
}

/**
 * Top action group for non-production transitions. High-impact actions
 * (Mark Ready, Out for delivery, Complete/Delivered, Cancel, Undo Ready,
 * overrides) open an accessible native dialog; cancellations/overrides require
 * a reason field.
 */
export function OrderActionButtons({
  orderId,
  returnTo,
  fromStatus,
  actions,
}: {
  orderId: string;
  returnTo: string;
  fromStatus: OrderStatus;
  actions: StatusAction[];
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<StatusAction | null>(null);

  function openDialog(action: StatusAction) {
    setSelected(action);
    requestAnimationFrame(() => dialogRef.current?.showModal());
  }

  function closeDialog() {
    dialogRef.current?.close();
    setSelected(null);
  }

  const actionable = actions.filter((action) => !(action.blockedBy && !action.canOverride));
  if (actionable.length === 0) return null;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {actionable.map((action) =>
          statusActionRequiresConfirm(fromStatus, action) ? (
            <button
              key={action.to}
              type="button"
              onClick={() => openDialog(action)}
              className={buttonClass(action)}
            >
              {action.label}
            </button>
          ) : (
            <form key={action.to} action={setOrderStatusAction}>
              <input type="hidden" name="order_id" value={orderId} />
              <input type="hidden" name="return_to" value={returnTo} />
              <input type="hidden" name="to" value={action.to} />
              <button type="submit" className={buttonClass(action)}>
                {action.label}
              </button>
            </form>
          ),
        )}
      </div>

      <dialog
        ref={dialogRef}
        aria-labelledby="order-action-dialog-title"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/40"
        onClose={() => setSelected(null)}
        onClick={(event) => {
          if (event.target === dialogRef.current) closeDialog();
        }}
      >
        {selected ? (
          <form
            action={setOrderStatusAction}
            onSubmit={() => {
              requestAnimationFrame(() => dialogRef.current?.close());
            }}
            className="flex flex-col gap-4 p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <h2 id="order-action-dialog-title" className="text-lg font-semibold">
                {selected.to === "cancelled"
                  ? "Cancel this order?"
                  : `Confirm ${selected.label.toLowerCase()}`}
              </h2>
              <button
                type="button"
                onClick={closeDialog}
                aria-label="Close dialog"
                className="flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>

            <p className="text-sm text-muted-foreground">
              {confirmDescription(fromStatus, selected)}
            </p>
            {selected.blockedBy ? (
              <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
                {selected.blockedBy}
                {selected.canOverride
                  ? " — enter an owner/cashier override reason to continue."
                  : ""}
              </p>
            ) : null}

            <input type="hidden" name="order_id" value={orderId} />
            <input type="hidden" name="return_to" value={returnTo} />
            <input type="hidden" name="to" value={selected.to} />
            {selected.blockedBy ? <input type="hidden" name="override" value="true" /> : null}

            {selected.to === "cancelled" || selected.blockedBy ? (
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                {selected.to === "cancelled" ? "Cancellation reason" : "Override reason"}
                <textarea
                  name="reason"
                  required
                  rows={3}
                  autoFocus
                  placeholder={
                    selected.to === "cancelled"
                      ? "Why is this order being cancelled?"
                      : "Why are you overriding this gate?"
                  }
                  className="rounded-xl border border-input bg-background px-3 py-2 text-base font-normal"
                />
              </label>
            ) : null}

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={closeDialog}
                className="min-h-11 rounded-xl border border-border px-4 text-sm font-medium hover:bg-muted"
              >
                {selected.to === "cancelled" ? "Keep order" : "Go back"}
              </button>
              <button
                type="submit"
                className={cn(
                  "min-h-11 rounded-xl px-4 text-sm font-semibold",
                  selected.to === "cancelled"
                    ? "bg-destructive text-white hover:bg-destructive/90"
                    : "bg-primary text-primary-foreground hover:bg-primary-hover",
                )}
              >
                {selected.to === "cancelled"
                  ? "Confirm cancellation"
                  : selected.blockedBy
                    ? `Override & ${selected.label.toLowerCase()}`
                    : `Confirm ${selected.label.toLowerCase()}`}
              </button>
            </div>
          </form>
        ) : null}
      </dialog>
    </>
  );
}
