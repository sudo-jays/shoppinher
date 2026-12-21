"use client";

import Link from "next/link";
import { useState } from "react";
import { Calculator, ScanLine } from "lucide-react";

import { ScanCamera } from "@/components/scan-camera";
import { extractScanCode } from "@/lib/domain/codes";
import { formatPeso } from "@/lib/domain/costing";
import { paidStubMessage, payoutTotal } from "@/lib/domain/delivery";
import { payRiderAction } from "@/lib/delivery/actions";

export interface PayoutDeliveryOption {
  id: string;
  controlNo: string;
  orderId: string;
  orderNo: string;
  riderFee: number;
  riderFeeStatus: string;
  riderCollectDue: number;
  deliveryStatus: string;
  orderStatus: string;
  recipientName: string | null;
  addressText: string;
  fulfillmentDate: string;
  slotLetter: string | null;
  slotColor: string | null;
  codAmount: number;
}

export interface PaidStubOption {
  controlNo: string;
  payoutId: string | null;
  payoutNo: string | null;
  paidAt: string | null;
  paidBy: string | null;
}

export function PayoutSelector({
  riderName,
  deliveries,
  paidStubs,
  returnTo,
}: {
  riderName: string;
  deliveries: PayoutDeliveryOption[];
  paidStubs: PaidStubOption[];
  returnTo: string;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [scanValue, setScanValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [paidWarning, setPaidWarning] = useState<{
    message: string;
    payoutId: string | null;
    payoutNo: string | null;
  } | null>(null);

  const byId = new Map(deliveries.map((item) => [item.id, item]));
  const total = payoutTotal(selected.map((id) => byId.get(id)?.riderFee ?? 0));

  function toggle(id: string, checked: boolean) {
    setSelected((prev) =>
      checked ? (prev.includes(id) ? prev : [...prev, id]) : prev.filter((value) => value !== id),
    );
  }

  function handleCode(input: string) {
    const code = extractScanCode(input);
    if (!code) {
      setError("That doesn't look like a delivery stub code (DL-…).");
      setPaidWarning(null);
      return;
    }

    const paid = paidStubs.find((stub) => stub.controlNo.toUpperCase() === code);
    if (paid) {
      setPaidWarning({
        message: paidStubMessage({ paidAt: paid.paidAt, paidBy: paid.paidBy }),
        payoutId: paid.payoutId,
        payoutNo: paid.payoutNo,
      });
      setError(null);
      setNotice(null);
      return;
    }

    const candidate = deliveries.find((item) => item.controlNo.toUpperCase() === code);
    if (!candidate) {
      setError(`No unpaid delivery for ${riderName} matches ${code}.`);
      setPaidWarning(null);
      setNotice(null);
      return;
    }
    if (candidate.deliveryStatus !== "delivered") {
      setError(
        `${code} is not delivered yet — mark the order delivered before paying the rider.`,
      );
      setPaidWarning(null);
      setNotice(null);
      return;
    }
    if (candidate.riderFeeStatus !== "accepted") {
      setError(
        `${code} rider fee is not accepted yet — settle the rider fee before paying.`,
      );
      setPaidWarning(null);
      setNotice(null);
      return;
    }
    if (candidate.riderCollectDue > 0) {
      setError(
        `${code} has unremitted COD — verify the rider's remittance before paying rider fees.`,
      );
      setPaidWarning(null);
      setNotice(null);
      return;
    }

    setSelected((prev) => (prev.includes(candidate.id) ? prev : [...prev, candidate.id]));
    setNotice(`${code} ticked · ${formatPeso(candidate.riderFee)}`);
    setError(null);
    setPaidWarning(null);
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <ScanLine className="size-4 text-brand-plum" aria-hidden="true" />
          Scan rider claim stubs
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Scan a DL stub QR with the camera or a wedge scanner, or tick the deliveries below.
          Already-paid stubs are blocked in red.
        </p>
        <div className="mt-3">
          <ScanCamera
            onScan={(code) => {
              setScanValue(code);
              handleCode(code);
            }}
            compact
          />
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            handleCode(scanValue);
          }}
          className="mt-3 flex min-w-0 gap-2"
        >
          <input
            value={scanValue}
            onChange={(event) => setScanValue(event.target.value)}
            placeholder="DL-…"
            aria-label="Delivery control number"
            autoComplete="off"
            autoCapitalize="characters"
            className="min-h-12 min-w-0 flex-1 rounded-xl border border-input bg-background px-3 font-mono text-base uppercase"
          />
          <button
            type="submit"
            className="min-h-12 shrink-0 rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-muted"
          >
            Tick stub
          </button>
        </form>

        {paidWarning ? (
          <div
            role="alert"
            className="mt-3 rounded-xl border-2 border-destructive bg-destructive/10 px-3 py-3 text-sm font-bold text-destructive"
          >
            <p>{paidWarning.message}</p>
            {paidWarning.payoutNo ? (
              <p className="mt-1 text-xs font-semibold">
                Payout {paidWarning.payoutNo} — do not pay again.
              </p>
            ) : null}
            {paidWarning.payoutId ? (
              <Link
                href={`/print/payout-slip?payout=${paidWarning.payoutId}`}
                className="mt-2 inline-flex min-h-10 items-center rounded-lg border border-destructive/40 bg-background px-3 text-xs font-semibold text-destructive"
              >
                View payout slip
              </Link>
            ) : null}
          </div>
        ) : null}
        {error ? (
          <p
            role="alert"
            className="mt-3 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm font-medium text-warning"
          >
            {error}
          </p>
        ) : null}
        {notice ? (
          <p
            role="status"
            className="mt-3 rounded-xl border border-success/40 bg-success/10 px-3 py-2 text-sm font-medium text-success"
          >
            {notice}
          </p>
        ) : null}
      </div>

      <form action={payRiderAction} className="flex min-w-0 flex-col gap-3">
        <input type="hidden" name="mode" value="end_of_day" />
        <input type="hidden" name="return_to" value={returnTo} />

        {deliveries.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
            No unpaid deliveries for {riderName}.
          </div>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {deliveries.map((delivery) => {
              const checked = selected.includes(delivery.id);
              const delivered = delivery.deliveryStatus === "delivered";
              const eligible =
                delivered &&
                delivery.riderFeeStatus === "accepted" &&
                delivery.riderCollectDue <= 0;
              return (
                <li
                  key={delivery.id}
                  className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
                  style={{ borderLeftWidth: 6, borderLeftColor: delivery.slotColor ?? "#D81B7F" }}
                >
                  <label
                    className={
                      eligible
                        ? "flex min-h-14 cursor-pointer items-start gap-3 p-3"
                        : "flex min-h-14 items-start gap-3 p-3 opacity-70"
                    }
                  >
                    <input
                      type="checkbox"
                      name="delivery_ids"
                      value={delivery.id}
                      checked={checked}
                      disabled={!eligible}
                      onChange={(event) => toggle(delivery.id, event.target.checked)}
                      className="mt-1 size-6 shrink-0 accent-primary"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-sm font-bold text-brand-plum-strong">
                          {delivery.controlNo}
                        </span>
                        <span className="font-mono text-base font-bold">
                          {formatPeso(delivery.riderFee)}
                        </span>
                      </span>
                      <span className="mt-1 block text-sm font-medium">
                        {delivery.orderNo} · {delivery.recipientName ?? "Recipient"}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {delivery.addressText || "No address saved"}
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                        {delivery.slotLetter ? (
                          <span className="rounded-full border border-border px-2 py-0.5">
                            Slot {delivery.slotLetter}
                          </span>
                        ) : null}
                        <span className="rounded-full border border-border px-2 py-0.5 capitalize">
                          {delivery.deliveryStatus.replaceAll("_", " ")}
                        </span>
                        {!delivered ? (
                          <span className="rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 font-semibold text-warning">
                            Mark Delivered first
                          </span>
                        ) : delivery.riderFeeStatus !== "accepted" ? (
                          <span className="rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 font-semibold text-warning">
                            Rider fee not accepted
                          </span>
                        ) : delivery.riderCollectDue > 0 ? (
                          <span className="rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 font-semibold text-warning">
                            COD remittance pending
                          </span>
                        ) : null}
                        {delivery.codAmount > 0 ? (
                          <span className="rounded-full border border-info/40 bg-info/10 px-2 py-0.5 font-semibold text-info">
                            COD {formatPeso(delivery.codAmount)}
                          </span>
                        ) : null}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}

        <div className="sticky bottom-20 z-10 rounded-2xl border border-border bg-background/95 p-3 shadow-[0_4px_20px_rgba(26,20,24,0.12)] backdrop-blur lg:bottom-4 lg:flex lg:items-center lg:justify-between lg:gap-4">
          <div className="flex items-center justify-between gap-3 lg:justify-start">
            <span className="text-sm text-muted-foreground">
              {selected.length} selected
            </span>
            <span className="flex items-center gap-1.5 text-lg font-bold">
              <Calculator className="size-4 text-brand-plum" aria-hidden="true" />
              {formatPeso(total)}
            </span>
          </div>
          <button
            type="submit"
            disabled={selected.length === 0}
            className="mt-2 min-h-12 w-full rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 lg:mt-0 lg:w-auto"
          >
            Pay selected ({formatPeso(total)})
          </button>
        </div>
      </form>
    </div>
  );
}
