import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";

import { requireWorkingBranch } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { formatPeso } from "@/lib/domain/costing";
import { serverEnv } from "@/lib/env";
import { PrintButton } from "./print-button";
import { DeliveryFormPrint } from "./delivery-form-print";
import { MaterialsForecastPrint } from "./materials-forecast-print";
import { OrderFormPrint } from "./order-form-print";
import { PayoutSlipPrint } from "./payout-slip-print";
import { ReceiptPrint } from "./receipt-print";
import { TagsPrint } from "./tags-print";
import { TransferSlipPrint } from "./transfer-slip-print";

export const instant = false;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PAPERS = {
  half: { key: "half", label: "Half-letter 5.5×8.5 in", width: 5.5, height: 8.5 },
  letter: { key: "letter", label: "Letter 8.5×11 in", width: 8.5, height: 11 },
  folio: { key: "folio", label: "Folio 8.5×13 in", width: 8.5, height: 13 },
  a4: { key: "a4", label: "A4 210×297 mm", width: 8.27, height: 11.69 },
} as const;
type PaperKey = keyof typeof PAPERS;

const LABEL_WIDTH_IN = 1.65;
const LABEL_HEIGHT_IN = 1.3;
const PAGE_MARGIN_IN = 0.25;

function gridSize(paper: (typeof PAPERS)[PaperKey]) {
  const cols = Math.floor((paper.width - PAGE_MARGIN_IN * 2) / LABEL_WIDTH_IN);
  const rows = Math.floor((paper.height - PAGE_MARGIN_IN * 2) / LABEL_HEIGHT_IN);
  return { cols: Math.max(1, cols), rows: Math.max(1, rows), perSheet: Math.max(1, cols) * Math.max(1, rows) };
}

interface LabelItem {
  key: string;
  qrSvg: string;
  title: string;
  subtitle?: string;
  meta?: string;
}

interface VariantLabelRow {
  id: string;
  sku: string;
  name: string;
  price: string;
  product_name: string;
}

interface GenericLabelRow {
  id: string;
  code: string;
  status: string;
}

interface UnitLabelRow {
  id: string;
  unit_code: string;
  produced_at: Date | string;
  product_name: string;
  variant_name: string;
  price: string;
}

