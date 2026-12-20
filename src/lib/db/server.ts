import "server-only";

import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { serverEnv } from "@/lib/env";

const globalForPg = globalThis as unknown as { __shoppinherPool?: Pool };

function getPool(): Pool {
  if (!globalForPg.__shoppinherPool) {
    globalForPg.__shoppinherPool = new Pool({
      connectionString: serverEnv.databaseUrl,
      max: 10,
    });
  }
  return globalForPg.__shoppinherPool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: readonly unknown[] = [],
): Promise<{ rows: T[]; rowCount: number | null }> {
  const result = await getPool().query<T>(text, params as unknown[]);
  return { rows: result.rows, rowCount: result.rowCount };
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

/** Run a transaction with the audit actor set for triggers. */
export async function withActorTransaction<T>(
  actorId: string,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  return withTransaction(async (client) => {
    await client.query("select set_config('app.actor_user_id', $1, true)", [actorId]);
    return fn(client);
  });
}
