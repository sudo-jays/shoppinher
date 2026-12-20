import Link from "next/link";
import { redirect } from "next/navigation";
import { ScanLine } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageNotice, firstParam } from "@/components/page-notice";
import { getSession, requireWorkingBranch } from "@/lib/auth/session";
import { assignSkuLabelAction, voidSkuLabelAction } from "@/lib/catalog/label-actions";
import { query } from "@/lib/db/server";
import { canViewAudit } from "@/lib/domain/access";
import { formatPeso } from "@/lib/domain/costing";

export const instant = false;

interface LabelRow {
  id: string;
  code: string;
  status: string;
  batch_id: string;
  variant_id: string | null;
  branch_id: string | null;
  assigned_at: Date | string | null;
  product_name: string | null;
  variant_name: string | null;
  sku: string | null;
  price: string | null;
  unit_code: string | null;
  unit_cost: string | null;
  unit_status: string | null;
}

async function resolvePublicProductSlug(code: string): Promise<string | null> {
  const byVariant = await query<{ slug: string }>(
    `select p.slug from product_variants v join products p on p.id = v.product_id
     where v.sku = $1 and v.is_active and p.status = 'active' and p.is_visible_online`,
    [code],
  );
  if (byVariant.rows[0]) return byVariant.rows[0].slug;

  const byUnit = await query<{ slug: string }>(
    `select p.slug from product_units pu
     join product_variants v on v.id = pu.variant_id
     join products p on p.id = v.product_id
     where pu.unit_code = $1 and p.status = 'active' and p.is_visible_online`,
    [code],
  );
  if (byUnit.rows[0]) return byUnit.rows[0].slug;

  const byLabel = await query<{ slug: string }>(
    `select p.slug from sku_labels sl
     join product_variants v on v.id = sl.variant_id
     join products p on p.id = v.product_id
     where sl.code = $1 and sl.status = 'assigned'
       and p.status = 'active' and p.is_visible_online`,
    [code],
  );
  return byLabel.rows[0]?.slug ?? null;
}

