import { readStoredFile } from "@/lib/files";
import { getRiderSession } from "@/lib/rider/session";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path } = await params;
  const segments = path.map((segment) => decodeURIComponent(segment));
  if (segments.some((segment) => segment === "." || segment === ".." || /[\\/]/.test(segment))) {
    return new Response("Bad request", { status: 400 });
  }
  const relativePath = segments.join("/");

  const session = await getRiderSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  if (!relativePath.startsWith(`rider/${session.riderId}/`)) {
    return new Response("Forbidden", { status: 403 });
  }

  const file = await readStoredFile(relativePath);
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(file.buffer), {
    headers: {
      "content-type": file.contentType,
      "cache-control": "private, max-age=3600",
    },
  });
}
