import "server-only";

import type { PoolClient } from "pg";

export interface AuditContext {
  actorUserId: string | null;
  actorKind?: "staff" | "customer" | "system";
  branchId?: string | null;
  reason?: string | null;
}

type Queryable = Pick<PoolClient, "query">;

/** Set transaction-local audit settings read by `audit_trigger()`. */
export async function setAuditContext(client: Queryable, context: AuditContext): Promise<void> {
  const actorKind = context.actorKind ?? (context.actorUserId ? "staff" : "system");
  if (context.actorUserId) {
    await client.query(`select set_config('app.actor_user_id', $1, true)`, [context.actorUserId]);
  }
  await client.query(`select set_config('app.actor_kind', $1, true)`, [actorKind]);
  if (context.branchId) {
    await client.query(`select set_config('app.branch_id', $1, true)`, [context.branchId]);
  }
  if (context.reason) {
    await client.query(`select set_config('app.reason', $1, true)`, [context.reason]);
  }
}

export function dbErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === "object") {
    const code = "code" in error ? (error as { code?: string }).code : undefined;
    const message = "message" in error ? String((error as { message?: unknown }).message ?? "") : "";
    if (code === "23505") return "A record with that name, code or slug already exists.";
    if (!code && message) return message; // validation errors thrown by our own code
    if (message.startsWith("Cannot ") || message.startsWith("Staff profiles cannot")) {
      return message;
    }
  }
  return fallback;
}
