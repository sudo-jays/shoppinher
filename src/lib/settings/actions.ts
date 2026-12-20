"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { canViewAudit } from "@/lib/domain/access";
import { withTransaction } from "@/lib/db/server";
import { dbErrorMessage, setAuditContext } from "@/lib/db/audit";
import { getSession } from "@/lib/auth/session";
import { saveUploadedImage } from "@/lib/files";

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function fail(path: string, message: string): never {
  redirect(`${path}?error=${encodeURIComponent(message)}`);
}

function done(path: string, message: string): never {
  redirect(`${path}?notice=${encodeURIComponent(message)}`);
}

async function requireOwner() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!canViewAudit(session.roles)) redirect("/staff?error=forbidden");
  return session;
}

export async function updatePaymentMethodAction(formData: FormData): Promise<void> {
  const session = await requireOwner();
  const back = "/admin/settings/payments";
  const id = str(formData, "id");
  if (!id) fail(back, "Missing payment method.");
  const name = str(formData, "name");
  if (!name) fail(back, "Method name is required.");
  const sortOrder = Number(str(formData, "sort_order") || "0");

  try {
    let qrPath: string | null | undefined = undefined;
    if (formData.get("clear_qr") === "on") qrPath = null;
    const file = formData.get("qr_image");
    if (file instanceof File && file.size > 0) {
      qrPath = await saveUploadedImage(file, "payment-qr");
    }

    await withTransaction(async (client) => {
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId: session.defaultBranchId,
      });
      await client.query(
        `update payment_methods set
           name = $2,
           account_name = $3,
           account_no_masked = $4,
           instructions = $5,
           available_online = $6,
           available_in_store = $7,
           sort_order = $8,
           is_active = $9
         where id = $1`,
        [
          id,
          name,
          str(formData, "account_name") || null,
          str(formData, "account_no_masked") || null,
          str(formData, "instructions") || null,
          formData.get("available_online") === "on",
          formData.get("available_in_store") === "on",
          Number.isFinite(sortOrder) ? Math.trunc(sortOrder) : 0,
          formData.get("is_active") === "on",
        ],
      );
      if (qrPath !== undefined) {
        await client.query(`update payment_methods set qr_image_path = $2 where id = $1`, [
          id,
          qrPath,
        ]);
      }
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not save the payment method."));
  }
  revalidatePath(back);
  done(back, "Payment method saved.");
}

const SETTING_TYPES: Record<string, "number" | "boolean" | "string"> = {
  storefront_mode: "string",
  pickup_min_downpayment_pct: "number",
  unpaid_expiry_hours: "number",
  unpaid_expiry_hours_peak: "number",
  quote_expiry_hours: "number",
  peak_mode: "boolean",
  peak_minimal_emails: "boolean",
  require_email_otp: "boolean",
  default_misc_cost: "number",
  low_margin_threshold_pct: "number",
  working_days_per_month: "number",
  proof_retention_months: "number",
  timezone: "string",
  currency: "string",
  map_tile_url: "string",
};

export async function updateSettingsAction(formData: FormData): Promise<void> {
  const session = await requireOwner();
  const back = "/admin/settings";
  const updates: { key: string; value: unknown }[] = [];

  for (const [key, type] of Object.entries(SETTING_TYPES)) {
    if (key === "storefront_mode") {
      const mode = str(formData, "storefront_mode");
      if (!["coming_soon", "catalog_only"].includes(mode)) {
        fail(back, "Choose a valid storefront mode.");
      }
      updates.push({ key, value: mode });
      continue;
    }
    if (type === "boolean") {
      updates.push({ key, value: formData.get(key) === "on" });
      continue;
    }
    const raw = str(formData, key);
    if (!raw) continue;
    if (type === "number") {
      const value = Number(raw);
      if (!Number.isFinite(value) || value < 0) {
        fail(back, `Enter a valid number for ${key.replaceAll("_", " ")}.`);
      }
      updates.push({ key, value });
    } else {
      updates.push({ key, value: raw });
    }
  }

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      for (const update of updates) {
        await client.query(
          `insert into settings (key, value) values ($1, $2::jsonb)
           on conflict (key) do update set value = excluded.value`,
          [update.key, JSON.stringify(update.value)],
        );
      }
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not save settings."));
  }
  revalidatePath(back);
  revalidatePath("/");
  done(back, "Settings saved.");
}

export async function updateShopProfileAction(formData: FormData): Promise<void> {
  const session = await requireOwner();
  const back = "/admin/settings";
  const name = str(formData, "shop_name");
  if (!name) fail(back, "Shop name is required.");
  const entries: [string, unknown][] = [
    ["shop_name", name],
    ["shop_phone", str(formData, "shop_phone")],
    ["shop_address", str(formData, "shop_address")],
    ["shop_facebook_url", str(formData, "shop_facebook_url")],
    ["shop_hours", str(formData, "shop_hours")],
  ];
  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      for (const [key, value] of entries) {
        await client.query(
          `insert into settings (key, value) values ($1, $2::jsonb)
           on conflict (key) do update set value = excluded.value`,
          [key, JSON.stringify(value)],
        );
      }
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not save shop profile."));
  }
  revalidatePath(back);
  done(back, "Shop profile saved.");
}

export async function createDeliveryFeePresetAction(formData: FormData): Promise<void> {
  const session = await requireOwner();
  const back = "/admin/settings";
  const name = str(formData, "name");
  const customerFee = Number(str(formData, "customer_fee"));
  const riderFee = Number(str(formData, "rider_fee") || "0");
  if (!name) fail(back, "Preset name is required.");
  if (!Number.isFinite(customerFee) || customerFee < 0) fail(back, "Enter a valid customer fee.");
  if (!Number.isFinite(riderFee) || riderFee < 0) fail(back, "Enter a valid rider fee.");
  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      await client.query(
        `insert into delivery_fee_presets (name, customer_fee, rider_fee, sort_order, created_by)
         values ($1, $2, $3, $4, $5)`,
        [
          name,
          customerFee,
          riderFee,
          Number(str(formData, "sort_order") || "0") || 0,
          session.userId,
        ],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not create the delivery fee preset."));
  }
  revalidatePath(back);
  done(back, "Delivery fee preset added.");
}

export async function deleteDeliveryFeePresetAction(formData: FormData): Promise<void> {
  const session = await requireOwner();
  const back = "/admin/settings";
  const id = str(formData, "id");
  if (!id) fail(back, "Missing preset.");
  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      await client.query(`delete from delivery_fee_presets where id = $1`, [id]);
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not remove the preset."));
  }
  revalidatePath(back);
  done(back, "Delivery fee preset removed.");
}
