"use server";

import { revalidatePath } from "next/cache";

import { query, withTransaction } from "@/lib/db/server";
import { dbErrorMessage, setAuditContext } from "@/lib/db/audit";
import {
  checkoutLineTotal,
  computeCheckoutTotals,
  earliestFulfillmentDate,
  isValidCheckoutQty,
  maxLeadTimeHours,
  normalizeAddonSelection,
  normalizeCheckoutEmail,
  type CheckoutItemInput,
  type PricedCheckoutItem,
} from "@/lib/domain/checkout";
import { isValidIsoDate } from "@/lib/domain/format";
import { parseCoordinates } from "@/lib/domain/delivery";
import { normalizeMobile } from "@/lib/domain/pricing";
import { serverEnv } from "@/lib/env";
import { requestEmailOtp, verifyEmailOtp } from "@/lib/security/otp";
import { clientIp, rateLimit, userAgent, verifyTurnstile } from "@/lib/security/rate";
import {
  emailMatchesVerifiedCookie,
  readVerifiedEmail,
  setVerifiedEmailCookie,
} from "@/lib/security/verified-device";
import { readStorefrontSettings } from "@/lib/storefront/data";
import type { CartQuote, PlaceOrderState } from "./types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_LINES = 20;

function parseCartJson(raw: string): { items?: CheckoutItemInput[]; error?: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { error: "Your cart could not be read. Please refresh and try again." };
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { error: "Your cart is empty." };
  }
  if (parsed.length > MAX_LINES) return { error: "Your cart has too many different items." };
  const items: CheckoutItemInput[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object") return { error: "Invalid cart item." };
    const item = entry as Record<string, unknown>;
    const variantId = typeof item.variantId === "string" ? item.variantId.trim() : "";
    if (!UUID_RE.test(variantId)) return { error: "Invalid cart item." };
    const qty = Number(item.qty);
    if (!isValidCheckoutQty(qty)) return { error: "Enter a valid quantity for every item." };
    const rawAddons = Array.isArray(item.addons) ? item.addons : [];
    const addons = normalizeAddonSelection(
      rawAddons
        .map((addon) => {
          if (!addon || typeof addon !== "object") return null;
          const value = addon as Record<string, unknown>;
          const addonVariantId =
            typeof value.variantId === "string" ? value.variantId.trim() : "";
          const addonQty = Number(value.qty);
          if (!UUID_RE.test(addonVariantId) || !isValidCheckoutQty(addonQty)) return null;
          return { variantId: addonVariantId, qty: addonQty };
        })
        .filter((addon): addon is { variantId: string; qty: number } => addon !== null),
    );
    const rawOptions = Array.isArray(item.options) ? item.options : [];
    const options = rawOptions
      .map((option) => {
        if (!option || typeof option !== "object") return null;
        const value = option as Record<string, unknown>;
        const optionId = typeof value.optionId === "string" ? value.optionId.trim() : "";
        return UUID_RE.test(optionId) ? { optionId } : null;
      })
      .filter((option): option is { optionId: string } => option !== null);
    const customizationNotes =
      typeof item.customizationNotes === "string"
        ? item.customizationNotes.trim().slice(0, 500) || null
        : null;
    items.push({ variantId, qty, addons, options, customizationNotes });
  }
  return { items };
}

