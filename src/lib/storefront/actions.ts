"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireOwner } from "@/lib/auth/session";
import { withTransaction } from "@/lib/db/server";
import { dbErrorMessage, setAuditContext } from "@/lib/db/audit";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function fail(path: string, message: string): never {
  redirect(`${path}?error=${encodeURIComponent(message)}`);
}

function done(path: string, message: string): never {
  redirect(`${path}?notice=${encodeURIComponent(message)}`);
}

function revalidateStorefront() {
  for (const path of [
    "/",
    "/shop",
    "/cart",
    "/checkout",
    "/customize",
    "/about",
    "/contact",
    "/faqs",
    "/policies/delivery",
    "/policies/refund",
    "/policies/substitution",
    "/policies/privacy",
    "/admin/storefront",
  ]) {
    revalidatePath(path);
  }
}

export async function updateStorefrontAction(formData: FormData): Promise<void> {
  const session = await requireOwner();
  const back = "/admin/storefront";
  const mode = str(formData, "storefront_mode");
  if (!["coming_soon", "catalog_only", "ordering"].includes(mode)) {
    fail(back, "Choose a valid storefront mode.");
  }
  const pickupEnabled = formData.get("storefront_pickup_enabled") === "on";
  const deliveryEnabled = formData.get("storefront_delivery_enabled") === "on";
  if (mode === "ordering" && !pickupEnabled && !deliveryEnabled) {
    fail(back, "Enable pickup or delivery before turning on online ordering.");
  }
  const announcement = str(formData, "storefront_announcement");
  const heroTitle = str(formData, "storefront_hero_title");
  if (!heroTitle) fail(back, "Hero title is required.");

  const questions = formData.getAll("faq_question").map((value) => String(value).trim());
  const answers = formData.getAll("faq_answer").map((value) => String(value).trim());
  const faqs: { question: string; answer: string }[] = [];
  for (let index = 0; index < Math.max(questions.length, answers.length); index += 1) {
    const question = questions[index] ?? "";
    const answer = answers[index] ?? "";
    if (!question && !answer) continue;
    if (!question || !answer) fail(back, "Each FAQ row needs both a question and an answer.");
    faqs.push({ question, answer });
  }
  if (faqs.length > 20) fail(back, "Keep the FAQ list to 20 items or fewer.");

  const featuredIds = Array.from(
    new Set(
      formData
        .getAll("featured_product")
        .map((value) => String(value))
        .filter((id) => UUID_RE.test(id)),
    ),
  );

  const entries: [string, unknown][] = [
    ["storefront_mode", mode],
    ["storefront_pickup_enabled", pickupEnabled],
    ["storefront_delivery_enabled", deliveryEnabled],
    ["require_email_otp", formData.get("require_email_otp") === "on"],
    ["custom_orders_enabled", formData.get("custom_orders_enabled") === "on"],
    ["storefront_announcement_active", formData.get("storefront_announcement_active") === "on"],
    ["storefront_announcement", announcement],
    ["storefront_hero_eyebrow", str(formData, "storefront_hero_eyebrow")],
    ["storefront_hero_title", heroTitle],
    ["storefront_hero_subtitle", str(formData, "storefront_hero_subtitle")],
    ["storefront_hero_cta", str(formData, "storefront_hero_cta")],
    ["storefront_about_title", str(formData, "storefront_about_title")],
    ["storefront_about_body", str(formData, "storefront_about_body")],
    ["storefront_contact_note", str(formData, "storefront_contact_note")],
    ["storefront_faqs", faqs],
    ["policy_delivery", str(formData, "policy_delivery")],
    ["policy_refund", str(formData, "policy_refund")],
    ["policy_substitution", str(formData, "policy_substitution")],
    ["policy_privacy", str(formData, "policy_privacy")],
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
      await client.query(
        `update products set is_featured_online = false where is_featured_online = true`,
      );
      if (featuredIds.length > 0) {
        await client.query(
          `update products set is_featured_online = true where id = any($1::uuid[])`,
          [featuredIds],
        );
      }
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not save storefront settings."));
  }
  revalidateStorefront();
  done(back, "Storefront settings saved.");
}

export async function updateEmailTemplateAction(formData: FormData): Promise<void> {
  const session = await requireOwner();
  const back = "/admin/storefront";
  const key = str(formData, "key");
  const subject = str(formData, "subject");
  const body = String(formData.get("body") ?? "").trim();
  if (!key) fail(back, "Missing email template.");
  if (!subject) fail(back, "Email subject is required.");
  if (!body) fail(back, "Email body is required.");

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      const result = await client.query(
        `update email_templates
            set subject = $2, body = $3, is_active = $4
          where key = $1`,
        [key, subject, body, formData.get("is_active") === "on"],
      );
      if (result.rowCount === 0) throw new Error("Email template not found.");
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not save the email template."));
  }
  revalidatePath(back);
  done(back, "Email template saved.");
}
