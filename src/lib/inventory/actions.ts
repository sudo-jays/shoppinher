"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { canManageMaterials } from "@/lib/domain/access";
import { extractScanCode } from "@/lib/domain/codes";
import { isValidIsoDate } from "@/lib/domain/format";
import { withTransaction } from "@/lib/db/server";
import { dbErrorMessage, setAuditContext } from "@/lib/db/audit";
import { getSession } from "@/lib/auth/session";
import { deleteStoredFile, saveUploadedImage } from "@/lib/files";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  const supplierIdRaw = str(formData, "supplier_id");
  const supplierId = supplierIdRaw || null;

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
  if (supplierId && !UUID_RE.test(supplierId)) fail(back, "Choose a valid supplier.");

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      await client.query(
        `insert into materials (
           category_id, name, stock_unit, purchase_unit, units_per_purchase,
           unit_cost, reorder_level, is_perishable, supplier_id, is_active, created_by
         ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          categoryId,
          name,
          stockUnit,
          purchaseUnit,
          unitsPerPurchase,
          unitCost,
          reorderLevel,
          formData.get("is_perishable") === "on",
          supplierId,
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
  const supplierIdRaw = str(formData, "supplier_id");
  const supplierId = supplierIdRaw || null;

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
  if (supplierId && !UUID_RE.test(supplierId)) fail(back, "Choose a valid supplier.");

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      await client.query(
        `update materials set
           category_id = $2, name = $3, stock_unit = $4, purchase_unit = $5,
           units_per_purchase = $6, unit_cost = $7, reorder_level = $8,
           is_perishable = $9, supplier_id = $10, is_active = $11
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
          supplierId,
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

export async function produceUnitsAction(formData: FormData): Promise<void> {
  const session = await getSession();
  if (!session) redirect("/login");
  const branchId = str(formData, "branch_id");
  const variantId = str(formData, "variant_id");
  const qty = Number(str(formData, "qty"));
  const back = "/staff/display";
  if (!UUID_RE.test(branchId) || !UUID_RE.test(variantId)) fail(back, "Choose a variant.");
  if (!Number.isInteger(qty) || qty < 1 || qty > 200) {
    fail(back, "Quantity must be between 1 and 200.");
  }
  if (!session.branches.some((b) => b.id === branchId && b.isActive)) {
    fail(back, "You do not have access to that branch.");
  }
  if (!canManageMaterials(session.roles) && !session.roles.includes("florist")) {
    redirect("/staff");
  }

  const batchId = randomUUID();
  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId, branchId });
      await client.query(`select public.produce_units($1,$2,$3,$4,$5)`, [
        branchId,
        variantId,
        qty,
        session.userId,
        batchId,
      ]);
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not produce display units."));
  }
  revalidatePath("/staff/display");
  revalidatePath("/admin/products");
  revalidatePath("/staff/transfers");
  redirect(`/print/unit-labels?batch=${batchId}&paper=half`);
}

export async function recordCountedStockAction(formData: FormData): Promise<void> {
  const session = await getSession();
  if (!session) redirect("/login");
  const branchId = str(formData, "branch_id");
  const variantId = str(formData, "variant_id");
  const type = str(formData, "type");
  const rawQty = str(formData, "qty");
  const reason = str(formData, "reason") || null;
  const back = "/staff/display";

  if (!UUID_RE.test(branchId)) fail(back, "Missing branch.");
  if (!session.branches.some((b) => b.id === branchId && b.isActive)) {
    fail(back, "You do not have access to that branch.");
  }
  if (!UUID_RE.test(variantId)) fail(back, "Choose an add-on product.");
  if (!["receive", "produce", "waste", "return", "adjust"].includes(type)) {
    fail(back, "Choose a counted stock action.");
  }
  const qty = Number(rawQty);
  if (!rawQty || !Number.isFinite(qty) || qty === 0) {
    fail(back, "Enter a quantity (not zero).");
  }
  if (type !== "adjust" && qty < 0) {
    fail(back, "Quantity must be greater than 0.");
  }
  if (type === "waste" && !reason) fail(back, "Enter a reason for wastage.");
  if (type === "adjust" && !reason) fail(back, "Enter a reason for the adjustment.");

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId, branchId });
      await client.query(
        `select public.record_counted_stock_movement($1, $2, $3, $4, $5, $6)`,
        [branchId, variantId, type, Math.round(qty * 1000) / 1000, reason, session.userId],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not update counted stock."));
  }
  revalidatePath("/staff/display");
  revalidatePath("/admin/products");
  revalidatePath("/staff/transfers");
  done(
    back,
    type === "waste"
      ? "Wastage recorded."
      : type === "adjust"
        ? "Counted stock adjusted."
        : "Counted stock updated.",
  );
}

