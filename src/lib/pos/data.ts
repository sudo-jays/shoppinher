import "server-only";

import { query } from "@/lib/db/server";
import type {
  SalePaymentMethodOption,
  SaleSlotOption,
  SaleStockUnitOption,
  SaleVariantOption,
} from "./types";

export interface SaleLoadData {
  variants: SaleVariantOption[];
  stockUnits: SaleStockUnitOption[];
  slots: SaleSlotOption[];
  methods: SalePaymentMethodOption[];
  today: string;
}

export async function loadSaleData(branchId: string): Promise<SaleLoadData> {
  const [variantsResult, stockUnitsResult, slotsResult, methodsResult, todayResult] =
    await Promise.all([
    query<{
      id: string;
      sku: string;
      name: string;
      price: string;
      product_name: string;
      category_code: string;
      is_addon: boolean;
      available_count: number;
    }>(
      `select v.id, v.sku, v.name, v.price, p.name as product_name,
              c.code as category_code, p.is_addon,
              case when p.is_addon then coalesce((
                select sum(fm.qty) from finished_movements fm
                 where fm.branch_id = $1 and fm.variant_id = v.id
                   and fm.product_unit_id is null
              ), 0)
              else (
                select count(*) from product_units pu
                 where pu.branch_id = $1 and pu.variant_id = v.id
                   and pu.status = 'in_stock'
              ) end::int as available_count
       from product_variants v
       join products p on p.id = v.product_id
       join categories c on c.id = p.category_id
       where v.is_active and p.status = 'active' and p.is_available_in_pos
         and p.is_sold_out = false
       order by c.sort_order, p.name, v.sort_order, v.variant_no`,
      [branchId],
    ),
    query<{
      unit_id: string;
      unit_code: string;
      label_code: string | null;
      variant_id: string;
      sku: string;
      variant_name: string;
      product_name: string;
      price: string;
    }>(
      `select pu.id as unit_id, pu.unit_code, sl.code as label_code,
              v.id as variant_id, v.sku, v.name as variant_name,
              p.name as product_name, v.price
       from product_units pu
       join product_variants v on v.id = pu.variant_id
       join products p on p.id = v.product_id
       join categories c on c.id = p.category_id
       left join sku_labels sl
         on sl.product_unit_id = pu.id and sl.status = 'assigned'
       where pu.branch_id = $1 and pu.status = 'in_stock'
         and p.is_addon = false and v.is_active and p.status = 'active'
         and p.is_available_in_pos and p.is_sold_out = false
       order by c.sort_order, p.name, v.sort_order, v.variant_no, pu.unit_code`,
      [branchId],
    ),
    query<{ id: string; letter: string; label: string }>(
      `select id, letter, label from time_slots where is_active order by sort_order`,
    ),
    query<{ id: string; code: string; name: string }>(
      `select id, code, name from payment_methods
       where is_active and available_in_store order by sort_order, code`,
    ),
    query<{ today: string }>(
      `select to_char(now() at time zone 'Asia/Manila', 'YYYY-MM-DD') as today`,
    ),
  ]);

  return {
    variants: variantsResult.rows.map((row) => ({
      id: row.id,
      sku: row.sku,
      name: row.name,
      productName: row.product_name,
      categoryCode: row.category_code,
      price: Number(row.price),
      isAddon: row.is_addon,
      availableCount: Number(row.available_count ?? 0),
    })),
    stockUnits: stockUnitsResult.rows.map((row) => ({
      unitId: row.unit_id,
      unitCode: row.unit_code,
      labelCode: row.label_code,
      variantId: row.variant_id,
      sku: row.sku,
      productName: row.product_name,
      variantName: row.variant_name,
      price: Number(row.price),
    })),
    slots: slotsResult.rows,
    methods: methodsResult.rows,
    today: todayResult.rows[0]?.today ?? "",
  };
}
