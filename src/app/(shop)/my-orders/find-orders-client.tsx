"use client";

import { useState, useTransition } from "react";
import { Hash, Mail, Phone, Search, ShoppingBag } from "lucide-react";

import { TurnstileWidget } from "@/components/security/turnstile-widget";
import { TrackingCodeInline } from "@/components/tracking/tracking-code";
import {
  lookupByNameMobileAction,
  lookupByOrderNumberAction,
  lookupTrackingCodeAction,
  requestFindOrdersOtpAction,
  verifyFindOrdersOtpAction,
  type LookupOrderLink,
  type LookupState,
} from "@/lib/tracking/actions";
import { cn } from "@/lib/utils";

type TabKey = "code" | "order" | "name" | "email";

const TABS: { key: TabKey; label: string; icon: typeof Hash }[] = [
  { key: "code", label: "Tracking code", icon: Hash },
  { key: "order", label: "Order + mobile", icon: ShoppingBag },
  { key: "name", label: "Name + mobile", icon: Phone },
  { key: "email", label: "Email code", icon: Mail },
];

function OrderLinkList({ orders }: { orders: LookupOrderLink[] }) {
  return (
    <ul className="mt-4 flex flex-col gap-2">
      {orders.map((order) => (
        <li
          key={`${order.orderNo}-${order.url}`}
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-3 text-sm"
        >
          <div className="min-w-0">
            <p className="font-mono text-sm font-semibold text-brand-plum-strong">{order.orderNo}</p>
            <TrackingCodeInline code={order.trackingCode} className="mt-0.5" />
            <p className="text-xs text-muted-foreground">
              {order.createdAt} · {order.statusLabel}
            </p>
          </div>
          <a
            href={order.url}
            className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
          >
            Track order
          </a>
        </li>
      ))}
    </ul>
  );
}

