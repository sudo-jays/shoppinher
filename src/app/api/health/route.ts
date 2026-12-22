import { connection } from "next/server";

import { query } from "@/lib/db/server";
import { buildHealthPayload, healthHttpStatus } from "@/lib/domain/health";

export const instant = false;

export async function GET() {
  await connection();

  let dbOk = false;
  try {
    await query("select 1 as ok");
    dbOk = true;
  } catch (error) {
    // Never expose DATABASE_URL or driver details in a public health response.
    console.error(
      "[health] database connectivity check failed:",
      error instanceof Error ? error.message : "unknown error",
    );
  }

  const payload = buildHealthPayload({
    dbOk,
    version: process.env.SHOPPINHER_VERSION,
    commit: process.env.SHOPPINHER_COMMIT,
    release: process.env.SHOPPINHER_RELEASE,
    node: process.version,
  });

  return Response.json(payload, {
    status: healthHttpStatus(payload),
    headers: { "Cache-Control": "no-store" },
  });
}
