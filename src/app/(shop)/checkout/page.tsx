import Link from "next/link";
import { connection } from "next/server";

import { CheckoutClient } from "./checkout-client";
import { serverEnv } from "@/lib/env";
import { readVerifiedEmail } from "@/lib/security/verified-device";
import { loadCheckoutContext, readStorefrontContext } from "@/lib/storefront/data";

export const instant = false;
export const metadata = {
  title: "Checkout",
  robots: { index: false, follow: false },
};

export default async function CheckoutPage() {
  await connection();
  const [{ settings, profile }, context, verifiedEmail] = await Promise.all([
    readStorefrontContext(),
    loadCheckoutContext(),
    readVerifiedEmail(),
  ]);

  if (settings.mode !== "ordering") {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <h1 className="font-heading text-2xl font-semibold">Online checkout is not open yet</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Browse our collection and message us on Facebook to order. Online ordering will be
          available soon.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link
            href="/shop"
            className="inline-flex min-h-12 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
          >
            Browse products
          </Link>
          <a
            href={profile.facebookUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-12 items-center rounded-xl border border-border px-5 text-sm font-semibold"
          >
            Message us
          </a>
        </div>
      </div>
    );
  }

  if (!settings.pickupEnabled && !settings.deliveryEnabled) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <h1 className="font-heading text-2xl font-semibold">Online ordering is temporarily paused</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Please message us on Facebook and our team will help you place your order.
        </p>
        <a
          href={profile.facebookUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-5 inline-flex min-h-12 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
        >
          Message us on Facebook
        </a>
      </div>
    );
  }

  return (
    <CheckoutClient
      settings={{
        pickupEnabled: settings.pickupEnabled,
        deliveryEnabled: settings.deliveryEnabled,
        requireEmailOtp: settings.requireEmailOtp,
        pickupMinDownpaymentPct: settings.pickupMinDownpaymentPct,
        mapTileUrl: settings.mapTileUrl,
        facebookUrl: profile.facebookUrl,
      }}
      context={context}
      verifiedEmail={verifiedEmail}
      turnstileSiteKey={serverEnv.turnstileSiteKey}
    />
  );
}
