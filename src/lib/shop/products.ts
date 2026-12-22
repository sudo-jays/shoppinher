import "server-only";

import { query } from "@/lib/db/server";

export interface StoreProduct {
  id: string;
  slug: string;
  name: string;
  short_desc: string | null;
  description?: string | null;
  is_addon: boolean;
  is_customizable: boolean;
  is_sold_out: boolean;
  is_featured_online: boolean;
  tags: string[];
  category_code: string;
  category_name: string;
  category_slug: string;
  min_price: string;
  max_price: string;
  image_path: string | null;
  lead_time_hours: number;
  available_from: string | null;
  available_to: string | null;
  variant_count: number;
  default_variant_id: string | null;
}

export interface StoreCategory {
  id: string;
  code: string;
  name: string;
  slug: string;
  description: string | null;
  image_path: string | null;
  product_count: string;
}

export interface StoreProductFilters {
  categorySlug?: string | null;
  q?: string | null;
  tag?: string | null;
  minPrice?: number | null;
  maxPrice?: number | null;
  sort?: string | null;
}

const PRODUCT_SELECT = `
  select p.id, p.slug, p.name, p.short_desc, p.description, p.is_addon,
         p.is_customizable, p.is_sold_out, p.is_featured_online, p.tags,
         p.lead_time_hours,
         to_char(p.available_from, 'YYYY-MM-DD') as available_from,
         to_char(p.available_to, 'YYYY-MM-DD') as available_to,
         c.code as category_code, c.name as category_name, c.slug as category_slug,
         coalesce((select min(v.price) from product_variants v
                   where v.product_id = p.id and v.is_active), 0) as min_price,
         coalesce((select max(coalesce(v.price_max, v.price)) from product_variants v
                   where v.product_id = p.id and v.is_active), 0) as max_price,
         (select pi.path_full from product_images pi
          where pi.product_id = p.id order by pi.is_primary desc, pi.sort_order limit 1) as image_path,
         (select count(*)::int from product_variants v
           where v.product_id = p.id and v.is_active) as variant_count,
         (select v.id from product_variants v
           where v.product_id = p.id and v.is_active
           order by v.sort_order, v.variant_no limit 1) as default_variant_id
  from products p
  join categories c on c.id = p.category_id
`;

export async function loadVisibleProducts(
  filters: StoreProductFilters | string | null = null,
): Promise<StoreProduct[]> {
  const params: unknown[] = [];
  const normalized: StoreProductFilters =
    typeof filters === "string" || filters === null
      ? { categorySlug: filters ?? null }
      : filters;
  const where: string[] = [
    "p.status = 'active'",
    "p.is_visible_online",
    "p.is_addon = false",
    "c.is_visible_online",
    "c.archived_at is null",
  ];

  if (normalized.categorySlug) {
    params.push(normalized.categorySlug);
    where.push(`c.slug = $${params.length}`);
  }
  const search = normalized.q?.trim();
  if (search) {
    params.push(`%${search}%`);
    where.push(
      `(p.name ilike $${params.length} or coalesce(p.short_desc, '') ilike $${params.length}
        or array_to_string(p.tags, ' ') ilike $${params.length}
        or c.name ilike $${params.length})`,
    );
  }
  const tag = normalized.tag?.trim();
  if (tag) {
    params.push(tag.toLowerCase());
    where.push(`exists (select 1 from unnest(p.tags) t where lower(t) = $${params.length})`);
  }
  if (normalized.minPrice !== null && normalized.minPrice !== undefined) {
    params.push(normalized.minPrice);
    where.push(
      `exists (select 1 from product_variants v where v.product_id = p.id
               and v.is_active and coalesce(v.price_max, v.price) >= $${params.length})`,
    );
  }
  if (normalized.maxPrice !== null && normalized.maxPrice !== undefined) {
    params.push(normalized.maxPrice);
    where.push(
      `exists (select 1 from product_variants v where v.product_id = p.id
               and v.is_active and v.price <= $${params.length})`,
    );
  }

  let orderBy = "p.is_featured_online desc, c.sort_order, c.code, p.product_no, p.name";
  switch (normalized.sort) {
    case "price_asc":
      orderBy = "min_price asc, p.name";
      break;
    case "price_desc":
      orderBy = "max_price desc, p.name";
      break;
    case "name":
      orderBy = "p.name asc";
      break;
    case "newest":
      orderBy = "p.created_at desc, p.name";
      break;
    default:
      break;
  }

  const { rows } = await query<StoreProduct>(
    `${PRODUCT_SELECT} where ${where.join(" and ")} order by ${orderBy}`,
    params,
  );
  return rows;
}

