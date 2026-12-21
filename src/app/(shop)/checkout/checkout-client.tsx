"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleAlert,
  Loader2,
  MapPin,
  MessageCircle,
  ShieldCheck,
  Truck,
} from "lucide-react";

import { useCart } from "@/components/shop/cart-provider";
import { MapPinPicker } from "@/components/maps/map-pin-picker";
import { TurnstileWidget } from "@/components/security/turnstile-widget";
import {
  placeOrderAction,
  priceCartAction,
  requestCheckoutOtpAction,
  verifyCheckoutOtpAction,
  type OtpActionState,
} from "@/lib/checkout/actions";
import type { CartQuote, PlaceOrderState } from "@/lib/checkout/types";
import { formatPeso } from "@/lib/domain/costing";
import { normalizeMobile } from "@/lib/domain/pricing";
import { cn } from "@/lib/utils";

interface BranchOption {
  id: string;
  code: string;
  name: string;
  address: string | null;
  phone: string | null;
  accepts_online_pickup: boolean;
  is_pop_up: boolean;
  active_from: string | null;
  active_to: string | null;
}

interface SlotOption {
  id: string;
  letter: string;
  label: string;
}

interface CapacitySnapshot {
  maxOrders: number;
  currentCount: number;
}

export interface CheckoutClientProps {
  settings: {
    pickupEnabled: boolean;
    deliveryEnabled: boolean;
    requireEmailOtp: boolean;
    pickupMinDownpaymentPct: number;
    mapTileUrl: string;
    facebookUrl: string;
  };
  context: {
    today: string;
    maxDate: string;
    branches: BranchOption[];
    slots: SlotOption[];
    capacity: Record<string, CapacitySnapshot>;
    paymentMethodsConfigured: boolean;
  };
  verifiedEmail: string | null;
  turnstileSiteKey: string;
}

const STEPS = [
  "Cart",
  "Pickup or delivery",
  "Your details",
  "Delivery & message",
  "Review & place order",
];

function isSlotBlocked(rule: CapacitySnapshot | undefined): boolean {
  if (!rule) return false;
  return rule.currentCount >= rule.maxOrders;
}

