"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getSession } from "@/lib/auth/session";
import { setAuditContext } from "@/lib/db/audit";
import { withTransaction } from "@/lib/db/server";
import { canViewAudit } from "@/lib/domain/access";
import { isValidIsoDate } from "@/lib/domain/format";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function backTo(branchId: string, date: string): string {
  const params = new URLSearchParams();
  if (UUID_RE.test(branchId)) params.set("branch", branchId);
  if (isValidIsoDate(date)) params.set("date", date);
  return `/admin/capacity?${params.toString()}`;
}

function redirectCapacity(
  branchId: string,
  date: string,
  key: "notice" | "error",
  value: string,
): never {
  const path = backTo(branchId, date);
  const separator = path.includes("?") ? "&" : "?";
  redirect(`${path}${separator}${key}=${encodeURIComponent(value)}`);
}

export async function setSlotCapacityAction(formData: FormData): Promise<void> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!canViewAudit(session.roles)) redirect("/admin");

  const branchId = str(formData, "branch_id");
  const date = str(formData, "date");
  const slotId = str(formData, "slot_id");
  const rawMax = str(formData, "max_orders");

  if (!UUID_RE.test(branchId)) redirectCapacity(branchId, date, "error", "Missing branch.");
  if (!session.branches.some((b) => b.id === branchId && b.isActive)) {
    redirectCapacity(branchId, date, "error", "You do not have access to that branch.");
  }
  if (!isValidIsoDate(date)) redirectCapacity(branchId, date, "error", "Choose a valid date.");
  if (!UUID_RE.test(slotId)) redirectCapacity(branchId, date, "error", "Choose a time slot.");

  let maxOrders: number | null = null;
  if (rawMax !== "") {
    if (!/^\d+$/.test(rawMax)) {
      redirectCapacity(branchId, date, "error", "Max orders must be a whole number (0 or more).");
    }
    maxOrders = Number(rawMax);
    if (!Number.isSafeInteger(maxOrders) || maxOrders < 0 || maxOrders > 100000) {
      redirectCapacity(
        branchId,
        date,
        "error",
        "Max orders must be a whole number between 0 and 100000.",
      );
    }
  }

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId, branchId });
      const slot = await client.query<{ id: string }>(
        `select id from time_slots where id = $1 and is_active`,
        [slotId],
      );
      if (!slot.rows[0]) throw new Error("Time slot not found or inactive.");
      if (maxOrders === null) {
        await client.query(
          `delete from capacity_rules
           where branch_id = $1 and date = $2::date and slot_id = $3`,
          [branchId, date, slotId],
        );
      } else {
        await client.query(
          `insert into capacity_rules (branch_id, date, slot_id, max_orders, created_by)
           values ($1, $2::date, $3, $4, $5)
           on conflict (branch_id, date, slot_id)
           do update set max_orders = excluded.max_orders`,
          [branchId, date, slotId, maxOrders, session.userId],
        );
      }
    });
  } catch (error) {
    const message =
      error instanceof Error && error.message
        ? error.message
        : "Could not save the slot capacity.";
    redirectCapacity(branchId, date, "error", message);
  }

  revalidatePath("/admin/capacity");
  revalidatePath("/admin");
  revalidatePath("/staff/orders/new");
  revalidatePath("/staff/sale");
  redirectCapacity(
    branchId,
    date,
    "notice",
    maxOrders === null ? "Slot limit removed — no capacity limit." : "Slot capacity saved.",
  );
}