export async function createTransferAction(formData: FormData): Promise<void> {
  const session = await requireMaterialsManager();
  const back = "/staff/transfers";
  const fromBranchId = str(formData, "from_branch_id");
  const toBranchId = str(formData, "to_branch_id");
  const lineType = str(formData, "line_type");
  const qty = Number(str(formData, "qty") || "1");
  const unitCodeRaw = str(formData, "unit_code").toUpperCase();
  const materialId = str(formData, "material_id");
  const variantId = str(formData, "variant_id");

  if (!fromBranchId || !toBranchId || fromBranchId === toBranchId) {
    fail(back, "Choose two different branches.");
  }
  if (
    !session.branches.some((b) => b.id === fromBranchId && b.isActive) ||
    !session.branches.some((b) => b.id === toBranchId && b.isActive)
  ) {
    fail(back, "You do not have access to one of those branches.");
  }
  if (!["material", "unit", "variant"].includes(lineType)) {
    fail(back, "Choose what to transfer.");
  }
  if (lineType !== "unit" && (!Number.isFinite(qty) || qty <= 0)) {
    fail(back, "Quantity must be greater than 0.");
  }

  let transferId = "";
  try {
    transferId = await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId, branchId: fromBranchId });
      const transferNoResult = await client.query<{ code: string }>(
        `select next_code('TR', null, 'TR', 3) as code`,
      );
      const transferNo = transferNoResult.rows[0].code;
      const created = await client.query<{ id: string }>(
        `insert into stock_transfers (transfer_no, from_branch_id, to_branch_id, status, sent_by, sent_at, created_by)
         values ($1,$2,$3,'sent',$4,now(),$4) returning id`,
        [transferNo, fromBranchId, toBranchId, session.userId],
      );
      const id = created.rows[0].id;

      if (lineType === "material") {
        const material = await client.query<{
          id: string;
          name: string;
          stock_unit: string;
          unit_cost: string;
        }>(
          `select id, name, stock_unit, unit_cost from materials where id = $1 and is_active`,
          [materialId],
        );
        const m = material.rows[0];
        if (!m) throw new Error("Material not found or inactive.");
        const onHand = await client.query<{ qty: string }>(
          `select coalesce(sum(qty), 0) as qty from material_movements
           where branch_id = $1 and material_id = $2`,
          [fromBranchId, materialId],
        );
        if (Number(onHand.rows[0].qty) < qty) {
          throw new Error(`Not enough ${m.name} on hand at this branch.`);
        }
        await client.query(
          `insert into stock_transfer_lines (transfer_id, material_id, qty, created_by)
           values ($1,$2,$3,$4)`,
          [id, materialId, qty, session.userId],
        );
        await client.query(
          `insert into material_movements (
             branch_id, material_id, type, qty, unit_cost, ref_type, ref_id, reason, created_by
           ) values ($1,$2,'transfer_out',$3,$4,'transfer',$5,'Transfer to another branch',$6)`,
          [fromBranchId, materialId, -qty, m.unit_cost, id, session.userId],
        );
      } else if (lineType === "unit") {
        const code = extractScanCode(unitCodeRaw);
        if (!code) throw new Error("Scan a valid unit or assigned label QR.");
        let unitId: string | null = null;
        const direct = await client.query<{ id: string }>(
          `select id from product_units where unit_code = $1`,
          [code],
        );
        if (direct.rows[0]) unitId = direct.rows[0].id;
        else if (code.startsWith("SL-")) {
          const label = await client.query<{ product_unit_id: string | null }>(
            `select product_unit_id from sku_labels where code = $1 and status = 'assigned'`,
            [code],
          );
          unitId = label.rows[0]?.product_unit_id ?? null;
        }
        if (!unitId) throw new Error("Unit not found for that code.");
        const unit = await client.query<{
          id: string;
          unit_code: string;
          branch_id: string;
          status: string;
          unit_cost: string;
          variant_id: string;
        }>(
          `select id, unit_code, branch_id, status, unit_cost, variant_id
           from product_units where id = $1 for update`,
          [unitId],
        );
        const u = unit.rows[0];
        if (!u) throw new Error("Unit not found.");
        if (u.branch_id !== fromBranchId) throw new Error("Unit belongs to another branch.");
        if (u.status !== "in_stock") throw new Error(`Unit is not available (${u.status}).`);
        await client.query(
          `insert into stock_transfer_lines (transfer_id, product_unit_id, qty, created_by)
           values ($1,$2,1,$3)`,
          [id, u.id, session.userId],
        );
        await client.query(`update product_units set status = 'in_transit' where id = $1`, [
          u.id,
        ]);
        await client.query(
          `insert into finished_movements (
             branch_id, variant_id, product_unit_id, type, qty, unit_cost, ref_type, ref_id, created_by
           ) values ($1,$2,$3,'transfer_out',-1,$4,'transfer',$5,$6)`,
          [fromBranchId, u.variant_id, u.id, u.unit_cost, id, session.userId],
        );
      } else {
        const variant = await client.query<{
          id: string;
          is_addon: boolean;
          is_active: boolean;
        }>(
          `select v.id, v.is_active, p.is_addon from product_variants v
           join products p on p.id = v.product_id where v.id = $1`,
          [variantId],
        );
        const v = variant.rows[0];
        if (!v || !v.is_active || !v.is_addon) {
          throw new Error("Counted transfers apply to active add-on variants.");
        }
        const onHand = await client.query<{ qty: string }>(
          `select coalesce(sum(qty), 0) as qty from finished_movements
           where branch_id = $1 and variant_id = $2 and product_unit_id is null`,
          [fromBranchId, variantId],
        );
        if (Number(onHand.rows[0].qty) < qty) {
          throw new Error("Not enough counted stock on hand at this branch.");
        }
        await client.query(
          `insert into stock_transfer_lines (transfer_id, variant_id, qty, created_by)
           values ($1,$2,$3,$4)`,
          [id, variantId, qty, session.userId],
        );
        await client.query(
          `insert into finished_movements (
             branch_id, variant_id, type, qty, ref_type, ref_id, created_by
           ) values ($1,$2,'transfer_out',$3,'transfer',$4,$5)`,
          [fromBranchId, variantId, -qty, id, session.userId],
        );
      }
      return id;
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not create the transfer."));
  }
  redirect(`/staff/transfers/${transferId}`);
}

