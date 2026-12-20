import Image from "next/image";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageNotice, firstParam } from "@/components/page-notice";
import { requireOwner } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { updatePaymentMethodAction } from "@/lib/settings/actions";

export const instant = false;

interface MethodRow {
  id: string;
  code: string;
  name: string;
  account_name: string | null;
  account_no_masked: string | null;
  qr_image_path: string | null;
  instructions: string | null;
  available_online: boolean;
  available_in_store: boolean;
  sort_order: number;
  is_active: boolean;
}

export default async function PaymentMethodsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireOwner();
  const params = await searchParams;
  const { rows } = await query<MethodRow>(
    `select id, code, name, account_name, account_no_masked, qr_image_path,
            instructions, available_online, available_in_store, sort_order, is_active
     from payment_methods order by sort_order, code`,
  );

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div>
        <Link
          href="/admin/settings"
          className="text-sm text-brand-plum underline-offset-4 hover:underline"
        >
          ← Settings
        </Link>
        <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight">
          Payment methods &amp; QR images
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Configure GCash, Maribank, BDO and Cash. Until you upload a real QR image, a clearly
          marked placeholder QR is used.
        </p>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      {rows.map((method) => (
        <Card key={method.id}>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2 text-base">
              {method.name}
              <span className="font-mono text-xs text-muted-foreground">{method.code}</span>
              {!method.is_active ? <Badge variant="outline">Inactive</Badge> : null}
              {!method.qr_image_path ? (
                <Badge variant="outline">Placeholder QR</Badge>
              ) : (
                <Badge variant="secondary">Custom QR uploaded</Badge>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-[160px_1fr]">
            <div className="flex flex-col items-center gap-2">
              <Image
                src={`/api/payment-methods/${method.code}/qr?v=${encodeURIComponent(
                  method.qr_image_path ?? "placeholder",
                )}`}
                alt={`${method.name} QR preview`}
                width={144}
                height={144}
                unoptimized
                className="size-36 rounded-xl border border-border bg-white object-contain p-2"
              />
              <p className="text-center text-[11px] text-muted-foreground">
                {method.qr_image_path ? "Uploaded QR image" : "Placeholder QR"}
              </p>
            </div>

            <form
              action={updatePaymentMethodAction}
              encType="multipart/form-data"
              className="grid gap-3 sm:grid-cols-2"
            >
              <input type="hidden" name="id" value={method.id} />
              <div className="flex flex-col gap-1">
                <label htmlFor={`pm-name-${method.code}`} className="text-xs font-medium text-muted-foreground">
                  Display name
                </label>
                <input
                  id={`pm-name-${method.code}`}
                  name="name"
                  defaultValue={method.name}
                  required
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor={`pm-account-${method.code}`} className="text-xs font-medium text-muted-foreground">
                  Account name
                </label>
                <input
                  id={`pm-account-${method.code}`}
                  name="account_name"
                  defaultValue={method.account_name ?? ""}
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor={`pm-no-${method.code}`} className="text-xs font-medium text-muted-foreground">
                  Account no. (masked)
                </label>
                <input
                  id={`pm-no-${method.code}`}
                  name="account_no_masked"
                  defaultValue={method.account_no_masked ?? ""}
                  placeholder="0917 *** 4567"
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor={`pm-sort-${method.code}`} className="text-xs font-medium text-muted-foreground">
                  Sort order
                </label>
                <input
                  id={`pm-sort-${method.code}`}
                  name="sort_order"
                  type="number"
                  defaultValue={method.sort_order}
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1 sm:col-span-2">
                <label htmlFor={`pm-instr-${method.code}`} className="text-xs font-medium text-muted-foreground">
                  Instructions
                </label>
                <textarea
                  id={`pm-instr-${method.code}`}
                  name="instructions"
                  rows={2}
                  defaultValue={method.instructions ?? ""}
                  placeholder="Send exact amount, then upload screenshot + reference no."
                  className="rounded-lg border border-input bg-background px-2 py-1.5 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1 sm:col-span-2">
                <label htmlFor={`pm-qr-${method.code}`} className="text-xs font-medium text-muted-foreground">
                  Upload QR image (JPG/PNG/WebP, ≤ 5 MB)
                </label>
                <input
                  id={`pm-qr-${method.code}`}
                  name="qr_image"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="text-sm"
                />
                {method.qr_image_path ? (
                  <label className="mt-1 flex items-center gap-2 text-xs">
                    <input type="checkbox" name="clear_qr" className="size-4 accent-primary" />
                    Remove uploaded QR and use placeholder again
                  </label>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-4 text-sm sm:col-span-2">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    name="available_online"
                    defaultChecked={method.available_online}
                    className="size-4 accent-primary"
                  />
                  Available online
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    name="available_in_store"
                    defaultChecked={method.available_in_store}
                    className="size-4 accent-primary"
                  />
                  Available in store
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    name="is_active"
                    defaultChecked={method.is_active}
                    className="size-4 accent-primary"
                  />
                  Active
                </label>
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  className="h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
                >
                  Save {method.name}
                </button>
              </div>
            </form>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
