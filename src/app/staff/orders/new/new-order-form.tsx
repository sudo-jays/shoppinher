"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  evaluateSlotCapacity,
  slotCapacityKey,
  slotCapacityWarning,
  type CapacityRuleMap,
} from "@/lib/domain/capacity";
import { formatPeso, roundMoney } from "@/lib/domain/costing";
import {
  computeMinPaymentRequired,
  lineTotal,
  OVERRIDE_REASONS,
} from "@/lib/domain/pricing";
import { createOrderAction, type CreateOrderState } from "@/lib/orders/actions";
import { cn } from "@/lib/utils";

interface VariantOption {
  id: string;
  label: string;
  price: number;
  isAddon: boolean;
}

interface SlotOption {
  id: string;
  letter: string;
  label: string;
}

interface ItemRow {
  key: number;
  variantId: string;
  qty: string;
  unitPrice: string;
  overrideReason: string;
  overrideNote: string;
}

interface OrderDraft {
  source: string;
  buyerName: string;
  buyerMobile: string;
  buyerEmail: string;
  fbName: string;
  fbUrl: string;
  fulfillmentType: "pickup" | "delivery";
  fulfillmentDate: string;
  slotId: string;
  recipientName: string;
  recipientMobile: string;
  addressLine: string;
  barangay: string;
  municipality: string;
  landmark: string;
  lat: string;
  lng: string;
  deliveryFee: string;
  cardMessage: string;
  specialInstructions: string;
  internalNotes: string;
  discountTotal: string;
  amountReceived: string;
  paymentMethodId: string;
  paymentReference: string;
}

const FIELD =
  "min-h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 sm:text-sm";
const LABEL = "text-xs font-medium text-muted-foreground";