async function buildCartQuote(items: CheckoutItemInput[]): Promise<CartQuote> {
  if (items.length === 0) return { ok: false, error: "Your cart is empty." };
  const variantIds = Array.from(new Set(items.map((item) => item.variantId)));
  const addonVariantIds = Array.from(
    new Set(items.flatMap((item) => (item.addons ?? []).map((addon) => addon.variantId))),
  );
  const optionIds = Array.from(
    new Set(items.flatMap((item) => (item.options ?? []).map((option) => option.optionId))),
  );

  const [variantResult, addonResult, optionResult, settings] = await Promise.all([
    query<{
      id: string;
      sku: string;
      name: string;
      price: string;
      product_id: string;
      product_name: string;
      slug: string;
      is_addon: boolean;
      is_sold_out: boolean;
      is_visible_online: boolean;
      status: string;
      category_visible: boolean;
      category_archived: string | null;
      lead_time_hours: number;
      available_from: string | null;
      available_to: string | null;
      category_id: string;
      image_path: string | null;
    }>(
      `select v.id, v.sku, v.name, v.price, p.id as product_id, p.name as product_name,
              p.slug, p.is_addon, p.is_sold_out, p.is_visible_online, p.status,
              c.is_visible_online as category_visible, c.archived_at::text as category_archived,
              p.lead_time_hours,
              to_char(p.available_from, 'YYYY-MM-DD') as available_from,
              to_char(p.available_to, 'YYYY-MM-DD') as available_to,
              p.category_id,
              (select pi.path_full from product_images pi where pi.product_id = p.id
                order by pi.is_primary desc, pi.sort_order limit 1) as image_path
         from product_variants v
         join products p on p.id = v.product_id
         join categories c on c.id = p.category_id
        where v.id = any($1::uuid[]) and v.is_active`,
      [variantIds],
    ),
    addonVariantIds.length > 0
      ? query<{
          id: string;
          name: string;
          price: string;
          product_name: string;
          product_status: string;
          is_addon: boolean;
          is_sold_out: boolean;
          is_visible_online: boolean;
          available_from: string | null;
          available_to: string | null;
        }>(
          `select v.id, v.name, v.price, p.name as product_name, p.status as product_status,
                  p.is_addon, p.is_sold_out, p.is_visible_online,
                  to_char(p.available_from, 'YYYY-MM-DD') as available_from,
                  to_char(p.available_to, 'YYYY-MM-DD') as available_to
             from product_variants v join products p on p.id = v.product_id
            where v.id = any($1::uuid[]) and v.is_active`,
          [addonVariantIds],
        )
      : Promise.resolve({
          rows: [] as {
            id: string;
            name: string;
            price: string;
            product_name: string;
            product_status: string;
            is_addon: boolean;
            is_sold_out: boolean;
            is_visible_online: boolean;
            available_from: string | null;
            available_to: string | null;
          }[],
        }),
    optionIds.length > 0
      ? query<{ id: string; name: string; group_id: string; category_id: string | null }>(
          `select o.id, o.name, og.id as group_id, og.applies_to_category_id as category_id
             from options o join option_groups og on og.id = o.group_id
            where o.id = any($1::uuid[]) and o.is_active and og.is_active`,
          [optionIds],
        )
      : Promise.resolve({
          rows: [] as { id: string; name: string; group_id: string; category_id: string | null }[],
        }),
    readStorefrontSettings(),
  ]);

  const variantMap = new Map(variantResult.rows.map((row) => [row.id, row]));
  const addonMap = new Map(addonResult.rows.map((row) => [row.id, row]));
  const optionMap = new Map(optionResult.rows.map((row) => [row.id, row]));
  const lines: PricedCheckoutItem[] = [];

  for (const item of items) {
    const variant = variantMap.get(item.variantId);
    if (
      !variant ||
      variant.is_addon ||
      variant.status !== "active" ||
      !variant.is_visible_online ||
      !variant.category_visible ||
      variant.category_archived !== null
    ) {
      return { ok: false, error: "One of the items in your cart is no longer available." };
    }
    if (variant.is_sold_out) return { ok: false, error: `${variant.product_name} is sold out.` };

    const addons: PricedCheckoutItem["addons"] = [];
    for (const addon of item.addons ?? []) {
      const addonVariant = addonMap.get(addon.variantId);
      if (
        !addonVariant ||
        !addonVariant.is_addon ||
        addonVariant.product_status !== "active" ||
        !addonVariant.is_visible_online ||
        addonVariant.is_sold_out
      ) {
        return { ok: false, error: "One of the selected add-ons is no longer available." };
      }
      addons.push({
        variantId: addonVariant.id,
        productName: addonVariant.product_name,
        variantName: addonVariant.name,
        unitPrice: Number(addonVariant.price),
        qty: addon.qty,
      });
    }

    const options: PricedCheckoutItem["options"] = [];
    for (const option of item.options ?? []) {
      const optionRow = optionMap.get(option.optionId);
      if (
        !optionRow ||
        (optionRow.category_id !== null && optionRow.category_id !== variant.category_id)
      ) {
        return { ok: false, error: "One of the selected options is no longer available." };
      }
      if (options.some((selected) => selected.optionId === optionRow.id)) continue;
      options.push({ optionId: optionRow.id, name: optionRow.name });
    }

    const unitPrice = Number(variant.price);
    const addonTotalPerUnit = addons.reduce((sum, addon) => sum + addon.qty * addon.unitPrice, 0);
    lines.push({
      variantId: variant.id,
      productId: variant.product_id,
      slug: variant.slug,
      productName: variant.product_name,
      variantName: variant.name,
      sku: variant.sku,
      imagePath: variant.image_path,
      unitPrice,
      qty: item.qty,
      addons,
      options,
      customizationNotes: item.customizationNotes ?? null,
      addonTotalPerUnit,
      lineTotal: checkoutLineTotal(unitPrice, item.qty, addons),
      leadTimeHours: variant.lead_time_hours,
      availableFrom: variant.available_from,
      availableTo: variant.available_to,
      isSoldOut: variant.is_sold_out,
    });
  }

  const totals = computeCheckoutTotals({
    lines: lines.map((line) => ({
      unitPrice: line.unitPrice,
      qty: line.qty,
      addons: line.addons.map((addon) => ({ qty: addon.qty, unitPrice: addon.unitPrice })),
    })),
    pickupMinDownpaymentPct: settings.pickupMinDownpaymentPct,
  });
  const maxLead = maxLeadTimeHours(lines);
  const earliestDate = earliestFulfillmentDate(new Date(), maxLead);
  return { ok: true, lines, totals, maxLeadTimeHours: maxLead, earliestDate };
}

