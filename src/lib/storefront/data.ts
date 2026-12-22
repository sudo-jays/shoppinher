import "server-only";

import { query } from "@/lib/db/server";
import type { CapacityRuleSnapshot } from "@/lib/domain/capacity";
import { readSettings, readShopProfile, settingBool, settingNumber, settingString, type ShopProfile } from "@/lib/settings/read";

export type StorefrontMode = "coming_soon" | "catalog_only" | "ordering";

export interface StorefrontFaq {
  question: string;
  answer: string;
}

export interface StorefrontSettings {
  mode: StorefrontMode;
  announcement: string;
  announcementActive: boolean;
  heroEyebrow: string;
  heroTitle: string;
  heroSubtitle: string;
  heroCta: string;
  aboutTitle: string;
  aboutBody: string;
  contactNote: string;
  faqs: StorefrontFaq[];
  policies: {
    delivery: string;
    refund: string;
    substitution: string;
    privacy: string;
  };
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  requireEmailOtp: boolean;
  customOrdersEnabled: boolean;
  peakMode: boolean;
  peakMinimalEmails: boolean;
  minDownpaymentAmount: number;
  mapTileUrl: string;
}

export const DEFAULT_FAQS: StorefrontFaq[] = [
  {
    question: "How do I place an order?",
    answer:
      "Choose your items, add them to your cart, and check out with pickup or delivery details. We will guide you to the payment page after you place the order.",
  },
  {
    question: "How do I pay?",
    answer:
      "Pay online via GCash, Maribank or BDO and upload your reference screenshot, or choose Cash on Pickup / Cash on Delivery on your order tracking page.",
  },
  {
    question: "Is the delivery fee included?",
    answer:
      "Delivery fees are confirmed by our staff after you place a delivery order. You will see the updated fee and balance on your tracking page.",
  },
  {
    question: "Can I cancel or change my order?",
    answer:
      "Please message us as soon as possible. Once an order is in production, changes depend on what has already been prepared.",
  },
];

export const DEFAULT_POLICIES = {
  delivery:
    "Delivery orders are confirmed after the minimum payment is verified. Delivery fees are set by staff based on location and are shown on your order tracking page. Our rider will contact the recipient before delivery.",
  refund:
    "If we cannot fulfill your order, we will contact you to arrange a replacement or refund. Verified payments are refunded through the same payment method where possible. Custom and perishable flower orders are reviewed case by case once production has started.",
  substitution:
    "Flowers and gift items are subject to availability. If a stem, color or container is unavailable, we may substitute it with an item of equal or greater value while keeping the overall design and color palette as close as possible.",
  privacy:
    "We only collect the details needed to prepare, deliver and track your order: your name, mobile number, email address, delivery address, order items and payment references. We do not sell or share your personal information. Payment screenshots are visible only to authorized staff.",
};

function parseJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

