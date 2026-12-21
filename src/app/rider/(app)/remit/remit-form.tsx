"use client";

import { useActionState, useState } from "react";
import { Banknote, Upload } from "lucide-react";

import { formatPeso } from "@/lib/domain/costing";
import {
  riderSubmitRemittanceAction,
  type RiderRemittanceState,
} from "@/lib/rider/actions";

export interface RemitDeliveryOption {
  id: string;
  controlNo: string | null;
  orderNo: string;
  recipientName: string | null;
  collectedAmount: number;
}

export interface RemitMethodOption {
  id: string;
  code: string;
  name: string;
  accountName?: string | null;
  accountNoMasked?: string | null;
  instructions?: string | null;
}

export interface RemitStaffOption {
  id: string;
  fullName: string;
}

const FIELD =
  "min-h-13 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30";
const LABEL = "text-sm font-medium text-foreground";

export function RemitForm({
  branchId,
  branchCode,
  deliveries,
  methods,
  staff,
}: {
  branchId: string;
  branchCode: string;
  deliveries: RemitDeliveryOption[];
  methods: RemitMethodOption[];
  staff: RemitStaffOption[];
}) {
  const defaultMethod = methods.find((method) => method.code === "cash") ?? methods[0];
  const [selected, setSelected] = useState<string[]>(deliveries.map((delivery) => delivery.id));
  const [methodId, setMethodId] = useState(defaultMethod?.id ?? "");
  const [state, formAction, isPending] = useActionState<RiderRemittanceState | null, FormData>(
    riderSubmitRemittanceAction,
    null,
  );
  const method = methods.find((item) => item.id === methodId);
  const isCash = method?.code === "cash";
  const total = deliveries
    .filter((delivery) => selected.includes(delivery.id))
    .reduce((sum, delivery) => sum + delivery.collectedAmount, 0);

  function toggle(id: string, checked: boolean) {
    setSelected((prev) =>
      checked ? (prev.includes(id) ? prev : [...prev, id]) : prev.filter((value) => value !== id),
    );
  }

  return (
    <form action={formAction} encType="multipart/form-data" className="flex flex-col gap-4">
      <input type="hidden" name="branch_id" value={branchId} />
      <div>
        <h2 className="text-base font-semibold">Remit {branchCode} collections</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Tick the delivered orders you are handing over. Each remittance covers one branch.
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

      <ul className="flex flex-col gap-2">
        {deliveries.map((delivery) => {
          const checked = selected.includes(delivery.id);
          return (
            <li key={delivery.id}>
              <label className="flex min-h-16 cursor-pointer items-start gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-sm">
                <input
                  type="checkbox"
                  name="delivery_ids"
                  value={delivery.id}
                  checked={checked}
                  onChange={(event) => toggle(delivery.id, event.target.checked)}
                  className="mt-1 size-5 shrink-0 accent-primary"
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-semibold text-brand-plum-strong">
                      {delivery.orderNo}
                    </span>
                    <span className="font-semibold">
                      {formatPeso(delivery.collectedAmount)}
                    </span>
                  </span>
                  <span className="mt-0.5 block text-sm font-medium">
                    {delivery.recipientName ?? "Recipient"}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {delivery.controlNo ?? "DL control no. pending"}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>

      <fieldset className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4 shadow-sm">
        <legend className={LABEL}>How are you remitting?</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {methods.map((item) => (
            <label
              key={item.id}
              className="flex min-h-13 cursor-pointer items-center justify-center rounded-xl border border-border px-3 text-sm font-semibold has-[:checked]:border-primary has-[:checked]:bg-primary/5"
            >
              <input
                type="radio"
                name="method_id"
                value={item.id}
                checked={methodId === item.id}
                onChange={() => setMethodId(item.id)}
                required
                className="sr-only"
              />
              {item.name}
            </label>
          ))}
        </div>

        {isCash ? (
          <label className="mt-2 flex min-w-0 flex-col gap-1">
            <span className={LABEL}>Cash given to staff *</span>
            <select name="recipient_staff_id" required defaultValue="" className={FIELD}>
              <option value="">Choose staff member…</option>
              {staff.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.fullName}
                </option>
              ))}
            </select>
            <span className="text-xs text-muted-foreground">
              Choose the staff member who actually received the cash. They (or an owner) will
              verify it.
            </span>
          </label>
        ) : (
          <>
            {method ? (
              <div className="mt-2 flex items-start gap-3 rounded-xl border border-border/70 bg-background p-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/payment-methods/${method.code}/qr`}
                  alt={`${method.name} QR code`}
                  className="size-24 shrink-0 rounded-lg border border-border bg-white object-contain p-1"
                />
                <div className="min-w-0 text-xs">
                  <p className="font-semibold text-foreground">Send to {method.name}</p>
                  {method.accountName ? (
                    <p className="mt-0.5 text-foreground">{method.accountName}</p>
                  ) : null}
                  {method.accountNoMasked ? (
                    <p className="font-mono text-muted-foreground">
                      {method.accountNoMasked}
                    </p>
                  ) : null}
                  {method.instructions ? (
                    <p className="mt-1 text-muted-foreground">{method.instructions}</p>
                  ) : null}
                </div>
              </div>
            ) : null}
            <label className="mt-2 flex min-w-0 flex-col gap-1">
              <span className={LABEL}>Transfer reference no. *</span>
              <input
                name="reference_no"
                required
                autoComplete="off"
                placeholder="e.g. GCash / bank ref"
                className={`${FIELD} font-mono`}
              />
            </label>
            <span className="text-xs text-muted-foreground">
              Send the transfer to the shop account, then attach the screenshot below.
            </span>
          </>
        )}
      </fieldset>

      <label className="flex min-w-0 flex-col gap-1 rounded-2xl border border-border bg-card p-4 shadow-sm">
        <span className={LABEL}>
          Proof screenshot {isCash ? "(optional for cash)" : "(required for transfer) *"}
        </span>
        <span className="flex min-h-13 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-input bg-background px-3 py-2 text-sm">
          <Upload className="size-5 shrink-0 text-brand-plum" aria-hidden="true" />
          <input
            name="proof"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            required={!isCash}
            className="min-w-0 flex-1 text-sm"
          />
        </span>
      </label>

      <label className="flex min-w-0 flex-col gap-1">
        <span className="text-xs font-medium text-muted-foreground">Note (optional)</span>
        <textarea
          name="notes"
          rows={2}
          className="w-full min-w-0 rounded-xl border border-input bg-background px-3 py-2 text-base text-foreground"
        />
      </label>

      <div className="sticky bottom-20 z-10 rounded-2xl border border-border bg-background/95 p-3 shadow-[0_4px_20px_rgba(26,20,24,0.12)] backdrop-blur">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-muted-foreground">
            {selected.length} order(s) · total
          </span>
          <span className="text-xl font-bold">{formatPeso(total)}</span>
        </div>
        <button
          type="submit"
          disabled={isPending || selected.length === 0}
          className="mt-2 flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
        >
          <Banknote className="size-5" aria-hidden="true" />
          {isPending ? "Submitting…" : `Submit remittance (${formatPeso(total)})`}
        </button>
      </div>
    </form>
  );
}
