"use server";

import { revalidatePath } from "next/cache";

import { dbErrorMessage, setAuditContext } from "@/lib/db/audit";
import { withTransaction } from "@/lib/db/server";
import { normalizeCheckoutEmail } from "@/lib/domain/checkout";
import { MAX_CUSTOM_NOTES, MAX_CUSTOM_QTY, MAX_CUSTOM_REFERENCE_FILES } from "@/lib/domain/custom";
import { parseCoordinates } from "@/lib/domain/delivery";
import { isValidIsoDate } from "@/lib/domain/format";
import { normalizeMobile } from "@/lib/domain/pricing";
import { serverEnv } from "@/lib/env";
import { deleteStoredFile, saveUploadedImage } from "@/lib/files";
import {
  emailMatchesVerifiedCookie,
  readVerifiedEmail,
} from "@/lib/security/verified-device";
import { clientIp, rateLimit, verifyTurnstile } from "@/lib/security/rate";
import { readStorefrontSettings } from "@/lib/storefront/data";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PlaceCustomQuoteState {
  ok?: boolean;
  error?: string;
  url?: string;
  orderNo?: string;
  token?: string;
}

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function parseOptionIds(raw: string): string[] | null {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const ids: string[] = [];
    for (const entry of parsed) {
      if (typeof entry !== "string" || !UUID_RE.test(entry.trim())) return null;
      if (!ids.includes(entry.trim())) ids.push(entry.trim());
    }
    return ids;
  } catch {
    return null;
  }
}