export async function loadFeaturedProducts(limit: number | null = null): Promise<StoreProduct[]> {
  const params: unknown[] = [];
  const limitClause = limit !== null && limit > 0 ? "limit $1" : "";
  if (limitClause) params.push(limit);
  const { rows } = await query<StoreProduct>(
    `${PRODUCT_SELECT}
     where p.status = 'active' and p.is_visible_online and p.is_addon = false
       and p.is_featured_online = true and p.is_sold_out = false
       and c.is_visible_online and c.archived_at is null
     order by p.product_no, p.name
     ${limitClause}`,
    params,
  );
  return rows;
}

export async function loadVisibleCategories(): Promise<StoreCategory[]> {
  const { rows } = await query<StoreCategory>(
    `select c.id, c.code, c.name, c.slug, c.description,
            coalesce(
              (select pi.path_full from products p
                 join product_images pi on pi.product_id = p.id
                where p.category_id = c.id and p.status = 'active'
                  and p.is_visible_online and p.is_addon = false
                order by pi.is_primary desc, pi.sort_order limit 1),
              c.image_path
            ) as image_path,
            (select count(*)::text from products p
              where p.category_id = c.id and p.status = 'active'
                and p.is_visible_online and p.is_addon = false) as product_count
     from categories c
     where c.archived_at is null and c.is_visible_online
     order by c.sort_order, c.code`,
  );
  return rows;
}

export async function loadStoreTags(): Promise<string[]> {
  const { rows } = await query<{ tag: string }>(
    `select distinct t.tag
       from products p, unnest(p.tags) as t(tag)
      where p.status = 'active' and p.is_visible_online and p.is_addon = false
      order by t.tag`,
  );
  return rows.map((row) => row.tag).filter(Boolean);
}

export interface StoreProductImage {
  id: string;
  path_full: string;
  alt: string | null;
  is_primary: boolean;
}

export interface StoreVariant {
  id: string;
  sku: string;
  name: string;
  price: string;
  price_max: string | null;
  is_active: boolean;
}

export interface StoreAddonProduct {
  id: string;
  name: string;
  short_desc: string | null;
  image_path: string | null;
  variants: { id: string; name: string; price: string }[];
}

export interface StoreOptionGroup {
  id: string;
  name: string;
  input_type: "single" | "multi";
  is_required: boolean;
  options: { id: string; name: string; swatch_hex: string | null }[];
}

export interface ProductDetailData {
  product: StoreProduct;
  images: StoreProductImage[];
  variants: StoreVariant[];
  addons: StoreAddonProduct[];
  optionGroups: StoreOptionGroup[];
}

