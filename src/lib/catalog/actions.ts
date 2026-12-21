"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { canManageCatalog, canToggleSoldOut } from "@/lib/domain/access";
import { formatSku, isReservedCategoryCode } from "@/lib/domain/codes";
import { withTransaction } from "@/lib/db/server";
import { dbErrorMessage, setAuditContext } from "@/lib/db/audit";
import { getSession } from "@/lib/auth/session";
import { saveUploadedImage } from "@/lib/files";

function fail(path: string, message: string): never {
  redirect(`${path}?error=${encodeURIComponent(message)}`);
}

function done(path: string, message: string, hash = ""): never {
  redirect(`${path}?notice=${encodeURIComponent(message)}${hash}`);
}

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function parseMoney(value: FormDataEntryValue | null): number | null {
  if (value === null || String(value).trim() === "") return null;
  const parsed = Number(String(value));
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

async function requireCatalogManager() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!canManageCatalog(session.roles)) redirect("/admin?error=forbidden");
  return session;
}

export async function createCategoryAction(formData: FormData): Promise<void> {
  const session = await requireCatalogManager();
  const back = "/admin/products/categories";
  const code = str(formData, "code").toUpperCase();
  const name = str(formData, "name");
  const slug = str(formData, "slug") || slugify(name);
  const description = str(formData, "description") || null;
  const sortOrder = Number(str(formData, "sort_order") || "0");

  if (!/^[A-Z]{2}$/.test(code)) fail(back, "Category code must be two uppercase letters.");
  if (isReservedCategoryCode(code)) fail(back, `Category code ${code} is reserved.`);
  if (!name) fail(back, "Category name is required.");
  if (!slug) fail(back, "Category slug is required.");

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      await client.query(
        `insert into categories (code, name, slug, description, sort_order, is_visible_online, created_by)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [
          code,
          name,
          slug,
          description,
          Number.isFinite(sortOrder) ? Math.trunc(sortOrder) : 0,
          formData.get("is_visible_online") === "on",
          session.userId,
        ],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not create the category."));
  }
  revalidatePath(back);
  done(back, "Category created.");
}

export async function updateCategoryAction(formData: FormData): Promise<void> {
  const session = await requireCatalogManager();
  const back = "/admin/products/categories";
  const id = str(formData, "id");
  const name = str(formData, "name");
  const slug = str(formData, "slug");
  const description = str(formData, "description") || null;
  const sortOrder = Number(str(formData, "sort_order") || "0");
  if (!id) fail(back, "Missing category.");
  if (!name) fail(back, "Category name is required.");
  if (!slug) fail(back, "Category slug is required.");

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      await client.query(
        `update categories
         set name = $2, slug = $3, description = $4, sort_order = $5, is_visible_online = $6
         where id = $1`,
        [
          id,
          name,
          slug,
          description,
          Number.isFinite(sortOrder) ? Math.trunc(sortOrder) : 0,
          formData.get("is_visible_online") === "on",
        ],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not update the category."));
  }
  revalidatePath(back);
  done(back, "Category saved.");
}

export async function createProductAction(formData: FormData): Promise<void> {
  const session = await requireCatalogManager();
  const back = "/admin/products/new";
  const categoryId = str(formData, "category_id");
  const name = str(formData, "name");
  const slug = str(formData, "slug") || slugify(name);
  const shortDesc = str(formData, "short_desc") || null;
  const description = str(formData, "description") || null;
  const status = str(formData, "status") || "draft";
  const leadTimeHours = Number(str(formData, "lead_time_hours") || "0");
  const tags = str(formData, "tags")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
  const variantName = str(formData, "variant_name") || "Standard";
  const price = parseMoney(formData.get("price"));

  if (!categoryId) fail(back, "Choose a category.");
  if (!name) fail(back, "Product name is required.");
  if (!slug) fail(back, "Product slug is required.");
  if (!["draft", "active", "archived"].includes(status)) fail(back, "Invalid status.");
  if (!Number.isInteger(leadTimeHours) || leadTimeHours < 0) {
    fail(back, "Lead time must be 0 or more hours.");
  }
  if (price === null || Number.isNaN(price) || price < 0) {
    fail(back, "Enter a valid price for the first variant.");
  }
  if (!variantName) fail(back, "Enter a variant name.");

  let productId = "";
  try {
    productId = await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId, branchId: session.defaultBranchId });
      const categoryResult = await client.query<{ id: string; code: string }>(
        `select id, code from categories where id = $1 and archived_at is null for update`,
        [categoryId],
      );
      const category = categoryResult.rows[0];
      if (!category) throw new Error("Category not found or archived.");

      const nextNoResult = await client.query<{ next_no: number }>(
        `select coalesce(max(product_no), 0) + 1 as next_no from products where category_id = $1`,
        [categoryId],
      );
      const productNo = Number(nextNoResult.rows[0].next_no);
      if (productNo > 9999) throw new Error("Too many products in this category (max 9999).");

      const productResult = await client.query<{ id: string }>(
        `insert into products (
           category_id, product_no, name, slug, short_desc, description, status,
           is_visible_online, is_available_in_pos, is_customizable, is_addon,
           is_featured_online, lead_time_hours, available_from, available_to, tags, created_by
         ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
         returning id`,
        [
          categoryId,
          productNo,
          name,
          slug,
          shortDesc,
          description,
          status,
          formData.get("is_visible_online") === "on",
          formData.get("is_available_in_pos") === "on",
          formData.get("is_customizable") === "on",
          formData.get("is_addon") === "on",
          formData.get("is_featured_online") === "on",
          leadTimeHours,
          str(formData, "available_from") || null,
          str(formData, "available_to") || null,
          tags,
          session.userId,
        ],
      );
      const id = productResult.rows[0].id;
      const sku = formatSku(category.code, productNo, 1);
      await client.query(
        `insert into product_variants (
           product_id, variant_no, sku, name, price, is_active, created_by
         ) values ($1, 1, $2, $3, $4, true, $5)`,
        [id, sku, variantName, price, session.userId],
      );
      return id;
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not create the product."));
  }

  revalidatePath("/admin/products");
  done(`/admin/products/${productId}`, "Product created. Add recipe materials or more variants below.");
}

export async function updateProductAction(formData: FormData): Promise<void> {
  const session = await requireCatalogManager();
  const productId = str(formData, "id");
  const back = `/admin/products/${productId}`;
  if (!productId) fail("/admin/products", "Missing product.");

  const name = str(formData, "name");
  const slug = str(formData, "slug");
  const status = str(formData, "status") || "draft";
  const leadTimeHours = Number(str(formData, "lead_time_hours") || "0");
  const tags = str(formData, "tags")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
  if (!name) fail(back, "Product name is required.");
  if (!slug) fail(back, "Product slug is required.");
  if (!["draft", "active", "archived"].includes(status)) fail(back, "Invalid status.");
  if (!Number.isInteger(leadTimeHours) || leadTimeHours < 0) {
    fail(back, "Lead time must be 0 or more hours.");
  }

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId, branchId: session.defaultBranchId });
      await client.query(
        `update products set
           name = $2, slug = $3, short_desc = $4, description = $5, status = $6,
           is_visible_online = $7, is_available_in_pos = $8, is_customizable = $9,
           is_addon = $10, lead_time_hours = $11, available_from = $12, available_to = $13,
           tags = $14, is_featured_online = $15
         where id = $1`,
        [
          productId,
          name,
          slug,
          str(formData, "short_desc") || null,
          str(formData, "description") || null,
          status,
          formData.get("is_visible_online") === "on",
          formData.get("is_available_in_pos") === "on",
          formData.get("is_customizable") === "on",
          formData.get("is_addon") === "on",
          leadTimeHours,
          str(formData, "available_from") || null,
          str(formData, "available_to") || null,
          tags,
          formData.get("is_featured_online") === "on",
        ],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not save the product."));
  }
  revalidatePath(back);
  revalidatePath("/admin/products");
  done(back, "Product saved.");
}

export async function addVariantAction(formData: FormData): Promise<void> {
  const session = await requireCatalogManager();
  const productId = str(formData, "product_id");
  const back = `/admin/products/${productId}`;
  const name = str(formData, "variant_name");
  const price = parseMoney(formData.get("price"));
  const priceMax = parseMoney(formData.get("price_max"));
  const miscCost = parseMoney(formData.get("misc_cost")) ?? 0;
  const manualCost = parseMoney(formData.get("manual_unit_cost"));
  const sortOrder = Number(str(formData, "sort_order") || "0");

  if (!productId) fail("/admin/products", "Missing product.");
  if (!name) fail(back, "Variant name is required.");
  if (price === null || Number.isNaN(price) || price < 0) fail(back, "Enter a valid price.");
  if (priceMax !== null && (Number.isNaN(priceMax) || priceMax < price)) {
    fail(back, "Max price must be greater than or equal to the price.");
  }
  if (miscCost === null || Number.isNaN(miscCost) || miscCost < 0) {
    fail(back, "Misc cost must be 0 or more.");
  }
  if (manualCost !== null && (Number.isNaN(manualCost) || manualCost < 0)) {
    fail(back, "Manual unit cost must be 0 or more.");
  }

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId, branchId: session.defaultBranchId });
      const productResult = await client.query<{
        product_no: number;
        category_code: string;
      }>(
        `select p.product_no, c.code as category_code
         from products p join categories c on c.id = p.category_id
         where p.id = $1 for update of p`,
        [productId],
      );
      const product = productResult.rows[0];
      if (!product) throw new Error("Product not found.");

      const nextVariant = await client.query<{ next_no: number }>(
        `select coalesce(max(variant_no), 0) + 1 as next_no
         from product_variants where product_id = $1`,
        [productId],
      );
      const variantNo = Number(nextVariant.rows[0].next_no);
      if (variantNo > 99) throw new Error("Too many variants for this product (max 99).");

      const sku = formatSku(product.category_code, product.product_no, variantNo);
      await client.query(
        `insert into product_variants (
           product_id, variant_no, sku, name, price, price_max, misc_cost,
           manual_unit_cost, sort_order, is_active, created_by
         ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,true,$10)`,
        [
          productId,
          variantNo,
          sku,
          name,
          price,
          priceMax,
          miscCost,
          manualCost,
          Number.isFinite(sortOrder) ? Math.trunc(sortOrder) : 0,
          session.userId,
        ],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not add the variant."));
  }
  revalidatePath(back);
  done(back, "Variant added.");
}

export async function updateVariantAction(formData: FormData): Promise<void> {
  const session = await requireCatalogManager();
  const variantId = str(formData, "variant_id");
  const productId = str(formData, "product_id");
  const back = `/admin/products/${productId}`;
  const name = str(formData, "name");
  const price = parseMoney(formData.get("price"));
  const priceMax = parseMoney(formData.get("price_max"));
  const miscCost = parseMoney(formData.get("misc_cost")) ?? 0;
  const manualCost = parseMoney(formData.get("manual_unit_cost"));
  const sortOrder = Number(str(formData, "sort_order") || "0");

  if (!variantId || !productId) fail("/admin/products", "Missing variant.");
  if (!name) fail(back, "Variant name is required.");
  if (price === null || Number.isNaN(price) || price < 0) fail(back, "Enter a valid price.");
  if (priceMax !== null && (Number.isNaN(priceMax) || priceMax < price)) {
    fail(back, "Max price must be greater than or equal to the price.");
  }
  if (miscCost === null || Number.isNaN(miscCost) || miscCost < 0) {
    fail(back, "Misc cost must be 0 or more.");
  }
  if (manualCost !== null && (Number.isNaN(manualCost) || manualCost < 0)) {
    fail(back, "Manual unit cost must be 0 or more.");
  }

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId: session.defaultBranchId,
      });
      await client.query(
        `update product_variants set
           name = $2, price = $3, price_max = $4, misc_cost = $5,
           manual_unit_cost = $6, sort_order = $7, is_active = $8
         where id = $1 and product_id = $9`,
        [
          variantId,
          name,
          price,
          priceMax,
          miscCost,
          manualCost,
          Number.isFinite(sortOrder) ? Math.trunc(sortOrder) : 0,
          formData.get("is_active") === "on",
          productId,
        ],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not save the variant."));
  }
  revalidatePath(back);
  done(back, "Variant saved.", `#variant-${variantId}`);
}

export async function deleteVariantAction(formData: FormData): Promise<void> {
  const session = await requireCatalogManager();
  const variantId = str(formData, "variant_id");
  const productId = str(formData, "product_id");
  const back = `/admin/products/${productId}`;
  if (!variantId || !productId) fail("/admin/products", "Missing variant.");

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId, branchId: session.defaultBranchId });
      const countResult = await client.query<{ count: string }>(
        `select count(*)::text as count from product_variants where product_id = $1`,
        [productId],
      );
      if (Number(countResult.rows[0].count) <= 1) {
        throw new Error("A product must keep at least one variant.");
      }
      await client.query(`delete from product_variants where id = $1 and product_id = $2`, [
        variantId,
        productId,
      ]);
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not delete the variant (it may be in use)."));
  }
  revalidatePath(back);
  done(back, "Variant deleted.");
}

