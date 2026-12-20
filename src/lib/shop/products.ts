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
  tags: string[];
  category_code: string;
  category_name: string;
  category_slug: string;
  min_price: string;
  max_price: string;
  image_path: string | null;
}

export interface StoreCategory {
  id: string;
  code: string;
  name: string;
  slug: string;
}

export async function loadVisibleProducts(categorySlug?: string | null): Promise<StoreProduct[]> {
  const { rows } = await query<StoreProduct>(
    `select p.id, p.slug, p.name, p.short_desc, p.description, p.is_addon,
            p.is_customizable, p.is_sold_out, p.tags,
            c.code as category_code, c.name as category_name, c.slug as category_slug,
            coalesce((select min(v.price) from product_variants v
                      where v.product_id = p.id and v.is_active), 0) as min_price,
            coalesce((select max(coalesce(v.price_max, v.price)) from product_variants v
                      where v.product_id = p.id and v.is_active), 0) as max_price,
            (select pi.path_full from product_images pi
             where pi.product_id = p.id order by pi.is_primary desc, pi.sort_order limit 1) as image_path
     from products p
     join categories c on c.id = p.category_id
     where p.status = 'active' and p.is_visible_online
       and c.is_visible_online and c.archived_at is null
       and ($1::text is null or c.slug = $1)
     order by c.sort_order, c.code, p.product_no, p.name`,
    [categorySlug ?? null],
  );
  return rows;
}

export async function loadVisibleCategories(): Promise<StoreCategory[]> {
  const { rows } = await query<StoreCategory>(
    `select id, code, name, slug from categories
     where archived_at is null and is_visible_online
     order by sort_order, code`,
  );
  return rows;
}