export async function loadProductDetail(slug: string): Promise<ProductDetailData | null> {
  const { rows } = await query<StoreProduct>(
    `${PRODUCT_SELECT}
     where p.slug = $1 and p.status = 'active' and p.is_visible_online
       and p.is_addon = false and c.is_visible_online and c.archived_at is null`,
    [slug],
  );
  const product = rows[0];
  if (!product) return null;

  const [imagesResult, variantsResult, addonsResult, addonVariantsResult, optionGroupsResult] =
    await Promise.all([
      query<StoreProductImage>(
        `select id, path_full, alt, is_primary from product_images
          where product_id = $1 order by is_primary desc, sort_order, created_at`,
        [product.id],
      ),
      query<StoreVariant>(
        `select id, sku, name, price, price_max, is_active
           from product_variants where product_id = $1 and is_active
          order by sort_order, variant_no`,
        [product.id],
      ),
      query<{ id: string; name: string; short_desc: string | null; image_path: string | null }>(
        `select p.id, p.name, p.short_desc,
                (select pi.path_full from product_images pi where pi.product_id = p.id
                  order by pi.is_primary desc, pi.sort_order limit 1) as image_path
           from products p
           join categories c on c.id = p.category_id
          where p.is_addon = true and p.status = 'active' and p.is_visible_online
            and p.is_sold_out = false and c.is_visible_online and c.archived_at is null
          order by c.sort_order, p.product_no, p.name`,
      ),
      query<{ product_id: string; id: string; name: string; price: string }>(
        `select v.product_id, v.id, v.name, v.price
           from product_variants v
           join products p on p.id = v.product_id
          where p.is_addon = true and p.status = 'active' and p.is_visible_online
            and p.is_sold_out = false and v.is_active
          order by v.sort_order, v.variant_no`,
      ),
      query<{
        group_id: string;
        group_name: string;
        input_type: "single" | "multi";
        is_required: boolean;
        option_id: string | null;
        option_name: string | null;
        swatch_hex: string | null;
      }>(
        `select og.id as group_id, og.name as group_name, og.input_type, og.is_required,
                o.id as option_id, o.name as option_name, o.swatch_hex
           from option_groups og
           left join options o on o.group_id = og.id and o.is_active
          where og.is_active = true
            and (og.applies_to_category_id is null
                 or og.applies_to_category_id = (select category_id from products where id = $1))
          order by og.sort_order, og.id, o.sort_order, o.name`,
        [product.id],
      ),
    ]);

  const variantsByProduct = new Map<string, { id: string; name: string; price: string }[]>();
  for (const variant of addonVariantsResult.rows) {
    const list = variantsByProduct.get(variant.product_id) ?? [];
    list.push({ id: variant.id, name: variant.name, price: variant.price });
    variantsByProduct.set(variant.product_id, list);
  }
  const addons: StoreAddonProduct[] = addonsResult.rows
    .map((addon) => ({
      id: addon.id,
      name: addon.name,
      short_desc: addon.short_desc,
      image_path: addon.image_path,
      variants: variantsByProduct.get(addon.id) ?? [],
    }))
    .filter((addon) => addon.variants.length > 0);

  const groupMap = new Map<string, StoreOptionGroup>();
  for (const row of optionGroupsResult.rows) {
    let group = groupMap.get(row.group_id);
    if (!group) {
      group = {
        id: row.group_id,
        name: row.group_name,
        input_type: row.input_type,
        is_required: row.is_required,
        options: [],
      };
      groupMap.set(row.group_id, group);
    }
    if (row.option_id && row.option_name) {
      group.options.push({ id: row.option_id, name: row.option_name, swatch_hex: row.swatch_hex });
    }
  }
  const optionGroups = Array.from(groupMap.values()).filter((group) => group.options.length > 0);

  return {
    product,
    images: imagesResult.rows,
    variants: variantsResult.rows,
    addons,
    optionGroups,
  };
}

export async function loadRelatedProducts(product: StoreProduct, limit = 4): Promise<StoreProduct[]> {
  const { rows } = await query<StoreProduct>(
    `${PRODUCT_SELECT}
     where p.status = 'active' and p.is_visible_online and p.is_addon = false
       and p.is_sold_out = false and p.id <> $1
       and c.is_visible_online and c.archived_at is null
     order by (c.slug = $2) desc, p.is_featured_online desc, p.product_no, p.name
     limit $3`,
    [product.id, product.category_slug, limit],
  );
  return rows;
}
