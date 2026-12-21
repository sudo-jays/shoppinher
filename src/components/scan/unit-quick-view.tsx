import Link from "next/link";
import { PackageCheck, ScanLine } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatPeso } from "@/lib/domain/costing";
import { formatManilaDateTime } from "@/lib/domain/format";

export interface ScanUnitInfo {
  id: string;
  unitCode: string;
  labelCode: string | null;
  status: string;
  unitCost: string;
  price: string;
  sku: string;
  variantId: string;
  variantName: string;
  productName: string;
  branchCode: string;
  producedAt: Date | string;
  producedByName: string | null;
  assignedAt: Date | string | null;
  assignedByName: string | null;
  orderId: string | null;
  orderNo: string | null;
}

export function UnitQuickView({
  unit,
  displayCode,
  contextLabel,
  canSell,
}: {
  unit: ScanUnitInfo;
  displayCode: string;
  contextLabel: string;
  canSell: boolean;
}) {
  return (
    <main className="mx-auto flex max-w-lg flex-col gap-4 px-4 py-6">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <ScanLine className="size-4" aria-hidden="true" />
        {contextLabel}
      </div>
      <h1 className="font-heading text-2xl font-semibold">
        {unit.productName} — {unit.variantName}
      </h1>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex flex-wrap items-center gap-1.5 text-base">
            <Badge variant="secondary" className="font-mono">
              {displayCode}
            </Badge>
            {unit.labelCode && unit.labelCode !== displayCode ? (
              <Badge variant="outline" className="font-mono">
                {unit.labelCode}
              </Badge>
            ) : null}
            {unit.unitCode !== displayCode ? (
              <Badge variant="outline" className="font-mono">
                {unit.unitCode}
              </Badge>
            ) : null}
            <Badge variant={unit.status === "in_stock" ? "default" : "outline"}>
              {unit.status.replaceAll("_", " ")}
            </Badge>
            <Badge variant="outline">{unit.branchCode}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <p className="font-mono text-xs text-muted-foreground">SKU {unit.sku}</p>
          <p className="font-heading text-xl font-semibold">{formatPeso(Number(unit.price))}</p>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-xl border border-border bg-background p-3 text-xs">
            <dt className="text-muted-foreground">Unit cost</dt>
            <dd className="text-right font-semibold">{formatPeso(Number(unit.unitCost))}</dd>
            <dt className="text-muted-foreground">Produced</dt>
            <dd className="text-right">{formatManilaDateTime(unit.producedAt)}</dd>
            <dt className="text-muted-foreground">Produced by</dt>
            <dd className="text-right font-medium">{unit.producedByName ?? "staff"}</dd>
            {unit.assignedAt ? (
              <>
                <dt className="text-muted-foreground">Label assigned</dt>
                <dd className="text-right">{formatManilaDateTime(unit.assignedAt)}</dd>
                <dt className="text-muted-foreground">Assigned by</dt>
                <dd className="text-right font-medium">{unit.assignedByName ?? "staff"}</dd>
              </>
            ) : null}
            {unit.orderNo ? (
              <>
                <dt className="text-muted-foreground">Sold on order</dt>
                <dd className="text-right font-mono font-semibold">{unit.orderNo}</dd>
              </>
            ) : null}
          </dl>

          <div className="mt-1 flex flex-wrap gap-2">
            {canSell && unit.status === "in_stock" ? (
              <Link
                href={`/staff/sale?scan=${encodeURIComponent(displayCode)}`}
                className="inline-flex min-h-12 items-center gap-1.5 rounded-lg bg-primary px-4 text-base font-medium text-primary-foreground hover:bg-primary-hover"
              >
                <PackageCheck className="size-4" aria-hidden="true" />
                Sell this unit
              </Link>
            ) : null}
            {canSell && unit.status === "in_stock" ? (
              <Link
                href={`/staff/orders/new?variant=${unit.variantId}`}
                className="inline-flex min-h-12 items-center rounded-lg border border-border px-4 text-base"
              >
                Start an order
              </Link>
            ) : null}
            {unit.orderId ? (
              <Link
                href={`/staff/orders/${unit.orderId}`}
                className="inline-flex min-h-12 items-center rounded-lg border border-border px-4 text-base"
              >
                Open order
              </Link>
            ) : null}
            {unit.status === "in_stock" ? (
              <Link
                href={`/print/unit-labels?unit=${unit.id}&paper=half`}
                className="inline-flex min-h-12 items-center rounded-lg border border-border px-4 text-base"
              >
                Print unit label
              </Link>
            ) : null}
            <Link
              href={`/staff/production/stock?q=${encodeURIComponent(unit.unitCode)}`}
              className="inline-flex min-h-12 items-center rounded-lg border border-border px-4 text-base"
            >
              View in stock
            </Link>
            <Link
              href="/staff/scan"
              className="inline-flex min-h-12 items-center rounded-lg border border-border px-4 text-base"
            >
              Scan another
            </Link>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
