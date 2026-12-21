import Link from "next/link";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageNotice, firstParam } from "@/components/page-notice";
import { requireOwner } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import {
  createDeliveryFeePresetAction,
  deleteDeliveryFeePresetAction,
  updateSettingsAction,
  updateShopProfileAction,
} from "@/lib/settings/actions";
import { siteConfig } from "@/lib/site";

export const instant = false;

function valueOf(map: Map<string, unknown>, key: string): string {
  const value = map.get(key);
  if (value === null || value === undefined) return "";
  return String(value);
}

function boolOf(map: Map<string, unknown>, key: string, fallback: boolean): boolean {
  const value = map.get(key);
  return typeof value === "boolean" ? value : fallback;
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireOwner();
  const params = await searchParams;
  const [{ rows }, presetsResult] = await Promise.all([
    query<{ key: string; value: unknown }>(`select key, value from settings`),
    query<{ id: string; name: string; customer_fee: string; rider_fee: string }>(
      `select id, name, customer_fee, rider_fee from delivery_fee_presets order by sort_order, name`,
    ),
  ]);
  const settings = new Map(rows.map((row) => [row.key, row.value]));
  const storefrontMode = valueOf(settings, "storefront_mode") || "coming_soon";

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Storefront, business rules, shop profile and payment methods.
        </p>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Links</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2 text-sm">
          <Link
            href="/admin/settings/payments"
            className="inline-flex h-10 items-center rounded-lg border border-border px-4 font-medium hover:bg-muted"
          >
            Payment methods &amp; QR images
          </Link>
          <Link
            href="/admin/riders"
            className="inline-flex h-10 items-center rounded-lg border border-border px-4 font-medium hover:bg-muted"
          >
            Rider registry
          </Link>
          <Link
            href="/admin/capacity"
            className="inline-flex h-10 items-center rounded-lg border border-border px-4 font-medium hover:bg-muted"
          >
            Slot capacity
          </Link>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Storefront &amp; business rules</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={updateSettingsAction} className="grid gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="storefront_mode" className="text-xs font-medium text-muted-foreground">
                Storefront mode
              </label>
              <select
                id="storefront_mode"
                name="storefront_mode"
                defaultValue={storefrontMode}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              >
                <option value="coming_soon">Coming soon landing</option>
                <option value="catalog_only">Catalog only (browse, order via Messenger)</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="pickup_min" className="text-xs font-medium text-muted-foreground">
                Pickup min downpayment %
              </label>
              <input
                id="pickup_min"
                name="pickup_min_downpayment_pct"
                type="number"
                min={0}
                max={100}
                defaultValue={valueOf(settings, "pickup_min_downpayment_pct") || "50"}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="low_margin" className="text-xs font-medium text-muted-foreground">
                Low-margin threshold %
              </label>
              <input
                id="low_margin"
                name="low_margin_threshold_pct"
                type="number"
                min={0}
                defaultValue={valueOf(settings, "low_margin_threshold_pct") || "40"}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="unpaid_hours" className="text-xs font-medium text-muted-foreground">
                Unpaid expiry hours
              </label>
              <input
                id="unpaid_hours"
                name="unpaid_expiry_hours"
                type="number"
                min={1}
                defaultValue={valueOf(settings, "unpaid_expiry_hours") || "24"}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="unpaid_peak" className="text-xs font-medium text-muted-foreground">
                Unpaid expiry hours (peak)
              </label>
              <input
                id="unpaid_peak"
                name="unpaid_expiry_hours_peak"
                type="number"
                min={1}
                defaultValue={valueOf(settings, "unpaid_expiry_hours_peak") || "6"}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="working_days" className="text-xs font-medium text-muted-foreground">
                Working days / month
              </label>
              <input
                id="working_days"
                name="working_days_per_month"
                type="number"
                min={1}
                defaultValue={valueOf(settings, "working_days_per_month") || "26"}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="misc_cost" className="text-xs font-medium text-muted-foreground">
                Default misc cost (₱)
              </label>
              <input
                id="misc_cost"
                name="default_misc_cost"
                type="number"
                min={0}
                step="0.01"
                defaultValue={valueOf(settings, "default_misc_cost") || "0"}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-wrap items-end gap-4 sm:col-span-2">
              <label className="flex h-9 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="peak_mode"
                  defaultChecked={boolOf(settings, "peak_mode", false)}
                  className="size-4 accent-primary"
                />
                Peak mode
              </label>
              <label className="flex h-9 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="peak_minimal_emails"
                  defaultChecked={boolOf(settings, "peak_minimal_emails", true)}
                  className="size-4 accent-primary"
                />
                Peak minimal emails
              </label>
              <label className="flex h-9 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="require_email_otp"
                  defaultChecked={boolOf(settings, "require_email_otp", true)}
                  className="size-4 accent-primary"
                />
                Require email OTP
              </label>
            </div>
            <div className="sm:col-span-3">
              <button
                type="submit"
                className="h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
              >
                Save settings
              </button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Delivery fee presets</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {presetsResult.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No presets yet. Staff can still enter a delivery fee manually on an order.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {presetsResult.rows.map((preset) => (
                <li
                  key={preset.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border/70 px-3 py-2 text-sm"
                >
                  <span>
                    {preset.name} · customer ₱{Number(preset.customer_fee).toFixed(2)} · rider ₱
                    {Number(preset.rider_fee).toFixed(2)}
                  </span>
                  <form action={deleteDeliveryFeePresetAction}>
                    <input type="hidden" name="id" value={preset.id} />
                    <button
                      type="submit"
                      className="text-xs text-destructive underline-offset-4 hover:underline"
                    >
                      Remove
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          )}
          <form action={createDeliveryFeePresetAction} className="grid gap-3 sm:grid-cols-4">
            <div className="flex flex-col gap-1 sm:col-span-2">
              <label htmlFor="preset-name" className="text-xs font-medium text-muted-foreground">
                Name
              </label>
              <input
                id="preset-name"
                name="name"
                required
                placeholder="e.g. Within Roxas City"
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="preset-customer" className="text-xs font-medium text-muted-foreground">
                Customer fee ₱
              </label>
              <input
                id="preset-customer"
                name="customer_fee"
                type="number"
                min={0}
                step="0.01"
                required
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="preset-rider" className="text-xs font-medium text-muted-foreground">
                Rider fee ₱
              </label>
              <input
                id="preset-rider"
                name="rider_fee"
                type="number"
                min={0}
                step="0.01"
                defaultValue={0}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="sm:col-span-4">
              <button
                type="submit"
                className="h-9 rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted"
              >
                Add preset
              </button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Shop profile</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={updateShopProfileAction} className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="shop_name" className="text-xs font-medium text-muted-foreground">
                Shop name
              </label>
              <input
                id="shop_name"
                name="shop_name"
                defaultValue={valueOf(settings, "shop_name") || siteConfig.name}
                required
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="shop_phone" className="text-xs font-medium text-muted-foreground">
                Contact phone
              </label>
              <input
                id="shop_phone"
                name="shop_phone"
                defaultValue={valueOf(settings, "shop_phone")}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1 sm:col-span-2">
              <label htmlFor="shop_address" className="text-xs font-medium text-muted-foreground">
                Address
              </label>
              <input
                id="shop_address"
                name="shop_address"
                defaultValue={valueOf(settings, "shop_address")}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="shop_facebook_url" className="text-xs font-medium text-muted-foreground">
                Facebook page URL
              </label>
              <input
                id="shop_facebook_url"
                name="shop_facebook_url"
                type="url"
                defaultValue={valueOf(settings, "shop_facebook_url") || siteConfig.facebookUrl}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="shop_hours" className="text-xs font-medium text-muted-foreground">
                Store hours
              </label>
              <input
                id="shop_hours"
                name="shop_hours"
                defaultValue={valueOf(settings, "shop_hours")}
                placeholder="e.g. 9 AM – 7 PM daily"
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                className="h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
              >
                Save shop profile
              </button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
