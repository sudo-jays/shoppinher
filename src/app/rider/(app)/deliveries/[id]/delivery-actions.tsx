"use client";

import { useActionState } from "react";
import { Camera, CheckCircle2 } from "lucide-react";

import { formatPeso } from "@/lib/domain/costing";
import {
  riderMarkDeliveredAction,
  type RiderDeliveryState,
} from "@/lib/rider/actions";

const FIELD =
  "min-h-13 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30";
const LABEL = "text-xs font-medium text-muted-foreground";

export function MarkDeliveredForm({
  orderId,
  balance,
  defaultReceivedBy,
}: {
  orderId: string;
  balance: number;
  defaultReceivedBy: string | null;
}) {
  const [state, formAction, isPending] = useActionState<RiderDeliveryState | null, FormData>(
    riderMarkDeliveredAction,
    null,
  );
  return (
    <form
      action={formAction}
      encType="multipart/form-data"
      className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-card p-4 shadow-sm"
    >
      <input type="hidden" name="order_id" value={orderId} />
      <div>
        <h2 className="text-base font-semibold">Mark delivered</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Attach at least one photo of the delivered order. Enter the cash you actually
          collected — the order stays unpaid until you remit it and staff verifies.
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
        <span className={LABEL}>
          Cash collected from recipient ₱ (up to {formatPeso(balance)})
        </span>
        <input
          name="collected_amount"
          type="number"
          min={0}
          max={balance}
          step="0.01"
          defaultValue={balance}
          required
          className={FIELD}
        />
        <span className="text-[11px] text-muted-foreground">
          If the customer already paid or gave less, enter what you actually received in cash.
        </span>
      </label>

      <label className="flex min-w-0 flex-col gap-1">
        <span className={LABEL}>Received by (optional)</span>
        <input
          name="received_by"
          defaultValue={defaultReceivedBy ?? ""}
          placeholder="Name of person who received the order"
          className={FIELD}
        />
      </label>

      <label className="flex min-w-0 flex-col gap-1">
        <span className={LABEL}>Delivery photos (1–4 images, JPG/PNG/WebP ≤ 5 MB each) *</span>
        <span className="flex min-h-13 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-input bg-background px-3 py-2 text-sm">
          <Camera className="size-5 shrink-0 text-brand-plum" aria-hidden="true" />
          <input
            name="proof"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            multiple
            required
            className="min-w-0 flex-1 text-sm"
          />
        </span>
      </label>

      <button
        type="submit"
        disabled={isPending}
        className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
      >
        <CheckCircle2 className="size-5" aria-hidden="true" />
        {isPending ? "Saving delivery…" : "Confirm delivered"}
      </button>
    </form>
  );
}