export default async function QrResolverPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const rawCode = (await params).code;
  const code = decodeURIComponent(rawCode).trim().toUpperCase();
  const queryParams = await searchParams;

  // Public scanning (FR-SCN-02): product SKU/unit labels go to the product page;
  // order/delivery/payment codes show a neutral store-use page without data.
  const session = await getSession();
  if (!session) {
    const slug = await resolvePublicProductSlug(code);
    if (slug) redirect(`/p/${slug}`);
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-surface px-4 py-10">
        <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
          <p className="font-heading text-xl font-semibold">Shoppinher</p>
          <p className="mt-2 text-sm text-muted-foreground">
            This code is for store use. Please ask our staff for help.
          </p>
          <div className="mt-4 flex flex-col gap-2">
            <Link
              href="/"
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground"
            >
              Visit our shop
            </Link>
            <Link
              href="/login"
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm font-medium"
            >
              Staff sign in
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const { staff, branch } = await requireWorkingBranch();
  const isOwner = canViewAudit(staff.roles);
  const canSell = staff.roles.includes("owner") || staff.roles.includes("cashier");

  const labelResult = await query<LabelRow>(
    `select sl.id, sl.code, sl.status, sl.batch_id, sl.variant_id, sl.branch_id,
            sl.assigned_at,
            p.name as product_name, v.name as variant_name, v.sku, v.price,
            pu.unit_code, pu.unit_cost, pu.status as unit_status
     from sku_labels sl
     left join product_variants v on v.id = sl.variant_id
     left join products p on p.id = v.product_id
     left join product_units pu on pu.id = sl.product_unit_id
     where sl.code = $1`,
    [code],
  );
  const label = labelResult.rows[0];

  if (!label) {
    const variantResult = await query<{
      id: string;
      sku: string;
      name: string;
      price: string;
      product_id: string;
      product_name: string;
    }>(
      `select v.id, v.sku, v.name, v.price, p.id as product_id, p.name as product_name
       from product_variants v join products p on p.id = v.product_id
       where v.sku = $1`,
      [code],
    );
    const variant = variantResult.rows[0];
    if (variant) {
      return (
        <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
          <h1 className="font-heading text-2xl font-semibold">Variant SKU</h1>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {variant.product_name} — {variant.name}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm">
              <p className="font-mono font-semibold">{variant.sku}</p>
              <p>{formatPeso(Number(variant.price))}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {canSell ? (
                  <Link
                    href={`/staff/sale?scan=${encodeURIComponent(code)}`}
                    className="inline-flex min-h-12 items-center rounded-lg bg-primary px-4 text-base font-medium text-primary-foreground"
                  >
                    Sell this item
                  </Link>
                ) : null}
                {canSell ? (
                  <Link
                    href={`/admin/orders/new?variant=${variant.id}`}
                    className="inline-flex min-h-12 items-center rounded-lg border border-border px-4 text-base"
                  >
                    Start an order
                  </Link>
                ) : null}
                <Link
                  href="/staff/scan"
                  className="inline-flex min-h-12 items-center rounded-lg border border-border px-4 text-base"
                >
                  Scan another
                </Link>
              </div>
            </CardContent>
          </Card>
        </main>
      );
    }

    const orderResult = await query<{
      id: string;
      order_no: string;
      status: string;
      payment_status: string;
      total: string;
      balance: string;
    }>(
      `select id, order_no, status, payment_status, total, balance
       from orders where order_no = $1`,
      [code],
    );
    const order = orderResult.rows[0];
    if (order) {
      return (
        <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
          <h1 className="font-heading text-2xl font-semibold">Order</h1>
          <Card>
            <CardHeader>
              <CardTitle className="font-mono text-base">{order.order_no}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm">
              <div className="flex flex-wrap gap-2">
                <Badge variant="secondary">{order.status}</Badge>
                <Badge variant="outline">{order.payment_status}</Badge>
              </div>
              <p>Total {formatPeso(Number(order.total))}</p>
              <p>Balance {formatPeso(Number(order.balance))}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Link
                  href={`/staff/orders/${order.id}`}
                  className="inline-flex min-h-12 items-center rounded-lg bg-primary px-4 text-base font-medium text-primary-foreground"
                >
                  Open quick view
                </Link>
                <Link
                  href="/staff/scan"
                  className="inline-flex min-h-12 items-center rounded-lg border border-border px-4 text-base"
                >
                  Scan another
                </Link>
              </div>
            </CardContent>
          </Card>
        </main>
      );
    }

    const unitResult = await query<{
      id: string;
      unit_code: string;
      status: string;
      unit_cost: string;
      variant_id: string;
      sku: string;
      variant_name: string;
      product_name: string;
      price: string;
      branch_code: string;
    }>(
      `select pu.id, pu.unit_code, pu.status, pu.unit_cost, v.id as variant_id,
              v.sku, v.name as variant_name, p.name as product_name, v.price,
              b.code as branch_code
       from product_units pu
       join product_variants v on v.id = pu.variant_id
       join products p on p.id = v.product_id
       join branches b on b.id = pu.branch_id
       where pu.unit_code = $1`,
      [code],
    );
    const unit = unitResult.rows[0];
    if (unit) {
      return (
        <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <ScanLine className="size-4" aria-hidden="true" />
            Serialized display unit
          </div>
          <h1 className="font-heading text-2xl font-semibold">
            {unit.product_name} — {unit.variant_name}
          </h1>
          <Card>
            <CardContent className="flex flex-col gap-3 pt-4 text-sm">
              <div className="flex flex-wrap gap-2">
                <Badge variant="secondary">{unit.unit_code}</Badge>
                <Badge variant="outline">{unit.status}</Badge>
                <Badge variant="outline">{unit.branch_code}</Badge>
              </div>
              <p className="font-mono text-xs text-muted-foreground">SKU {unit.sku}</p>
              {canSell ? (
                <p className="font-medium">{formatPeso(Number(unit.price))}</p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {canSell && unit.status === "in_stock" ? (
                  <Link
                    href={`/staff/sale?scan=${encodeURIComponent(code)}`}
                    className="inline-flex min-h-12 items-center rounded-lg bg-primary px-4 text-base font-medium text-primary-foreground"
                  >
                    Sell this unit
                  </Link>
                ) : null}
                {canSell ? (
                  <Link
                    href={`/admin/orders/new?variant=${unit.variant_id}`}
                    className="inline-flex min-h-12 items-center rounded-lg border border-border px-4 text-base"
                  >
                    Start an order
                  </Link>
                ) : null}
                <Link
                  href="/staff/scan"
                  className="inline-flex min-h-12 items-center rounded-lg border border-border px-4 text-base"
                >
                  Scan another
                </Link>
              </div>
            </CardContent>
          </Card>
        </main>
      );
    }

    return (
      <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
        <h1 className="font-heading text-2xl font-semibold">Code not recognized</h1>
        <Card>
          <CardContent className="flex flex-col gap-3 text-sm">
            <p>
              We couldn&apos;t find anything for{" "}
              <span className="font-mono font-semibold">{code}</span>.
            </p>
            <Link
              href="/staff/scan"
              className="inline-flex min-h-12 items-center justify-center rounded-lg bg-primary px-4 text-base font-medium text-primary-foreground"
            >
              Scan another code
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (label.status === "assigned" && label.variant_id) {
    return (
      <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <ScanLine className="size-4" aria-hidden="true" />
          Assigned label
        </div>
        <h1 className="font-heading text-2xl font-semibold">Inventory unit</h1>
        <PageNotice notice={firstParam(queryParams.notice)} error={firstParam(queryParams.error)} />
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {label.product_name} — {label.variant_name}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <div className="flex flex-wrap gap-2">
              <Badge variant="secondary">{label.code}</Badge>
              {label.unit_code ? <Badge variant="outline">Unit {label.unit_code}</Badge> : null}
              {label.unit_status ? <Badge variant="outline">{label.unit_status}</Badge> : null}
            </div>
            <p className="font-mono text-xs text-muted-foreground">SKU {label.sku}</p>
            <p>
              {label.price ? formatPeso(Number(label.price)) : "—"}
              {label.unit_cost ? ` · unit cost ${formatPeso(Number(label.unit_cost))}` : ""}
            </p>
            <p className="text-xs text-muted-foreground">
              Assigned at {branch.code} on{" "}
              {label.assigned_at
                ? new Date(label.assigned_at).toLocaleString("en-PH", {
                    timeZone: "Asia/Manila",
                  })
                : "—"}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {canSell ? (
                <Link
                  href={`/staff/sale?scan=${encodeURIComponent(label.code)}`}
                  className="inline-flex min-h-12 items-center rounded-lg bg-primary px-4 text-base font-medium text-primary-foreground"
                >
                  Sell this item
                </Link>
              ) : null}
              {canSell ? (
                <Link
                  href={`/admin/orders/new?variant=${label.variant_id}`}
                  className="inline-flex min-h-12 items-center rounded-lg border border-border px-4 text-base"
                >
                  Start an order
                </Link>
              ) : null}
              <Link
                href="/staff/scan"
                className="inline-flex min-h-12 items-center rounded-lg border border-border px-4 text-base"
              >
                Scan another
              </Link>
            </div>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (label.status === "void") {
    return (
      <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
        <h1 className="font-heading text-2xl font-semibold">Label voided</h1>
        <Card>
          <CardContent className="flex flex-col gap-3 text-sm">
            <p>
              <span className="font-mono font-semibold">{label.code}</span> was voided and cannot
              be assigned.
            </p>
            <Link
              href="/staff/scan"
              className="inline-flex min-h-12 items-center justify-center rounded-lg bg-primary px-4 text-base font-medium text-primary-foreground"
            >
              Scan another code
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  // Unassigned generic label: let any staff member assign a product/variant.
  const variantsResult = await query<{
    id: string;
    sku: string;
    variant_name: string;
    product_name: string;
    category_code: string;
  }>(
    `select v.id, v.sku, v.name as variant_name, p.name as product_name, c.code as category_code
     from product_variants v
     join products p on p.id = v.product_id
     join categories c on c.id = p.category_id
     where v.is_active and p.status = 'active'
     order by c.sort_order, p.name, v.sort_order, v.variant_no`,
  );

  return (
    <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
      <PageNotice notice={firstParam(queryParams.notice)} error={firstParam(queryParams.error)} />
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <ScanLine className="size-4" aria-hidden="true" />
        Unassigned generic SKU label
      </div>
      <h1 className="font-heading text-2xl font-semibold">Which bouquet is this?</h1>
      <p className="text-sm text-muted-foreground">
        Label <span className="font-mono font-semibold">{label.code}</span> will be linked to the
        product you choose and added to inventory at{" "}
        <span className="font-medium">{branch.code}</span>.
      </p>

      <Card>
        <CardContent className="pt-4">
          {variantsResult.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No active products yet. Ask the owner to activate products in the catalog first.
            </p>
          ) : (
            <form action={assignSkuLabelAction} className="flex flex-col gap-3">
              <input type="hidden" name="code" value={label.code} />
              <input type="hidden" name="branch_id" value={branch.id} />
              <label htmlFor="assign-variant" className="text-sm font-medium">
                Product / variant
              </label>
              <select
                id="assign-variant"
                name="variant_id"
                required
                className="min-h-12 rounded-lg border border-input bg-background px-3 text-base"
              >
                {variantsResult.rows.map((variant) => (
                  <option key={variant.id} value={variant.id}>
                    {variant.category_code} · {variant.product_name} — {variant.variant_name} (
                    {variant.sku})
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="min-h-12 rounded-lg bg-primary px-4 text-base font-medium text-primary-foreground hover:bg-primary-hover"
              >
                Assign &amp; add to inventory
              </button>
            </form>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-wrap gap-2">
        <Link
          href="/staff/scan"
          className="inline-flex min-h-12 items-center rounded-lg border border-border px-4 text-base"
        >
          Scan another
        </Link>
        {isOwner ? (
          <form action={voidSkuLabelAction}>
            <input type="hidden" name="code" value={label.code} />
            <button
              type="submit"
              className="inline-flex min-h-12 items-center rounded-lg border border-destructive/40 px-4 text-base font-medium text-destructive"
            >
              Void label
            </button>
          </form>
        ) : null}
      </div>
    </main>
  );
}
