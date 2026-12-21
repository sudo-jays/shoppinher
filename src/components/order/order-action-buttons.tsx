"use client";

import { useRef, useState } from "react";
import { X } from "lucide-react";

import type { StatusAction } from "@/lib/domain/statusGates";
import { setOrderStatusAction } from "@/lib/orders/actions";
import { cn } from "@/lib/utils";

function needsDialog(action: StatusAction): boolean {
  return action.to === "cancelled" || Boolean(action.blockedBy);
}

function buttonClass(action: StatusAction): string {
  if (action.to === "cancelled") {
    return "min-h-11 rounded-xl border border-destructive/40 bg-destructive/5 px-4 text-sm font-semibold text-destructive hover:bg-destructive/10";
  }
  if (action.variant === "default") {
    return "min-h-11 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover";
  }
  return "min-h-11 rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-muted";
}

/**
 * Top action group for non-production transitions (dispatch, pickup/delivery
 * completion, cancel). Actions that require a reason or gate override open an
 * accessible native dialog with the reason field.
 */
export function OrderActionButtons({
  orderId,
  returnTo,
  actions,
}: {
  orderId: string;
  returnTo: string;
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

  // Hard-guarded actions (blocked with no override allowed) are surfaced as
  // guard notices in the workflow card instead of clickable buttons.
  const actionable = actions.filter((action) => !(action.blockedBy && !action.canOverride));
  if (actionable.length === 0) return null;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {actionable.map((action) =>
          needsDialog(action) ? (
            <button
              key={action.to}
              type="button"
              onClick={() => openDialog(action)}
              className={buttonClass(action)}
            >
              {action.to === "cancelled" ? "Cancel order" : action.label}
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
                {selected.to === "cancelled" ? "Cancel this order?" : selected.label}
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

            {selected.to === "cancelled" ? (
              <p className="text-sm text-muted-foreground">
                Cancelling releases capacity. Refunds are recorded separately as negative payments.
              </p>
            ) : null}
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

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={closeDialog}
                className="min-h-11 rounded-xl border border-border px-4 text-sm font-medium hover:bg-muted"
              >
                Keep order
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
                    : selected.label}
              </button>
            </div>
          </form>
        ) : null}
      </dialog>
    </>
  );
}
