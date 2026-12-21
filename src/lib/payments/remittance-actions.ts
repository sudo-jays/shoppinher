"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getSession } from "@/lib/auth/session";
import { dbErrorMessage, setAuditContext } from "@/lib/db/audit";
import { withTransaction } from "@/lib/db/server";
import { hasAdminAccess, canViewAudit } from "@/lib/domain/access";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function redirectWith(path: string, key: string, value: string): never {
  const separator = path.includes("?") ? "&" : "?";
  redirect(`${path}${separator}${key}=${encodeURIComponent(value)}`);
}

async function requirePaymentStaff() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!hasAdminAccess(session.roles)) redirect("/staff");
  return session;
}

export async function verifyRiderRemittanceAction(formData: FormData): Promise<void> {
  const session = await requirePaymentStaff();
  const remittanceId = str(formData, "remittance_id");
  if (!UUID_RE.test(remittanceId)) {
    redirectWith("/staff/payments", "error", "Missing rider remittance.");
  }
  try {
    await withTransaction(async (client) => {
      const branchResult = await client.query<{ branch_id: string }>(
        `select branch_id from rider_remittances where id = $1`,
        [remittanceId],
      );
      const branchId = branchResult.rows[0]?.branch_id;
      if (!branchId) throw new Error("Rider remittance not found.");
      if (!session.branches.some((branch) => branch.id === branchId && branch.isActive)) {
        throw new Error("You do not have access to this branch.");
      }
      await setAuditContext(client, { actorUserId: session.userId, branchId });
      await client.query(
        `select 1 from public.verify_rider_remittance($1, $2, $3)`,
        [remittanceId, session.userId, canViewAudit(session.roles)],
      );
    });
  } catch (error) {
    redirectWith(
      "/staff/payments",
      "error",
      dbErrorMessage(error, "Could not verify the rider remittance."),
    );
  }
  revalidatePath("/staff/payments");
  revalidatePath("/staff/orders");
  revalidatePath("/staff/payouts");
  redirectWith("/staff/payments", "notice", "Rider remittance verified and payments recorded.");
}

export async function rejectRiderRemittanceAction(formData: FormData): Promise<void> {
  const session = await requirePaymentStaff();
  const remittanceId = str(formData, "remittance_id");
  const reason = str(formData, "reason");
  if (!UUID_RE.test(remittanceId)) {
    redirectWith("/staff/payments", "error", "Missing rider remittance.");
  }
  if (!reason) {
    redirectWith("/staff/payments", "error", "Enter a rejection reason.");
  }
  try {
    await withTransaction(async (client) => {
      const branchResult = await client.query<{ branch_id: string }>(
        `select branch_id from rider_remittances where id = $1`,
        [remittanceId],
      );
      const branchId = branchResult.rows[0]?.branch_id;
      if (!branchId) throw new Error("Rider remittance not found.");
      if (!session.branches.some((branch) => branch.id === branchId && branch.isActive)) {
        throw new Error("You do not have access to this branch.");
      }
      await setAuditContext(client, { actorUserId: session.userId, branchId, reason });
      await client.query(
        `select 1 from public.reject_rider_remittance($1, $2, $3)`,
        [remittanceId, session.userId, reason],
      );
    });
  } catch (error) {
    redirectWith(
      "/staff/payments",
      "error",
      dbErrorMessage(error, "Could not reject the rider remittance."),
    );
  }
  revalidatePath("/staff/payments");
  revalidatePath("/rider/remit");
  revalidatePath("/rider/history");
  redirectWith("/staff/payments", "notice", "Rider remittance rejected.");
}