export async function placeCustomRequestAction(
  _prev: PlaceCustomQuoteState | null,
  formData: FormData,
): Promise<PlaceCustomQuoteState> {
  const ip = await clientIp();
  if (!(await rateLimit(`custom:place:ip:${ip}`, 10, 3600))) {
    return { error: "Too many quote requests. Please wait and try again." };
  }
  if (str(formData, "website") !== "") {
    return { error: "Could not submit your custom request." };
  }
  const turnstile = await verifyTurnstile(str(formData, "turnstile_token"), ip);
  if (!turnstile.ok) return { error: turnstile.error ?? "Human verification failed." };

  const settings = await readStorefrontSettings();
  if (!settings.customOrdersEnabled) {
    return { error: "Custom order requests are currently disabled." };
  }
  if (settings.mode !== "ordering") {
    return { error: "Online custom requests are not available right now." };
  }
  if (!settings.pickupEnabled && !settings.deliveryEnabled) {
    return { error: "Online ordering is temporarily paused. Please message us on Facebook." };
  }

  const startType = str(formData, "start_type") === "product" ? "product" : "build";
  let productId: string | null = null;
  let variantId: string | null = null;
  let sizeTier: string | null = null;
  if (startType === "product") {
    productId = str(formData, "product_id");
    if (!UUID_RE.test(productId)) return { error: "Choose a design to customize." };
    const rawVariant = str(formData, "variant_id");
    if (rawVariant) {
      if (!UUID_RE.test(rawVariant)) return { error: "Choose a valid size." };
      variantId = rawVariant;
    }
  } else {
    sizeTier = str(formData, "size_tier");
    if (!sizeTier) return { error: "Choose a size tier." };
  }

  const qty = Number(str(formData, "qty") || "1");
  if (!Number.isInteger(qty) || qty <= 0 || qty > MAX_CUSTOM_QTY) {
    return { error: `Quantity must be between 1 and ${MAX_CUSTOM_QTY}.` };
  }
  const optionIds = parseOptionIds(str(formData, "option_ids"));
  if (optionIds === null) return { error: "Choose valid options." };
  const requestNotes = str(formData, "request_notes").slice(0, MAX_CUSTOM_NOTES + 1);
  if (requestNotes.length > MAX_CUSTOM_NOTES) {
    return { error: `Keep your notes under ${MAX_CUSTOM_NOTES} characters.` };
  }

  const fulfillmentType = str(formData, "fulfillment_type");
  if (!["pickup", "delivery"].includes(fulfillmentType)) {
    return { error: "Choose pickup or delivery." };
  }
  if (fulfillmentType === "pickup" && !settings.pickupEnabled) {
    return { error: "Pickup ordering is currently unavailable." };
  }
  if (fulfillmentType === "delivery" && !settings.deliveryEnabled) {
    return { error: "Delivery ordering is currently unavailable." };
  }
  const branchId = str(formData, "branch_id");
  const slotId = str(formData, "slot_id");
  const fulfillmentDate = str(formData, "fulfillment_date");
  if (!UUID_RE.test(branchId)) return { error: "Choose a branch." };
  if (!UUID_RE.test(slotId)) return { error: "Choose a time slot." };
  if (!isValidIsoDate(fulfillmentDate)) return { error: "Choose a valid fulfillment date." };

  const buyerName = str(formData, "buyer_name");
  const buyerEmail = normalizeCheckoutEmail(str(formData, "buyer_email"));
  const buyerMobile = normalizeMobile(str(formData, "buyer_mobile"));
  if (!buyerName) return { error: "Enter your name." };
  if (!buyerEmail) return { error: "Enter a valid email address." };
  if (!buyerMobile) return { error: "Enter a valid PH mobile number (e.g. 0917 123 4567)." };
  if (str(formData, "privacy_consent") !== "yes") {
    return { error: "Please agree to the privacy policy to submit your custom request." };
  }

  let emailVerified = !settings.requireEmailOtp;
  if (settings.requireEmailOtp) {
    const verifiedEmail = await readVerifiedEmail();
    emailVerified = emailMatchesVerifiedCookie(buyerEmail, verifiedEmail);
    if (!emailVerified) {
      return { error: "Verify your email address first before submitting your request." };
    }
  }

  const recipientName = str(formData, "recipient_name");
  const recipientMobile = normalizeMobile(str(formData, "recipient_mobile"));
  const addressLine = str(formData, "address_line");
  const barangay = str(formData, "barangay");
  const municipality = str(formData, "municipality");
  const landmark = str(formData, "landmark");
  let lat: number | null = null;
  let lng: number | null = null;
  if (fulfillmentType === "delivery") {
    if (!recipientName) return { error: "Enter the recipient's name." };
    if (!recipientMobile) return { error: "Enter a valid recipient mobile number." };
    if (!addressLine) return { error: "Enter the street address." };
    if (!barangay) return { error: "Enter the barangay." };
    if (!municipality) return { error: "Enter the municipality/city." };
    const coords = parseCoordinates(str(formData, "lat"), str(formData, "lng"));
    if (coords === "invalid") return { error: "Enter a valid map pin or clear it." };
    if (coords) {
      lat = coords.lat;
      lng = coords.lng;
    }
  }

  const cardMessage = str(formData, "card_message").slice(0, 500) || null;
  const specialInstructions = str(formData, "special_instructions").slice(0, 500) || null;

  const uploadedPaths: string[] = [];
  try {
    const files = formData
      .getAll("reference_photos")
      .filter((entry): entry is File => entry instanceof File && entry.size > 0);
    if (files.length > MAX_CUSTOM_REFERENCE_FILES) {
      return { error: `Upload up to ${MAX_CUSTOM_REFERENCE_FILES} reference photos.` };
    }
    for (const file of files) {
      const allowed = ["image/jpeg", "image/png", "image/webp"].includes(file.type);
      if (!allowed) {
        throw new Error("Reference photos must be JPG, PNG or WebP images.");
      }
      if (file.size > 5 * 1024 * 1024) {
        throw new Error("Each reference photo must be 5 MB or smaller.");
      }
      uploadedPaths.push(await saveUploadedImage(file, "custom-references"));
    }

    const payload = {
      start_type: startType,
      product_id: productId,
      variant_id: variantId,
      size_tier: sizeTier,
      qty,
      option_ids: optionIds,
      request_notes: requestNotes || null,
      reference_paths: uploadedPaths,
      fulfillment_type: fulfillmentType,
      branch_id: branchId,
      slot_id: slotId,
      fulfillment_date: fulfillmentDate,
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
    };

    const order = await withTransaction(async (client) => {
      await setAuditContext(client, { actorKind: "customer", branchId });
      const result = await client.query<{
        order_no: string;
        tracking_token: string;
      }>(`select order_no, tracking_token from public.place_custom_request($1::jsonb)`, [
        JSON.stringify(payload),
      ]);
      const row = result.rows[0];
      if (!row) throw new Error("Could not submit your custom request.");
      return row;
    });

    revalidatePath("/");
    revalidatePath("/staff/orders");
    return {
      ok: true,
      orderNo: order.order_no,
      token: order.tracking_token,
      url: serverEnv.trackerUrlForToken(order.tracking_token),
    };
  } catch (error) {
    await Promise.all(uploadedPaths.map((file) => deleteStoredFile(file)));
    return {
      error: dbErrorMessage(error, "Could not submit your custom request. Please try again."),
    };
  }
}
