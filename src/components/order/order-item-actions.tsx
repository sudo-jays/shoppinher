"use client";

import { useRef, useState } from "react";
import { X } from "lucide-react";

import { removeOrderItemAction, undoOrderItemUnitAction } from "@/lib/orders/actions";

export function OrderItemActions({
  orderId,
  itemId,
  mode,
}: {
  orderId: string;
  itemId: string;
  mode: "undo_unit" | "remove";
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  function openDialog() {
    setOpen(true);
    requestAnimationFrame(() => dialogRef.current?.showModal());
  }

  function closeDialog() {
    dialogRef.current?.close();
    setOpen(false);
  }

  const isUndo = mode === "undo_unit";
  return (
    <>
      <button
        type="button"
        onClick={openDialog}
        className={
          isUndo
            ? "inline-flex min-h-10 items-center rounded-lg border border-border bg-background px-3 text-xs font-semibold hover:bg-secondary"
            : "inline-flex min-h-10 items-center rounded-lg border border-destructive/30 bg-destructive/5 px-3 text-xs font-semibold text-destructive hover:bg-destructive/10"
        }
      >
        {isUndo ? "Undo unit fulfillment" : "Remove item"}
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={`item-action-title-${itemId}-${mode}`}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/40"
        onClose={() => setOpen(false)}
        onClick={(event) => {
          if (event.target === dialogRef.current) closeDialog();
        }}
      >
        {open ? (
          <form
            action={isUndo ? undoOrderItemUnitAction : removeOrderItemAction}
            onSubmit={() => {
              requestAnimationFrame(() => dialogRef.current?.close());
            }}
            className="flex flex-col gap-4 p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <h2
                id={`item-action-title-${itemId}-${mode}`}
                className="text-lg font-semibold"
              >
                {isUndo ? "Undo unit fulfillment?" : "Remove this order item?"}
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
              {isUndo
                ? "The display unit returns to stock and this line goes back to made-to-order with its recipe materials."
                : "The line is removed from the order and totals are recalculated. If it was fulfilled from a unit, that unit returns to stock. This only works while the order is confirmed or in production."}
            </p>
            <input type="hidden" name="order_id" value={orderId} />
            <input type="hidden" name="item_id" value={itemId} />
            {!isUndo ? (
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                Reason / note (optional)
                <input
                  name="reason"
                  placeholder="Why remove this item?"
                  className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm font-normal"
                />
              </label>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={closeDialog}
                className="min-h-11 rounded-xl border border-border px-4 text-sm font-medium hover:bg-muted"
              >
                Go back
              </button>
              <button
                type="submit"
                className={
                  isUndo
                    ? "min-h-11 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
                    : "min-h-11 rounded-xl bg-destructive px-4 text-sm font-semibold text-white hover:bg-destructive/90"
                }
              >
                {isUndo ? "Undo unit fulfillment" : "Remove item"}
              </button>
            </div>
          </form>
        ) : null}
      </dialog>
    </>
  );
}
