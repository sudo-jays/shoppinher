import Link from "next/link";
import { MessageCircle, MapPin, Phone } from "lucide-react";

import type { StoreHeaderProfile } from "./store-header";

export function StoreFooter({ profile }: { profile: StoreHeaderProfile }) {
  return (
    <footer className="mt-auto border-t border-border bg-surface">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
        <div>
          <p className="font-heading text-lg font-semibold">{profile.name}</p>
          <p className="mt-2 text-sm text-muted-foreground">
            Floral crafts &amp; personalized gifts — Roxas City, Capiz.
          </p>
          <div className="mt-3 flex flex-col gap-1.5 text-sm text-muted-foreground">
            {profile.address ? (
              <p className="flex items-start gap-2">
                <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {profile.address}
              </p>
            ) : null}
            {profile.phone ? (
              <p className="flex items-center gap-2">
                <Phone className="size-4 shrink-0" aria-hidden="true" />
                {profile.phone}
              </p>
            ) : null}
            {profile.hours ? <p>{profile.hours}</p> : null}
          </div>
        </div>

        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Shop</p>
          <ul className="mt-3 flex flex-col gap-2 text-sm">
            <li><Link href="/shop" className="hover:text-brand-plum">All products</Link></li>
            <li><Link href="/cart" className="hover:text-brand-plum">Your cart</Link></li>
            <li><Link href="/checkout" className="hover:text-brand-plum">Checkout</Link></li>
            <li><Link href="/my-orders" className="hover:text-brand-plum">Find my orders</Link></li>
          </ul>
        </div>

        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Help &amp; policies
          </p>
          <ul className="mt-3 flex flex-col gap-2 text-sm">
            <li><Link href="/faqs" className="hover:text-brand-plum">FAQs</Link></li>
            <li><Link href="/policies/delivery" className="hover:text-brand-plum">Delivery policy</Link></li>
            <li><Link href="/policies/refund" className="hover:text-brand-plum">Refund policy</Link></li>
            <li><Link href="/policies/substitution" className="hover:text-brand-plum">Substitution policy</Link></li>
            <li><Link href="/policies/privacy" className="hover:text-brand-plum">Privacy policy</Link></li>
          </ul>
        </div>

        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Visit</p>
          <ul className="mt-3 flex flex-col gap-2 text-sm">
            <li><Link href="/about" className="hover:text-brand-plum">About us</Link></li>
            <li><Link href="/contact" className="hover:text-brand-plum">Contact &amp; location</Link></li>
            {profile.facebookUrl ? (
              <li>
                <a
                  href={profile.facebookUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-brand-plum hover:underline"
                >
                  <MessageCircle className="size-4" aria-hidden="true" />
                  Messenger
                </a>
              </li>
            ) : null}
            <li>
              <Link href="/login" className="text-xs text-muted-foreground hover:text-brand-plum">
                Staff login
              </Link>
            </li>
          </ul>
        </div>
      </div>
      <div className="border-t border-border/70 px-4 py-4 text-center text-xs text-muted-foreground sm:px-6">
        © {new Date().getFullYear()} {profile.name} · Roxas City, Capiz
      </div>
    </footer>
  );
}