export async function priceCartAction(items: CheckoutItemInput[]): Promise<CartQuote> {
  try {
    return await buildCartQuote(items);
  } catch (error) {
    return { ok: false, error: dbErrorMessage(error, "Could not check your cart.") };
  }
}

export interface OtpActionState {
  ok?: boolean;
  error?: string;
  email?: string;
  message?: string;
}

export async function requestCheckoutOtpAction(
  _prev: OtpActionState | null,
  formData: FormData,
): Promise<OtpActionState> {
  const email = normalizeCheckoutEmail(String(formData.get("email") ?? ""));
  if (!email) return { error: "Enter a valid email address." };
  const ip = await clientIp();
  if (!(await rateLimit(`checkout:otp:ip:${ip}`, 10, 600))) {
    return { error: "Too many requests. Please wait a few minutes and try again." };
  }
  const turnstile = await verifyTurnstile(String(formData.get("turnstile_token") ?? ""), ip);
  if (!turnstile.ok) return { error: turnstile.error ?? "Human verification failed." };
  const ua = await userAgent();
  const result = await requestEmailOtp({ email, purpose: "checkout", ip, userAgent: ua });
  if (!result.ok) return { error: result.error };
  return { ok: true, email, message: `We sent a 6-digit code to ${email}.` };
}

export async function verifyCheckoutOtpAction(
  _prev: OtpActionState | null,
  formData: FormData,
): Promise<OtpActionState> {
  const email = normalizeCheckoutEmail(String(formData.get("email") ?? ""));
  const code = String(formData.get("code") ?? "").trim();
  if (!email) return { error: "Enter a valid email address." };
  const ip = await clientIp();
  if (!(await rateLimit(`checkout:verify:ip:${ip}`, 20, 600))) {
    return { error: "Too many attempts. Please wait a few minutes and try again." };
  }
  const result = await verifyEmailOtp({ email, code, purpose: "checkout", ip });
  if (!result.ok) return { error: result.error };
  await setVerifiedEmailCookie(email);
  return { ok: true, email, message: "Email verified on this device for 30 days." };
}

