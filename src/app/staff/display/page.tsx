import Link from "next/link";

import { PageNotice, firstParam } from "@/components/page-notice";
import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { roundMoney } from "@/lib/domain/costing";
import { MakeDisplayForm } from "./make-display-form";

export const instant = false;

export default async function MakeDisplayPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  const params = await searchParams;

  const { rows: variants } = await query<{
    id: string;
    product_name: string;
    variant_name: string;
    sku: string;
    price: string;
    misc_cost: string;
    recipe: { name: string; qty: string; unit: string; on_hand: string }[] | null;
  }>(
    `select v.id, p.name as product_name, v.name as variant_name, v.sku, v.price, v.misc_cost,
            json_agg(
              json_build_object(
                'name', m.name,
                'qty', ri.quantity,
                'unit', m.stock_unit,
                'on_hand', coalesce((
                  select sum(mm.qty) from material_movements mm
                  where mm.branch_id = $1 and mm.material_id = m.id
                ), 0)
              ) order by m.name
            ) filter (where ri.id is not null) as recipe
     from product_variants v
     join products p on p.id = v.product_id
     left join recipe_items ri on ri.variant_id = v.id
     left join materials m on m.id = ri.material_id
     where v.is_active and p.status = 'active' and p.is_addon = false
     group by v.id, p.name, v.name, v.sku, v.price, v.misc_cost
     having count(ri.id) > 0
     order by p.name, v.sort_order, v.variant_no`,
    [branch.id],
  );

  const options: {
    id: string;
    label: string;
    unitCost: number;
    recipe: { name: string; qty: number; unit: string; onHand: number }[];
  }[] = variants.map((variant) => {
    const recipe = (variant.recipe ?? []).map((item) => ({
      name: item.name,
      qty: Number(item.qty),
      unit: item.unit,
      onHand: Number(item.on_hand),
    }));
    return {
      id: variant.id,
      label: `${variant.product_name} — ${variant.variant_name} (${variant.sku})`,
      unitCost: 0,
      recipe,
    };
  });

  // Compute precise unit cost using material unit costs.
  const { rows: materialCosts } = await query<{ variant_id: string; unit_cost: string }>(
    `select ri.variant_id, sum(ri.quantity * m.unit_cost) as unit_cost
     from recipe_items ri join materials m on m.id = ri.material_id
     group by ri.variant_id`,
  );
  const costMap = new Map(materialCosts.map((row) => [row.variant_id, Number(row.unit_cost)]));
  for (const option of options) {
    const source = variants.find((v) => v.id === option.id);
    option.unitCost = roundMoney((costMap.get(option.id) ?? 0) + Number(source?.misc_cost ?? 0));
  }

  return (
    <div className="flex flex-col gap-4 lg:mx-auto lg:max-w-3xl">
      <div>
        <Link
          href="/staff/production"
          className="text-sm text-brand-plum underline-offset-4 hover:underline"
        >
          ← Production
        </Link>
        <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight">
          Make display pieces
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Choose a variant and quantity. Recipe materials are consumed and each piece gets a
          serialized unit QR at {branch.code}.
        </p>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <div className="rounded-2xl border border-border bg-card p-4">
        {options.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No active variants with recipes yet. Add recipe materials in the Catalog first.
          </p>
        ) : (
          <MakeDisplayForm branchId={branch.id} variants={options} />
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Signed in as {staff.fullName}. Units appear in stock at {branch.code} and as available
        serialized units when encoding orders.
      </p>
    </div>
  );
}