export async function saveRecipeAction(formData: FormData): Promise<void> {
  const session = await requireCatalogManager();
  const variantId = str(formData, "variant_id");
  const productId = str(formData, "product_id");
  const back = `/admin/products/${productId}`;
  if (!variantId || !productId) fail("/admin/products", "Missing variant.");

  const updates: { materialId: string; quantity: number }[] = [];
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("qty_")) continue;
    const materialId = key.slice(4);
    const raw = String(value).trim();
    if (!raw) continue;
    const qty = Number(raw);
    if (!Number.isFinite(qty) || qty < 0) fail(back, "Recipe quantities must be 0 or more.");
    if (qty > 0) updates.push({ materialId, quantity: qty });
  }

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId, branchId: session.defaultBranchId });
      const variant = await client.query<{ id: string }>(
        `select id from product_variants where id = $1 and product_id = $2`,
        [variantId, productId],
      );
      if (!variant.rows[0]) throw new Error("Variant not found.");

      await client.query(`delete from recipe_items where variant_id = $1`, [variantId]);
      for (const item of updates) {
        await client.query(
          `insert into recipe_items (variant_id, material_id, quantity, created_by)
           values ($1, $2, $3, $4)`,
          [variantId, item.materialId, item.quantity, session.userId],
        );
      }
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not save the recipe."));
  }
  revalidatePath(back);
  done(back, "Recipe saved.", `#variant-${variantId}`);
}

