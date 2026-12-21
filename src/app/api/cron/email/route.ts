import { checkCronRequest } from "@/lib/cron";
import { processEmailOutbox } from "@/lib/email/service";

async function handle(request: Request) {
  const denied = checkCronRequest(request);
  if (denied) return denied;
  try {
    const result = await processEmailOutbox(20);
    return Response.json({ ok: true, ...result });
  } catch (error) {
    return Response.json(
      { ok: false, error: error instanceof Error ? error.message : "Email outbox failed" },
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
