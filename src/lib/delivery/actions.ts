"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getSession } from "@/lib/auth/session";
import { dbErrorMessage, setAuditContext } from "@/lib/db/audit";
import { withTransaction } from "@/lib/db/server";
import { hasAdminAccess } from "@/lib/domain/access";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function safeReturn(value: string, fallback: string): string {
  return value.startsWith("/") && !value.startsWith("//") ? value : fallback;
}

function fail(path: string, message: string): never {
  const separator = path.includes("?") ? "&" : "?";
  redirect(`${path}${separator}error=${encodeURIComponent(message)}`);
}

async function requireDeliveryStaff() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!hasAdminAccess(session.roles)) redirect("/staff");
  return session;
}

/**
 * FR-DLV-07/08: pay one rider either on the spot (single delivery) or at the
 * end of the day (selected deliveries). All monetary/guard logic is atomic in
 * the SQL `pay_riders` function; this action only validates input/branch
 * access and redirects to the printable payout slip.
 */
export async function payRiderAction(formData: FormData): Promise<void> {
  const session = await requireDeliveryStaff();
  const back = safeReturn(str(formData, "return_to"), "/staff/payouts");
  const rawIds = [
    ...formData.getAll("delivery_ids").map(String),
    str(formData, "delivery_id"),
  ]
    .map((value) => value.trim())
    .filter(Boolean);
  const deliveryIds = [...new Set(rawIds)];
  const modeRaw = str(formData, "mode");
  const mode = modeRaw || null;

  if (deliveryIds.length === 0) fail(back, "Select at least one delivery to pay.");
  if (deliveryIds.some((id) => !UUID_RE.test(id))) fail(back, "Invalid delivery selection.");
  if (mode && !["on_the_spot", "end_of_day"].includes(mode)) {
    fail(back, "Invalid payout mode.");
  }

  let payoutId = "";
  try {
    payoutId = await withTransaction(async (client) => {
      const deliveries = await client.query<{
        id: string;
        control_no: string | null;
        branch_id: string;
      }>(
        `select d.id, d.control_no, o.branch_id
         from deliveries d
         join orders o on o.id = d.order_id
         where d.id = any($1::uuid[])`,
        [deliveryIds],
      );
      if (deliveries.rows.length !== deliveryIds.length) {
        throw new Error("One or more selected deliveries were not found.");
      }
      const branchIds = new Set(deliveries.rows.map((row) => row.branch_id));
      if (branchIds.size !== 1) {
        throw new Error("All selected deliveries must belong to the same branch.");
      }
      const branchId = deliveries.rows[0]!.branch_id;
      if (!session.branches.some((b) => b.id === branchId && b.isActive)) {
        throw new Error("You do not have access to this branch.");
      }

      await setAuditContext(client, { actorUserId: session.userId, branchId });
      const result = await client.query<{ id: string; payout_no: string; total: string }>(
        `select id, payout_no, total from public.pay_riders($1::uuid[], $2, $3)`,
        [deliveryIds, session.userId, mode],
      );
      const payout = result.rows[0];
      if (!payout) throw new Error("Could not record the rider payout.");

      // FR-SCN-05: log the data-changing payout scan with the paid control nos.
      const codes = deliveries.rows
        .map((row) => row.control_no)
        .filter((code): code is string => Boolean(code))
        .sort()
        .join(", ");
      await client.query(
        `insert into scan_log (code, context, result, user_id, branch_id)
         values ($1, 'rider_payout', $2, $3, $4)`,
        [
          codes || payout.payout_no,
          `${payout.payout_no} · ₱${Number(payout.total).toFixed(2)}`,
          session.userId,
          branchId,
        ],
      );
      return payout.id;
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not pay the rider."));
  }

  revalidatePath("/staff/payouts");
  revalidatePath("/staff/dispatch");
  revalidatePath("/staff/orders");
  redirect(`/print/payout-slip?payout=${payoutId}`);
}