export async function placeOrderAction(
  _prev: PlaceOrderState | null,
  formData: FormData,
): Promise<PlaceOrderState> {
  const ip = await clientIp();
  if (!(await rateLimit(`checkout:place:ip:${ip}`, 10, 3600))) {
    return { error: "Too many order attempts. Please wait and try again." };
  }
  if (String(formData.get("website") ?? "").trim() !== "") {
    return { error: "Could not place your order." };
  }
  const turnstile = await verifyTurnstile(String(formData.get("turnstile_token") ?? ""), ip);
  if (!turnstile.ok) return { error: turnstile.error ?? "Human verification failed." };

  const settings = await readStorefrontSettings();
  if (settings.mode !== "ordering") {
    return { error: "Online ordering is not available right now." };
  }
  if (!settings.pickupEnabled && !settings.deliveryEnabled) {
    return { error: "Online ordering is temporarily paused. Please message us on Facebook." };
  }

  const fulfillmentType = String(formData.get("fulfillment_type") ?? "").trim();
  if (!["pickup", "delivery"].includes(fulfillmentType)) {
    return { error: "Choose pickup or delivery." };
  }
  if (fulfillmentType === "pickup" && !settings.pickupEnabled) {
    return { error: "Pickup ordering is currently unavailable." };
  }
  if (fulfillmentType === "delivery" && !settings.deliveryEnabled) {
    return { error: "Delivery ordering is currently unavailable." };
  }

  const branchId = String(formData.get("branch_id") ?? "").trim();
  const slotId = String(formData.get("slot_id") ?? "").trim();
  const fulfillmentDate = String(formData.get("fulfillment_date") ?? "").trim();
  if (!UUID_RE.test(branchId)) return { error: "Choose a branch." };
  if (!UUID_RE.test(slotId)) return { error: "Choose a time slot." };
  if (!isValidIsoDate(fulfillmentDate)) return { error: "Choose a valid fulfillment date." };

  const buyerName = String(formData.get("buyer_name") ?? "").trim();
  const buyerEmail = normalizeCheckoutEmail(String(formData.get("buyer_email") ?? ""));
  const buyerMobileRaw = String(formData.get("buyer_mobile") ?? "").trim();
  const buyerMobile = normalizeMobile(buyerMobileRaw);
  if (!buyerName) return { error: "Enter your name." };
  if (!buyerEmail) return { error: "Enter a valid email address." };
  if (!buyerMobile) return { error: "Enter a valid PH mobile number (e.g. 0917 123 4567)." };
  if (formData.get("privacy_consent") !== "yes") {
    return { error: "Please agree to the privacy policy to place your order." };
  }

  let emailVerified = !settings.requireEmailOtp;
  if (settings.requireEmailOtp) {
    const verifiedEmail = await readVerifiedEmail();
    emailVerified = emailMatchesVerifiedCookie(buyerEmail, verifiedEmail);
    if (!emailVerified) {
      return { error: "Verify your email address first before placing the order." };
    }
  }

  const recipientName = String(formData.get("recipient_name") ?? "").trim();
  const recipientMobileRaw = String(formData.get("recipient_mobile") ?? "").trim();
  const recipientMobile = normalizeMobile(recipientMobileRaw);
  const addressLine = String(formData.get("address_line") ?? "").trim();
  const barangay = String(formData.get("barangay") ?? "").trim();
  const municipality = String(formData.get("municipality") ?? "").trim();
  const landmark = String(formData.get("landmark") ?? "").trim();
  const latRaw = String(formData.get("lat") ?? "").trim();
  const lngRaw = String(formData.get("lng") ?? "").trim();
  let lat: number | null = null;
  let lng: number | null = null;
  if (fulfillmentType === "delivery") {
    if (!recipientName) return { error: "Enter the recipient's name." };
    if (!recipientMobile) return { error: "Enter a valid recipient mobile number." };
    if (!addressLine) return { error: "Enter the street address." };
    if (!barangay) return { error: "Enter the barangay." };
    if (!municipality) return { error: "Enter the municipality/city." };
    const coords = parseCoordinates(latRaw, lngRaw);
    if (coords === "invalid") return { error: "Enter a valid map pin or clear it." };
    if (coords) {
      lat = coords.lat;
      lng = coords.lng;
    }
  }

  const cardMessage = String(formData.get("card_message") ?? "").trim().slice(0, 500) || null;
  const specialInstructions =
    String(formData.get("special_instructions") ?? "").trim().slice(0, 500) || null;

  const cartParsed = parseCartJson(String(formData.get("cart_json") ?? ""));
  if (!cartParsed.items) return { error: cartParsed.error };
  const quote = await buildCartQuote(cartParsed.items);
  if (!quote.ok || !quote.lines) {
    return { error: quote.error ?? "Could not check your cart." };
  }

  const payload = {
    branch_id: branchId,
    fulfillment_type: fulfillmentType,
    fulfillment_date: fulfillmentDate,
    slot_id: slotId,
    buyer_name: buyerName,
    buyer_email: buyerEmail,
    buyer_mobile: buyerMobile,
    email_verified: emailVerified,
    recipient_name: fulfillmentType === "delivery" ? recipientName : null,
    recipient_mobile: fulfillmentType === "delivery" ? recipientMobile : null,
    address_line: fulfillmentType === "delivery" ? addressLine : null,
    barangay: fulfillmentType === "delivery" ? barangay : null,
    municipality: fulfillmentType === "delivery" ? municipality : null,
    landmark: fulfillmentType === "delivery" ? landmark || null : null,
    lat,
    lng,
    card_message: cardMessage,
    special_instructions: specialInstructions,
    items: quote.lines.map((line) => ({
      variant_id: line.variantId,
      qty: line.qty,
      addons: line.addons.map((addon) => ({ variant_id: addon.variantId, qty: addon.qty })),
      options: line.options.map((option) => ({ option_id: option.optionId })),
      customization_notes: line.customizationNotes,
    })),
  };

  try {
    const order = await withTransaction(async (client) => {
      await setAuditContext(client, { actorKind: "customer", branchId });
      const result = await client.query<{
        id: string;
        order_no: string;
        tracking_token: string;
        total: string;
        min_payment_required: string;
      }>(
        `select id, order_no, tracking_token, total, min_payment_required
           from public.place_online_order($1::jsonb)`,
        [JSON.stringify(payload)],
      );
      const row = result.rows[0];
      if (!row) throw new Error("Could not place your order.");
      return row;
    });
    revalidatePath("/");
    revalidatePath("/shop");
    return {
      ok: true,
      orderNo: order.order_no,
      token: order.tracking_token,
      url: serverEnv.trackerUrlForToken(order.tracking_token),
    };
  } catch (error) {
    return { error: dbErrorMessage(error, "Could not place your order. Please try again.") };
  }
}