export async function receiveTransferAction(formData: FormData): Promise<void> {
  const session = await getSession();
  if (!session) redirect("/login");
  const transferId = str(formData, "transfer_id");
  const back = `/staff/transfers/${transferId}`;
  if (!transferId) fail("/staff/transfers", "Missing transfer.");
  try {
    await withTransaction(async (client) => {
      const transferResult = await client.query<{
        id: string;
        from_branch_id: string;
        to_branch_id: string;
        status: string;
      }>(
        `select id, from_branch_id, to_branch_id, status from stock_transfers
         where id = $1 for update`,
        [transferId],
      );
      const transfer = transferResult.rows[0];
      if (!transfer) throw new Error("Transfer not found.");
      if (transfer.status !== "sent") throw new Error("This transfer was already received.");
      if (!session.branches.some((b) => b.id === transfer.to_branch_id && b.isActive)) {
        throw new Error("You do not have access to the receiving branch.");
      }
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId: transfer.to_branch_id,
      });
      const lines = await client.query<{
        id: string;
        material_id: string | null;
        variant_id: string | null;
        product_unit_id: string | null;
        qty: string;
      }>(
        `select id, material_id, variant_id, product_unit_id, qty from stock_transfer_lines
         where transfer_id = $1`,
        [transferId],
      );
      for (const line of lines.rows) {
        if (line.material_id) {
          const material = await client.query<{ unit_cost: string }>(
            `select unit_cost from materials where id = $1`,
            [line.material_id],
          );
          await client.query(
            `insert into material_movements (
               branch_id, material_id, type, qty, unit_cost, ref_type, ref_id, reason, created_by
             ) values ($1,$2,'transfer_in',$3,$4,'transfer',$5,'Received transfer',$6)`,
            [
              transfer.to_branch_id,
              line.material_id,
              line.qty,
              material.rows[0]?.unit_cost ?? null,
              transferId,
              session.userId,
            ],
          );
        } else if (line.product_unit_id) {
          const unit = await client.query<{ variant_id: string; unit_cost: string }>(
            `select variant_id, unit_cost from product_units where id = $1`,
            [line.product_unit_id],
          );
          await client.query(
            `update product_units set branch_id = $2, status = 'in_stock' where id = $1`,
            [line.product_unit_id, transfer.to_branch_id],
          );
          await client.query(
            `insert into finished_movements (
               branch_id, variant_id, product_unit_id, type, qty, unit_cost, ref_type, ref_id, created_by
             ) values ($1,$2,$3,'transfer_in',1,$4,'transfer',$5,$6)`,
            [
              transfer.to_branch_id,
              unit.rows[0]?.variant_id,
              line.product_unit_id,
              unit.rows[0]?.unit_cost ?? null,
              transferId,
              session.userId,
            ],
          );
        } else if (line.variant_id) {
          await client.query(
            `insert into finished_movements (
               branch_id, variant_id, type, qty, ref_type, ref_id, created_by
             ) values ($1,$2,'transfer_in',$3,'transfer',$4,$5)`,
            [transfer.to_branch_id, line.variant_id, line.qty, transferId, session.userId],
          );
        }
      }
      await client.query(
        `update stock_transfers set status = 'received', received_by = $2, received_at = now() where id = $1`,
        [transferId, session.userId],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not receive the transfer."));
  }
  revalidatePath(back);
  revalidatePath("/staff/transfers");
  done(back, "Transfer received.");
}

function redirectPurchases(
  branchId: string,
  key: "notice" | "error",
  value: string,
): never {
  const params = new URLSearchParams();
  if (UUID_RE.test(branchId)) params.set("branch", branchId);
  params.set(key, value);
  redirect(`/admin/purchases?${params.toString()}`);
}

function revalidatePurchases(): void {
  for (const path of [
    "/admin/purchases",
    "/admin/materials",
    "/admin/materials/forecast",
    "/admin",
    "/staff/cash",
    "/staff/cash/drawer",
    "/staff/cash/history",
  ]) {
    revalidatePath(path);
  }
}

export async function createSupplierAction(formData: FormData): Promise<void> {
  const session = await requireMaterialsManager();
  const branchId = str(formData, "branch_id");
  const name = str(formData, "name");
  const contact = str(formData, "contact") || null;
  const notes = str(formData, "notes") || null;
  if (!name) redirectPurchases(branchId, "error", "Supplier name is required.");

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId: UUID_RE.test(branchId) ? branchId : null,
      });
      await client.query(
        `insert into suppliers (name, contact, notes, created_by)
         values ($1, $2, $3, $4)`,
        [name, contact, notes, session.userId],
      );
    });
  } catch (error) {
    redirectPurchases(
      branchId,
      "error",
      dbErrorMessage(error, "Could not add the supplier."),
    );
  }
  revalidatePurchases();
  redirectPurchases(branchId, "notice", "Supplier added.");
}

