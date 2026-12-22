import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { loadCustomBuilderData } from "@/lib/custom/data";
import { loadCheckoutContext, readStorefrontContext } from "@/lib/storefront/data";
import { serverEnv } from "@/lib/env";
import { readVerifiedEmail } from "@/lib/security/verified-device";
import { CustomizeClient } from "./customize-client";

export const instant = false;

export const metadata = {
  title: "Custom design request",
  description:
    "Request a custom floral arrangement. Choose a design or build your own, upload inspiration photos, and receive a quote from our team.",
};

export default async function CustomizePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const params = await searchParams;
  const initialProductSlug =
    typeof params.product === "string" && params.product.trim()
      ? decodeURIComponent(params.product.trim())
      : null;

  const [{ settings, profile }, context, builder, verifiedEmail] = await Promise.all([
    readStorefrontContext(),
    loadCheckoutContext(),
    loadCustomBuilderData(),
    readVerifiedEmail(),
  ]);

  if (settings.mode === "coming_soon") redirect("/");

  const live =
    settings.mode === "ordering" &&
    settings.customOrdersEnabled &&
    (settings.pickupEnabled || settings.deliveryEnabled);

  if (!live) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <h1 className="font-heading text-2xl font-semibold">
          {settings.customOrdersEnabled
            ? "Custom requests are not open yet"
            : "Custom order requests are currently unavailable"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {settings.customOrdersEnabled
            ? "Custom designs are quoted by our team. Online ordering is not open yet — browse our collection or message us on Facebook and we will help you with a custom request."
            : "Our custom design request and quote feature is turned off right now. Browse our ready-made collection or message us on Facebook and our team will assist you."}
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

  return (
    <CustomizeClient
      settings={{
        pickupEnabled: settings.pickupEnabled,
        deliveryEnabled: settings.deliveryEnabled,
        requireEmailOtp: settings.requireEmailOtp,
        mapTileUrl: settings.mapTileUrl,
        facebookUrl: profile.facebookUrl,
      }}
      context={context}
      builder={builder}
      initialProductSlug={initialProductSlug}
      verifiedEmail={verifiedEmail}
      turnstileSiteKey={serverEnv.turnstileSiteKey}
    />
  );
}
