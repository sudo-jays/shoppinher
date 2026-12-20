"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { canManageCatalog, canManageMaterials, hasRole } from "@/lib/domain/access";
import { roundMoney, variantUnitCost, type RecipeLine } from "@/lib/domain/costing";
import { withTransaction } from "@/lib/db/server";
import { dbErrorMessage, setAuditContext } from "@/lib/db/audit";
import { getSession } from "@/lib/auth/session";

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function fail(path: string, message: string): never {
  redirect(`${path}?error=${encodeURIComponent(message)}`);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateSkuLabelsAction(formData: FormData): Promise<void> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!canManageCatalog(session.roles) && !canManageMaterials(session.roles)) {
    redirect("/staff?error=forbidden");
  }

  const count = Number(str(formData, "count") || "18");
  const paper = str(formData, "paper") || "letter";
  if (!Number.isInteger(count) || count < 1 || count > 200) {
    fail("/admin/products/sku-labels", "Enter a quantity between 1 and 200 labels.");
  }
  if (!["half", "letter", "folio", "a4"].includes(paper)) {
    fail("/admin/products/sku-labels", "Choose a paper size.");
  }

  const batchId = randomUUID();
  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId: session.defaultBranchId,
      });
      for (let i = 0; i < count; i += 1) {
        const codeResult = await client.query<{ code: string }>(
          `select next_code('SL', null, 'SL', 4) as code`,
        );
        await client.query(
          `insert into sku_labels (code, batch_id, status, created_by)
           values ($1, $2, 'unassigned', $3)`,
          [codeResult.rows[0].code, batchId, session.userId],
        );
      }
    });
  } catch (error) {
    fail("/admin/products/sku-labels", dbErrorMessage(error, "Could not generate labels."));
  }

  revalidatePath("/admin/products/sku-labels");
  redirect(`/print/sku-labels?batch=${batchId}&paper=${paper}`);
}

export async function assignSkuLabelAction(formData: FormData): Promise<void> {
  const session = await getSession();
  if (!session) redirect("/login");

  const code = str(formData, "code").toUpperCase();
  const variantId = str(formData, "variant_id");
  const branchId = str(formData, "branch_id");
  const back = `/q/${encodeURIComponent(code)}`;

  if (!/^SL-[0-9]{6}-[0-9]{4,}$/.test(code)) fail(back, "Invalid label code.");
  if (!UUID_RE.test(variantId)) fail(back, "Choose a product/variant.");
  if (!UUID_RE.test(branchId)) fail(back, "Missing working branch.");
  if (!session.branches.some((b) => b.id === branchId && b.isActive)) {
    fail(back, "You do not have access to that branch.");
  }

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId, branchId });

      const labelResult = await client.query<{
        id: string;
        status: string;
      }>(
        `select id, status from sku_labels where code = $1 for update`,
        [code],
      );
      const label = labelResult.rows[0];
      if (!label) throw new Error("Label not found.");
      if (label.status !== "unassigned") {
        throw new Error(
          label.status === "assigned" ? "This label is already assigned." : "This label is void.",
        );
      }

      const variantResult = await client.query<{
        id: string;
        sku: string;
        price: string;
        misc_cost: string;
        manual_unit_cost: string | null;
        is_addon: boolean;
      }>(
        `select v.id, v.sku, v.price, v.misc_cost, v.manual_unit_cost, p.is_addon
         from product_variants v join products p on p.id = v.product_id
         where v.id = $1 and v.is_active and p.status = 'active'`,
        [variantId],
      );
      const variant = variantResult.rows[0];
      if (!variant) throw new Error("Product variant is not active.");

      const recipeResult = await client.query<{ quantity: string; unit_cost: string }>(
        `select ri.quantity, m.unit_cost
         from recipe_items ri join materials m on m.id = ri.material_id
         where ri.variant_id = $1`,
        [variantId],
      );
      const recipeLines: RecipeLine[] = recipeResult.rows.map((row) => ({
        quantity: Number(row.quantity),
        unitCost: Number(row.unit_cost),
      }));
      const unitCost = variantUnitCost({
        isAddon: variant.is_addon,
        miscCost: Number(variant.misc_cost),
        manualUnitCost:
          variant.manual_unit_cost === null ? null : Number(variant.manual_unit_cost),
        recipe: recipeLines,
      });

      const unitCodeResult = await client.query<{ code: string }>(
        `select next_code('PU', null, 'PU', 4) as code`,
      );
      const unitCode = unitCodeResult.rows[0].code;
      const unitResult = await client.query<{ id: string }>(
        `insert into product_units (
           unit_code, variant_id, branch_id, status, unit_cost, produced_by, created_by
         ) values ($1,$2,$3,'in_stock',$4,$5,$5) returning id`,
        [unitCode, variantId, branchId, roundMoney(unitCost), session.userId],
      );
      const unitId = unitResult.rows[0].id;

      await client.query(
        `update sku_labels
         set status = 'assigned', variant_id = $2, product_unit_id = $3,
             branch_id = $4, assigned_at = now(), assigned_by = $5
         where id = $1`,
        [label.id, variantId, unitId, branchId, session.userId],
      );
      await client.query(
        `insert into finished_movements (
           branch_id, variant_id, product_unit_id, type, qty, unit_cost,
           ref_type, ref_id, created_by
         ) values ($1,$2,$3,'produced',1,$4,'sku_label',$5,$6)`,
        [branchId, variantId, unitId, roundMoney(unitCost), label.id, session.userId],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not assign the label."));
  }

  revalidatePath(back);
  redirect(`${back}?notice=${encodeURIComponent("Label assigned and unit added to inventory.")}`);
}

export async function voidSkuLabelAction(formData: FormData): Promise<void> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!hasRole(session.roles, "owner")) redirect("/staff?error=forbidden");
  const code = str(formData, "code").toUpperCase();
  const back = `/q/${encodeURIComponent(code)}`;
  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      const result = await client.query(
        `update sku_labels set status = 'void'
         where code = $1 and status = 'unassigned'`,
        [code],
      );
      if (result.rowCount === 0) {
        throw new Error("Only unassigned labels can be voided.");
      }
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not void the label."));
  }
  revalidatePath(back);
  redirect(`${back}?notice=${encodeURIComponent("Label voided.")}`);
}