export function FindOrdersClient({ turnstileSiteKey }: { turnstileSiteKey: string }) {
  const [tab, setTab] = useState<TabKey>("code");
  const [state, setState] = useState<LookupState | null>(null);
  const [pending, startTransition] = useTransition();
  const [otpSent, setOtpSent] = useState(false);
  const [otpEmail, setOtpEmail] = useState("");
  const [otpMessage, setOtpMessage] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");

  const switchTab = (next: TabKey) => {
    setTab(next);
    setState(null);
    setOtpSent(false);
    setOtpMessage("");
    setTurnstileToken("");
  };

  const runAction = (action: (formData: FormData) => Promise<LookupState>, form: HTMLFormElement) => {
    const formData = new FormData(form);
    startTransition(async () => {
      const result = await action(formData);
      setState(result);
      if (result.url) window.location.assign(result.url);
    });
  };

  const requestOtp = (form: HTMLFormElement) => {
    const formData = new FormData(form);
    if (turnstileSiteKey) formData.set("turnstile_token", turnstileToken);
    const email = String(formData.get("email") ?? "").trim();
    startTransition(async () => {
      const result = await requestFindOrdersOtpAction(null, formData);
      if (result.ok) {
        setOtpSent(true);
        setOtpEmail(email);
        setOtpMessage(result.message ?? "We sent you a code.");
        setState(null);
      } else {
        setState(result);
      }
    });
  };

  const verifyOtp = (form: HTMLFormElement) => {
    const formData = new FormData(form);
    formData.set("email", otpEmail);
    startTransition(async () => {
      const result = await verifyFindOrdersOtpAction(null, formData);
      setState(result);
    });
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
      <p className="text-xs font-semibold uppercase tracking-wide text-brand-plum">Order tracker</p>
      <h1 className="mt-2 font-heading text-3xl font-semibold tracking-tight sm:text-4xl">
        Find my orders
      </h1>
      <p className="mt-2 text-sm text-muted-foreground sm:text-base">
        Open your tracking link, scan your QR, or look up your order with the details you used at
        checkout. For your privacy, only minimal order details are shown.
      </p>

      <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => switchTab(item.key)}
              aria-pressed={active}
              className={cn(
                "flex min-h-12 items-center justify-center gap-1.5 rounded-xl border px-2 text-xs font-semibold sm:text-sm",
                active
                  ? "border-primary bg-primary/10 text-brand-plum-strong"
                  : "border-border bg-background text-muted-foreground hover:bg-secondary",
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </div>

      <div className="mt-4 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
        {state?.error ? (
          <p
            role="alert"
            className="mb-4 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
          >
            {state.error}
          </p>
        ) : null}
        {state?.message ? (
          <p className="mb-4 rounded-xl border border-info/40 bg-info/10 px-3 py-2 text-sm text-info">
            {state.message}
          </p>
        ) : null}

        {tab === "code" ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              runAction(lookupTrackingCodeAction, event.currentTarget);
            }}
            className="flex flex-col gap-3"
          >
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Tracking code or QR link
              <input
                name="code"
                required
                placeholder="e.g. 7KQ4M2X9P3RT or your tracker link"
                className="h-12 rounded-xl border border-input bg-background px-3 font-mono text-base font-normal outline-none focus:ring-2 focus:ring-ring"
              />
            </label>
            <p className="text-xs text-muted-foreground">
              The short code is shown on your tracker, receipt, and order confirmation email.
            </p>
            <button
              type="submit"
              disabled={pending}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground disabled:opacity-60"
            >
              <Search className="size-4" aria-hidden="true" />
              {pending ? "Looking up…" : "Open order tracker"}
            </button>
          </form>
        ) : null}

        {tab === "order" ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              runAction(lookupByOrderNumberAction, event.currentTarget);
            }}
            className="flex flex-col gap-3"
          >
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Order number
              <input
                name="order_no"
                required
                placeholder="SH-261223-001"
                className="h-12 rounded-full border border-input bg-background px-4 font-mono text-base font-normal uppercase outline-none focus:ring-2 focus:ring-ring"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Mobile number used for the order
              <input
                name="mobile"
                required
                inputMode="tel"
                placeholder="0917 123 4567"
                className="h-12 rounded-full border border-input bg-background px-4 text-base font-normal outline-none focus:ring-2 focus:ring-ring"
              />
            </label>
            <button
              type="submit"
              disabled={pending}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground disabled:opacity-60"
            >
              <Search className="size-4" aria-hidden="true" />
              {pending ? "Looking up…" : "Find order"}
            </button>
          </form>
        ) : null}

        {tab === "name" ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              runAction(lookupByNameMobileAction, event.currentTarget);
            }}
            className="flex flex-col gap-3"
          >
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Full name used for the order
              <input
                name="name"
                required
                minLength={2}
                placeholder="Maria Santos"
                className="h-12 rounded-xl border border-input bg-background px-3 text-base font-normal outline-none focus:ring-2 focus:ring-ring"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Mobile number
              <input
                name="mobile"
                required
                inputMode="tel"
                placeholder="0917 123 4567"
                className="h-12 rounded-xl border border-input bg-background px-3 text-base font-normal outline-none focus:ring-2 focus:ring-ring"
              />
            </label>
            <p className="text-xs text-muted-foreground">
              Shows orders from the last 12 months matching the exact name and mobile number.
            </p>
            <button
              type="submit"
              disabled={pending}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground disabled:opacity-60"
            >
              <Search className="size-4" aria-hidden="true" />
              {pending ? "Looking up…" : "Find my orders"}
            </button>
          </form>
        ) : null}

        {tab === "email" ? (
          <div className="flex flex-col gap-3">
            {!otpSent ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  requestOtp(event.currentTarget);
                }}
                className="flex flex-col gap-3"
              >
                <label className="flex flex-col gap-1 text-sm font-semibold">
                  Email used for the order
                  <input
                    name="email"
                    type="email"
                    required
                    placeholder="you@example.com"
                    className="h-12 rounded-xl border border-input bg-background px-3 text-base font-normal outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>
                <TurnstileWidget siteKey={turnstileSiteKey} onToken={setTurnstileToken} />
                <p className="text-xs text-muted-foreground">
                  We will email you a 6-digit code. After verification, we will show orders from the
                  last 12 months linked to this email.
                </p>
                <button
                  type="submit"
                  disabled={pending}
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground disabled:opacity-60"
                >
                  <Mail className="size-4" aria-hidden="true" />
                  {pending ? "Sending…" : "Email me a code"}
                </button>
              </form>
            ) : (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  verifyOtp(event.currentTarget);
                }}
                className="flex flex-col gap-3"
              >
                <p className="rounded-xl border border-info/40 bg-info/10 px-3 py-2 text-sm text-info">
                  {otpMessage} Sent to <strong>{otpEmail}</strong>.
                </p>
                <label className="flex flex-col gap-1 text-sm font-semibold">
                  6-digit code
                  <input
                    name="code"
                    required
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    placeholder="123456"
                    className="h-12 rounded-xl border border-input bg-background px-3 text-center font-mono text-lg tracking-[0.3em] outline-none focus:ring-2 focus:ring-ring"
                  />
                </label>
                <button
                  type="submit"
                  disabled={pending}
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground disabled:opacity-60"
                >
                  {pending ? "Verifying…" : "Verify and show my orders"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOtpSent(false);
                    setState(null);
                    setTurnstileToken("");
                  }}
                  className="min-h-11 text-sm font-semibold text-brand-plum"
                >
                  Use a different email
                </button>
              </form>
            )}
          </div>
        ) : null}

        {state?.ok && state.orders ? (
          state.orders.length > 0 ? (
            <OrderLinkList orders={state.orders} />
          ) : (
            <p className="mt-4 rounded-xl border border-border bg-muted px-3 py-2 text-sm text-muted-foreground">
              No orders found in the last 12 months.
            </p>
          )
        ) : null}
      </div>

      <p className="mt-4 text-center text-xs text-muted-foreground">
        Tip: scanning the QR on your receipt or order confirmation opens the tracker directly.
      </p>
    </div>
  );
}
