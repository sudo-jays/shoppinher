"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Banknote, CheckCircle2, Upload } from "lucide-react";

import { formatPeso } from "@/lib/domain/costing";
import {
  isCashIntent,
  paymentIntentLabel,
  type PaymentIntent,
} from "@/lib/domain/paymentIntent";
import {
  submitCustomerPaymentAction,
  type CustomerPaymentState,
} from "@/lib/payments/customer-actions";

interface OnlineMethod {
  id: string;
  code: string;
  name: string;
  account_name: string | null;
  account_no_masked: string | null;
  instructions: string | null;
}

export function TrackerPaymentForm({
  token,
  balance,
  amountDueNow,
  minDue,
  methods,
  fulfillmentType,
  paymentIntent,
  cashAvailable,
  requiresDownpaymentFirst,
}: {
  token: string;
  balance: number;
  amountDueNow: number;
  minDue: number;
  methods: OnlineMethod[];
  fulfillmentType: "pickup" | "delivery";
  paymentIntent: PaymentIntent;
  cashAvailable: boolean;
  requiresDownpaymentFirst: boolean;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [choice, setChoice] = useState<"online" | "cash">(
    requiresDownpaymentFirst
      ? "online"
      : isCashIntent(paymentIntent) && cashAvailable
        ? "cash"
        : methods.length > 0
          ? "online"
          : cashAvailable
            ? "cash"
            : "online",
  );
  const [methodId, setMethodId] = useState(methods[0]?.id ?? "");
  const [state, formAction, isPending] = useActionState<CustomerPaymentState | null, FormData>(
    submitCustomerPaymentAction,
    null,
  );
  const cashLabel = fulfillmentType === "delivery" ? "Cash on Delivery" : "Cash on Pickup";
  const effectiveChoice: "online" | "cash" = requiresDownpaymentFirst ? "online" : choice;

  useEffect(() => {
    if (state?.ok) {
      formRef.current?.reset();
      router.refresh();
    }
  }, [state, router]);

  if (methods.length === 0 && (!cashAvailable || requiresDownpaymentFirst)) {
    return (
      <div className="flex flex-col gap-2">
        {requiresDownpaymentFirst && minDue > 0 ? (
          <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
            A minimum downpayment of <strong>{formatPeso(minDue)}</strong> is required to confirm
            your order.
          </p>
        ) : null}
        <p className="text-sm text-muted-foreground">
          {requiresDownpaymentFirst
            ? "Online QR payment methods are not configured yet. Pay at the store — our staff will record your downpayment and update your order shortly — or message us on Facebook."
            : "Payment methods are not configured yet. Please message us on Facebook to arrange payment."}
        </p>
      </div>
    );
  }

  if (state?.ok) {
    const isCash = state.mode === "cash";
    return (
      <div className="flex flex-col gap-2 rounded-xl border border-success/40 bg-success/10 p-4">
        <p className="flex items-center gap-2 font-semibold text-success">
          <CheckCircle2 className="size-5" aria-hidden="true" />
          {isCash ? `${cashLabel} selected` : "Payment submitted for verification"}
        </p>
        <p className="text-sm text-muted-foreground">
          {isCash
            ? state.message ??
              `Please prepare ${formatPeso(balance)} in cash. Staff or your rider will confirm receipt.`
            : "Thank you! Our staff will check your reference and verify the payment shortly. You can keep this page open or revisit your tracking link."}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-1 inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-background px-4 text-sm font-medium"
        >
          {isCash ? "Change payment method" : "Refresh summary"}
        </button>
      </div>
    );
  }

  const submitDisabled = isPending || (effectiveChoice === "online" && methods.length === 0);

  return (
    <form
      ref={formRef}
      action={formAction}
      encType="multipart/form-data"
      className="flex flex-col gap-4"
    >
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="payment_choice" value={effectiveChoice} />
      {effectiveChoice === "online" ? (
        <input type="hidden" name="method_id" value={methodId} />
      ) : null}

      {state?.error ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          {state.error}
        </p>
      ) : null}

      {requiresDownpaymentFirst ? (
        <div className="flex flex-col gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-warning">
          <p className="text-sm font-semibold">
            Pay at least {formatPeso(minDue > 0 ? minDue : amountDueNow)} downpayment via QR to
            confirm your order
          </p>
          <p>
            Cash on {fulfillmentType === "delivery" ? "Delivery" : "Pickup"} is only for the
            remaining balance after this downpayment is verified. Upload your payment reference and
            screenshot below.
          </p>
          <p className="rounded-lg border border-info/30 bg-info/10 px-2.5 py-2 text-info">
            If you paid directly at the store, our staff will record it and update this page
            shortly — you do not need to select cash or upload anything here.
          </p>
        </div>
      ) : isCashIntent(paymentIntent) ? (
        <p className="rounded-xl border border-info/40 bg-info/10 px-3 py-2 text-xs text-info">
          Current preference: <strong>{paymentIntentLabel(paymentIntent)}</strong>. You can change
          it below before paying.
        </p>
      ) : null}

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-semibold">Choose payment method</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {cashAvailable && !requiresDownpaymentFirst ? (
            <label
              className={`flex cursor-pointer flex-col items-center rounded-xl border p-3 text-center transition-colors ${
                effectiveChoice === "cash"
                  ? "border-primary bg-primary/5"
                  : "border-border hover:bg-secondary/50"
              }`}
            >
              <input
                type="radio"
                name="ui_choice"
                checked={effectiveChoice === "cash"}
                onChange={() => setChoice("cash")}
                className="sr-only"
              />
              <span className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold">
                <Banknote className="size-4" aria-hidden="true" />
                {cashLabel}
              </span>
              <p className="text-sm font-semibold">Pay {formatPeso(balance)} in cash</p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {fulfillmentType === "delivery"
                  ? "Pay the rider when your order is delivered."
                  : "Pay at the shop when you pick up your order."}{" "}
                No reference number or screenshot needed.
              </p>
            </label>
          ) : null}
          {methods.map((method) => (
            <label
              key={method.id}
              className={`flex cursor-pointer flex-col items-center rounded-xl border p-3 text-center transition-colors ${
                effectiveChoice === "online" && methodId === method.id
                  ? "border-primary bg-primary/5"
                  : "border-border hover:bg-secondary/50"
              }`}
            >
              <input
                type="radio"
                name="ui_choice"
                checked={effectiveChoice === "online" && methodId === method.id}
                onChange={() => {
                  setChoice("online");
                  setMethodId(method.id);
                }}
                className="sr-only"
              />
              <span className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold">
                {method.name}
              </span>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/api/payment-methods/${method.code}/qr`}
                alt={`${method.name} QR code`}
                className="size-36 rounded-lg border border-border bg-white object-contain p-1.5"
              />
              {method.account_name ? (
                <p className="mt-2 text-sm font-semibold">{method.account_name}</p>
              ) : null}
              {method.account_no_masked ? (
                <p className="font-mono text-xs text-muted-foreground">
                  {method.account_no_masked}
                </p>
              ) : null}
              {method.instructions ? (
                <p className="mt-1 text-[11px] text-muted-foreground">{method.instructions}</p>
              ) : null}
            </label>
          ))}
        </div>
      </fieldset>

      {effectiveChoice === "cash" && !requiresDownpaymentFirst ? (
        <div className="rounded-xl border border-border bg-muted/40 p-3 text-sm">
          <p className="font-medium">No payment proof needed today</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Select {cashLabel} below to tell the shop how you will pay the remaining{" "}
            <strong>{formatPeso(balance)}</strong>.{" "}
            {fulfillmentType === "delivery"
              ? "The rider will collect the cash on delivery and staff will confirm the remittance."
              : "Show your order QR at the shop when you pay; staff will confirm the cash payment."}
          </p>
        </div>
      ) : effectiveChoice === "online" && methods.length > 0 ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              Amount paid ₱
              <input
                name="amount"
                type="number"
                min={minDue > 0 ? minDue : 0.01}
                step="0.01"
                max={balance}
                defaultValue={amountDueNow > 0 ? amountDueNow : balance}
                required
                className="min-h-12 rounded-xl border border-input bg-background px-3 text-base font-normal text-foreground"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              Reference no.
              <input
                name="reference_no"
                required
                placeholder="e.g. GCash ref / bank ref"
                className="min-h-12 rounded-xl border border-input bg-background px-3 font-mono text-base font-normal text-foreground"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Payment screenshot (JPG/PNG/WebP, ≤ 5 MB)
            <span className="flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-input bg-background px-3 py-2 text-sm font-normal text-foreground">
              <Upload className="size-4 text-brand-plum" aria-hidden="true" />
              <input
                name="proof"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                required
                className="min-w-0 flex-1 text-xs"
              />
            </span>
          </label>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          Online payment methods are not configured yet. Please pay at the store — staff will
          record your payment and update your order — or message us.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {minDue > 0 ? "Minimum to confirm" : "Remaining balance"}:{" "}
          <strong>{formatPeso(minDue > 0 ? minDue : balance)}</strong>
          {minDue > 0 && minDue < balance ? ` · Total balance ${formatPeso(balance)}` : null}
        </p>
        <button
          type="submit"
          disabled={submitDisabled}
          className="min-h-12 rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
        >
          {isPending
            ? "Submitting…"
            : effectiveChoice === "cash"
              ? `Select ${cashLabel}`
              : "Submit payment for verification"}
        </button>
      </div>
    </form>
  );
}