export default async function PrintDocPage({
  params,
  searchParams,
}: {
  params: Promise<{ doc: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  const { doc } = await params;
  const sp = await searchParams;

  if (doc === "tags") return <TagsPrint staff={staff} branch={branch} searchParams={sp} />;
  if (doc === "receipt") return <ReceiptPrint staff={staff} searchParams={sp} />;
  if (doc === "order-form") {
    return <OrderFormPrint staff={staff} branch={branch} searchParams={sp} />;
  }
  if (doc === "transfer-slip") {
    return <TransferSlipPrint staff={staff} searchParams={sp} />;
  }
  if (doc === "delivery-form") {
    return <DeliveryFormPrint staff={staff} branch={branch} searchParams={sp} />;
  }
  if (doc === "payout-slip") {
    return <PayoutSlipPrint staff={staff} searchParams={sp} />;
  }
  if (doc === "materials-forecast") {
    return <MaterialsForecastPrint staff={staff} searchParams={sp} />;
  }
  if (doc !== "sku-labels" && doc !== "unit-labels") notFound();
  const isUnitLabels = doc === "unit-labels";

  const paperKeyRaw = typeof sp.paper === "string" ? sp.paper : "letter";
  const paperKey: PaperKey = paperKeyRaw in PAPERS ? (paperKeyRaw as PaperKey) : "letter";
  const paper = PAPERS[paperKey];
  const { cols, rows, perSheet } = gridSize(paper);

  const productFilter =
    typeof sp.product === "string" && UUID_RE.test(sp.product) ? sp.product : null;
  const variantFilter =
    typeof sp.variant === "string" && UUID_RE.test(sp.variant) ? sp.variant : null;
  const batchFilter = typeof sp.batch === "string" && UUID_RE.test(sp.batch) ? sp.batch : null;
  const unitFilter = typeof sp.unit === "string" && UUID_RE.test(sp.unit) ? sp.unit : null;

  const rawStart = Number(typeof sp.start === "string" ? sp.start : "1");
  const start =
    Number.isInteger(rawStart) && rawStart >= 1 && rawStart <= perSheet ? rawStart : 1;

  let labels: LabelItem[] = [];
  if (isUnitLabels) {
    const { rows: unitRows } = await query<UnitLabelRow>(
      `select pu.id, pu.unit_code, pu.produced_at, p.name as product_name,
              v.name as variant_name, v.price
       from product_units pu
       join product_variants v on v.id = pu.variant_id
       join products p on p.id = v.product_id
       where pu.branch_id = $1
         and ($2::uuid is null or pu.production_batch_id = $2::uuid)
         and ($3::uuid is null or pu.id = $3::uuid)
       order by pu.unit_code`,
      [branch.id, batchFilter, unitFilter],
    );
    labels = await Promise.all(
      unitRows.map(async (unit) => ({
        key: unit.id,
        qrSvg: await QRCode.toString(
          `${serverEnv.siteUrl.replace(/\/$/, "")}/q/${unit.unit_code}`,
          { type: "svg", margin: 0, errorCorrectionLevel: "M" },
        ),
        title: unit.unit_code,
        subtitle: `${unit.product_name} — ${unit.variant_name}`,
        meta: `${formatPeso(Number(unit.price))} · ${new Date(unit.produced_at).toLocaleDateString("en-PH", { timeZone: "Asia/Manila" })}`,
      })),
    );
  } else if (batchFilter) {
    const { rows: labelRows } = await query<GenericLabelRow>(
      `select id, code, status from sku_labels
       where batch_id = $1 and status <> 'void'
       order by code`,
      [batchFilter],
    );
    labels = await Promise.all(
      labelRows.map(async (label) => ({
        key: label.id,
        qrSvg: await QRCode.toString(
          `${serverEnv.siteUrl.replace(/\/$/, "")}/q/${label.code}`,
          { type: "svg", margin: 0, errorCorrectionLevel: "M" },
        ),
        title: label.code,
        subtitle: label.status === "assigned" ? "Inventory unit" : "Generic SKU label",
      })),
    );
  } else {
    const { rows: variantRows } = await query<VariantLabelRow>(
      `select v.id, v.sku, v.name, v.price, p.name as product_name
       from product_variants v
       join products p on p.id = v.product_id
       where v.is_active and p.status in ('active','draft')
         and ($1::uuid is null or p.id = $1::uuid)
         and ($2::uuid is null or v.id = $2::uuid)
       order by p.name, v.sort_order, v.variant_no`,
      [productFilter, variantFilter],
    );
    labels = await Promise.all(
      variantRows.map(async (variant) => ({
        key: variant.id,
        qrSvg: await QRCode.toString(
          `${serverEnv.siteUrl.replace(/\/$/, "")}/q/${variant.sku}`,
          { type: "svg", margin: 0, errorCorrectionLevel: "M" },
        ),
        title: variant.sku,
        subtitle: variant.product_name,
        meta: `${variant.name} · ${formatPeso(Number(variant.price))}`,
      })),
    );
  }

  const slots: (LabelItem | null)[] = [
    ...labels.slice(0, start - 1).map(() => null),
    ...labels,
  ];
  const sheets: (LabelItem | null)[][] = [];
  for (let i = 0; i < slots.length; i += perSheet) {
    sheets.push(slots.slice(i, i + perSheet));
  }
  if (sheets.length === 0) sheets.push([]);

  const backHref = isUnitLabels
    ? batchFilter
      ? "/staff/production/stock"
      : "/staff/production"
    : batchFilter
      ? "/staff/production/labels"
      : productFilter
        ? `/admin/products/${productFilter}`
        : "/admin/products";

  const pageCss = `
    @page { size: ${paper.width}in ${paper.height}in; margin: ${PAGE_MARGIN_IN}in; }
    .print-label-grid {
      grid-template-columns: repeat(${cols}, ${LABEL_WIDTH_IN}in);
      grid-template-rows: repeat(${rows}, ${LABEL_HEIGHT_IN}in);
    }
  `;

  return (
    <div className="min-h-screen bg-neutral-200 py-6 print:bg-white print:py-0">
      <style>{pageCss}</style>
      <div className="no-print mx-auto mb-4 flex max-w-4xl flex-wrap items-end gap-3 rounded-xl border border-border bg-background p-4 text-sm">
        <div>
          <h1 className="font-heading text-lg font-semibold">
            {isUnitLabels
              ? "Unit labels (display pieces)"
              : batchFilter
                ? "Generic SKU labels"
                : "Variant SKU labels"}
          </h1>
          <p className="text-muted-foreground">
            {paper.label} · {cols} × {rows} = {perSheet} per sheet · {labels.length} label(s) ·{" "}
            {branch.code} · dashed cut outlines around labels and QR codes
          </p>
        </div>
        <form method="get" className="flex flex-wrap items-end gap-2">
          {productFilter ? <input type="hidden" name="product" value={productFilter} /> : null}
          {variantFilter ? <input type="hidden" name="variant" value={variantFilter} /> : null}
          {batchFilter ? <input type="hidden" name="batch" value={batchFilter} /> : null}
          {unitFilter ? <input type="hidden" name="unit" value={unitFilter} /> : null}
          <div className="flex flex-col gap-1">
            <label htmlFor="paper" className="text-xs text-muted-foreground">
              Paper size
            </label>
            <select
              id="paper"
              name="paper"
              defaultValue={paperKey}
              className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
            >
              {(Object.keys(PAPERS) as PaperKey[]).map((key) => (
                <option key={key} value={key}>
                  {PAPERS[key].label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="start" className="text-xs text-muted-foreground">
              Start position (1–{perSheet})
            </label>
            <input
              id="start"
              name="start"
              type="number"
              min={1}
              max={perSheet}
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
            href={backHref}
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
                  <div key={label.key} className="print-label">
                    <div className="print-label-qr-wrap">
                      <div
                        className="print-label-qr"
                        dangerouslySetInnerHTML={{ __html: label.qrSvg }}
                      />
                    </div>
                    <div className="print-label-text">
                      <p className="print-label-sku">{label.title}</p>
                      {label.subtitle ? (
                        <p className="print-label-name">{label.subtitle}</p>
                      ) : null}
                      {label.meta ? <p className="print-label-meta">{label.meta}</p> : null}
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
