"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { canManageCatalog, canManageMaterials, hasRole } from "@/lib/domain/access";
import { withTransaction } from "@/lib/db/server";
import { dbErrorMessage, setAuditContext } from "@/lib/db/audit";
import { getSession } from "@/lib/auth/session";

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function fail(path: string, message: string): never {
  redirect(`${path}?error=${encodeURIComponent(message)}`);
}

function labelsRedirect(key: "notice" | "error", message: string): never {
  redirect(`/staff/production/labels?${key}=${encodeURIComponent(message)}`);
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
    labelsRedirect("error", "Enter a quantity between 1 and 200 labels.");
  }
  if (!["half", "letter", "folio", "a4"].includes(paper)) {
    labelsRedirect("error", "Choose a paper size.");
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
    labelsRedirect("error", dbErrorMessage(error, "Could not generate labels."));
  }

  revalidatePath("/staff/production/labels");
  revalidatePath("/staff/production");
  revalidatePath("/staff/production/stock");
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

  let unitCode = "";
  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId, branchId });
      const result = await client.query<{ unit_code: string }>(
        `select unit_code from public.assign_sku_label_production($1, $2, $3, $4)`,
        [code, variantId, branchId, session.userId],
      );
      unitCode = result.rows[0]?.unit_code ?? "";
      if (!unitCode) throw new Error("Could not assign the label.");
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not assign the label."));
  }

  revalidatePath(back);
  revalidatePath("/staff/production/stock");
  revalidatePath("/staff/production");
  revalidatePath("/staff/production/labels");
  redirect(
    `${back}?notice=${encodeURIComponent(
      `Label assigned — unit ${unitCode} added to inventory and recipe materials consumed.`,
    )}`,
  );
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
  revalidatePath("/staff/production/labels");
  redirect(`${back}?notice=${encodeURIComponent("Label voided.")}`);
}
