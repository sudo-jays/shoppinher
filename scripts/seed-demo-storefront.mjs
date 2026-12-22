#!/usr/bin/env node
/**
 * Guarded, idempotent demo storefront seed (D-69).
 *
 * - Copies sample photos from public/sample_product_images into FILES_DIR/products
 * - Creates 5 demo products + 2 demo add-ons with variants and images
 * - Never overwrites an existing product slug (prints "skipped")
 * - Seeds counted stock for demo add-ons once per branch (reason marker)
 * - With --publish: switches storefront_mode to "ordering" and enables pickup/delivery
 *
 * Usage: node scripts/seed-demo-storefront.mjs [--publish]
 */
import { copyFile, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

import { loadAppEnv } from "./load-env.mjs";

loadAppEnv({ silent: true, dev: true });

const PUBLISH = process.argv.includes("--publish");
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("Missing DATABASE_URL. Set it in .env.local or the environment.");
  process.exit(1);
}
const FILES_DIR = process.env.FILES_DIR || "/var/lib/shoppinher/files";
const SAMPLE_DIR = path.join(process.cwd(), "public", "sample_product_images");

const DEMO_PRODUCTS = [
  {
    slug: "blush-rose-bouquet",
    categoryCode: "FF",
    name: "Blush Rose Bouquet",
    shortDesc: "Soft pink roses hand-tied with fresh greenery and a satin ribbon.",
    description:
      "A romantic hand-tied bouquet of fresh blush roses, seasonal filler flowers and eucalyptus finished with a satin ribbon. Perfect for dates, anniversaries and just-because surprises.",
    tags: ["Best seller", "Romantic", "Valentine's"],
    leadTimeHours: 24,
    featured: true,
    image: "882421263_1794286496032268_8033554968926665018_n.jpg",
    variants: [
      { name: "Petite (3 stems)", price: 550 },
      { name: "Classic (6 stems)", price: 950 },
      { name: "Grand (12 stems)", price: 1650 },
    ],
  },
  {
    slug: "sunlit-mixed-bouquet",
    categoryCode: "FF",
    name: "Sunlit Mixed Bouquet",
    shortDesc: "Cheerful seasonal blooms in warm yellow, peach and white tones.",
    description:
      "Bright seasonal flowers arranged by our florists in a sunny palette — a thoughtful gift for birthdays, congratulations and get-well wishes.",
    tags: ["New", "Birthday", "Best seller"],
    leadTimeHours: 24,
    featured: true,
    image: "870944117_1795426582584926_7999769673328044672_n.jpg",
    variants: [
      { name: "Standard", price: 850 },
      { name: "Deluxe", price: 1250 },
    ],
  },
  {
    slug: "dried-pampas-arrangement",
    categoryCode: "DF",
    name: "Dried Pampas Arrangement",
    shortDesc: "Long-lasting dried florals with soft neutral textures.",
    description:
      "A lasting dried arrangement featuring pampas grass, preserved blooms and natural fillers. A calm, neutral accent for any room or a memorable gift.",
    tags: ["Dried", "Home decor", "Long lasting"],
    leadTimeHours: 24,
    featured: true,
    image: "image-1785405925450359.webp",
    variants: [
      { name: "Small", price: 650 },
      { name: "Large", price: 1200 },
    ],
  },
  {
    slug: "pastel-celebration-bouquet",
    categoryCode: "AF",
    name: "Pastel Celebration Bouquet",
    shortDesc: "Airy pastel mix of hydrangea, roses and delicate fillers.",
    description:
      "A soft pastel bouquet designed for milestones and celebrations — lush hydrangea, garden roses and delicate seasonal fillers wrapped in matte paper.",
    tags: ["Celebration", "Pastel"],
    leadTimeHours: 24,
    featured: true,
    image: "image-1325419252990126.jpg",
    variants: [
      { name: "Standard", price: 1100 },
      { name: "Premium", price: 1600 },
    ],
  },
  {
    slug: "balloon-gift-bundle",
    categoryCode: "BL",
    name: "Balloon Gift Bundle",
    shortDesc: "Coordinated balloon bunch for birthdays and surprises.",
    description:
      "A coordinated helium-free balloon bunch in on-trend colors, ready to brighten a birthday, graduation or surprise delivery.",
    tags: ["Birthday", "Party"],
    leadTimeHours: 12,
    featured: false,
    image: "image-4255218028102606.webp",
    variants: [
      { name: "Classic", price: 450 },
      { name: "Deluxe", price: 750 },
    ],
  },
  {
    slug: "chocolate-truffle-box",
    categoryCode: "AO",
    name: "Chocolate Truffle Box",
    shortDesc: "Assorted chocolate truffles — a sweet add-on gift.",
    description:
      "An assorted box of chocolate truffles to pair with your bouquet. Add it to any order at checkout.",
    tags: ["Add-on", "Sweet gift"],
    leadTimeHours: 12,
    isAddon: true,
    manualUnitCost: 180,
    featured: false,
    image: "image-2057267714979225.jpg",
    variants: [
      { name: "Box of 6", price: 350, manualUnitCost: 160 },
      { name: "Box of 12", price: 650, manualUnitCost: 320 },
    ],
  },
  {
    slug: "celebration-cake",
    categoryCode: "CK",
    name: "Celebration Cake",
    shortDesc: "Classic celebration cake — a thoughtful add-on.",
    description:
      "A classic celebration cake that can be added to your flower order. Choose your size at checkout; message us for a dedication.",
    tags: ["Add-on", "Birthday", "Celebration"],
    leadTimeHours: 24,
    isAddon: true,
    manualUnitCost: 280,
    featured: false,
    image: "image-1799378871312610.webp",
    variants: [
      { name: "6-inch", price: 650, manualUnitCost: 260 },
      { name: "8-inch", price: 950, manualUnitCost: 420 },
    ],
  },
];

