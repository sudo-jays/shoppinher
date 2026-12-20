import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";

import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { formatPeso } from "@/lib/domain/costing";
import { serverEnv } from "@/lib/env";
import { PrintButton } from "./print-button";

export const instant = false;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface LabelVariant {
  id: string;
  sku: string;
  name: string;
  price: string;
  product_name: string;
}

export default async function PrintDocPage({
  params,
  searchParams,
}: {
  params: Promise<{ doc: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { branch } = await requireWorkingBranch();
  const { doc } = await params;
  const sp = await searchParams;
  if (doc === "sku-labels") {
    const productFilter = typeof sp.product === "string" && UUID_RE.test(sp.product) ? sp.product : null;
    const variantFilter = typeof sp.variant === "string" && UUID_RE.test(sp.variant) ? sp.variant : null;
    const rawStart = Number(typeof sp.start === "string" ? sp.start : "1");
    const start = Number.isInteger(rawStart) && rawStart >= 1 && rawStart <= 18 ? rawStart : 1;

    const { rows } = await query<LabelVariant>(
      `select v.id, v.sku, v.name, v.price, p.name as product_name
       from product_variants v
       join products p on p.id = v.product_id
       where v.is_active and p.status in ('active','draft')
         and ($1::uuid is null or p.id = $1::uuid)
         and ($2::uuid is null or v.id = $2::uuid)
       order by p.name, v.sort_order, v.variant_no`,
      [productFilter, variantFilter],
    );

    const labels = await Promise.all(
      rows.map(async (variant) => ({
        ...variant,
        qrSvg: await QRCode.toString(`${serverEnv.siteUrl.replace(/\/$/, "")}/q/${variant.sku}`, {
          type: "svg",
          margin: 0,
          errorCorrectionLevel: "M",
        }),
      })),
    );

    const slots: ((typeof labels)[number] | null)[] = [
      ...labels.slice(0, start - 1).map(() => null),
      ...labels,
    ];
    const sheets: ((typeof labels)[number] | null)[][] = [];
    for (let i = 0; i < slots.length; i += 18) {
      sheets.push(slots.slice(i, i + 18));
    }
    if (sheets.length === 0) sheets.push([]);

    return (
      <div className="min-h-screen bg-neutral-200 py-6 print:bg-white print:py-0">
        <div className="no-print mx-auto mb-4 flex max-w-3xl flex-wrap items-end gap-3 rounded-xl border border-border bg-background p-4 text-sm">
          <div>
            <h1 className="font-heading text-lg font-semibold">SKU labels</h1>
            <p className="text-muted-foreground">
              18 labels per half-letter sheet (3 × 6) · {labels.length} label(s) · {branch.code}
            </p>
          </div>
          <form method="get" className="flex items-end gap-2">
            {productFilter ? <input type="hidden" name="product" value={productFilter} /> : null}
            {variantFilter ? <input type="hidden" name="variant" value={variantFilter} /> : null}
            <div className="flex flex-col gap-1">
              <label htmlFor="start" className="text-xs text-muted-foreground">
                Start at position (1–18)
              </label>
              <input
                id="start"
                name="start"
                type="number"
                min={1}
                max={18}
                defaultValue={start}
                className="h-9 w-24 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <button
              type="submit"
              className="h-9 rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted"
            >
              Apply
            </button>
          </form>
          <div className="ml-auto flex gap-2">
            <PrintButton label="Print labels" />
            <Link
              href={productFilter ? `/admin/products/${productFilter}` : "/admin/products"}
              className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted"
            >
              Back
            </Link>
          </div>
        </div>

        <div className="print-root">
          {sheets.map((sheet, sheetIndex) => (
            <div key={sheetIndex} className="print-sheet">
              <div className="print-label-grid">
                {sheet.map((label, index) =>
                  label ? (
                    <div key={label.id} className="print-label">
                      <div
                        className="print-label-qr"
                        dangerouslySetInnerHTML={{ __html: label.qrSvg }}
                      />
                      <div className="print-label-text">
                        <p className="print-label-sku">{label.sku}</p>
                        <p className="print-label-name">{label.product_name}</p>
                        <p className="print-label-meta">
                          {label.name} · {formatPeso(Number(label.price))}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div key={`blank-${index}`} className="print-label print-label-blank" />
                  ),
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (doc === "tags" || doc === "receipt" || doc === "order-form" || doc === "delivery-form") {
    notFound();
  }
  notFound();
}