export async function recordPurchaseAction(formData: FormData): Promise<void> {
  const session = await requireMaterialsManager();
  const branchId = str(formData, "branch_id");
  if (
    !UUID_RE.test(branchId) ||
    !session.branches.some((branch) => branch.id === branchId && branch.isActive)
  ) {
    redirectPurchases(branchId, "error", "You do not have access to this branch.");
  }

  const supplierIdRaw = str(formData, "supplier_id");
  const supplierId = supplierIdRaw || null;
  if (supplierId && !UUID_RE.test(supplierId)) {
    redirectPurchases(branchId, "error", "Choose a valid supplier.");
  }
  const accountId = str(formData, "paid_from_account");
  if (!UUID_RE.test(accountId)) {
    redirectPurchases(branchId, "error", "Choose where the purchase was paid from.");
  }
  const purchasedOn = str(formData, "purchased_on");
  if (purchasedOn && !isValidIsoDate(purchasedOn)) {
    redirectPurchases(branchId, "error", "Enter a valid purchase date.");
  }
  const purchasedAt = purchasedOn ? `${purchasedOn}T12:00:00+08:00` : null;
  const notes = str(formData, "notes") || null;

  const materialIds = formData.getAll("material_id").map((value) => String(value).trim());
  const qtys = formData
    .getAll("qty_purchase_unit")
    .map((value) => String(value).trim());
  const costs = formData.getAll("line_cost").map((value) => String(value).trim());
  if (materialIds.length !== qtys.length || materialIds.length !== costs.length) {
    redirectPurchases(branchId, "error", "Invalid purchase lines.");
  }

  const lines: {
    material_id: string;
    qty_purchase_unit: number;
    line_cost: number;
  }[] = [];
  for (let index = 0; index < materialIds.length; index += 1) {
    const materialId = materialIds[index];
    const qtyRaw = qtys[index];
    const costRaw = costs[index];
    if (!materialId && !qtyRaw && !costRaw) continue;
    if (!UUID_RE.test(materialId)) {
      redirectPurchases(branchId, "error", "Choose a material for every purchase line.");
    }
    const qty = Number(qtyRaw);
    if (!qtyRaw || !Number.isFinite(qty) || qty <= 0) {
      redirectPurchases(branchId, "error", "Purchase quantity must be greater than 0.");
    }
    const lineCost = Number(costRaw);
    if (costRaw === "" || !Number.isFinite(lineCost) || lineCost < 0) {
      redirectPurchases(branchId, "error", "Line cost must be 0 or more.");
    }
    lines.push({
      material_id: materialId,
      qty_purchase_unit: Math.round(qty * 1000) / 1000,
      line_cost: Math.round(lineCost * 100) / 100,
    });
  }
  if (lines.length === 0) {
    redirectPurchases(branchId, "error", "Add at least one purchase line.");
  }

  const upload = formData.get("receipt");
  const receiptFile = upload instanceof File && upload.size > 0 ? upload : null;
  let savedPath: string | null = null;
  if (receiptFile) {
    try {
      savedPath = await saveUploadedImage(receiptFile, "purchases");
    } catch (error) {
      redirectPurchases(
        branchId,
        "error",
        error instanceof Error ? error.message : "Could not save the receipt.",
      );
    }
  }

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId, branchId });
      await client.query(
        `select 1 from public.record_purchase(
           $1, $2, $3::timestamptz, $4, $5, $6, $7::jsonb, $8
         )`,
        [
          branchId,
          supplierId,
          purchasedAt,
          accountId,
          notes,
          savedPath,
          JSON.stringify(lines),
          session.userId,
        ],
      );
    });
  } catch (error) {
    if (savedPath) await deleteStoredFile(savedPath);
    redirectPurchases(
      branchId,
      "error",
      dbErrorMessage(error, "Could not record the purchase."),
    );
  }
  revalidatePurchases();
  redirectPurchases(branchId, "notice", "Purchase recorded and stock updated.");
}
