import Link from "next/link";
import { connection } from "next/server";
import { Clock, MapPin, MessageCircle, Phone, ShoppingBag } from "lucide-react";

import { readStorefrontContext } from "@/lib/storefront/data";

export const instant = false;
export const metadata = { title: "Contact & location" };

export default async function ContactPage() {
  await connection();
  const { settings, profile } = await readStorefrontContext();
  const mapQuery = encodeURIComponent(profile.address || "Roxas City, Capiz");
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
      <p className="text-xs font-semibold uppercase tracking-wide text-brand-plum">Contact</p>
      <h1 className="mt-2 font-heading text-3xl font-semibold tracking-tight sm:text-4xl">
        Visit or message us
      </h1>
      <p className="mt-3 max-w-2xl text-base text-muted-foreground">{settings.contactNote}</p>

      <div className="mt-7 grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
          {profile.address ? (
            <div className="flex gap-3">
              <MapPin className="mt-0.5 size-5 shrink-0 text-brand-plum" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold">Shop address</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{profile.address}</p>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${mapQuery}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-flex text-xs font-semibold text-brand-plum hover:underline"
                >
                  Open in Google Maps
                </a>
              </div>
            </div>
          ) : null}
          {profile.phone ? (
            <div className="flex gap-3">
              <Phone className="mt-0.5 size-5 shrink-0 text-brand-plum" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold">Phone</p>
                <a href={`tel:${profile.phone}`} className="mt-0.5 block text-sm text-muted-foreground hover:text-brand-plum">
                  {profile.phone}
                </a>
              </div>
            </div>
          ) : null}
          {profile.hours ? (
            <div className="flex gap-3">
              <Clock className="mt-0.5 size-5 shrink-0 text-brand-plum" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold">Store hours</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{profile.hours}</p>
              </div>
            </div>
          ) : null}
        </div>

        <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 shadow-sm">
          <p className="text-sm font-semibold">Need help with an order?</p>
          <p className="text-sm text-muted-foreground">
            Message us on Facebook for custom requests, delivery questions or order updates. You
            can also check your order status anytime.
          </p>
          <a
            href={profile.facebookUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
          >
            <MessageCircle className="size-4" aria-hidden="true" />
            Message us on Facebook
          </a>
          <Link
            href="/my-orders"
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border px-4 text-sm font-semibold hover:bg-secondary"
          >
            <ShoppingBag className="size-4 text-brand-plum" aria-hidden="true" />
            Find my orders
          </Link>
        </div>
      </div>

      <div className="mt-6 rounded-2xl border border-border bg-muted p-5 text-sm text-muted-foreground">
        <p className="font-semibold text-foreground">Location</p>
        <p className="mt-1">
          {profile.address || "Roxas City, Capiz"} — pickup orders are prepared at the branch
          selected during checkout. Please wait for the Ready update or tracking notification before
          going to the shop.
        </p>
      </div>
    </div>
  );
}
