import "server-only";

import type { PoolClient } from "pg";

import { generateTrackingToken } from "@/lib/domain/tracking";

type Queryable = Pick<PoolClient, "query">;

/**
 * Generate a short tracking token and retry on the rare uniqueness collision.
 * Mirrors SQL `generate_tracking_token()`.
 */
export async function generateUniqueTrackingToken(client: Queryable): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const token = generateTrackingToken();
    const result = await client.query(`select 1 from public.orders where tracking_token = $1`, [
      token,
    ]);
    if (result.rowCount === 0) return token;
  }
  throw new Error("Could not generate a unique tracking token.");
}
