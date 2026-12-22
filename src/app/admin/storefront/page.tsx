import Link from "next/link";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageNotice, firstParam } from "@/components/page-notice";
import { requireOwner } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { serverEnv } from "@/lib/env";
import { updateEmailTemplateAction, updateStorefrontAction } from "@/lib/storefront/actions";
import { storefrontSettingsFromMap } from "@/lib/storefront/data";
import { FaqEditor } from "./faq-editor";

export const instant = false;

export default async function AdminStorefrontPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireOwner();
  const params = await searchParams;
  const [settingsResult, productsResult, templatesResult] = await Promise.all([
    query<{ key: string; value: unknown }>(`select key, value from settings`),
    query<{
      id: string;
      name: string;
      slug: string;
      is_featured_online: boolean;
      is_visible_online: boolean;
      status: string;
      category_name: string;
    }>(
      `select p.id, p.name, p.slug, p.is_featured_online, p.is_visible_online, p.status,
              c.name as category_name
         from products p join categories c on c.id = p.category_id
        where p.is_addon = false
        order by c.sort_order, c.code, p.product_no, p.name`,
    ),
    query<{ key: string; name: string; subject: string; body: string; is_active: boolean }>(
      `select key, name, subject, body, is_active from email_templates order by key`,
    ),
  ]);
  const map = new Map(settingsResult.rows.map((row) => [row.key, row.value]));
  const storefront = storefrontSettingsFromMap(map);
  const smtpConfigured = serverEnv.smtpConfigured;
  const turnstileConfigured = Boolean(serverEnv.turnstileSecretKey && serverEnv.turnstileSiteKey);
  const featuredSet = new Set(
    productsResult.rows.filter((product) => product.is_featured_online).map((product) => product.id),
  );
  const trackerHost = serverEnv.trackerUrl;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Storefront</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Publish the shop, configure online ordering, edit hero/announcement copy, featured products,
          policies, FAQs and customer email templates. Product visibility, prices, variants and
          images live in{" "}
          <Link href="/admin/products" className="text-brand-plum underline-offset-4 hover:underline">
            Catalog
          </Link>
          .
        </p>
        </div>
        <Link
          href="/admin/storefront/options"
          className="inline-flex min-h-11 shrink-0 items-center rounded-xl border border-border bg-background px-3.5 text-sm font-semibold hover:bg-secondary"
        >
          Custom option groups
        </Link>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Prerequisites &amp; status</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
          <div
            className={
              smtpConfigured
                ? "rounded-xl border border-success/30 bg-success/5 p-3 text-success"
                : "rounded-xl border border-warning/40 bg-warning/10 p-3 text-warning"
            }
          >
            <p className="font-semibold">
              {smtpConfigured ? "Email sending configured" : "SMTP not configured"}
            </p>
            <p className="mt-1 text-xs">
              {smtpConfigured
                ? "Customer OTP codes, order emails and balance requests can be sent through the email outbox."
                : "Email verification and customer emails are unavailable until SMTP_HOST, SMTP_USER and SMTP_PASS are set on the VM (.env.local). Orders cannot complete email OTP while this is missing."}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-muted/50 p-3">
            <p className="font-semibold">Tracking host &amp; spam protection</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Canonical tracker: <span className="font-mono">{trackerHost}</span> ·{" "}
              {turnstileConfigured
                ? "Cloudflare Turnstile is configured."
                : "Turnstile keys are not set; DB rate limits still protect OTP, lookups and payments."}
            </p>
          </div>
        </CardContent>
      </Card>

      <form action={updateStorefrontAction} className="flex flex-col gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Publishing &amp; online ordering</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm font-semibold sm:col-span-2">
              Storefront mode
              <select
                name="storefront_mode"
                defaultValue={storefront.mode}
                className="h-11 rounded-xl border border-input bg-background px-3 text-sm"
              >
                <option value="coming_soon">Coming soon landing</option>
                <option value="catalog_only">Catalog only (browse, order via Messenger)</option>
                <option value="ordering">Online ordering (full catalog + checkout)</option>
              </select>
              <span className="text-xs font-normal text-muted-foreground">
                Ordering mode requires pickup or delivery enabled and published products with photos.
              </span>
            </label>
            <label className="flex min-h-11 items-center gap-2 rounded-xl border border-border bg-background px-3 text-sm">
              <input
                type="checkbox"
                name="storefront_pickup_enabled"
                defaultChecked={storefront.pickupEnabled}
                className="size-4 accent-primary"
              />
              Allow pickup ordering
            </label>
            <label className="flex min-h-11 items-center gap-2 rounded-xl border border-border bg-background px-3 text-sm">
              <input
                type="checkbox"
                name="storefront_delivery_enabled"
                defaultChecked={storefront.deliveryEnabled}
                className="size-4 accent-primary"
              />
              Allow delivery ordering
            </label>
            <label className="flex min-h-11 items-center gap-2 rounded-xl border border-border bg-background px-3 text-sm sm:col-span-2">
              <input
                type="checkbox"
                name="require_email_otp"
                defaultChecked={storefront.requireEmailOtp}
                className="size-4 accent-primary"
              />
              Require email OTP verification at checkout (recommended; needs SMTP configured)
            </label>
            <label className="flex min-h-11 items-start gap-2 rounded-xl border border-border bg-background px-3 py-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                name="custom_orders_enabled"
                defaultChecked={storefront.customOrdersEnabled}
                className="mt-0.5 size-4 accent-primary"
              />
              <span>
                <span className="font-medium">Enable custom order requests &amp; quotes</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  When off, the storefront Custom page/buttons, customize prompt, and staff
                  “Save as custom quote” are hidden/blocked. Existing quotes can still be sent and
                  answered so no order is stranded.
                </span>
              </span>
            </label>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Announcement &amp; hero</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <label className="flex min-h-11 items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                name="storefront_announcement_active"
                defaultChecked={storefront.announcementActive}
                className="size-4 accent-primary"
              />
              Show announcement banner
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold sm:col-span-2">
              Announcement text
              <input
                name="storefront_announcement"
                defaultValue={storefront.announcement}
                className="h-11 rounded-xl border border-input bg-background px-3 text-sm font-normal"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Hero eyebrow
              <input
                name="storefront_hero_eyebrow"
                defaultValue={storefront.heroEyebrow}
                className="h-11 rounded-xl border border-input bg-background px-3 text-sm font-normal"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Hero button label
              <input
                name="storefront_hero_cta"
                defaultValue={storefront.heroCta}
                className="h-11 rounded-xl border border-input bg-background px-3 text-sm font-normal"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold sm:col-span-2">
              Hero title
              <input
                name="storefront_hero_title"
                required
                defaultValue={storefront.heroTitle}
                className="h-11 rounded-xl border border-input bg-background px-3 text-sm font-normal"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold sm:col-span-2">
              Hero subtitle
              <textarea
                name="storefront_hero_subtitle"
                rows={2}
                defaultValue={storefront.heroSubtitle}
                className="rounded-xl border border-input bg-background px-3 py-2 text-sm font-normal"
              />
            </label>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Featured products</CardTitle>
          </CardHeader>
          <CardContent>
            {productsResult.rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No products yet. Add products in Catalog first.
              </p>
            ) : (
              <div className="max-h-72 overflow-y-auto rounded-xl border border-border bg-muted/30 p-2">
                <div className="grid gap-2 sm:grid-cols-2">
                {productsResult.rows.map((product) => (
                  <label
                    key={product.id}
                    className="flex min-h-11 items-start gap-2 rounded-xl border border-border bg-background px-3 py-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      name="featured_product"
                      value={product.id}
                      defaultChecked={featuredSet.has(product.id)}
                      className="mt-0.5 size-4 accent-primary"
                    />
                    <span className="min-w-0">
                      <span className="block font-medium">{product.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {product.category_name}
                        {product.status !== "active" || !product.is_visible_online
                          ? " · hidden/draft"
                          : ""}
                      </span>
                    </span>
                  </label>
                ))}
                </div>
              </div>
            )}
            <p className="mt-3 text-xs text-muted-foreground">
              Featured products appear on the home page when published and scroll horizontally when
              there are more than fit. Sold-out or hidden products will not show on the storefront.
              This checklist scrolls when the catalog grows.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">About, contact &amp; FAQs</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm font-semibold">
                About title
                <input
                  name="storefront_about_title"
                  defaultValue={storefront.aboutTitle}
                  className="h-11 rounded-xl border border-input bg-background px-3 text-sm font-normal"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Contact note
                <input
                  name="storefront_contact_note"
                  defaultValue={storefront.contactNote}
                  className="h-11 rounded-xl border border-input bg-background px-3 text-sm font-normal"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold sm:col-span-2">
                About body
                <textarea
                  name="storefront_about_body"
                  rows={4}
                  defaultValue={storefront.aboutBody}
                  className="rounded-xl border border-input bg-background px-3 py-2 text-sm font-normal"
                />
              </label>
            </div>
            <div>
              <p className="text-sm font-semibold">FAQs</p>
              <p className="mb-2 text-xs text-muted-foreground">
                Rows with an empty question or answer are ignored.
              </p>
              <FaqEditor initial={storefront.faqs} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Policies</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Delivery policy
              <textarea
                name="policy_delivery"
                rows={4}
                defaultValue={storefront.policies.delivery}
                className="rounded-xl border border-input bg-background px-3 py-2 text-sm font-normal"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Refund policy
              <textarea
                name="policy_refund"
                rows={4}
                defaultValue={storefront.policies.refund}
                className="rounded-xl border border-input bg-background px-3 py-2 text-sm font-normal"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Substitution policy
              <textarea
                name="policy_substitution"
                rows={4}
                defaultValue={storefront.policies.substitution}
                className="rounded-xl border border-input bg-background px-3 py-2 text-sm font-normal"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Privacy policy
              <textarea
                name="policy_privacy"
                rows={4}
                defaultValue={storefront.policies.privacy}
                className="rounded-xl border border-input bg-background px-3 py-2 text-sm font-normal"
              />
            </label>
          </CardContent>
        </Card>

        <div className="sticky bottom-3 z-10 rounded-2xl border border-border bg-background/95 p-3 shadow-lg backdrop-blur">
          <button
            type="submit"
            className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground hover:bg-primary-hover sm:w-auto"
          >
            Save storefront settings
          </button>
        </div>
      </form>

      <Card id="emails">
        <CardHeader>
          <CardTitle className="text-base">Customer email templates</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-xs text-muted-foreground">
            Placeholders:{" "}
            <code className="font-mono">{"{{display_name}}"}</code>,{" "}
            <code className="font-mono">{"{{order_no}}"}</code>,{" "}
            <code className="font-mono">{"{{amount_due}}"}</code>,{" "}
            <code className="font-mono">{"{{balance}}"}</code>,{" "}
            <code className="font-mono">{"{{tracking_code}}"}</code>,{" "}
            <code className="font-mono">{"{{tracking_url}}"}</code>,{" "}
            <code className="font-mono">{"{{quote_version}}"}</code>,{" "}
            <code className="font-mono">{"{{quote_message}}"}</code>,{" "}
            <code className="font-mono">{"{{quote_items_total}}"}</code>,{" "}
            <code className="font-mono">{"{{quote_delivery_fee}}"}</code>,{" "}
            <code className="font-mono">{"{{quote_total}}"}</code>,{" "}
            <code className="font-mono">{"{{quote_expires_at}}"}</code>,{" "}
            <code className="font-mono">{"{{branch_name}}"}</code>,{" "}
            <code className="font-mono">{"{{shelf_no}}"}</code>,{" "}
            <code className="font-mono">{"{{code}}"}</code>,{" "}
            <code className="font-mono">{"{{reason}}"}</code>. All customer emails go through the
            outbox (retries every 5 minutes; Peak Mode minimal-email keeps OTP, order received,
            payment, balance request and quotes only).
          </p>
          {templatesResult.rows.map((template) => (
            <details key={template.key} className="rounded-xl border border-border bg-background p-3">
              <summary className="cursor-pointer list-none text-sm font-semibold">
                {template.name}{" "}
                <span className="font-mono text-xs font-normal text-muted-foreground">
                  {template.key}
                </span>
                {!template.is_active ? (
                  <span className="ml-2 text-xs font-medium text-destructive">Inactive</span>
                ) : null}
              </summary>
              <form action={updateEmailTemplateAction} className="mt-3 flex flex-col gap-3">
                <input type="hidden" name="key" value={template.key} />
                <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
                  Subject
                  <input
                    name="subject"
                    defaultValue={template.subject}
                    required
                    className="h-11 rounded-lg border border-input bg-background px-3 text-sm font-normal text-foreground"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
                  Body (plain text)
                  <textarea
                    name="body"
                    rows={8}
                    defaultValue={template.body}
                    required
                    className="rounded-lg border border-input bg-background px-3 py-2 font-mono text-xs font-normal text-foreground"
                  />
                </label>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      name="is_active"
                      defaultChecked={template.is_active}
                      className="size-4 accent-primary"
                    />
                    Active
                  </label>
                  <button
                    type="submit"
                    className="inline-flex min-h-10 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
                  >
                    Save template
                  </button>
                </div>
              </form>
            </details>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