function skuFor(categoryCode, productNo, variantNo) {
  return `${categoryCode}-${String(productNo).padStart(4, "0")}-${String(variantNo).padStart(2, "0")}`;
}

const pool = new pg.Pool({ connectionString: DATABASE_URL });
const client = await pool.connect();
let created = 0;
let skipped = 0;
let copiedImages = 0;

try {
  await client.query("begin");

  const sampleStat = await stat(SAMPLE_DIR).catch(() => null);
  if (!sampleStat?.isDirectory()) {
    throw new Error(`Sample image directory not found: ${SAMPLE_DIR}`);
  }
  await mkdir(path.join(FILES_DIR, "products"), { recursive: true });

  const branchResult = await client.query(`select id, code from branches where is_active order by code`);

  for (const demo of DEMO_PRODUCTS) {
    const existing = await client.query(`select id from products where slug = $1`, [demo.slug]);
    if (existing.rows[0]) {
      console.log(`skipped ${demo.slug} (already exists)`);
      skipped += 1;
      continue;
    }
    const categoryResult = await client.query(
      `select id, code from categories where code = $1 and archived_at is null`,
      [demo.categoryCode],
    );
    const category = categoryResult.rows[0];
    if (!category) throw new Error(`Missing category ${demo.categoryCode} for ${demo.slug}`);

    const nextNoResult = await client.query(
      `select coalesce(max(product_no), 0) + 1 as next_no from products where category_id = $1`,
      [category.id],
    );
    const productNo = Number(nextNoResult.rows[0].next_no);
    const isAddon = Boolean(demo.isAddon);
    const isCustomizable = !isAddon;

    const productResult = await client.query(
      `insert into products (
         category_id, product_no, name, slug, short_desc, description, is_visible_online,
         is_available_in_pos, is_customizable, is_addon, is_featured_online, lead_time_hours,
         status, tags
       ) values ($1,$2,$3,$4,$5,$6,true,true,$7,$8,$9,$10,'active',$11)
       returning id`,
      [
        category.id,
        productNo,
        demo.name,
        demo.slug,
        demo.shortDesc,
        demo.description,
        isCustomizable,
        isAddon,
        Boolean(demo.featured),
        demo.leadTimeHours,
        demo.tags,
      ],
    );
    const productId = productResult.rows[0].id;

    const ext = path.extname(demo.image).toLowerCase();
    const relativeImagePath = `products/demo-${demo.slug}${ext}`;
    await copyFile(path.join(SAMPLE_DIR, demo.image), path.join(FILES_DIR, relativeImagePath));
    copiedImages += 1;

    await client.query(
      `insert into product_images (product_id, path_full, path_thumb, alt, sort_order, is_primary)
       values ($1, $2, $2, $3, 0, true)`,
      [productId, relativeImagePath, demo.name],
    );

    for (let index = 0; index < demo.variants.length; index += 1) {
      const variant = demo.variants[index];
      const variantNo = index + 1;
      const sku = skuFor(category.code, productNo, variantNo);
      const manualCost = isAddon
        ? (variant.manualUnitCost ?? demo.manualUnitCost ?? 0)
        : null;
      const variantResult = await client.query(
        `insert into product_variants (
           product_id, variant_no, sku, name, price, misc_cost, manual_unit_cost,
           sort_order, is_active
         ) values ($1,$2,$3,$4,$5,0,$6,$7,true)
         returning id`,
        [productId, variantNo, sku, variant.name, variant.price, manualCost, variantNo],
      );

      if (isAddon) {
        for (const branch of branchResult.rows) {
          const marker = await client.query(
            `select 1 from finished_movements
              where branch_id = $1 and variant_id = $2 and type = 'produced'
                and reason = 'Demo storefront opening stock'
              limit 1`,
            [branch.id, variantResult.rows[0].id],
          );
          if (!marker.rows[0]) {
            await client.query(
              `insert into finished_movements (
                 branch_id, variant_id, product_unit_id, type, qty, unit_cost,
                 ref_type, reason
               ) values ($1, $2, null, 'produced', 20, $3, 'demo_seed', 'Demo storefront opening stock')`,
              [branch.id, variantResult.rows[0].id, manualCost ?? 0],
            );
          }
        }
      }
    }

    console.log(`created ${demo.slug} (${demo.variants.length} variant(s))`);
    created += 1;
  }

  // Ensure demo storefront copy defaults exist without overwriting owner edits.
  const defaultSettings = {
    storefront_pickup_enabled: true,
    storefront_delivery_enabled: true,
    storefront_announcement_active: true,
    storefront_announcement:
      "Fresh flowers, hand-tied with care — order online for pickup or delivery.",
    storefront_hero_eyebrow: "Roxas City, Capiz",
    storefront_hero_title: "Floral crafts & personalized gifts, made with care.",
    storefront_hero_subtitle:
      "Handcrafted bouquets, dried arrangements, balloons and gifts — browse our collection and order online for pickup or delivery.",
    storefront_hero_cta: "Shop the collection",
  };
  for (const [key, value] of Object.entries(defaultSettings)) {
    await client.query(
      `insert into settings (key, value) values ($1, $2::jsonb) on conflict (key) do nothing`,
      [key, JSON.stringify(value)],
    );
  }
  if (PUBLISH) {
    for (const [key, value] of Object.entries({
      storefront_mode: "ordering",
      storefront_pickup_enabled: true,
      storefront_delivery_enabled: true,
      storefront_announcement_active: true,
    })) {
      await client.query(
        `insert into settings (key, value) values ($1, $2::jsonb)
         on conflict (key) do update set value = excluded.value`,
        [key, JSON.stringify(value)],
      );
    }
  }

  await client.query("commit");
  console.log(
    `Done. created=${created} skipped=${skipped} images=${copiedImages} publish=${PUBLISH}`,
  );
} catch (error) {
  await client.query("rollback").catch(() => undefined);
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