export async function toggleSoldOutAction(formData: FormData): Promise<void> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!canToggleSoldOut(session.roles)) redirect("/admin?error=forbidden");
  const productId = str(formData, "id");
  const soldOut = str(formData, "sold_out") === "true";
  const back = str(formData, "return_to") || "/admin/products";
  if (!productId) fail("/admin/products", "Missing product.");

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId: session.defaultBranchId,
      });
      await client.query(`update products set is_sold_out = $2 where id = $1`, [
        productId,
        soldOut,
      ]);
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not update sold-out status."));
  }
  revalidatePath(back);
  done(back, soldOut ? "Marked sold out." : "Marked available.");
}

export async function updateLeadTimeAction(formData: FormData): Promise<void> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!canToggleSoldOut(session.roles)) redirect("/admin?error=forbidden");
  const productId = str(formData, "id");
  const leadTimeHours = Number(str(formData, "lead_time_hours"));
  const back = str(formData, "return_to") || `/admin/products/${productId}`;
  if (!productId) fail("/admin/products", "Missing product.");
  if (!Number.isInteger(leadTimeHours) || leadTimeHours < 0) {
    fail(back, "Lead time must be 0 or more hours.");
  }

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId: session.defaultBranchId,
      });
      await client.query(`update products set lead_time_hours = $2 where id = $1`, [
        productId,
        leadTimeHours,
      ]);
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not update lead time."));
  }
  revalidatePath(back);
  done(back, "Lead time saved.");
}

