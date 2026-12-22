"use client";

import { useRef, useState } from "react";
import { X } from "lucide-react";

import {
  statusActionRequiresConfirm,
  type OrderStatus,
  type StatusAction,
} from "@/lib/domain/statusGates";
import { setOrderStatusAction } from "@/lib/orders/actions";

function confirmDescription(fromStatus: OrderStatus, action: StatusAction): string {
  if (action.to === "in_production" && fromStatus === "ready") {
    return "Undo Ready returns this order to In production and reverses the recipe materials / counted add-ons consumed for Ready.";
  }
  if (action.to === "ready") {
    return "Mark Ready consumes recipe materials and counted add-ons. Use Undo Ready later if this was a misclick.";
  }
  if (action.to === "completed") {
    return "This closes the order as handed over / delivered.";
  }
  if (action.to === "cancelled") {
    return "Cancelling releases capacity. Refunds are recorded separately as negative payments.";
  }
  return "Confirm this status change.";
}

/**
 * Production workflow transitions. High-impact actions (Mark Ready, Undo
 * Ready, overrides, cancellations) open an accessible confirmation dialog.
 */
export function OrderStatusForms({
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

  if (actions.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No status changes are available for your role at this stage.
      </p>
    );
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {actions.map((action) => {
          const needsReason = action.to === "cancelled" || Boolean(action.blockedBy);
          const override = Boolean(action.blockedBy) && action.canOverride;
          if (statusActionRequiresConfirm(fromStatus, action)) {
            return (
              <button
                key={action.to}
                type="button"
                onClick={() => openDialog(action)}
                className={
                  action.variant === "destructive"
                    ? "min-h-12 rounded-xl border border-destructive/40 bg-destructive/5 px-4 text-base font-medium text-destructive"
                    : action.variant === "default"
                      ? "min-h-12 rounded-xl bg-primary px-4 text-base font-medium text-primary-foreground hover:bg-primary-hover"
                      : "min-h-12 rounded-xl border border-border bg-background px-4 text-base font-medium hover:bg-secondary"
                }
              >
                {action.label}
              </button>
            );
          }
          return (
            <form key={action.to} action={setOrderStatusAction}>
              <input type="hidden" name="order_id" value={orderId} />
              <input type="hidden" name="return_to" value={returnTo} />
              <input type="hidden" name="to" value={action.to} />
              {override ? <input type="hidden" name="override" value="true" /> : null}
              {needsReason ? (
                <input
                  name="reason"
                  required
                  placeholder={override ? "Override reason (required)" : "Cancellation reason (required)"}
                  className="mr-2 min-h-12 rounded-xl border border-input bg-background px-3 text-base"
                />
              ) : null}
              <button
                type="submit"
                className={
                  action.variant === "destructive"
                    ? "min-h-12 rounded-xl border border-destructive/40 bg-destructive/5 px-4 text-base font-medium text-destructive"
                    : action.variant === "default"
                      ? "min-h-12 rounded-xl bg-primary px-4 text-base font-medium text-primary-foreground hover:bg-primary-hover"
                      : "min-h-12 rounded-xl border border-border bg-background px-4 text-base font-medium hover:bg-secondary"
                }
              >
                {override ? `Override & ${action.label}` : action.label}
              </button>
            </form>
          );
        })}
      </div>

      <dialog
        ref={dialogRef}
        aria-labelledby="production-action-dialog-title"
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
              <h2 id="production-action-dialog-title" className="text-lg font-semibold">
                Confirm {selected.label.toLowerCase()}
              </h2>
              <button
                type="button"
                onClick={closeDialog}
                aria-label="Close dialog"
                className="flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary"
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
                className="min-h-11 rounded-xl border border-border px-4 text-sm font-medium hover:bg-secondary"
              >
                Go back
              </button>
              <button
                type="submit"
                className={
                  selected.to === "cancelled"
                    ? "min-h-11 rounded-xl bg-destructive px-4 text-sm font-semibold text-white hover:bg-destructive/90"
                    : "min-h-11 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
                }
              >
                {selected.blockedBy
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