export function NewOrderForm({
  branchId,
  branchLabel,
  variants,
  slots,
  today,
  initialVariantId,
  capacity,
  paymentMethods,
  minDownpaymentAmount,
  customOrdersEnabled,
}: {
  branchId: string;
  branchLabel: string;
  variants: VariantOption[];
  slots: SlotOption[];
  today: string;
  initialVariantId?: string | null;
  capacity: CapacityRuleMap;
  paymentMethods: { id: string; code: string; name: string }[];
  minDownpaymentAmount: number;
  customOrdersEnabled: boolean;
}) {
  const initialVariant =
    variants.find((variant) => variant.id === initialVariantId) ?? variants[0];
  const [items, setItems] = useState<ItemRow[]>([
    {
      key: 1,
      variantId: initialVariant?.id ?? "",
      qty: "1",
      unitPrice: String(initialVariant?.price ?? ""),
      overrideReason: "",
      overrideNote: "",
    },
  ]);
  const [nextKey, setNextKey] = useState(2);
  const [draft, setDraft] = useState<OrderDraft>({
    source: "facebook",
    buyerName: "",
    buyerMobile: "",
    buyerEmail: "",
    fbName: "",
    fbUrl: "",
    fulfillmentType: "pickup",
    fulfillmentDate: today,
    slotId: slots[0]?.id ?? "",
    recipientName: "",
    recipientMobile: "",
    addressLine: "",
    barangay: "",
    municipality: "",
    landmark: "",
    lat: "",
    lng: "",
    deliveryFee: "",
    cardMessage: "",
    specialInstructions: "",
    internalNotes: "",
    discountTotal: "0",
    amountReceived: "",
    paymentMethodId: paymentMethods[0]?.id ?? "",
    paymentReference: "",
  });
  const [state, formAction, isPending] = useActionState<CreateOrderState | null, FormData>(
    createOrderAction,
    null,
  );
  const [saveAsQuote, setSaveAsQuote] = useState(false);
  const quoteEnabled = customOrdersEnabled && saveAsQuote;
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  function useMyLocation() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocationError("Location is not available in this browser.");
      return;
    }
    setLocating(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setField("lat", position.coords.latitude.toFixed(6));
        setField("lng", position.coords.longitude.toFixed(6));
        setLocating(false);
      },
      () => {
        setLocationError("Could not get your location — allow location access or enter it manually.");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  const variantById = new Map(variants.map((v) => [v.id, v]));
  const subtotal = roundMoney(
    items.reduce((sum, item) => {
      const qty = Number(item.qty);
      const price = Number(item.unitPrice);
      if (!Number.isFinite(qty) || !Number.isFinite(price)) return sum;
      return sum + lineTotal(qty, price);
    }, 0),
  );
  const discount = Number(draft.discountTotal) || 0;
  const isDelivery = draft.fulfillmentType === "delivery";
  const parsedDeliveryFee = Number(draft.deliveryFee);
  const deliveryFee =
    isDelivery && draft.deliveryFee.trim() !== "" && Number.isFinite(parsedDeliveryFee)
      ? roundMoney(Math.max(0, parsedDeliveryFee))
      : 0;
  const total = roundMoney(Math.max(0, subtotal - discount) + deliveryFee);
  const minDownpayment = computeMinPaymentRequired({
    total,
    minimumDownpaymentAmount: minDownpaymentAmount,
  });
  const receivedNumber = Number(draft.amountReceived);
  const received =
    draft.amountReceived.trim() !== "" && Number.isFinite(receivedNumber) && receivedNumber > 0
      ? roundMoney(receivedNumber)
      : 0;
  const balanceAfter = roundMoney(Math.max(0, total - received));
  const willConfirm = received >= minDownpayment;
  const capacitySnapshot = draft.slotId
    ? capacity[slotCapacityKey(draft.fulfillmentDate, draft.slotId)]
    : undefined;
  const capacityWarning = slotCapacityWarning(
    evaluateSlotCapacity(
      capacitySnapshot?.maxOrders ?? null,
      capacitySnapshot?.currentCount ?? 0,
    ),
  );

  function setField<K extends keyof OrderDraft>(key: K, value: OrderDraft[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }

  function updateItem(key: number, patch: Partial<ItemRow>) {
    setItems((prev) => prev.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }

  function changeVariant(key: number, variantId: string) {
    const variant = variantById.get(variantId);
    updateItem(key, {
      variantId,
      unitPrice: variant ? String(variant.price) : "",
      overrideReason: "",
      overrideNote: "",
    });
  }

  function addItem() {
    const first = variants[0];
    setItems((prev) => [
      ...prev,
      {
        key: nextKey,
        variantId: first?.id ?? "",
        qty: "1",
        unitPrice: String(first?.price ?? ""),
        overrideReason: "",
        overrideNote: "",
      },
    ]);
    setNextKey((key) => key + 1);
  }

  return (
    <form action={formAction} className="min-w-0">
      <input type="hidden" name="branch_id" value={branchId} />

      {state?.error ? (
        <p
          role="alert"
          className="mb-4 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm font-medium text-destructive"
        >
          {state.error}
        </p>
      ) : null}

      <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
        {/* Main form sections */}
        <div className="flex min-w-0 flex-col gap-5">
          {/* 1. Source & buyer */}
          <section className="min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5">
            <div className="flex items-baseline gap-2">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-brand-plum-strong">
                1
              </span>
              <h2 className="text-base font-semibold">Source &amp; buyer</h2>
            </div>

            <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2">
              <label className="flex min-w-0 flex-col gap-1">
                <span className={LABEL}>Order source</span>
                <select
                  name="source"
                  value={draft.source}
                  onChange={(event) => setField("source", event.target.value)}
                  className={FIELD}
                >
                  <option value="facebook">Facebook</option>
                  <option value="phone">Phone</option>
                  <option value="walk_in">Walk-in</option>
                  <option value="other">Other</option>
                </select>
              </label>
              <div className="flex min-w-0 flex-col gap-1">
                <span className={LABEL}>Branch</span>
                <p className="flex min-h-11 min-w-0 items-center rounded-xl border border-border bg-muted px-3 text-sm">
                  <span className="truncate">{branchLabel}</span>
                </p>
              </div>
              <label className="flex min-w-0 flex-col gap-1">
                <span className={LABEL}>Buyer full name *</span>
                <input
                  name="buyer_name"
                  value={draft.buyerName}
                  onChange={(event) => setField("buyerName", event.target.value)}
                  required
                  className={FIELD}
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1">
                <span className={LABEL}>Mobile</span>
                <input
                  name="buyer_mobile"
                  value={draft.buyerMobile}
                  onChange={(event) => setField("buyerMobile", event.target.value)}
                  inputMode="tel"
                  placeholder="0917 123 4567"
                  className={FIELD}
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1">
                <span className={LABEL}>Email (optional)</span>
                <input
                  name="buyer_email"
                  type="email"
                  value={draft.buyerEmail}
                  onChange={(event) => setField("buyerEmail", event.target.value)}
                  className={FIELD}
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1">
                <span className={LABEL}>Facebook name (optional)</span>
                <input
                  name="fb_name"
                  value={draft.fbName}
                  onChange={(event) => setField("fbName", event.target.value)}
                  className={FIELD}
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1 sm:col-span-2">
                <span className={LABEL}>Facebook conversation link (optional)</span>
                <input
                  name="fb_conversation_url"
                  type="url"
                  value={draft.fbUrl}
                  onChange={(event) => setField("fbUrl", event.target.value)}
                  placeholder="https://www.facebook.com/messages/…"
                  className={FIELD}
                />
              </label>
            </div>
          </section>

          {/* 2. Fulfillment */}
          <section className="min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5">
            <div className="flex items-baseline gap-2">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-brand-plum-strong">
                2
              </span>
              <h2 className="text-base font-semibold">Fulfillment</h2>
            </div>

            <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-3">
              <label className="flex min-w-0 flex-col gap-1">
                <span className={LABEL}>Type</span>
                <select
                  name="fulfillment_type"
                  value={draft.fulfillmentType}
                  onChange={(event) =>
                    setField("fulfillmentType", event.target.value as "pickup" | "delivery")
                  }
                  className={FIELD}
                >
                  <option value="pickup">Pickup</option>
                  <option value="delivery">Delivery</option>
                </select>
              </label>
              <label className="flex min-w-0 flex-col gap-1">
                <span className={LABEL}>Fulfillment date *</span>
                <input
                  name="fulfillment_date"
                  type="date"
                  min={today}
                  value={draft.fulfillmentDate}
                  onChange={(event) => setField("fulfillmentDate", event.target.value)}
                  required
                  className={FIELD}
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1">
                <span className={LABEL}>Delivery / pickup time *</span>
                <select
                  name="slot_id"
                  value={draft.slotId}
                  onChange={(event) => setField("slotId", event.target.value)}
                  required
                  className={FIELD}
                >
                  {slots.map((slot) => (
                    <option key={slot.id} value={slot.id}>
                      {slot.label.toLowerCase() === "open time"
                        ? slot.label
                        : `${slot.letter} · ${slot.label}`}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {capacityWarning ? (
              <p
                role="status"
                className="mt-3 rounded-xl border border-warning/40 bg-warning/15 px-3 py-2 text-sm font-medium text-warning"
              >
                {capacityWarning}
              </p>
            ) : null}

            {isDelivery ? (
              <div className="mt-4 rounded-xl border border-border bg-muted/40 p-3">
                <p className="text-sm font-semibold">Delivery details</p>
                <div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
                  <label className="flex min-w-0 flex-col gap-1">
                    <span className={LABEL}>Recipient name *</span>
                    <input
                      name="recipient_name"
                      value={draft.recipientName}
                      onChange={(event) => setField("recipientName", event.target.value)}
                      required
                      className={FIELD}
                    />
                  </label>
                  <label className="flex min-w-0 flex-col gap-1">
                    <span className={LABEL}>Recipient mobile *</span>
                    <input
                      name="recipient_mobile"
                      value={draft.recipientMobile}
                      onChange={(event) => setField("recipientMobile", event.target.value)}
                      inputMode="tel"
                      placeholder="0917 123 4567"
                      required
                      className={FIELD}
                    />
                  </label>
                  <label className="flex min-w-0 flex-col gap-1 sm:col-span-2">
                    <span className={LABEL}>Street address *</span>
                    <input
                      name="address_line"
                      value={draft.addressLine}
                      onChange={(event) => setField("addressLine", event.target.value)}
                      placeholder="House no., street, subdivision"
                      required
                      className={FIELD}
                    />
                  </label>
                  <label className="flex min-w-0 flex-col gap-1">
                    <span className={LABEL}>Barangay *</span>
                    <input
                      name="barangay"
                      value={draft.barangay}
                      onChange={(event) => setField("barangay", event.target.value)}
                      required
                      className={FIELD}
                    />
                  </label>
                  <label className="flex min-w-0 flex-col gap-1">
                    <span className={LABEL}>Municipality / city *</span>
                    <input
                      name="municipality"
                      value={draft.municipality}
                      onChange={(event) => setField("municipality", event.target.value)}
                      required
                      className={FIELD}
                    />
                  </label>
                  <label className="flex min-w-0 flex-col gap-1 sm:col-span-2">
                    <span className={LABEL}>Landmark (optional)</span>
                    <input
                      name="landmark"
                      value={draft.landmark}
                      onChange={(event) => setField("landmark", event.target.value)}
                      placeholder="Near chapel, beside school…"
                      className={FIELD}
                    />
                  </label>
                  <label className="flex min-w-0 flex-col gap-1 sm:col-span-2">
                    <span className={LABEL}>
                      Customer delivery fee ₱ {saveAsQuote ? "(optional now — set in quote)" : "*"}
                    </span>
                    <input
                      name="delivery_fee"
                      type="number"
                      min={0}
                      step="0.01"
                      value={draft.deliveryFee}
                      onChange={(event) => setField("deliveryFee", event.target.value)}
                      placeholder="e.g. 150 (enter 0 for free delivery)"
                      required={!quoteEnabled}
                      className={FIELD}
                    />
                    <span className="text-[11px] text-muted-foreground">
                      {quoteEnabled
                        ? "You can leave this blank and set the final customer delivery fee when sending the quote."
                        : "Required for delivery. Enter 0 only for free delivery. The rider fee is a shop cost and is set separately on the order."}
                    </span>
                  </label>
                  <div className="min-w-0 rounded-xl border border-border/70 bg-background p-3 sm:col-span-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={LABEL}>
                        Map pin (optional — prints a Google Maps QR on the delivery form)
                      </span>
                      <button
                        type="button"
                        onClick={useMyLocation}
                        disabled={locating}
                        className="inline-flex min-h-10 items-center rounded-lg border border-border bg-background px-3 text-xs font-semibold hover:bg-muted disabled:opacity-50"
                      >
                        {locating ? "Locating…" : "Use my location"}
                      </button>
                    </div>
                    <div className="mt-2 grid min-w-0 gap-2 sm:grid-cols-2">
                      <label className="flex min-w-0 flex-col gap-1">
                        <span className={LABEL}>Latitude</span>
                        <input
                          name="lat"
                          value={draft.lat}
                          onChange={(event) => setField("lat", event.target.value)}
                          inputMode="decimal"
                          placeholder="11.585300"
                          className={FIELD}
                        />
                      </label>
                      <label className="flex min-w-0 flex-col gap-1">
                        <span className={LABEL}>Longitude</span>
                        <input
                          name="lng"
                          value={draft.lng}
                          onChange={(event) => setField("lng", event.target.value)}
                          inputMode="decimal"
                          placeholder="122.751100"
                          className={FIELD}
                        />
                      </label>
                    </div>
                    {draft.lat || draft.lng ? (
                      <button
                        type="button"
                        onClick={() => {
                          setField("lat", "");
                          setField("lng", "");
                        }}
                        className="mt-2 text-xs font-medium text-muted-foreground underline underline-offset-4"
                      >
                        Clear map pin
                      </button>
                    ) : null}
                    {locationError ? (
                      <p role="alert" className="mt-2 text-xs text-warning">
                        {locationError}
                      </p>
                    ) : null}
                  </div>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  The customer delivery fee is added to the order total now. Address is saved with
                  the delivery record.
                </p>
              </div>
            ) : (
              <p className="mt-3 text-xs text-muted-foreground">
                Pickup at {branchLabel}. The shelf code is assigned automatically when the order
                is saved.
              </p>
            )}
          </section>

          {/* 3. Items */}
          <section className="min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5">
            <div className="flex items-baseline gap-2">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-brand-plum-strong">
                3
              </span>
              <h2 className="text-base font-semibold">Items &amp; pricing</h2>
            </div>

            <div className="mt-4 flex flex-col gap-3">
              {items.map((item, index) => {
                const variant = variantById.get(item.variantId);
                const priceNumber = Number(item.unitPrice);
                const overridden =
                  Boolean(variant) &&
                  Number.isFinite(priceNumber) &&
                  roundMoney(priceNumber) !== roundMoney(variant?.price ?? 0);
                return (
                  <div
                    key={item.key}
                    className="min-w-0 rounded-xl border border-border/80 bg-muted/20 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Item {index + 1}
                      </p>
                      {items.length > 1 ? (
                        <button
                          type="button"
                          onClick={() =>
                            setItems((prev) => prev.filter((row) => row.key !== item.key))
                          }
                          className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-destructive hover:bg-destructive/10"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                          Remove
                        </button>
                      ) : null}
                    </div>

                    <div className="mt-2 grid min-w-0 gap-3 md:grid-cols-2">
                      <label className="flex min-w-0 flex-col gap-1 md:col-span-2">
                        <span className={LABEL}>Product / variant</span>
                        <select
                          name="variant_id"
                          value={item.variantId}
                          onChange={(event) => changeVariant(item.key, event.target.value)}
                          required
                          className={FIELD}
                        >
                          {variants.map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.label}
                              {option.isAddon ? " — add-on" : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex min-w-0 flex-col gap-1">
                        <span className={LABEL}>Quantity</span>
                        <input
                          name="qty"
                          type="number"
                          min="0.001"
                          max="10000"
                          step="0.001"
                          value={item.qty}
                          onChange={(event) => updateItem(item.key, { qty: event.target.value })}
                          required
                          className={FIELD}
                        />
                      </label>
                      <label className="flex min-w-0 flex-col gap-1">
                        <span className={LABEL}>
                          Unit price ₱{" "}
                          {variant ? (
                            <span className="font-normal">
                              (catalog {formatPeso(variant.price)})
                            </span>
                          ) : null}
                        </span>
                        <input
                          name="unit_price"
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={item.unitPrice}
                          onChange={(event) =>
                            updateItem(item.key, { unitPrice: event.target.value })
                          }
                          required
                          className={FIELD}
                        />
                      </label>
                    </div>

                    {overridden ? (
                      <div className="mt-3 grid min-w-0 gap-3 rounded-xl border border-warning/40 bg-warning/5 p-3 sm:grid-cols-2">
                        <p className="text-xs font-medium text-warning sm:col-span-2">
                          Price override — choose a reason (required).
                        </p>
                        <label className="flex min-w-0 flex-col gap-1">
                          <span className={LABEL}>Override reason *</span>
                          <select
                            name="override_reason"
                            value={item.overrideReason}
                            onChange={(event) =>
                              updateItem(item.key, { overrideReason: event.target.value })
                            }
                            required
                            className={FIELD}
                          >
                            <option value="">Choose reason…</option>
                            {OVERRIDE_REASONS.map((reason) => (
                              <option key={reason} value={reason}>
                                {reason.replaceAll("_", " ")}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex min-w-0 flex-col gap-1">
                          <span className={LABEL}>
                            Override note {item.overrideReason === "other" ? "*" : "(optional)"}
                          </span>
                          <input
                            name="override_note"
                            value={item.overrideNote}
                            onChange={(event) =>
                              updateItem(item.key, { overrideNote: event.target.value })
                            }
                            required={item.overrideReason === "other"}
                            className={FIELD}
                          />
                        </label>
                      </div>
                    ) : (
                      <>
                        <input type="hidden" name="override_reason" value="" />
                        <input type="hidden" name="override_note" value="" />
                      </>
                    )}

                    <p className="mt-2 text-right text-sm font-semibold">
                      Line total:{" "}
                      {formatPeso(
                        Number.isFinite(priceNumber)
                          ? roundMoney((Number(item.qty) || 0) * priceNumber)
                          : 0,
                      )}
                    </p>
                  </div>
                );
              })}

              <Button
                type="button"
                variant="outline"
                onClick={addItem}
                className="min-h-11 w-full sm:w-auto"
              >
                <Plus className="size-4" aria-hidden="true" />
                Add another item
              </Button>
            </div>
          </section>

          {/* 4. Notes */}
          <section className="min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5">
            <div className="flex items-baseline gap-2">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-brand-plum-strong">
                4
              </span>
              <h2 className="text-base font-semibold">Messages &amp; notes</h2>
            </div>
            <div className="mt-4 grid min-w-0 gap-3">
              <label className="flex min-w-0 flex-col gap-1">
                <span className={LABEL}>Card message (optional)</span>
                <textarea
                  name="card_message"
                  rows={2}
                  value={draft.cardMessage}
                  onChange={(event) => setField("cardMessage", event.target.value)}
                  className="w-full min-w-0 rounded-xl border border-input bg-background px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 sm:text-sm"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1">
                <span className={LABEL}>Special instructions (optional)</span>
                <textarea
                  name="special_instructions"
                  rows={2}
                  value={draft.specialInstructions}
                  onChange={(event) => setField("specialInstructions", event.target.value)}
                  className="w-full min-w-0 rounded-xl border border-input bg-background px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 sm:text-sm"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1">
                <span className={LABEL}>Internal notes (optional)</span>
                <textarea
                  name="internal_notes"
                  rows={2}
                  value={draft.internalNotes}
                  onChange={(event) => setField("internalNotes", event.target.value)}
                  className="w-full min-w-0 rounded-xl border border-input bg-background px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 sm:text-sm"
                />
              </label>
            </div>
          </section>
        </div>

        {/* Sticky order summary */}
        <aside className="min-w-0 lg:sticky lg:top-24">
          <div className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
            <h2 className="text-base font-semibold">Order summary</h2>
            <dl className="mt-3 flex flex-col gap-2 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Source</dt>
                <dd className="font-medium capitalize">{draft.source.replaceAll("_", " ")}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Fulfillment</dt>
                <dd className="text-right font-medium capitalize">
                  {draft.fulfillmentType} · {draft.fulfillmentDate || "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Slot</dt>
                <dd className="font-medium">
                  {slots.find((slot) => slot.id === draft.slotId)
                    ? slots.find((slot) => slot.id === draft.slotId)?.label.toLowerCase() ===
                      "open time"
                      ? "Open time"
                      : slots.find((slot) => slot.id === draft.slotId)?.letter
                    : "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-3 border-t border-border pt-2">
                <dt className="text-muted-foreground">Subtotal</dt>
                <dd>{formatPeso(subtotal)}</dd>
              </div>
              <label className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Discount ₱</span>
                <input
                  name="discount_total"
                  type="number"
                  min={0}
                  step="0.01"
                  value={draft.discountTotal}
                  onChange={(event) => setField("discountTotal", event.target.value)}
                  className="h-10 w-28 rounded-lg border border-input bg-background px-2 text-right text-sm"
                />
              </label>
              {isDelivery ? (
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Delivery fee</dt>
                  <dd>{formatPeso(deliveryFee)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between gap-3 border-t border-border pt-2 text-base font-semibold">
                <dt>Total</dt>
                <dd>{formatPeso(total)}</dd>
              </div>
              <div className="flex justify-between gap-3 text-xs text-muted-foreground">
                <dt>Minimum downpayment</dt>
                <dd className="font-semibold text-foreground">{formatPeso(minDownpayment)}</dd>
              </div>
              {quoteEnabled ? (
                <div className="rounded-xl border border-info/40 bg-info/10 p-3 text-xs text-info">
                  Custom quote: no payment will be recorded now. After creating, adjust items,
                  recipe, prices and delivery fee, then send the quote for customer approval.
                </div>
              ) : (
              <div className="rounded-xl border border-border bg-muted/40 p-3">
                <p className="text-xs font-semibold text-foreground">Downpayment received now</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Same rule as online ordering: pay at least {formatPeso(minDownpayment)} to confirm
                  immediately; leave blank/0 to keep the order awaiting payment confirmation.
                </p>
                <label className="mt-2 flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                  Amount received ₱ (optional)
                  <input
                    name="amount_received"
                    type="number"
                    min={0}
                    step="0.01"
                    max={total > 0 ? total : undefined}
                    value={draft.amountReceived}
                    onChange={(event) => setField("amountReceived", event.target.value)}
                    placeholder="0"
                    className="h-10 w-full rounded-lg border border-input bg-background px-2 text-right text-base text-foreground sm:text-sm"
                  />
                </label>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                    Payment method
                    <select
                      name="payment_method_id"
                      value={draft.paymentMethodId}
                      onChange={(event) => setField("paymentMethodId", event.target.value)}
                      className="h-10 w-full rounded-lg border border-input bg-background px-2 text-sm text-foreground"
                    >
                      {paymentMethods.length === 0 ? (
                        <option value="">No methods configured</option>
                      ) : null}
                      {paymentMethods.map((method) => (
                        <option key={method.id} value={method.id}>
                          {method.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                    Reference no. (optional)
                    <input
                      name="payment_reference"
                      value={draft.paymentReference}
                      onChange={(event) => setField("paymentReference", event.target.value)}
                      className="h-10 w-full rounded-lg border border-input bg-background px-2 text-sm text-foreground"
                    />
                  </label>
                </div>
                {received > 0 ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Balance after downpayment:{" "}
                    <strong className="text-foreground">{formatPeso(balanceAfter)}</strong>
                    {received > total ? " · amount exceeds total" : ""}
                  </p>
                ) : null}
              </div>
              )}
            </dl>

            {customOrdersEnabled ? (
            <label className="mt-3 flex min-h-11 items-start gap-2 rounded-xl border border-border bg-muted/40 p-3 text-sm">
              <input
                type="checkbox"
                name="save_as_quote"
                checked={saveAsQuote}
                onChange={(event) => {
                  setSaveAsQuote(event.target.checked);
                  if (event.target.checked) setField("amountReceived", "");
                }}
                className="mt-0.5 size-5 accent-primary"
              />
              <span>
                <span className="font-semibold">Save as custom quote</span>
                <span className="block text-xs text-muted-foreground">
                  For custom / Facebook orders: creates a quote_pending order instead of an awaiting
                  payment order. Set prices, recipe and delivery fee, then send the quote and copy
                  the tracking link to Messenger.
                </span>
              </span>
            </label>
            ) : null}

            <Button type="submit" className="mt-4 min-h-12 w-full text-base" disabled={isPending}>
              {isPending ? (quoteEnabled ? "Creating quote…" : "Creating order…") : quoteEnabled ? "Create quote" : "Create order"}
            </Button>
            <p className="mt-2 text-center text-xs text-muted-foreground">
              {quoteEnabled
                ? "Quote will be saved as Quote pending — no payment required until the customer accepts."
                : willConfirm
                  ? received > 0
                    ? "Downpayment meets the minimum — order will be confirmed immediately."
                    : "No downpayment required — order will be confirmed."
                  : `Waiting for payment confirmation — minimum downpayment ${formatPeso(minDownpayment)}.`}
            </p>
            <Link
              href="/staff/orders"
              className={cn(
                "mt-3 inline-flex min-h-10 w-full items-center justify-center rounded-xl border border-border px-3 text-sm font-medium hover:bg-muted",
              )}
            >
              Cancel
            </Link>
          </div>
        </aside>
      </div>
    </form>
  );
}
