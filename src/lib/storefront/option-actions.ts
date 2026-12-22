"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireOwner } from "@/lib/auth/session";
import { dbErrorMessage, setAuditContext } from "@/lib/db/audit";
import { withTransaction } from "@/lib/db/server";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BACK = "/admin/storefront/options";
const HEX_RE = /^#[0-9a-f]{6}$/i;

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function fail(message: string): never {
  redirect(`${BACK}?error=${encodeURIComponent(message)}`);
}

function done(message: string): never {
  redirect(`${BACK}?notice=${encodeURIComponent(message)}`);
}

function revalidateOptions() {
  revalidatePath(BACK);
  revalidatePath("/customize");
  revalidatePath("/admin/storefront");
}

function parseSortOrder(raw: string): number {
  const value = Number(raw || "0");
  return Number.isFinite(value) ? Math.trunc(value) : 0;
}

export async function createOptionGroupAction(formData: FormData): Promise<void> {
  const session = await requireOwner();
  const name = str(formData, "name");
  const inputType = str(formData, "input_type");
  const appliesTo = str(formData, "applies_to_category_id");
  if (!name) fail("Option group name is required.");
  if (!["single", "multi"].includes(inputType)) fail("Choose a valid option type.");
  const categoryId = appliesTo && UUID_RE.test(appliesTo) ? appliesTo : null;
  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      if (categoryId) {
        const category = await client.query(`select id from categories where id = $1`, [categoryId]);
        if (category.rowCount === 0) throw new Error("Category not found.");
      }
      await client.query(
        `insert into option_groups (name, input_type, is_required, applies_to_category_id, sort_order, is_active, created_by)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [
          name,
          inputType,
          formData.get("is_required") === "on",
          categoryId,
          parseSortOrder(str(formData, "sort_order")),
          formData.get("is_active") === "on",
          session.userId,
        ],
      );
    });
  } catch (error) {
    fail(dbErrorMessage(error, "Could not create the option group."));
  }
  revalidateOptions();
  done("Option group created.");
}

export async function updateOptionGroupAction(formData: FormData): Promise<void> {
  const session = await requireOwner();
  const id = str(formData, "group_id");
  const name = str(formData, "name");
  const inputType = str(formData, "input_type");
  const appliesTo = str(formData, "applies_to_category_id");
  if (!UUID_RE.test(id)) fail("Missing option group.");
  if (!name) fail("Option group name is required.");
  if (!["single", "multi"].includes(inputType)) fail("Choose a valid option type.");
  const categoryId = appliesTo && UUID_RE.test(appliesTo) ? appliesTo : null;
  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      if (categoryId) {
        const category = await client.query(`select id from categories where id = $1`, [categoryId]);
        if (category.rowCount === 0) throw new Error("Category not found.");
      }
      const result = await client.query(
        `update option_groups
            set name = $2, input_type = $3, is_required = $4,
                applies_to_category_id = $5, sort_order = $6, is_active = $7
          where id = $1`,
        [
          id,
          name,
          inputType,
          formData.get("is_required") === "on",
          categoryId,
          parseSortOrder(str(formData, "sort_order")),
          formData.get("is_active") === "on",
        ],
      );
      if (result.rowCount === 0) throw new Error("Option group not found.");
    });
  } catch (error) {
    fail(dbErrorMessage(error, "Could not save the option group."));
  }
  revalidateOptions();
  done("Option group saved.");
}

export async function deleteOptionGroupAction(formData: FormData): Promise<void> {
  const session = await requireOwner();
  const id = str(formData, "group_id");
  if (!UUID_RE.test(id)) fail("Missing option group.");
  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      const result = await client.query(`delete from option_groups where id = $1`, [id]);
      if (result.rowCount === 0) throw new Error("Option group not found.");
    });
  } catch (error) {
    fail(dbErrorMessage(error, "Could not delete the option group."));
  }
  revalidateOptions();
  done("Option group deleted (past orders keep their option names).");
}

export async function createOptionAction(formData: FormData): Promise<void> {
  const session = await requireOwner();
  const groupId = str(formData, "group_id");
  const name = str(formData, "name");
  const swatch = str(formData, "swatch_hex");
  const materialId = str(formData, "material_id");
  if (!UUID_RE.test(groupId)) fail("Missing option group.");
  if (!name) fail("Option name is required.");
  if (swatch && !HEX_RE.test(swatch)) fail("Swatch color must look like #RRGGBB.");
  const cleanMaterial = materialId && UUID_RE.test(materialId) ? materialId : null;
  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      const group = await client.query(`select id from option_groups where id = $1`, [groupId]);
      if (group.rowCount === 0) throw new Error("Option group not found.");
      if (cleanMaterial) {
        const material = await client.query(`select id from materials where id = $1`, [cleanMaterial]);
        if (material.rowCount === 0) throw new Error("Material not found.");
      }
      await client.query(
        `insert into options (group_id, name, swatch_hex, material_id, sort_order, is_active, created_by)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [
          groupId,
          name,
          swatch || null,
          cleanMaterial,
          parseSortOrder(str(formData, "sort_order")),
          formData.get("is_active") === "on",
          session.userId,
        ],
      );
    });
  } catch (error) {
    fail(dbErrorMessage(error, "Could not create the option."));
  }
  revalidateOptions();
  done("Option added.");
}

export async function updateOptionAction(formData: FormData): Promise<void> {
  const session = await requireOwner();
  const id = str(formData, "option_id");
  const name = str(formData, "name");
  const swatch = str(formData, "swatch_hex");
  const materialId = str(formData, "material_id");
  if (!UUID_RE.test(id)) fail("Missing option.");
  if (!name) fail("Option name is required.");
  if (swatch && !HEX_RE.test(swatch)) fail("Swatch color must look like #RRGGBB.");
  const cleanMaterial = materialId && UUID_RE.test(materialId) ? materialId : null;
  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      if (cleanMaterial) {
        const material = await client.query(`select id from materials where id = $1`, [cleanMaterial]);
        if (material.rowCount === 0) throw new Error("Material not found.");
      }
      const result = await client.query(
        `update options
            set name = $2, swatch_hex = $3, material_id = $4,
                sort_order = $5, is_active = $6
          where id = $1`,
        [id, name, swatch || null, cleanMaterial, parseSortOrder(str(formData, "sort_order")), formData.get("is_active") === "on"],
      );
      if (result.rowCount === 0) throw new Error("Option not found.");
    });
  } catch (error) {
    fail(dbErrorMessage(error, "Could not save the option."));
  }
  revalidateOptions();
  done("Option saved.");
}

export async function deleteOptionAction(formData: FormData): Promise<void> {
  const session = await requireOwner();
  const id = str(formData, "option_id");
  if (!UUID_RE.test(id)) fail("Missing option.");
  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      const result = await client.query(`delete from options where id = $1`, [id]);
      if (result.rowCount === 0) throw new Error("Option not found.");
    });
  } catch (error) {
    fail(dbErrorMessage(error, "Could not delete the option."));
  }
  revalidateOptions();
  done("Option deleted (past orders keep their option name).");
}
