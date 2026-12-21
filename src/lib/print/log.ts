import "server-only";

import { query, withTransaction } from "@/lib/db/server";
import { setAuditContext } from "@/lib/db/audit";

export interface PrintLogInput {
  document: string;
  objectType?: string | null;
  objectId?: string | null;
  copies?: number;
  isReprint?: boolean;
  printedBy: string;
  branchId: string;
}

/** Log a printed document (DESIGN §9.3: every print is logged, reprints marked). */
export async function recordPrint(input: PrintLogInput): Promise<void> {
  await query(
    `insert into print_log (document, object_type, object_id, copies, is_reprint, printed_by, branch_id)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [
      input.document,
      input.objectType ?? null,
      input.objectId ?? null,
      input.copies ?? 1,
      input.isReprint ?? false,
      input.printedBy,
      input.branchId,
    ],
  );
}

/** Mark order tags as printed and log the print. */
export async function recordOrderTagPrint(orderId: string, printedBy: string, branchId: string): Promise<void> {
  await withTransaction(async (client) => {
    await setAuditContext(client, { actorUserId: printedBy, branchId });
    const current = await client.query<{ tag_printed_at: Date | string | null }>(
      `select tag_printed_at from orders where id = $1 for update`,
      [orderId],
    );
    const wasPrinted = current.rows[0]?.tag_printed_at != null;
    await client.query(
      `update orders set tag_printed_at = now(), tag_outdated = false where id = $1`,
      [orderId],
    );
    await client.query(
      `insert into print_log (document, object_type, object_id, copies, is_reprint, printed_by, branch_id)
       values ('tag', 'order', $1, 1, $2, $3, $4)`,
      [orderId, wasPrinted, printedBy, branchId],
    );
  });
}

export async function wasDocumentPrinted(document: string, objectId: string): Promise<boolean> {
  const result = await query<{ exists: boolean }>(
    `select exists(select 1 from print_log where document = $1 and object_id = $2) as exists`,
    [document, objectId],
  );
  return Boolean(result.rows[0]?.exists);
}

export async function logScan(input: {
  code: string;
  context: string;
  result: string;
  userId: string;
  branchId: string | null;
}): Promise<void> {
  await query(
    `insert into scan_log (code, context, result, user_id, branch_id) values ($1, $2, $3, $4, $5)`,
    [input.code, input.context, input.result, input.userId, input.branchId],
  );
}

export async function logRiderScan(input: {
  code: string;
  context: string;
  result: string;
  riderId: string;
  branchId: string | null;
}): Promise<void> {
  await query(
    `insert into scan_log (code, context, result, rider_id, branch_id) values ($1, $2, $3, $4, $5)`,
    [input.code, input.context, input.result, input.riderId, input.branchId],
  );
}
