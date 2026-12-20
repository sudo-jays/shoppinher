import "server-only";

import { query } from "@/lib/db/server";
import type {
  SalePaymentMethodOption,
  SaleSlotOption,
  SaleVariantOption,
} from "./types";

export interface SaleLoadData {
  variants: SaleVariantOption[];
  slots: SaleSlotOption[];
  methods: SalePaymentMethodOption[];
  today: string;
}

export async function loadSaleData(): Promise<SaleLoadData> {
  const [variantsResult, slotsResult, methodsResult, todayResult] = await Promise.all([
    query<{
      id: string;
      sku: string;
      name: string;
      price: string;
      product_name: string;
      category_code: string;
      is_addon: boolean;
    }>(
      `select v.id, v.sku, v.name, v.price, p.name as product_name,
              c.code as category_code, p.is_addon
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
    })),
    slots: slotsResult.rows,
    methods: methodsResult.rows,
    today: todayResult.rows[0]?.today ?? "",
  };
}
