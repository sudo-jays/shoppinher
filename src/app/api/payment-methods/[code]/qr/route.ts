import QRCode from "qrcode";

import { query } from "@/lib/db/server";
import { readStoredFile } from "@/lib/files";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ code: string }> },
) {
  const { code } = await params;
  if (!/^[a-z0-9_-]{1,32}$/.test(code)) {
    return new Response("Not found", { status: 404 });
  }

  const { rows } = await query<{
    code: string;
    name: string;
    account_name: string | null;
    account_no_masked: string | null;
    qr_image_path: string | null;
  }>(
    `select code, name, account_name, account_no_masked, qr_image_path
     from payment_methods where code = $1`,
    [code],
  );
  const method = rows[0];
  if (!method) return new Response("Not found", { status: 404 });

  if (method.qr_image_path) {
    const file = await readStoredFile(method.qr_image_path);
    if (file) {
      return new Response(new Uint8Array(file.buffer), {
        headers: {
          "content-type": file.contentType,
          "cache-control": "no-store",
        },
      });
    }
  }

  // Placeholder QR until the owner uploads the real payment QR image.
  const lines = [
    "SHOPPINHER PLACEHOLDER PAYMENT QR",
    method.name,
    method.account_name ? `Account: ${method.account_name}` : null,
    method.account_no_masked ? `No: ${method.account_no_masked}` : null,
    "Upload the real QR image in Admin > Settings > Payments",
  ].filter(Boolean);
  const svg = await QRCode.toString(lines.join("\n"), {
    type: "svg",
    margin: 1,
    errorCorrectionLevel: "M",
  });

  return new Response(svg, {
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