export function storefrontSettingsFromMap(settings: Map<string, unknown>): StorefrontSettings {
  const rawMode = settingString(settings, "storefront_mode", "coming_soon");
  const mode: StorefrontMode =
    rawMode === "catalog_only" || rawMode === "ordering" ? rawMode : "coming_soon";
  const rawFaqs = parseJson<unknown>(settings.get("storefront_faqs"), DEFAULT_FAQS);
  const faqs: StorefrontFaq[] = Array.isArray(rawFaqs)
    ? rawFaqs
        .map((entry) => {
          if (!entry || typeof entry !== "object") return null;
          const item = entry as { question?: unknown; answer?: unknown };
          const question = typeof item.question === "string" ? item.question.trim() : "";
          const answer = typeof item.answer === "string" ? item.answer.trim() : "";
          return question && answer ? { question, answer } : null;
        })
        .filter((entry): entry is StorefrontFaq => entry !== null)
    : DEFAULT_FAQS;
  return {
    mode,
    announcement: settingString(settings, "storefront_announcement", ""),
    announcementActive: settingBool(settings, "storefront_announcement_active", true),
    heroEyebrow: settingString(settings, "storefront_hero_eyebrow", "Roxas City, Capiz"),
    heroTitle: settingString(
      settings,
      "storefront_hero_title",
      "Floral crafts & personalized gifts, made with care.",
    ),
    heroSubtitle: settingString(
      settings,
      "storefront_hero_subtitle",
      "Handcrafted bouquets, dried arrangements, balloons and gifts — browse our collection and order online for pickup or delivery.",
    ),
    heroCta: settingString(settings, "storefront_hero_cta", "Shop the collection"),
    aboutTitle: settingString(
      settings,
      "storefront_about_title",
      "Made in Roxas City, for the people you love",
    ),
    aboutBody: settingString(
      settings,
      "storefront_about_body",
      "Shoppinher creates handcrafted floral arrangements, dried florals, balloon setups and personalized gifts. Every order is prepared by our team with fresh materials and careful wrapping.",
    ),
    contactNote: settingString(
      settings,
      "storefront_contact_note",
      "Have a question or a custom request? Message us on Facebook or visit the shop.",
    ),
    faqs: faqs.length > 0 ? faqs : DEFAULT_FAQS,
    policies: {
      delivery: settingString(settings, "policy_delivery", DEFAULT_POLICIES.delivery),
      refund: settingString(settings, "policy_refund", DEFAULT_POLICIES.refund),
      substitution: settingString(settings, "policy_substitution", DEFAULT_POLICIES.substitution),
      privacy: settingString(settings, "policy_privacy", DEFAULT_POLICIES.privacy),
    },
    pickupEnabled: settingBool(settings, "storefront_pickup_enabled", true),
    deliveryEnabled: settingBool(settings, "storefront_delivery_enabled", true),
    requireEmailOtp: settingBool(settings, "require_email_otp", true),
    customOrdersEnabled: settingBool(settings, "custom_orders_enabled", true),
    peakMode: settingBool(settings, "peak_mode", false),
    peakMinimalEmails: settingBool(settings, "peak_minimal_emails", true),
    minDownpaymentAmount: settingNumber(settings, "min_downpayment_amount", 500),
    mapTileUrl: settingString(
      settings,
      "map_tile_url",
      "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    ),
  };
}

export async function readStorefrontSettings(): Promise<StorefrontSettings> {
  return storefrontSettingsFromMap(await readSettings());
}

export async function readStorefrontProfile(): Promise<ShopProfile> {
  return readShopProfile();
}

export interface StorefrontContext {
  settings: StorefrontSettings;
  profile: ShopProfile;
}

export async function readStorefrontContext(): Promise<StorefrontContext> {
  const settingsMap = await readSettings();
  return {
    settings: storefrontSettingsFromMap(settingsMap),
    profile: await readShopProfile(),
  };
}

export interface CheckoutBranch {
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

export interface CheckoutSlot {
  id: string;
  letter: string;
  label: string;
  start_time: string;
  end_time: string;
}

export interface CheckoutContext {
  today: string;
  maxDate: string;
  branches: CheckoutBranch[];
  slots: CheckoutSlot[];
  /** Keyed by `${branchId}|${YYYY-MM-DD}|${slotId}`; only rules with a limit are present. */
  capacity: Record<string, CapacityRuleSnapshot>;
  paymentMethodsConfigured: boolean;
}

export async function loadCheckoutContext(): Promise<CheckoutContext> {
  const todayResult = await query<{ today: string; max_date: string }>(
    `select to_char(now() at time zone 'Asia/Manila', 'YYYY-MM-DD') as today,
            to_char((now() at time zone 'Asia/Manila') + interval '60 days', 'YYYY-MM-DD') as max_date`,
  );
  const today = todayResult.rows[0]?.today ?? "";
  const maxDate = todayResult.rows[0]?.max_date ?? "";
  const [branchesResult, slotsResult, rulesResult, bookedResult] = await Promise.all([
    query<CheckoutBranch>(
      `select id, code, name, address, phone, accepts_online_pickup, is_pop_up,
              to_char(active_from, 'YYYY-MM-DD') as active_from,
              to_char(active_to, 'YYYY-MM-DD') as active_to
         from branches where is_active order by is_pop_up, code`,
    ),
    query<CheckoutSlot>(
      `select id, letter, label, start_time::text, end_time::text
         from time_slots where is_active order by sort_order, letter`,
    ),
    query<{ branch_id: string; date: string; slot_id: string; max_orders: number }>(
      `select branch_id, to_char(date, 'YYYY-MM-DD') as date, slot_id, max_orders
         from capacity_rules
        where date >= $1::date and date <= $2::date`,
      [today, maxDate],
    ),
    query<{ branch_id: string; date: string; slot_id: string; count: string }>(
      `select branch_id, to_char(fulfillment_date, 'YYYY-MM-DD') as date, slot_id,
              count(*)::text as count
         from orders
        where fulfillment_date >= $1::date and fulfillment_date <= $2::date
          and slot_id is not null
          and status not in ('cancelled', 'expired')
        group by branch_id, fulfillment_date, slot_id`,
      [today, maxDate],
    ),
  ]);

  const bookedMap = new Map<string, number>();
  for (const row of bookedResult.rows) {
    bookedMap.set(`${row.branch_id}|${row.date}|${row.slot_id}`, Number(row.count));
  }
  const capacity: Record<string, CapacityRuleSnapshot> = {};
  for (const rule of rulesResult.rows) {
    const key = `${rule.branch_id}|${rule.date}|${rule.slot_id}`;
    capacity[key] = {
      maxOrders: Number(rule.max_orders),
      currentCount: bookedMap.get(key) ?? 0,
    };
  }

  const methodResult = await query<{ count: string }>(
    `select count(*)::text as count from payment_methods
      where is_active and available_online and code <> 'cash'`,
  );

  return {
    today,
    maxDate,
    branches: branchesResult.rows,
    slots: slotsResult.rows,
    capacity,
    paymentMethodsConfigured: Number(methodResult.rows[0]?.count ?? 0) > 0,
  };
}
