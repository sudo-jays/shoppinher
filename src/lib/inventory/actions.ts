"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { canManageMaterials } from "@/lib/domain/access";
import { withTransaction } from "@/lib/db/server";
import { dbErrorMessage, setAuditContext } from "@/lib/db/audit";
import { getSession } from "@/lib/auth/session";

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function num(formData: FormData, key: string, fallback: number | null = null): number | null {
  const raw = str(formData, key);
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function fail(path: string, message: string): never {
  redirect(`${path}?error=${encodeURIComponent(message)}`);
}

function done(path: string, message: string): never {
  redirect(`${path}?notice=${encodeURIComponent(message)}`);
}

async function requireMaterialsManager() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!canManageMaterials(session.roles)) redirect("/admin?error=forbidden");
  return session;
}

export async function createMaterialAction(formData: FormData): Promise<void> {
  const session = await requireMaterialsManager();
  const back = "/admin/materials";
  const name = str(formData, "name");
  const categoryId = str(formData, "category_id");
  const stockUnit = str(formData, "stock_unit");
  const purchaseUnit = str(formData, "purchase_unit") || stockUnit;
  const unitsPerPurchase = num(formData, "units_per_purchase", 1);
  const unitCost = num(formData, "unit_cost", 0);
  const reorderLevel = num(formData, "reorder_level", 0);

  if (!name) fail(back, "Material name is required.");
  if (!categoryId) fail(back, "Choose a material category.");
  if (!stockUnit) fail(back, "Stock unit is required.");
  if (unitsPerPurchase === null || Number.isNaN(unitsPerPurchase) || unitsPerPurchase <= 0) {
    fail(back, "Units per purchase must be greater than 0.");
  }
  if (unitCost === null || Number.isNaN(unitCost) || unitCost < 0) {
    fail(back, "Unit cost must be 0 or more.");
  }
  if (reorderLevel === null || Number.isNaN(reorderLevel) || reorderLevel < 0) {
    fail(back, "Reorder level must be 0 or more.");
  }

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      await client.query(
        `insert into materials (
           category_id, name, stock_unit, purchase_unit, units_per_purchase,
           unit_cost, reorder_level, is_perishable, is_active, created_by
         ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          categoryId,
          name,
          stockUnit,
          purchaseUnit,
          unitsPerPurchase,
          unitCost,
          reorderLevel,
          formData.get("is_perishable") === "on",
          formData.get("is_active") === "on",
          session.userId,
        ],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not create the material."));
  }
  revalidatePath(back);
  done(back, "Material created.");
}

export async function updateMaterialAction(formData: FormData): Promise<void> {
  const session = await requireMaterialsManager();
  const id = str(formData, "id");
  const back = `/admin/materials/${id}`;
  if (!id) fail("/admin/materials", "Missing material.");
  const name = str(formData, "name");
  const categoryId = str(formData, "category_id");
  const stockUnit = str(formData, "stock_unit");
  const purchaseUnit = str(formData, "purchase_unit") || stockUnit;
  const unitsPerPurchase = num(formData, "units_per_purchase", 1);
  const unitCost = num(formData, "unit_cost", 0);
  const reorderLevel = num(formData, "reorder_level", 0);

  if (!name) fail(back, "Material name is required.");
  if (!categoryId) fail(back, "Choose a material category.");
  if (!stockUnit) fail(back, "Stock unit is required.");
  if (unitsPerPurchase === null || Number.isNaN(unitsPerPurchase) || unitsPerPurchase <= 0) {
    fail(back, "Units per purchase must be greater than 0.");
  }
  if (unitCost === null || Number.isNaN(unitCost) || unitCost < 0) {
    fail(back, "Unit cost must be 0 or more.");
  }
  if (reorderLevel === null || Number.isNaN(reorderLevel) || reorderLevel < 0) {
    fail(back, "Reorder level must be 0 or more.");
  }

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      await client.query(
        `update materials set
           category_id = $2, name = $3, stock_unit = $4, purchase_unit = $5,
           units_per_purchase = $6, unit_cost = $7, reorder_level = $8,
           is_perishable = $9, is_active = $10
         where id = $1`,
        [
          id,
          categoryId,
          name,
          stockUnit,
          purchaseUnit,
          unitsPerPurchase,
          unitCost,
          reorderLevel,
          formData.get("is_perishable") === "on",
          formData.get("is_active") === "on",
        ],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not save the material."));
  }
  revalidatePath(back);
  revalidatePath("/admin/materials");
  done(back, "Material saved.");
}

export async function recordMaterialMovementAction(formData: FormData): Promise<void> {
  const session = await requireMaterialsManager();
  const materialId = str(formData, "material_id");
  const branchId = str(formData, "branch_id");
  const back = materialId ? `/admin/materials/${materialId}` : "/admin/materials";
  const type = str(formData, "type");
  const rawQty = num(formData, "qty");
  const reason = str(formData, "reason") || null;

  if (!materialId || !branchId) fail(back, "Missing material or branch.");
  if (!["opening", "adjustment", "wastage", "return"].includes(type)) {
    fail(back, "Choose a movement type.");
  }
  if (rawQty === null || Number.isNaN(rawQty) || rawQty === 0) {
    fail(back, "Enter a quantity (not zero).");
  }
  if (type !== "adjustment" && rawQty < 0) {
    fail(back, "Only adjustments may be negative.");
  }
  if ((type === "wastage" || type === "adjustment") && !reason) {
    fail(back, "Enter a reason for this movement.");
  }
  if (!session.branches.some((branch) => branch.id === branchId && branch.isActive)) {
    fail(back, "You do not have access to that branch.");
  }

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId, branchId });
      const material = await client.query<{ unit_cost: string }>(
        `select unit_cost from materials where id = $1 and is_active`,
        [materialId],
      );
      if (!material.rows[0]) throw new Error("Material not found or inactive.");
      await client.query(
        `insert into material_movements (
           branch_id, material_id, type, qty, unit_cost, reason, created_by
         ) values ($1,$2,$3,$4,$5,$6,$7)`,
        [branchId, materialId, type, rawQty, material.rows[0].unit_cost, reason, session.userId],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not record the movement."));
  }
  revalidatePath(back);
  revalidatePath("/admin/materials");
  done(back, "Stock movement recorded.");
}
