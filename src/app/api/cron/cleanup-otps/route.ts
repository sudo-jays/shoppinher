import { checkCronRequest } from "@/lib/cron";
import { query } from "@/lib/db/server";

async function handle(request: Request) {
  const denied = checkCronRequest(request);
  if (denied) return denied;
  try {
    const { rows } = await query<{ deleted: number }>(
      `select public.cleanup_expired_verifications() as deleted`,
    );
    return Response.json({ ok: true, deleted: Number(rows[0]?.deleted ?? 0) });
  } catch (error) {
    return Response.json(
      { ok: false, error: error instanceof Error ? error.message : "Cleanup job failed" },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  return handle(request);
}

export async function GET(request: Request) {
  return handle(request);
}
