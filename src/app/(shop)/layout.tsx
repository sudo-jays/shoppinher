import { connection } from "next/server";

import { CartProvider } from "@/components/shop/cart-provider";
import { StoreFooter } from "@/components/shop/store-footer";
import { StoreHeader } from "@/components/shop/store-header";
import { readStorefrontContext } from "@/lib/storefront/data";

export const instant = false;

export default async function ShopLayout({ children }: { children: React.ReactNode }) {
  await connection();
  const { settings, profile } = await readStorefrontContext();
  return (
    <CartProvider mode={settings.mode}>
      <div className="flex min-h-screen flex-col bg-background">
        <div aria-hidden="true" className="h-1 w-full bg-brand-gradient" />
        <StoreHeader
          profile={profile}
          announcement={settings.announcement}
          announcementActive={settings.announcementActive}
          peakMode={settings.peakMode}
          customOrdersEnabled={settings.customOrdersEnabled}
        />
        <main className="flex-1">{children}</main>
        <StoreFooter profile={profile} />
      </div>
    </CartProvider>
  );
}
