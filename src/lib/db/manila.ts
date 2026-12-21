import "server-only";

import { query } from "@/lib/db/server";

/** Today's business date in Asia/Manila as YYYY-MM-DD (DB clock is the source of truth). */
export async function getManilaToday(): Promise<string> {
  const result = await query<{ today: string }>(
    `select to_char(now() at time zone 'Asia/Manila', 'YYYY-MM-DD') as today`,
  );
  return result.rows[0]?.today ?? new Date().toISOString().slice(0, 10);
}
