import "server-only";

import { query } from "@/lib/db/server";
import { siteConfig } from "@/lib/site";

export interface ShopProfile {
  name: string;
  address: string;
  phone: string;
  facebookUrl: string;
  hours: string;
}

export async function readSettings(): Promise<Map<string, unknown>> {
  const { rows } = await query<{ key: string; value: unknown }>(
    `select key, value from settings`,
  );
  return new Map(rows.map((row) => [row.key, row.value]));
}

export function settingString(
  settings: Map<string, unknown>,
  key: string,
  fallback = "",
): string {
  const value = settings.get(key);
  return typeof value === "string" ? value : fallback;
}

export function settingNumber(
  settings: Map<string, unknown>,
  key: string,
  fallback: number,
): number {
  const value = settings.get(key);
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function settingBool(
  settings: Map<string, unknown>,
  key: string,
  fallback: boolean,
): boolean {
  const value = settings.get(key);
  return typeof value === "boolean" ? value : fallback;
}

export async function readShopProfile(): Promise<ShopProfile> {
  const settings = await readSettings();
  return {
    name: settingString(settings, "shop_name", siteConfig.name) || siteConfig.name,
    address: settingString(settings, "shop_address"),
    phone: settingString(settings, "shop_phone"),
    facebookUrl:
      settingString(settings, "shop_facebook_url", siteConfig.facebookUrl) || siteConfig.facebookUrl,
    hours: settingString(settings, "shop_hours"),
  };
}
