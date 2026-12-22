"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  CircleAlert,
  Loader2,
  MapPin,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  Truck,
  Upload,
  X,
} from "lucide-react";

import { MapPinPicker } from "@/components/maps/map-pin-picker";
import { TurnstileWidget } from "@/components/security/turnstile-widget";
import { CustomOrderWorkflow } from "@/components/shop/custom-order-workflow";
import {
  placeCustomRequestAction,
  type PlaceCustomQuoteState,
} from "@/lib/custom/actions";
import type { CustomBuilderData, CustomBuilderOptionGroup } from "@/lib/custom/data";
import {
  requestCheckoutOtpAction,
  verifyCheckoutOtpAction,
  type OtpActionState,
} from "@/lib/checkout/actions";
import { earliestFulfillmentDate } from "@/lib/domain/checkout";
import {
  MAX_CUSTOM_NOTES,
  MAX_CUSTOM_QTY,
  MAX_CUSTOM_REFERENCE_FILES,
  validateCustomOptionSelection,
} from "@/lib/domain/custom";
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

const STEPS = ["Design", "Pickup or delivery", "Your details"];

export function CustomizeClient({
  settings,
  context,
  builder,
  initialProductSlug,
  verifiedEmail,
  turnstileSiteKey,
}: {
  settings: {
    pickupEnabled: boolean;
    deliveryEnabled: boolean;
    requireEmailOtp: boolean;
    mapTileUrl: string;
    facebookUrl: string;
  };
  context: {
    today: string;
    maxDate: string;
    branches: BranchOption[];
    slots: SlotOption[];
    capacity: Record<string, CapacitySnapshot>;
  };
  builder: CustomBuilderData;
  initialProductSlug: string | null;
  verifiedEmail: string | null;
  turnstileSiteKey: string;
}) {
  const initialProduct = useMemo(
    () => builder.products.find((product) => product.slug === initialProductSlug) ?? null,
    [builder.products, initialProductSlug],
  );
  const [step, setStep] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Step 1 — design
  const [startMode, setStartMode] = useState<"product" | "build">(
    initialProduct ? "product" : "build",
  );
  const [productId, setProductId] = useState(initialProduct?.id ?? builder.products[0]?.id ?? "");
  const [variantId, setVariantId] = useState(initialProduct?.variants[0]?.id ?? "");
  const [sizeTier, setSizeTier] = useState<string>("Medium");
  const [qty, setQty] = useState("1");
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string[]>>({});
  const [requestNotes, setRequestNotes] = useState("");
  const [referenceFiles, setReferenceFiles] = useState<File[]>([]);

  // Step 2 — fulfillment
  const [fulfillmentType, setFulfillmentType] = useState<"pickup" | "delivery">(
    settings.pickupEnabled ? "pickup" : "delivery",
  );
  const [branchId, setBranchId] = useState("");
  const [date, setDate] = useState("");
  const [slotId, setSlotId] = useState("");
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

  // Step 3 — contact + submit
  const [buyerName, setBuyerName] = useState("");
  const [buyerMobile, setBuyerMobile] = useState("");
  const [buyerEmail, setBuyerEmail] = useState("");
  const [verifiedEmailLocal, setVerifiedEmailLocal] = useState<string | null>(verifiedEmail);
  const [otpState, setOtpState] = useState<OtpActionState | null>(null);
  const [verifyState, setVerifyState] = useState<OtpActionState | null>(null);
  const [otpTurnstileToken, setOtpTurnstileToken] = useState("");
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [placeTurnstileToken, setPlaceTurnstileToken] = useState("");
  const [placeState, setPlaceState] = useState<PlaceCustomQuoteState | null>(null);

  const selectedProduct = builder.products.find((product) => product.id === productId) ?? null;
  const selectedVariant =
    selectedProduct?.variants.find((variant) => variant.id === variantId) ??
    selectedProduct?.variants[0] ??
    null;
  const effectiveProductId = startMode === "product" ? (selectedProduct?.id ?? "") : "";
  const effectiveVariantId =
    startMode === "product" ? (selectedVariant?.id ?? "") : "";

  const applicableGroups: CustomBuilderOptionGroup[] = useMemo(() => {
    if (startMode === "build") {
      return builder.optionGroups.filter((group) => group.applies_to_category_id === null);
    }
    const categoryId = selectedProduct?.category_id ?? "";
    return builder.optionGroups.filter(
      (group) =>
        group.applies_to_category_id === null || group.applies_to_category_id === categoryId,
    );
  }, [builder.optionGroups, selectedProduct, startMode]);

  const leadTimeHours =
    startMode === "product" ? Number(selectedProduct?.lead_time_hours ?? 0) : 0;
  const minDate =
    earliestFulfillmentDate(new Date(), leadTimeHours) > context.today
      ? earliestFulfillmentDate(new Date(), leadTimeHours)
      : context.today;
  const effectiveDate = date && date >= minDate ? date : minDate;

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
  const selectedBranch = eligibleBranches.find((branch) => branch.id === effectiveBranchId) ?? null;
  const selectedSlot = context.slots.find((slot) => slot.id === slotId) ?? null;
  const capacityKey =
    effectiveBranchId && effectiveDate && slotId ? `${effectiveBranchId}|${effectiveDate}|${slotId}` : "";
  const selectedCapacity = capacityKey ? context.capacity[capacityKey] : undefined;
  const selectedSlotBlocked = Boolean(
    selectedCapacity && selectedCapacity.currentCount >= selectedCapacity.maxOrders,
  );
  const emailVerified =
    !settings.requireEmailOtp ||
    Boolean(
      verifiedEmailLocal &&
        buyerEmail.trim() &&
        verifiedEmailLocal.toLowerCase() === buyerEmail.trim().toLowerCase(),
    );

  function pickProduct(product: (typeof builder.products)[number]) {
    setError(null);
    setStartMode("product");
    setProductId(product.id);
    setVariantId(product.variants[0]?.id ?? "");
    setSelectedOptions({});
  }

  function pickBuildYourOwn() {
    setError(null);
    setStartMode("build");
    setSelectedOptions({});
  }

  function toggleOption(group: CustomBuilderOptionGroup, optionId: string) {
    setError(null);
    setSelectedOptions((current) => {
      const selected = current[group.id] ?? [];
      if (group.input_type === "single") {
        return { ...current, [group.id]: selected[0] === optionId ? [] : [optionId] };
      }
      return {
        ...current,
        [group.id]: selected.includes(optionId)
          ? selected.filter((id) => id !== optionId)
          : [...selected, optionId],
      };
    });
  }

  function onFilesChange(nextFiles: FileList | null) {
    setError(null);
    if (!nextFiles) {
      setReferenceFiles([]);
      return;
    }
    const files = Array.from(nextFiles);
    if (files.length > MAX_CUSTOM_REFERENCE_FILES) {
      setError(`Upload up to ${MAX_CUSTOM_REFERENCE_FILES} reference photos.`);
      return;
    }
    for (const file of files) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        setError("Reference photos must be JPG, PNG or WebP images.");
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        setError("Each reference photo must be 5 MB or smaller.");
        return;
      }
    }
    setReferenceFiles(files);
  }

  function goNext() {
    setError(null);
    if (step === 1) {
      const qtyNumber = Number(qty);
      if (!Number.isInteger(qtyNumber) || qtyNumber <= 0 || qtyNumber > MAX_CUSTOM_QTY) {
        setError(`Enter a quantity between 1 and ${MAX_CUSTOM_QTY}.`);
        return;
      }
      if (startMode === "product" && (!selectedProduct || !selectedVariant)) {
        setError("Choose a design to customize.");
        return;
      }
      if (startMode === "build" && !sizeTier) {
        setError("Choose a size tier.");
        return;
      }
      const selectedOptionIds = Object.values(selectedOptions).flat();
      const optionError = validateCustomOptionSelection(
        applicableGroups.map((group) => ({
          id: group.id,
          name: group.name,
          input_type: group.input_type,
          is_required: group.is_required,
          option_ids: group.options.map((option) => option.id),
        })),
        selectedOptionIds,
      );
      if (optionError) {
        setError(optionError);
        return;
      }
      if (requestNotes.length > MAX_CUSTOM_NOTES) {
        setError(`Keep your notes under ${MAX_CUSTOM_NOTES} characters.`);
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
        setError("That time slot is fully booked. Choose another date or slot.");
        return;
      }
      if (fulfillmentType === "delivery") {
        if (!recipientName.trim()) {
          setError("Enter the recipient's name.");
          return;
        }
        if (!normalizeMobile(recipientMobile)) {
          setError("Enter a valid recipient mobile number (e.g. 0917 123 4567).");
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
      }
      setStep(3);
      return;
    }
  }

  function goBack() {
    setError(null);
    setStep((current) => Math.max(1, current - 1));
  }

  async function sendOtp(form: HTMLFormElement) {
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
  }

  async function verifyOtp(form: HTMLFormElement) {
    setError(null);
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
  }

  function submitRequest() {
    setError(null);
    setPlaceState(null);
    if (!buyerName.trim()) {
      setError("Enter your name.");
      return;
    }
    if (!normalizeMobile(buyerMobile)) {
      setError("Enter a valid PH mobile number (e.g. 0917 123 4567).");
      return;
    }
    if (!buyerEmail.trim()) {
      setError("Enter your email address.");
      return;
    }
    if (settings.requireEmailOtp && !emailVerified) {
      setError("Verify your email address first before submitting your request.");
      return;
    }
    if (!privacyConsent) {
      setError("Please agree to the privacy policy to submit your custom request.");
      return;
    }
    const formData = new FormData();
    formData.set("website", "");
    formData.set("turnstile_token", placeTurnstileToken);
    formData.set("start_type", startMode);
    formData.set("product_id", effectiveProductId);
    formData.set("variant_id", effectiveVariantId);
    formData.set("size_tier", startMode === "build" ? sizeTier : "");
    formData.set("qty", qty);
    formData.set("option_ids", JSON.stringify(Object.values(selectedOptions).flat()));
    formData.set("request_notes", requestNotes.trim());
    formData.set("fulfillment_type", fulfillmentType);
    formData.set("branch_id", effectiveBranchId);
    formData.set("fulfillment_date", effectiveDate);
    formData.set("slot_id", slotId);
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
    formData.set("buyer_name", buyerName.trim());
    formData.set("buyer_mobile", buyerMobile.trim());
    formData.set("buyer_email", buyerEmail.trim());
    formData.set("privacy_consent", "yes");
    for (const file of referenceFiles) formData.append("reference_photos", file);

    startTransition(async () => {
      const result = await placeCustomRequestAction(null, formData);
      setPlaceState(result);
      if (result.ok && result.url) {
        window.location.assign(result.url);
      } else {
        setError(result.error ?? "Could not submit your custom request. Please try again.");
      }
    });
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-plum">
            Custom design request
          </p>
          <h1 className="mt-1 font-heading text-3xl font-semibold tracking-tight">
            Design your own arrangement
          </h1>
        </div>
        <Link href="/shop" className="text-sm font-semibold text-brand-plum hover:underline">
          Back to shop
        </Link>
      </div>
      <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
        Pick a design to customize or build your own. Choose your flowers, wrapper and extras,
        upload reference photos, and tell us your notes. Every custom request is quoted by our
        team first — no price is shown and no payment is needed now.
      </p>

      <details className="group mt-4 rounded-2xl border border-border bg-card p-4 shadow-sm">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold">
          How customized orders work
          <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <CustomOrderWorkflow className="mt-3" />
      </details>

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
              {label}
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

      <div className="mt-5 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
        {step === 1 ? (
          <div className="flex flex-col gap-6">
            <div>
              <h2 className="font-heading text-xl font-semibold">Choose your starting point</h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={pickBuildYourOwn}
                  className={cn(
                    "flex min-h-20 flex-col items-start gap-1 rounded-2xl border p-4 text-left",
                    startMode === "build"
                      ? "border-primary bg-primary/5"
                      : "border-border bg-background hover:bg-secondary",
                  )}
                >
                  <span className="flex items-center gap-2 font-semibold">
                    <Sparkles className="size-4 text-brand-plum" aria-hidden="true" />
                    Build your own
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Choose a size tier and tell us the flowers, colors and style you want.
                  </span>
                </button>
                <div
                  className={cn(
                    "rounded-2xl border p-3",
                    startMode === "product"
                      ? "border-primary bg-primary/5"
                      : "border-border bg-background",
                  )}
                >
                  <p className="text-sm font-semibold">Customize a premade design</p>
                  {builder.products.length === 0 ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      No premade designs are marked customizable right now — use Build your own.
                    </p>
                  ) : (
                    <div className="mt-2 flex flex-col gap-2">
                      {builder.products.map((product) => {
                        const selected = startMode === "product" && productId === product.id;
                        return (
                          <button
                            key={product.id}
                            type="button"
                            onClick={() => pickProduct(product)}
                            aria-pressed={selected}
                            className={cn(
                              "flex min-h-12 items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left text-sm",
                              selected
                                ? "border-primary bg-background font-semibold text-brand-plum-strong"
                                : "border-border bg-background hover:bg-secondary",
                            )}
                          >
                            <span className="size-8 shrink-0 overflow-hidden rounded-lg bg-secondary">
                              {product.image_path ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={`/api/files/${product.image_path}`}
                                  alt=""
                                  className="size-full object-cover"
                                />
                              ) : null}
                            </span>
                            <span className="min-w-0">
                              <span className="block truncate">{product.name}</span>
                              <span className="block truncate text-[11px] font-normal text-muted-foreground">
                                {product.category_name}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {startMode === "product" && selectedProduct ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="text-sm font-semibold">Size / variant</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {selectedProduct.variants.map((variant) => (
                      <button
                        key={variant.id}
                        type="button"
                        onClick={() => setVariantId(variant.id)}
                        aria-pressed={variantId === variant.id}
                        className={cn(
                          "min-h-11 rounded-xl border px-3 text-sm font-medium",
                          variantId === variant.id
                            ? "border-primary bg-primary/10 font-semibold text-brand-plum-strong"
                            : "border-border bg-background hover:bg-secondary",
                        )}
                      >
                        {variant.name}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-sm font-semibold">Quantity</p>
                  <div className="mt-2 inline-flex items-center rounded-xl border border-border bg-background">
                    <button
                      type="button"
                      onClick={() => setQty((value) => String(Math.max(1, Number(value) - 1)))}
                      className="inline-flex size-11 items-center justify-center"
                      aria-label="Decrease quantity"
                    >
                      −
                    </button>
                    <span className="min-w-10 text-center text-base font-semibold">{qty}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setQty((value) => String(Math.min(MAX_CUSTOM_QTY, Number(value) + 1)))
                      }
                      className="inline-flex size-11 items-center justify-center"
                      aria-label="Increase quantity"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="text-sm font-semibold">Size tier</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {builder.sizeTiers.map((tier) => (
                      <button
                        key={tier}
                        type="button"
                        onClick={() => setSizeTier(tier)}
                        aria-pressed={sizeTier === tier}
                        className={cn(
                          "min-h-11 rounded-xl border px-3 text-sm font-medium",
                          sizeTier === tier
                            ? "border-primary bg-primary/10 font-semibold text-brand-plum-strong"
                            : "border-border bg-background hover:bg-secondary",
                        )}
                      >
                        {tier}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-sm font-semibold">Quantity</p>
                  <div className="mt-2 inline-flex items-center rounded-xl border border-border bg-background">
                    <button
                      type="button"
                      onClick={() => setQty((value) => String(Math.max(1, Number(value) - 1)))}
                      className="inline-flex size-11 items-center justify-center"
                      aria-label="Decrease quantity"
                    >
                      −
                    </button>
                    <span className="min-w-10 text-center text-base font-semibold">{qty}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setQty((value) => String(Math.min(MAX_CUSTOM_QTY, Number(value) + 1)))
                      }
                      className="inline-flex size-11 items-center justify-center"
                      aria-label="Increase quantity"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
            )}

            {applicableGroups.length > 0 ? (
              <div className="flex flex-col gap-4">
                <h2 className="font-heading text-xl font-semibold">Customize your arrangement</h2>
                {applicableGroups.map((group) => {
                  const chosenCount = (selectedOptions[group.id] ?? []).length;
                  return (
                    <details
                      key={group.id}
                      className="group rounded-xl border border-border bg-background px-3 py-2"
                    >
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 py-1.5 text-sm">
                        <span className="min-w-0">
                          <span className="font-semibold">
                            {group.name}
                            {group.is_required ? <span className="text-destructive"> *</span> : null}
                          </span>
                          <span className="ml-1.5 text-xs text-muted-foreground">
                            {group.input_type === "single" ? "Choose one" : "Choose any"}
                            {chosenCount > 0 ? ` · ${chosenCount} selected` : ""}
                          </span>
                        </span>
                        <ChevronDown
                          className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                          aria-hidden="true"
                        />
                      </summary>
                      <div className="flex flex-wrap gap-2 border-t border-border/70 pb-2 pt-3">
                      {group.options.map((option) => {
                        const selected = (selectedOptions[group.id] ?? []).includes(option.id);
                        return (
                          <button
                            key={option.id}
                            type="button"
                            onClick={() => toggleOption(group, option.id)}
                            aria-pressed={selected}
                            className={cn(
                              "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-sm",
                              selected
                                ? "border-primary bg-primary/10 font-semibold text-brand-plum-strong"
                                : "border-border bg-background hover:bg-secondary",
                            )}
                          >
                            {option.swatch_hex ? (
                              <span
                                aria-hidden="true"
                                className="size-4 rounded-full border border-black/10"
                                style={{ backgroundColor: option.swatch_hex }}
                              />
                            ) : null}
                            {option.name}
                            {selected ? <Check className="size-3.5" aria-hidden="true" /> : null}
                          </button>
                        );
                      })}
                      </div>
                    </details>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-xl border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                Customization options are not configured yet — just describe what you want in the
                notes below and we will quote it.
              </p>
            )}

            <label className="flex flex-col gap-1 text-sm font-semibold">
              Design notes / requests
              <textarea
                value={requestNotes}
                onChange={(event) => setRequestNotes(event.target.value)}
                maxLength={MAX_CUSTOM_NOTES}
                rows={4}
                placeholder="Tell us the occasion, favorite colors, specific flowers to include or avoid, budget guidance, etc."
                className="rounded-xl border border-input bg-background px-3 py-2 text-base font-normal outline-none focus:ring-2 focus:ring-ring sm:text-sm"
              />
            </label>

            <div>
              <p className="text-sm font-semibold">Reference photos (optional)</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Upload up to {MAX_CUSTOM_REFERENCE_FILES} JPG, PNG or WebP images (5 MB each max).
                Photos are visible only to our team.
              </p>
              <label className="mt-2 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border bg-background px-3 text-sm font-semibold hover:bg-secondary">
                <Upload className="size-4 text-brand-plum" aria-hidden="true" />
                Choose photos
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  className="sr-only"
                  onChange={(event) => onFilesChange(event.target.files)}
                />
              </label>
              {referenceFiles.length > 0 ? (
                <ul className="mt-2 flex flex-wrap gap-2">
                  {referenceFiles.map((file, index) => (
                    <li
                      key={`${file.name}-${index}`}
                      className="flex items-center gap-2 rounded-lg border border-border bg-background px-2 py-1 text-xs"
                    >
                      <span className="max-w-40 truncate">{file.name}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setReferenceFiles((current) => current.filter((_, i) => i !== index))
                        }
                        aria-label={`Remove ${file.name}`}
                        className="inline-flex size-7 items-center justify-center rounded-md hover:bg-secondary"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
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
                    Delivered to your recipient. Delivery fee is included in your quote.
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
                Preferred date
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
              Earliest available date for this request: <strong>{minDate}</strong>. Dates are in
              Asia/Manila time; our team will confirm the final schedule with your quote.
            </p>
            <div>
              <p className="text-sm font-semibold">Time slot</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {context.slots.map((slot) => {
                  const key =
                    effectiveBranchId && effectiveDate
                      ? `${effectiveBranchId}|${effectiveDate}|${slot.id}`
                      : "";
                  const rule = key ? context.capacity[key] : undefined;
                  const blocked = Boolean(rule && rule.currentCount >= rule.maxOrders);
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

            {fulfillmentType === "delivery" ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-sm font-semibold">
                    Recipient name
                    <input
                      value={recipientName}
                      onChange={(event) => setRecipientName(event.target.value)}
                      className="h-12 rounded-xl border border-input bg-background px-3 text-base font-normal outline-none focus:ring-2 focus:ring-ring sm:text-sm"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-sm font-semibold">
                    Recipient mobile number
                    <input
                      value={recipientMobile}
                      onChange={(event) => setRecipientMobile(event.target.value)}
                      inputMode="tel"
                      placeholder="0917 123 4567"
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
                    className="h-12 rounded-xl border border-input bg-background px-3 text-base font-normal outline-none focus:ring-2 focus:ring-ring sm:text-sm"
                  />
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-sm font-semibold">
                    Barangay
                    <input
                      value={barangay}
                      onChange={(event) => setBarangay(event.target.value)}
                      className="h-12 rounded-xl border border-input bg-background px-3 text-base font-normal outline-none focus:ring-2 focus:ring-ring sm:text-sm"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-sm font-semibold">
                    Municipality / city
                    <input
                      value={municipality}
                      onChange={(event) => setMunicipality(event.target.value)}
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
                placeholder="Timing, delivery instructions, etc."
                className="rounded-xl border border-input bg-background px-3 py-2 text-base font-normal outline-none focus:ring-2 focus:ring-ring sm:text-sm"
              />
            </label>
          </div>
        ) : null}

        {step === 3 ? (
          <div className="flex flex-col gap-4">
            <div>
              <h2 className="font-heading text-xl font-semibold">Your details</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                We use these to send your quote, tracking link and updates. No payment is needed
                now.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Full name
                <input
                  value={buyerName}
                  onChange={(event) => setBuyerName(event.target.value)}
                  autoComplete="name"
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
                className="h-12 rounded-xl border border-input bg-background px-3 text-base font-normal outline-none focus:ring-2 focus:ring-ring sm:text-sm"
              />
            </label>

            {settings.requireEmailOtp ? (
              <div className="rounded-2xl border border-border bg-muted/50 p-4">
                {emailVerified ? (
                  <p className="flex items-center gap-2 text-sm font-semibold text-success">
                    <ShieldCheck className="size-5" aria-hidden="true" />
                    Email verified on this device
                    {verifiedEmailLocal ? ` (${verifiedEmailLocal})` : ""}.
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
                        <TurnstileWidget siteKey={turnstileSiteKey} onToken={setOtpTurnstileToken} />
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

            <div className="rounded-2xl border border-border bg-background p-3 text-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Request summary
              </p>
              <p className="mt-1 font-semibold">
                {startMode === "product" && selectedProduct
                  ? `${selectedProduct.name} — ${selectedVariant?.name ?? ""}`
                  : `Build your own — ${sizeTier}`}{" "}
                × {qty}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {fulfillmentType === "delivery" ? "Delivery" : "Pickup"} · {effectiveDate} ·{" "}
                {selectedBranch?.name ?? ""}
                {selectedSlot ? ` · Slot ${selectedSlot.letter} ${selectedSlot.label}` : ""}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Price: <strong>To be quoted by our team.</strong> We will send your quote on your
                tracking page; you can accept it, request changes, or decline.
              </p>
            </div>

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

            <TurnstileWidget siteKey={turnstileSiteKey} onToken={setPlaceTurnstileToken} />
            {placeState?.error ? (
              <p className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {placeState.error}
              </p>
            ) : null}
            <button
              type="button"
              onClick={submitRequest}
              disabled={pending || !privacyConsent}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
            >
              {pending ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Submitting request…
                </>
              ) : (
                "Submit custom request"
              )}
            </button>
            <p className="text-center text-xs text-muted-foreground">
              You will go to your order tracking page after submitting. No payment is needed until
              you accept the quote.
            </p>
          </div>
        ) : null}

        {step < 3 ? (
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
              className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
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

      <div className="mt-5 flex flex-col gap-2 rounded-2xl border border-border bg-muted/50 p-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-center gap-2">
          {fulfillmentType === "delivery" ? (
            <Truck className="size-4 shrink-0 text-brand-plum" aria-hidden="true" />
          ) : (
            <MapPin className="size-4 shrink-0 text-brand-plum" aria-hidden="true" />
          )}
          Every custom request is reviewed and quoted by our team — you can accept, request changes,
          or decline on your tracking page.
        </p>
        {settings.facebookUrl ? (
          <a
            href={settings.facebookUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-border bg-background px-3 text-sm font-semibold text-foreground hover:bg-secondary"
          >
            <MessageCircle className="size-4 text-brand-plum" aria-hidden="true" />
            Message us instead
          </a>
        ) : null}
      </div>
    </div>
  );
}
