import Link from "next/link";
import { redirect } from "next/navigation";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageNotice, firstParam } from "@/components/page-notice";
import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { hasAdminAccess } from "@/lib/domain/access";
import { NewOrderForm } from "./new-order-form";

export const instant = false;

export default async function NewOrderPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  if (!hasAdminAccess(staff.roles)) redirect("/staff");
  const params = await searchParams;
  const prefillVariant =
    typeof params.variant === "string" && /^[0-9a-f-]{36}$/i.test(params.variant)
      ? params.variant
      : null;

  const [variantsResult, slotsResult, todayResult] = await Promise.all([
    query<{
      id: string;
      price: string;
      variant_name: string;
      sku: string;
      product_name: string;
      category_code: string;
      is_addon: boolean;
    }>(
      `select v.id, v.price, v.name as variant_name, v.sku,
              p.name as product_name, c.code as category_code, p.is_addon
       from product_variants v
       join products p on p.id = v.product_id
       join categories c on c.id = p.category_id
       where v.is_active and p.status = 'active' and p.is_available_in_pos
         and p.is_sold_out = false
       order by c.sort_order, p.name, v.sort_order, v.variant_no`,
    ),
    query<{ id: string; letter: string; label: string }>(
      `select id, letter, label from time_slots where is_active order by sort_order`,
    ),
    query<{ today: string }>(
      `select to_char(now() at time zone 'Asia/Manila', 'YYYY-MM-DD') as today`,
    ),
  ]);

  const variants = variantsResult.rows.map((row) => ({
    id: row.id,
    label: `${row.category_code} · ${row.product_name} — ${row.variant_name} (${row.sku})`,
    price: Number(row.price),
    isAddon: row.is_addon,
  }));
  const slots = slotsResult.rows;
  const today = todayResult.rows[0]?.today ?? "";

  return (
    <div className="mx-auto max-w-4xl">
      <Link
        href="/staff/orders"
        className="text-sm text-brand-plum underline-offset-4 hover:underline"
      >
        ← Orders
      </Link>
      <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight">New order</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Staff-encoded order — confirmed immediately with no payment minimum.
      </p>

      <div className="mt-4">
        <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="text-base">Order details</CardTitle>
        </CardHeader>
        <CardContent>
          {variants.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No active products available in POS. Add and activate products in{" "}
              <Link
                href="/admin/products"
                className="text-brand-plum underline-offset-4 hover:underline"
              >
                Catalog
              </Link>
              .
            </p>
          ) : (
            <NewOrderForm
              branchId={branch.id}
              branchLabel={`${branch.code} · ${branch.name}`}
              variants={variants}
              slots={slots}
              today={today}
              initialVariantId={prefillVariant}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
