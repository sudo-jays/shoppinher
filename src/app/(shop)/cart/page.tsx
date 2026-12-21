import { connection } from "next/server";

import { CartPageClient } from "./cart-page-client";
import { readStorefrontSettings } from "@/lib/storefront/data";

export const instant = false;

export const metadata = { title: "Your cart" };

export default async function CartPage() {
  await connection();
  const settings = await readStorefrontSettings();
  return <CartPageClient mode={settings.mode} pickupEnabled={settings.pickupEnabled} deliveryEnabled={settings.deliveryEnabled} />;
}
