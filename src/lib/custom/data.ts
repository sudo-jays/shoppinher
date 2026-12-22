import "server-only";

import { query } from "@/lib/db/server";
import { CUSTOM_SIZE_TIERS } from "@/lib/domain/custom";

export interface CustomBuilderVariant {
  id: string;
  name: string;
  sku: string;
}

export interface CustomBuilderProduct {
  id: string;
  slug: string;
  name: string;
  short_desc: string | null;
  category_id: string;
  category_name: string;
  image_path: string | null;
  lead_time_hours: number;
  variants: CustomBuilderVariant[];
}

export interface CustomBuilderOption {
  id: string;
  name: string;
  swatch_hex: string | null;
  material_id: string | null;
}

export interface CustomBuilderOptionGroup {
  id: string;
  name: string;
  input_type: "single" | "multi";
  is_required: boolean;
  applies_to_category_id: string | null;
  options: CustomBuilderOption[];
}

export interface CustomBuilderData {
  products: CustomBuilderProduct[];
  optionGroups: CustomBuilderOptionGroup[];
  sizeTiers: readonly string[];
}

/**
 * Public customization builder data. Prices are intentionally excluded — every
 * custom request is quoted by staff (FR-CUS-02, D-13).
 */
export async function loadCustomBuilderData(): Promise<CustomBuilderData> {
  const [productsResult, variantsResult, groupsResult, optionsResult] = await Promise.all([
    query<{
      id: string;
      slug: string;
      name: string;
      short_desc: string | null;
      category_id: string;
      category_name: string;
      image_path: string | null;
      lead_time_hours: number;
    }>(
      `select p.id, p.slug, p.name, p.short_desc, p.category_id, c.name as category_name,
              p.lead_time_hours,
              (select pi.path_full from product_images pi
                where pi.product_id = p.id
                order by pi.is_primary desc, pi.sort_order limit 1) as image_path
         from products p
         join categories c on c.id = p.category_id
        where p.status = 'active' and p.is_visible_online and p.is_customizable
          and p.is_addon = false
          and c.is_visible_online and c.archived_at is null
        order by c.sort_order, c.code, p.product_no, p.name`,
    ),
    query<{ product_id: string; id: string; name: string; sku: string }>(
      `select v.product_id, v.id, v.name, v.sku
         from product_variants v
         join products p on p.id = v.product_id
         join categories c on c.id = p.category_id
        where v.is_active and p.status = 'active' and p.is_visible_online
          and p.is_customizable and p.is_addon = false
          and c.is_visible_online and c.archived_at is null
        order by v.sort_order, v.variant_no`,
    ),
    query<{
      id: string;
      name: string;
      input_type: "single" | "multi";
      is_required: boolean;
      applies_to_category_id: string | null;
    }>(
      `select id, name, input_type, is_required, applies_to_category_id
         from option_groups
        where is_active
        order by sort_order, name`,
    ),
    query<{
      group_id: string;
      id: string;
      name: string;
      swatch_hex: string | null;
      material_id: string | null;
    }>(
      `select o.group_id, o.id, o.name, o.swatch_hex, o.material_id
         from options o
         join option_groups og on og.id = o.group_id
        where o.is_active and og.is_active
        order by o.sort_order, o.name`,
    ),
  ]);

  const variantsByProduct = new Map<string, CustomBuilderVariant[]>();
  for (const row of variantsResult.rows) {
    const list = variantsByProduct.get(row.product_id) ?? [];
    list.push({ id: row.id, name: row.name, sku: row.sku });
    variantsByProduct.set(row.product_id, list);
  }
  const optionsByGroup = new Map<string, CustomBuilderOption[]>();
  for (const row of optionsResult.rows) {
    const list = optionsByGroup.get(row.group_id) ?? [];
    list.push({
      id: row.id,
      name: row.name,
      swatch_hex: row.swatch_hex,
      material_id: row.material_id,
    });
    optionsByGroup.set(row.group_id, list);
  }
  const products: CustomBuilderProduct[] = productsResult.rows
    .map((row) => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      short_desc: row.short_desc,
      category_id: row.category_id,
      category_name: row.category_name,
      image_path: row.image_path,
      lead_time_hours: row.lead_time_hours,
      variants: variantsByProduct.get(row.id) ?? [],
    }))
    .filter((product) => product.variants.length > 0);
  const productIds = new Set(products.map((product) => product.id));

  const optionGroups: CustomBuilderOptionGroup[] = groupsResult.rows
    .map((row) => ({
      id: row.id,
      name: row.name,
      input_type: row.input_type,
      is_required: row.is_required,
      applies_to_category_id: row.applies_to_category_id,
      options: optionsByGroup.get(row.id) ?? [],
    }))
    .filter((group) => {
      if (group.options.length === 0) return false;
      if (group.applies_to_category_id === null) return true;
      return products.some(
        (product) =>
          productIds.has(product.id) && product.category_id === group.applies_to_category_id,
      );
    });

  return { products, optionGroups, sizeTiers: CUSTOM_SIZE_TIERS };
}
