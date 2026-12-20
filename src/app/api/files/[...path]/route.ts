import { getSession } from "@/lib/auth/session";
import { readStoredFile } from "@/lib/files";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path } = await params;
  const relativePath = path.map((segment) => decodeURIComponent(segment)).join("/");
  // Catalog product images are public storefront content (FR-CAT-02/06);
  // everything else under FILES_DIR is staff-only.
  const isPublicProductImage = relativePath.startsWith("products/");
  if (!isPublicProductImage) {
    const session = await getSession();
    if (!session) return new Response("Unauthorized", { status: 401 });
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
