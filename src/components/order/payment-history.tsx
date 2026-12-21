"use client";

import { useRef, useState } from "react";
import { X } from "lucide-react";

import { PaymentStatusBadge } from "@/components/order/order-status-badge";
import { formatPeso } from "@/lib/domain/costing";
import { formatManilaDateTime } from "@/lib/domain/format";

export interface PaymentHistoryItem {
  id: string;
  payment_no: string;
  kind: string;
  amount: string;
  status: string;
  reference_no: string | null;
  paid_at: string;
  method_name: string;
  verified_at: string | null;
  verified_by_email: string | null;
  rejection_reason: string | null;
  proof_path: string | null;
}

/**
 * Clickable payment history: each row opens a dialog with the full payment
 * details and the reference screenshot (when available).
 */
export function PaymentHistory({ payments }: { payments: PaymentHistoryItem[] }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<PaymentHistoryItem | null>(null);

  if (payments.length === 0) {
    return <p className="text-sm text-muted-foreground">No payments recorded yet.</p>;
  }

  function open(payment: PaymentHistoryItem) {
    setSelected(payment);
    requestAnimationFrame(() => dialogRef.current?.showModal());
  }

  function close() {
    dialogRef.current?.close();
    setSelected(null);
  }

  return (
    <>
      <ul className="flex flex-col gap-1.5">
        {payments.map((payment) => (
          <li key={payment.id}>
            <button
              type="button"
              onClick={() => open(payment)}
              className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-background px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted"
            >
              <span className="min-w-0">
                <span className="font-semibold">
                  {payment.kind === "refund" ? "−" : ""}
                  {formatPeso(Number(payment.amount))}{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    {payment.method_name}
                  </span>
                </span>
                <span className="block font-mono text-[11px] text-muted-foreground">
                  {payment.payment_no}
                  {payment.reference_no ? ` · ${payment.reference_no}` : ""}
                </span>
              </span>
              <PaymentStatusBadge status={payment.status} />
            </button>
          </li>
        ))}
      </ul>

      <dialog
        ref={dialogRef}
        aria-labelledby="payment-detail-title"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/40"
        onClose={() => setSelected(null)}
        onClick={(event) => {
          if (event.target === dialogRef.current) close();
        }}
      >
        {selected ? (
          <div className="flex max-h-[85vh] flex-col overflow-y-auto p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="payment-detail-title" className="text-lg font-semibold">
                  {selected.kind === "refund" ? "Refund" : "Payment"} details
                </h2>
                <p className="font-mono text-xs text-muted-foreground">{selected.payment_no}</p>
              </div>
              <button
                type="button"
                onClick={close}
                aria-label="Close payment details"
                className="flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 flex items-center justify-between gap-2">
              <p className="text-2xl font-semibold">{formatPeso(Number(selected.amount))}</p>
              <PaymentStatusBadge status={selected.status} />
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Method</dt>
              <dd className="text-right">{selected.method_name}</dd>
              <dt className="text-muted-foreground">Reference no.</dt>
              <dd className="break-all text-right font-mono text-xs">
                {selected.reference_no ?? "—"}
              </dd>
              <dt className="text-muted-foreground">Paid at</dt>
              <dd className="text-right text-xs">{formatManilaDateTime(selected.paid_at)}</dd>
              {selected.verified_at ? (
                <>
                  <dt className="text-muted-foreground">Verified at</dt>
                  <dd className="text-right text-xs">{formatManilaDateTime(selected.verified_at)}</dd>
                </>
              ) : null}
              {selected.verified_by_email ? (
                <>
                  <dt className="text-muted-foreground">Verified by</dt>
                  <dd className="truncate text-right text-xs">{selected.verified_by_email}</dd>
                </>
              ) : null}
              {selected.rejection_reason ? (
                <>
                  <dt className="text-muted-foreground">Rejection reason</dt>
                  <dd className="text-right text-xs text-destructive">
                    {selected.rejection_reason}
                  </dd>
                </>
              ) : null}
            </dl>

            <div className="mt-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Reference screenshot
              </p>
              {selected.proof_path ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`/api/files/${selected.proof_path}`}
                  alt={`Payment reference screenshot for ${selected.payment_no}`}
                  className="mt-2 w-full rounded-xl border border-border object-contain"
                />
              ) : (
                <p className="mt-2 rounded-xl bg-muted px-3 py-3 text-sm text-muted-foreground">
                  No screenshot attached to this payment.
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={close}
              className="mt-4 min-h-11 rounded-xl border border-border px-4 text-sm font-medium hover:bg-muted"
            >
              Close
            </button>
          </div>
        ) : null}
      </dialog>
    </>
  );
}