export async function uploadProductImageAction(formData: FormData): Promise<void> {
  const session = await requireCatalogManager();
  const productId = str(formData, "product_id");
  const back = `/admin/products/${productId}`;
  if (!productId) fail("/admin/products", "Missing product.");
  const file = formData.get("image");
  if (!(file instanceof File) || file.size === 0) fail(back, "Choose an image file.");

  try {
    const storedPath = await saveUploadedImage(file, "products");
    await withTransaction(async (client) => {
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId: session.defaultBranchId,
      });
      const countResult = await client.query<{ count: string }>(
        `select count(*)::text as count from product_images where product_id = $1`,
        [productId],
      );
      const isFirst = Number(countResult.rows[0].count) === 0;
      const wantPrimary = formData.get("is_primary") === "on" || isFirst;
      if (wantPrimary) {
        await client.query(
          `update product_images set is_primary = false where product_id = $1`,
          [productId],
        );
      }
      await client.query(
        `insert into product_images (product_id, path_full, path_thumb, alt, sort_order, is_primary, created_by)
         values ($1, $2, $2, $3, $4, $5, $6)`,
        [
          productId,
          storedPath,
          str(formData, "alt") || null,
          Number(str(formData, "sort_order") || "0") || 0,
          wantPrimary,
          session.userId,
        ],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not upload the image."));
  }
  revalidatePath(back);
  revalidatePath("/");
  done(back, "Image uploaded.");
}

export async function deleteProductImageAction(formData: FormData): Promise<void> {
  const session = await requireCatalogManager();
  const imageId = str(formData, "image_id");
  const productId = str(formData, "product_id");
  const back = `/admin/products/${productId}`;
  if (!imageId || !productId) fail("/admin/products", "Missing image.");
  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      await client.query(`delete from product_images where id = $1 and product_id = $2`, [
        imageId,
        productId,
      ]);
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not remove the image."));
  }
  revalidatePath(back);
  revalidatePath("/");
  done(back, "Image removed.");
}
