import { checkCronRequest } from "@/lib/cron";
import { query } from "@/lib/db/server";

async function handle(request: Request) {
  const denied = checkCronRequest(request);
  if (denied) return denied;
  try {
    const { rows } = await query<{ expired: number }>(
      `select public.expire_unpaid_orders() as expired`,
    );
    return Response.json({ ok: true, expired: Number(rows[0]?.expired ?? 0) });
  } catch (error) {
    return Response.json(
      { ok: false, error: error instanceof Error ? error.message : "Expiry job failed" },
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