export function CheckoutClient({
  settings,
  context,
  verifiedEmail,
  turnstileSiteKey,
}: CheckoutClientProps) {
  const { items, subtotal, updateQty, removeItem, clearCart, count } = useCart();
  const [quote, setQuote] = useState<CartQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(true);
  const [step, setStep] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const [fulfillmentType, setFulfillmentType] = useState<"pickup" | "delivery">(
    settings.pickupEnabled ? "pickup" : "delivery",
  );
  const [branchId, setBranchId] = useState("");
  const [date, setDate] = useState("");
  const [slotId, setSlotId] = useState("");

  const [buyerName, setBuyerName] = useState("");
  const [buyerMobile, setBuyerMobile] = useState("");
  const [buyerEmail, setBuyerEmail] = useState("");
  const [verifiedEmailLocal, setVerifiedEmailLocal] = useState<string | null>(verifiedEmail);
  const [otpState, setOtpState] = useState<OtpActionState | null>(null);
  const [verifyState, setVerifyState] = useState<OtpActionState | null>(null);
  const [otpTurnstileToken, setOtpTurnstileToken] = useState("");

  const [recipientName, setRecipientName] = useState("");
  const [recipientMobile, setRecipientMobile] = useState("");
  const [addressLine, setAddressLine] = useState("");
  const [barangay, setBarangay] = useState("");
  const [municipality, setMunicipality] = useState("");
  const [landmark, setLandmark] = useState("");
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [cardMessage, setCardMessage] = useState("");
  const [specialInstructions, setSpecialInstructions] = useState("");

  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [placeTurnstileToken, setPlaceTurnstileToken] = useState("");
  const [placeState, setPlaceState] = useState<PlaceOrderState | null>(null);

  const cartPayload = useMemo(
    () =>
      items.map((item) => ({
        variantId: item.variantId,
        qty: item.qty,
        addons: item.addons.map((addon) => ({ variantId: addon.variantId, qty: addon.qty })),
        options: item.options.map((option) => ({ optionId: option.optionId })),
        customizationNotes: item.customizationNotes,
      })),
    [items],
  );

  useEffect(() => {
    let cancelled = false;
    if (cartPayload.length === 0) {
      queueMicrotask(() => {
        if (cancelled) return;
        setQuote({ ok: false, error: "Your cart is empty." });
        setQuoteLoading(false);
      });
      return () => {
        cancelled = true;
      };
    }
    queueMicrotask(() => {
      if (!cancelled) setQuoteLoading(true);
    });
    priceCartAction(cartPayload)
      .then((result) => {
        if (cancelled) return;
        setQuote(result);
        if (!result.ok && result.error) setError(result.error);
      })
      .catch(() => {
        if (cancelled) return;
        setQuote({ ok: false, error: "Could not check your cart. Please refresh." });
      })
      .finally(() => {
        if (!cancelled) setQuoteLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cartPayload]);

  const minDate = quote?.earliestDate && quote.earliestDate > context.today ? quote.earliestDate : context.today;

  const eligibleBranches = useMemo(
    () =>
      context.branches.filter((branch) =>
        fulfillmentType === "pickup" ? branch.accepts_online_pickup : true,
      ),
    [context.branches, fulfillmentType],
  );

  const effectiveBranchId = eligibleBranches.some((branch) => branch.id === branchId)
    ? branchId
    : eligibleBranches[0]?.id ?? "";
  const effectiveDate =
    date && (!quote?.earliestDate || date >= quote.earliestDate) ? date : quote?.earliestDate ?? date;
  const selectedBranch = eligibleBranches.find((branch) => branch.id === effectiveBranchId) ?? null;
  const selectedSlot = context.slots.find((slot) => slot.id === slotId) ?? null;
  const capacityKey =
    effectiveBranchId && effectiveDate && slotId ? `${effectiveBranchId}|${effectiveDate}|${slotId}` : "";
  const selectedCapacity = capacityKey ? context.capacity[capacityKey] : undefined;
  const selectedSlotBlocked = isSlotBlocked(selectedCapacity);
  const emailVerified =
    !settings.requireEmailOtp ||
    Boolean(
      verifiedEmailLocal &&
        buyerEmail.trim() &&
        verifiedEmailLocal.toLowerCase() === buyerEmail.trim().toLowerCase(),
    );

  const lineItemsForSubmit = quote?.lines ?? [];
  const totals = quote?.totals;

  const goNext = () => {
    setError(null);
    if (step === 1) {
      if (!quote?.ok || !quote.lines || quote.lines.length === 0) {
        setError(quote?.error ?? "Your cart is empty.");
        return;
      }
      if (minDate > context.maxDate) {
        setError("Some items need more lead time than our online booking window. Please message us on Facebook.");
        return;
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      if (!selectedBranch) {
        setError("Choose a branch.");
        return;
      }
      if (!effectiveDate || effectiveDate < minDate || effectiveDate > context.maxDate) {
        setError(`Choose a fulfillment date between ${minDate} and ${context.maxDate}.`);
        return;
      }
      if (
        (selectedBranch.active_from && effectiveDate < selectedBranch.active_from) ||
        (selectedBranch.active_to && effectiveDate > selectedBranch.active_to)
      ) {
        setError("The selected branch is not active on that date. Choose another branch or date.");
        return;
      }
      if (!slotId || !selectedSlot) {
        setError("Choose a time slot.");
        return;
      }
      if (selectedSlotBlocked) {
        setError("That time slot is fully booked. Please choose another slot.");
        return;
      }
      setStep(3);
      return;
    }
    if (step === 3) {
      if (!buyerName.trim()) {
        setError("Enter your name.");
        return;
      }
      if (!normalizeMobile(buyerMobile)) {
        setError("Enter a valid PH mobile number (e.g. 0917 123 4567).");
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail.trim())) {
        setError("Enter a valid email address.");
        return;
      }
      if (!emailVerified) {
        setError("Verify your email address to continue.");
        return;
      }
      setStep(4);
      return;
    }
    if (step === 4) {
      if (fulfillmentType === "delivery") {
        if (!recipientName.trim()) {
          setError("Enter the recipient's name.");
          return;
        }
        if (!normalizeMobile(recipientMobile)) {
          setError("Enter a valid recipient mobile number.");
          return;
        }
        if (!addressLine.trim()) {
          setError("Enter the street address.");
          return;
        }
        if (!barangay.trim()) {
          setError("Enter the barangay.");
          return;
        }
        if (!municipality.trim()) {
          setError("Enter the municipality/city.");
          return;
        }
        const hasLat = lat.trim() !== "";
        const hasLng = lng.trim() !== "";
        if (hasLat !== hasLng) {
          setError("Enter both latitude and longitude, or clear the map pin.");
          return;
        }
        if (hasLat && hasLng) {
          const latNum = Number(lat);
          const lngNum = Number(lng);
          if (
            !Number.isFinite(latNum) ||
            !Number.isFinite(lngNum) ||
            latNum < -90 ||
            latNum > 90 ||
            lngNum < -180 ||
            lngNum > 180
          ) {
            setError("Enter a valid map pin or clear it.");
            return;
          }
        }
      }
      setStep(5);
      return;
    }
  };

  const goBack = () => {
    setError(null);
    setStep((current) => Math.max(1, current - 1));
  };

  const sendOtp = (form: HTMLFormElement) => {
    setError(null);
    setOtpState(null);
    setVerifyState(null);
    const formData = new FormData(form);
    formData.set("email", buyerEmail.trim());
    formData.set("turnstile_token", otpTurnstileToken);
    startTransition(async () => {
      const result = await requestCheckoutOtpAction(null, formData);
      setOtpState(result);
      if (!result.ok) setError(result.error ?? "Could not send the code.");
    });
  };

  const verifyOtp = (form: HTMLFormElement) => {
    setError(null);
    setVerifyState(null);
    const formData = new FormData(form);
    formData.set("email", buyerEmail.trim());
    startTransition(async () => {
      const result = await verifyCheckoutOtpAction(null, formData);
      setVerifyState(result);
      if (result.ok) {
        setVerifiedEmailLocal(result.email ?? buyerEmail.trim());
      } else {
        setError(result.error ?? "Could not verify the code.");
      }
    });
  };

  const submitOrder = (form: HTMLFormElement) => {
    setError(null);
    setPlaceState(null);
    const formData = new FormData(form);
    formData.set("turnstile_token", placeTurnstileToken);
    formData.set(
      "cart_json",
      JSON.stringify(
        items.map((item) => ({
          variantId: item.variantId,
          qty: item.qty,
          addons: item.addons.map((addon) => ({ variantId: addon.variantId, qty: addon.qty })),
          options: item.options.map((option) => ({ optionId: option.optionId })),
          customizationNotes: item.customizationNotes,
        })),
      ),
    );
    formData.set("fulfillment_type", fulfillmentType);
    formData.set("branch_id", effectiveBranchId);
    formData.set("fulfillment_date", effectiveDate);
    formData.set("slot_id", slotId);
    formData.set("buyer_name", buyerName.trim());
    formData.set("buyer_mobile", buyerMobile.trim());
    formData.set("buyer_email", buyerEmail.trim());
    formData.set("recipient_name", recipientName.trim());
    formData.set("recipient_mobile", recipientMobile.trim());
    formData.set("address_line", addressLine.trim());
    formData.set("barangay", barangay.trim());
    formData.set("municipality", municipality.trim());
    formData.set("landmark", landmark.trim());
    formData.set("lat", lat.trim());
    formData.set("lng", lng.trim());
    formData.set("card_message", cardMessage.trim());
    formData.set("special_instructions", specialInstructions.trim());
    if (!privacyConsent) {
      setError("Please agree to the privacy policy to place your order.");
      return;
    }
    formData.set("privacy_consent", "yes");
    startTransition(async () => {
      const result = await placeOrderAction(null, formData);
      setPlaceState(result);
      if (result.ok && result.url) {
        clearCart();
        try {
          window.localStorage.removeItem("shoppinher_cart_v1");
        } catch {
          // ignore
        }
        window.location.assign(result.url);
      } else {
        setError(result.error ?? "Could not place your order. Please try again.");
      }
    });
  };

  if (items.length === 0) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center px-4 py-16 text-center">
        <h1 className="font-heading text-2xl font-semibold">Your cart is empty</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Add a bouquet or gift before checking out.
        </p>
        <Link
          href="/shop"
          className="mt-5 inline-flex min-h-12 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
        >
          Shop the collection
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-plum">Checkout</p>
          <h1 className="mt-1 font-heading text-3xl font-semibold tracking-tight">Complete your order</h1>
        </div>
        <Link href="/cart" className="text-sm font-semibold text-brand-plum hover:underline">
          Back to cart
        </Link>
      </div>

      <ol className="mt-5 flex gap-2 overflow-x-auto pb-1 text-xs">
        {STEPS.map((label, index) => {
          const number = index + 1;
          const active = step === number;
          const done = step > number;
          return (
            <li
              key={label}
              className={cn(
                "flex min-w-fit items-center gap-1.5 rounded-full border px-3 py-1.5 font-medium",
                active
                  ? "border-primary bg-primary/10 text-brand-plum-strong"
                  : done
                    ? "border-success/30 bg-success/10 text-success"
                    : "border-border bg-background text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "inline-flex size-5 items-center justify-center rounded-full text-[11px] font-bold",
                  active
                    ? "bg-primary text-white"
                    : done
                      ? "bg-success text-white"
                      : "bg-secondary text-muted-foreground",
                )}
              >
                {done ? <Check className="size-3" aria-hidden="true" /> : number}
              </span>
              <span className="hidden sm:inline">{label}</span>
              {active ? <span className="sm:hidden">{label}</span> : null}
            </li>
          );
        })}
      </ol>

      {error ? (
        <p
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      ) : null}

      <div className="mt-5 grid gap-5 lg:grid-cols-[1.4fr_0.85fr]">
        <div className="min-w-0 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
          {step === 1 ? (
            <div>
              <h2 className="font-heading text-xl font-semibold">Your items ({count})</h2>
              {quoteLoading ? (
                <div className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Checking prices and availability…
                </div>
              ) : quote && !quote.ok ? (
                <p className="mt-3 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                  {quote.error}
                </p>
              ) : null}
              <ul className="mt-3 flex flex-col divide-y divide-border">
                {(quote?.lines ?? []).map((line, index) => {
                  const cartItem = items[index];
                  return (
                    <li key={`${line.variantId}-${index}`} className="flex gap-3 py-3">
                      <div className="size-16 shrink-0 overflow-hidden rounded-lg border border-border bg-secondary">
                        {line.imagePath ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={`/api/files/${line.imagePath}`}
                            alt=""
                            className="size-full object-cover"
                          />
                        ) : null}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold">
                          {line.productName} — {line.variantName}
                        </p>
                        <p className="text-xs text-muted-foreground">{formatPeso(line.unitPrice)} each</p>
                        {line.addons.length > 0 ? (
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            + {line.addons.map((addon) => `${addon.qty}× ${addon.productName}`).join(", ")}
                          </p>
                        ) : null}
                        {line.options.length > 0 ? (
                          <p className="text-xs text-muted-foreground">
                            {line.options.map((option) => option.name).join(", ")}
                          </p>
                        ) : null}
                        {line.customizationNotes ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Note: {line.customizationNotes}
                          </p>
                        ) : null}
                        <div className="mt-2 flex items-center justify-between gap-2">
                          {cartItem ? (
                            <div className="inline-flex items-center rounded-lg border border-border">
                              <button
                                type="button"
                                onClick={() => updateQty(cartItem.id, cartItem.qty - 1)}
                                className="inline-flex size-9 items-center justify-center"
                                aria-label="Decrease quantity"
                              >
                                −
                              </button>
                              <span className="min-w-8 text-center text-sm font-semibold">
                                {cartItem.qty}
                              </span>
                              <button
                                type="button"
                                onClick={() => updateQty(cartItem.id, cartItem.qty + 1)}
                                className="inline-flex size-9 items-center justify-center"
                                aria-label="Increase quantity"
                              >
                                +
                              </button>
                            </div>
                          ) : null}
                          <p className="text-sm font-semibold text-brand-plum-strong">
                            {formatPeso(line.lineTotal)}
                          </p>
                        </div>
                      </div>
                      {cartItem ? (
                        <button
                          type="button"
                          onClick={() => removeItem(cartItem.id)}
                          className="text-xs text-muted-foreground hover:text-destructive"
                        >
                          Remove
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              <p className="mt-3 text-xs text-muted-foreground">
                Totals on this page are calculated by our server from current catalog prices. The
                delivery fee (for delivery orders) is confirmed by staff after you place the order.
              </p>
            </div>
          ) : null}

          {step === 2 ? (
            <div className="flex flex-col gap-5">
              <div>
                <h2 className="font-heading text-xl font-semibold">Pickup or delivery</h2>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={!settings.pickupEnabled}
                    onClick={() => setFulfillmentType("pickup")}
                    className={cn(
                      "flex min-h-20 flex-col items-start gap-1 rounded-2xl border p-4 text-left disabled:cursor-not-allowed disabled:opacity-50",
                      fulfillmentType === "pickup"
                        ? "border-primary bg-primary/5"
                        : "border-border bg-background hover:bg-secondary",
                    )}
                  >
                    <span className="font-semibold">Pickup at shop</span>
                    <span className="text-xs text-muted-foreground">
                      Prepare your order and pick it up at your chosen branch and time slot.
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={!settings.deliveryEnabled}
                    onClick={() => setFulfillmentType("delivery")}
                    className={cn(
                      "flex min-h-20 flex-col items-start gap-1 rounded-2xl border p-4 text-left disabled:cursor-not-allowed disabled:opacity-50",
                      fulfillmentType === "delivery"
                        ? "border-primary bg-primary/5"
                        : "border-border bg-background hover:bg-secondary",
                    )}
                  >
                    <span className="font-semibold">Delivery</span>
                    <span className="text-xs text-muted-foreground">
                      Delivered to your recipient. Delivery fee confirmed by staff.
                    </span>
                  </button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm font-semibold">
                  Branch
                  <select
                    value={effectiveBranchId}
                    onChange={(event) => setBranchId(event.target.value)}
                    className="h-12 rounded-xl border border-input bg-background px-3 text-base font-normal sm:text-sm"
                  >
                    {eligibleBranches.length === 0 ? (
                      <option value="">No branch available</option>
                    ) : null}
                    {eligibleBranches.map((branch) => (
                      <option key={branch.id} value={branch.id}>
                        {branch.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm font-semibold">
                  Fulfillment date
                  <input
                    type="date"
                    value={effectiveDate}
                    min={minDate}
                    max={context.maxDate}
                    onChange={(event) => setDate(event.target.value)}
                    className="h-12 rounded-xl border border-input bg-background px-3 text-base font-normal sm:text-sm"
                  />
                </label>
              </div>
              {selectedBranch?.address ? (
                <p className="flex items-start gap-2 rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">
                  <MapPin className="mt-0.5 size-4 shrink-0 text-brand-plum" aria-hidden="true" />
                  <span>
                    {selectedBranch.name}
                    {selectedBranch.address ? ` · ${selectedBranch.address}` : ""}
                  </span>
                </p>
              ) : null}
              <p className="text-xs text-muted-foreground">
                Earliest available date for your cart: <strong>{minDate}</strong>. Dates are in
                Asia/Manila time.
              </p>
              <div>
                <p className="text-sm font-semibold">Time slot</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {context.slots.map((slot) => {
                    const key =
                      effectiveBranchId && effectiveDate
                        ? `${effectiveBranchId}|${effectiveDate}|${slot.id}`
                        : "";
                    const blocked = isSlotBlocked(key ? context.capacity[key] : undefined);
                    const selected = slotId === slot.id;
                    return (
                      <button
                        key={slot.id}
                        type="button"
                        disabled={blocked}
                        onClick={() => setSlotId(slot.id)}
                        className={cn(
                          "flex min-h-12 items-center justify-between gap-2 rounded-xl border px-3 text-left text-sm disabled:cursor-not-allowed disabled:opacity-50",
                          selected
                            ? "border-primary bg-primary/5 font-semibold text-brand-plum-strong"
                            : "border-border bg-background hover:bg-secondary",
                        )}
                      >
                        <span>
                          {slot.letter} · {slot.label}
                        </span>
                        {blocked ? (
                          <span className="text-xs font-medium text-destructive">Fully booked</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
                {selectedSlotBlocked ? (
                  <p className="mt-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                    This time slot is fully booked. Please choose another date or slot.
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          {step === 3 ? (
            <div className="flex flex-col gap-4">
              <div>
                <h2 className="font-heading text-xl font-semibold">Your details</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  We use these to send your order updates and tracking link.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm font-semibold">
                  Full name
                  <input
                    value={buyerName}
                    onChange={(event) => setBuyerName(event.target.value)}
                    autoComplete="name"
                    required
                    className="h-12 rounded-xl border border-input bg-background px-3 text-base font-normal outline-none focus:ring-2 focus:ring-ring sm:text-sm"
                  />
                </label>
                <label className="flex flex-col gap-1 text-sm font-semibold">
                  Mobile number
                  <input
                    value={buyerMobile}
                    onChange={(event) => setBuyerMobile(event.target.value)}
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder="0917 123 4567"
                    required
                    className="h-12 rounded-xl border border-input bg-background px-3 text-base font-normal outline-none focus:ring-2 focus:ring-ring sm:text-sm"
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Email address
                <input
                  value={buyerEmail}
                  onChange={(event) => {
                    setBuyerEmail(event.target.value);
                    setOtpState(null);
                    setVerifyState(null);
                  }}
                  type="email"
                  autoComplete="email"
                  required
                  className="h-12 rounded-xl border border-input bg-background px-3 text-base font-normal outline-none focus:ring-2 focus:ring-ring sm:text-sm"
                />
              </label>

              {settings.requireEmailOtp ? (
                <div className="rounded-2xl border border-border bg-muted/50 p-4">
                  {emailVerified ? (
                    <p className="flex items-center gap-2 text-sm font-semibold text-success">
                      <ShieldCheck className="size-5" aria-hidden="true" />
                      Email verified on this device{verifiedEmailLocal ? ` (${verifiedEmailLocal})` : ""}.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-3">
                      <p className="text-sm font-semibold">Verify your email</p>
                      <p className="text-xs text-muted-foreground">
                        We will send a 6-digit code valid for 10 minutes. This device will be
                        remembered for 30 days.
                      </p>
                      {otpState?.ok ? (
                        <form
                          onSubmit={(event) => {
                            event.preventDefault();
                            verifyOtp(event.currentTarget);
                          }}
                          className="flex flex-col gap-2"
                        >
                          <p className="rounded-xl border border-info/40 bg-info/10 px-3 py-2 text-xs text-info">
                            {otpState.message}
                          </p>
                          <label className="flex flex-col gap-1 text-xs font-semibold">
                            6-digit code
                            <input
                              name="code"
                              required
                              inputMode="numeric"
                              pattern="[0-9]{6}"
                              maxLength={6}
                              placeholder="123456"
                              className="h-12 rounded-xl border border-input bg-background px-3 text-center font-mono text-lg tracking-[0.3em] font-normal outline-none focus:ring-2 focus:ring-ring"
                            />
                          </label>
                          {verifyState?.error ? (
                            <p className="text-xs text-destructive">{verifyState.error}</p>
                          ) : null}
                          <button
                            type="submit"
                            disabled={pending}
                            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60"
                          >
                            {pending ? "Verifying…" : "Verify email"}
                          </button>
                        </form>
                      ) : (
                        <form
                          onSubmit={(event) => {
                            event.preventDefault();
                            sendOtp(event.currentTarget);
                          }}
                          className="flex flex-col gap-2"
                        >
                          <TurnstileWidget
                            siteKey={turnstileSiteKey}
                            onToken={setOtpTurnstileToken}
                          />
                          <button
                            type="submit"
                            disabled={pending || !buyerEmail.trim()}
                            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60"
                          >
                            {pending ? "Sending…" : "Send verification code"}
                          </button>
                          {otpState?.error ? (
                            <p className="text-xs text-destructive">{otpState.error}</p>
                          ) : null}
                        </form>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <p className="rounded-xl border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                  Email verification is currently disabled by the shop.
                </p>
              )}
            </div>
          ) : null}

          {step === 4 ? (
            <div className="flex flex-col gap-4">
              <div>
                <h2 className="font-heading text-xl font-semibold">
                  {fulfillmentType === "delivery" ? "Delivery details" : "Pickup details & message"}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {fulfillmentType === "delivery"
                    ? "Tell us where to deliver and drop a pin so our rider can find you."
                    : `We will prepare your order at ${selectedBranch?.name ?? "your chosen branch"}. Add an optional card message below.`}
                </p>
              </div>

              {fulfillmentType === "delivery" ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="flex flex-col gap-1 text-sm font-semibold">
                      Recipient name
                      <input
                        value={recipientName}
                        onChange={(event) => setRecipientName(event.target.value)}
                        required
                        className="h-12 rounded-xl border border-input bg-background px-3 text-base font-normal outline-none focus:ring-2 focus:ring-ring sm:text-sm"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-sm font-semibold">
                      Recipient mobile number
                      <input
                        value={recipientMobile}
                        onChange={(event) => setRecipientMobile(event.target.value)}
                        inputMode="tel"
                        required
                        className="h-12 rounded-xl border border-input bg-background px-3 text-base font-normal outline-none focus:ring-2 focus:ring-ring sm:text-sm"
                      />
                    </label>
                  </div>
                  <label className="flex flex-col gap-1 text-sm font-semibold">
                    Street address, house/building no.
                    <input
                      value={addressLine}
                      onChange={(event) => setAddressLine(event.target.value)}
                      autoComplete="street-address"
                      required
                      className="h-12 rounded-xl border border-input bg-background px-3 text-base font-normal outline-none focus:ring-2 focus:ring-ring sm:text-sm"
                    />
                  </label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="flex flex-col gap-1 text-sm font-semibold">
                      Barangay
                      <input
                        value={barangay}
                        onChange={(event) => setBarangay(event.target.value)}
                        required
                        className="h-12 rounded-xl border border-input bg-background px-3 text-base font-normal outline-none focus:ring-2 focus:ring-ring sm:text-sm"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-sm font-semibold">
                      Municipality / city
                      <input
                        value={municipality}
                        onChange={(event) => setMunicipality(event.target.value)}
                        required
                        className="h-12 rounded-xl border border-input bg-background px-3 text-base font-normal outline-none focus:ring-2 focus:ring-ring sm:text-sm"
                      />
                    </label>
                  </div>
                  <label className="flex flex-col gap-1 text-sm font-semibold">
                    Landmark or delivery note (optional)
                    <input
                      value={landmark}
                      onChange={(event) => setLandmark(event.target.value)}
                      placeholder="e.g. Near the barangay hall, blue gate"
                      className="h-12 rounded-xl border border-input bg-background px-3 text-base font-normal outline-none focus:ring-2 focus:ring-ring sm:text-sm"
                    />
                  </label>
                  <div>
                    <p className="text-sm font-semibold">Map pin (optional but very helpful)</p>
                    <p className="mb-2 mt-0.5 text-xs text-muted-foreground">
                      Use your current location, tap the map or drag the marker.
                    </p>
                    <MapPinPicker
                      lat={lat}
                      lng={lng}
                      tileUrl={settings.mapTileUrl}
                      onChange={(nextLat, nextLng) => {
                        setLat(nextLat);
                        setLng(nextLng);
                      }}
                    />
                  </div>
                </>
              ) : null}

              <label className="flex flex-col gap-1 text-sm font-semibold">
                Card message (optional)
                <textarea
                  value={cardMessage}
                  onChange={(event) => setCardMessage(event.target.value)}
                  maxLength={300}
                  rows={3}
                  placeholder="Write a message for the recipient…"
                  className="rounded-xl border border-input bg-background px-3 py-2 text-base font-normal outline-none focus:ring-2 focus:ring-ring sm:text-sm"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Special instructions (optional)
                <textarea
                  value={specialInstructions}
                  onChange={(event) => setSpecialInstructions(event.target.value)}
                  maxLength={300}
                  rows={2}
                  placeholder="Color preference, timing, etc."
                  className="rounded-xl border border-input bg-background px-3 py-2 text-base font-normal outline-none focus:ring-2 focus:ring-ring sm:text-sm"
                />
              </label>
            </div>
          ) : null}

          {step === 5 ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                submitOrder(event.currentTarget);
              }}
              className="flex flex-col gap-4"
            >
              <h2 className="font-heading text-xl font-semibold">Review your order</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-border bg-background p-3 text-sm">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Fulfillment
                  </p>
                  <p className="mt-1 font-semibold capitalize">
                    {fulfillmentType} · {effectiveDate}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {selectedBranch?.name} · Slot {selectedSlot?.letter} {selectedSlot?.label}
                  </p>
                </div>
                <div className="rounded-2xl border border-border bg-background p-3 text-sm">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Buyer
                  </p>
                  <p className="mt-1 font-semibold">{buyerName}</p>
                  <p className="text-xs text-muted-foreground">
                    {buyerMobile} · {buyerEmail}
                  </p>
                </div>
                {fulfillmentType === "delivery" ? (
                  <div className="rounded-2xl border border-border bg-background p-3 text-sm sm:col-span-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Deliver to
                    </p>
                    <p className="mt-1 font-semibold">
                      {recipientName} · {recipientMobile}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {[addressLine, barangay, municipality, landmark].filter(Boolean).join(", ")}
                    </p>
                    {lat && lng ? (
                      <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                        Pin: {lat}, {lng}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="rounded-2xl border border-border bg-background p-3">
                <p className="text-sm font-semibold">Items</p>
                <ul className="mt-2 flex flex-col divide-y divide-border/70 text-sm">
                  {lineItemsForSubmit.map((line, index) => (
                    <li key={`${line.variantId}-${index}`} className="flex justify-between gap-2 py-1.5">
                      <span className="min-w-0">
                        {line.qty} × {line.productName} — {line.variantName}
                        {line.addons.length > 0 ? (
                          <span className="block text-xs text-muted-foreground">
                            + {line.addons.map((addon) => `${addon.qty}× ${addon.productName}`).join(", ")}
                          </span>
                        ) : null}
                        {line.options.length > 0 ? (
                          <span className="block text-xs text-muted-foreground">
                            {line.options.map((option) => option.name).join(", ")}
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 font-medium">{formatPeso(line.lineTotal)}</span>
                    </li>
                  ))}
                </ul>
                <dl className="mt-3 border-t border-border pt-2 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Subtotal</dt>
                    <dd>{formatPeso(totals?.subtotal ?? subtotal)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Delivery fee</dt>
                    <dd className="text-right text-xs text-muted-foreground">
                      {fulfillmentType === "delivery" ? "To be confirmed by staff" : "—"}
                    </dd>
                  </div>
                  <div className="flex justify-between border-t border-border pt-2 font-semibold">
                    <dt>Total (excluding pending delivery fee)</dt>
                    <dd>{formatPeso(totals?.subtotal ?? subtotal)}</dd>
                  </div>
                  <div className="mt-2 flex justify-between text-brand-plum-strong">
                    <dt className="font-semibold">Amount due now</dt>
                    <dd className="font-semibold">
                      {formatPeso(
                        fulfillmentType === "pickup"
                          ? totals?.pickupMinPayment ?? 0
                          : totals?.deliveryMinPayment ?? 0,
                      )}
                    </dd>
                  </div>
                </dl>
                <p className="mt-2 text-xs text-muted-foreground">
                  {fulfillmentType === "pickup"
                    ? `Pickup orders need at least ${settings.pickupMinDownpaymentPct}% now to confirm; you may pay the rest before pickup.`
                    : "Delivery orders are confirmed after the items total is paid. The delivery fee is added by staff after review and shown on your tracking page."}
                </p>
              </div>

              {cardMessage || specialInstructions ? (
                <div className="rounded-2xl border border-border bg-background p-3 text-sm">
                  {cardMessage ? (
                    <p>
                      <span className="font-semibold">Card message:</span> {cardMessage}
                    </p>
                  ) : null}
                  {specialInstructions ? (
                    <p className="mt-1">
                      <span className="font-semibold">Special instructions:</span>{" "}
                      {specialInstructions}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {!context.paymentMethodsConfigured ? (
                <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                  Online payment methods are not configured yet. You can still place the order and
                  arrange payment with our staff.
                </p>
              ) : null}

              <label className="flex items-start gap-2 rounded-xl border border-border bg-muted/40 p-3 text-sm">
                <input
                  type="checkbox"
                  checked={privacyConsent}
                  onChange={(event) => setPrivacyConsent(event.target.checked)}
                  className="mt-0.5 size-5 accent-primary"
                />
                <span>
                  I agree to the{" "}
                  <Link href="/policies/privacy" target="_blank" className="text-brand-plum underline">
                    privacy policy
                  </Link>
                  ,{" "}
                  <Link href="/policies/delivery" target="_blank" className="text-brand-plum underline">
                    delivery policy
                  </Link>{" "}
                  and{" "}
                  <Link href="/policies/refund" target="_blank" className="text-brand-plum underline">
                    refund policy
                  </Link>
                  .
                </span>
              </label>

              <input type="hidden" name="website" value="" tabIndex={-1} autoComplete="off" />
              <TurnstileWidget siteKey={turnstileSiteKey} onToken={setPlaceTurnstileToken} />
              {placeState?.error ? (
                <p className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                  {placeState.error}
                </p>
              ) : null}
              <button
                type="submit"
                disabled={pending || !quote?.ok || !privacyConsent}
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
              >
                {pending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    Placing order…
                  </>
                ) : (
                  "Place order"
                )}
              </button>
              <p className="text-center text-xs text-muted-foreground">
                You will go to your order payment &amp; tracking page after placing the order.
              </p>
            </form>
          ) : null}

          {step < 5 ? (
            <div className="mt-6 flex items-center justify-between gap-2 border-t border-border pt-4">
              {step > 1 ? (
                <button
                  type="button"
                  onClick={goBack}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border px-4 text-sm font-semibold hover:bg-secondary"
                >
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  Back
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={goNext}
                disabled={quoteLoading || (step === 1 && !quote?.ok)}
                className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
              >
                Continue
                <ArrowRight className="size-4" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="mt-4">
              <button
                type="button"
                onClick={goBack}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border px-4 text-sm font-semibold hover:bg-secondary"
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
                Back to delivery details
              </button>
            </div>
          )}
        </div>

        <aside className="h-fit rounded-2xl border border-border bg-card p-4 shadow-sm lg:sticky lg:top-28">
          <h2 className="font-heading text-lg font-semibold">Order summary</h2>
          <dl className="mt-3 flex flex-col gap-2 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Items ({count})</dt>
              <dd>{formatPeso(totals?.subtotal ?? subtotal)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Delivery fee</dt>
              <dd className="text-right text-xs text-muted-foreground">
                {fulfillmentType === "delivery" ? "To be confirmed by staff" : "—"}
              </dd>
            </div>
            {totals ? (
              <div className="flex justify-between border-t border-border pt-2">
                <dt className="font-semibold">Amount due now</dt>
                <dd className="font-semibold text-brand-plum-strong">
                  {formatPeso(
                    fulfillmentType === "pickup" ? totals.pickupMinPayment : totals.deliveryMinPayment,
                  )}
                </dd>
              </div>
            ) : null}
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">
            Prices are validated by the server when you place the order. Delivery fee is pending
            until staff confirm it.
          </p>
          {settings.facebookUrl ? (
            <a
              href={settings.facebookUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-border px-3 text-sm font-semibold hover:bg-secondary"
            >
              <MessageCircle className="size-4 text-brand-plum" aria-hidden="true" />
              Need help? Message us
            </a>
          ) : null}
          <div className="mt-4 flex items-start gap-2 rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">
            {fulfillmentType === "delivery" ? (
              <Truck className="mt-0.5 size-4 shrink-0 text-brand-plum" aria-hidden="true" />
            ) : (
              <MapPin className="mt-0.5 size-4 shrink-0 text-brand-plum" aria-hidden="true" />
            )}
            <span>
              {fulfillmentType === "delivery"
                ? "We will message you the delivery fee once set, and you can pay any balance from your tracking page."
                : "Pickup orders are prepared at your chosen branch and time slot. Show your tracker QR when you arrive."}
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
