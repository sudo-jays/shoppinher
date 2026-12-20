import { redirect } from "next/navigation";

import { SaleTerminal } from "@/components/sale/sale-terminal";
import { requireWorkingBranch } from "@/lib/auth/session";
import { hasAdminAccess } from "@/lib/domain/access";
import { loadSaleData } from "@/lib/pos/data";

export const instant = false;

export default async function PosPage({
  searchParams,
}: {
  searchParams: Promise<{ scan?: string }>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  if (!hasAdminAccess(staff.roles)) redirect("/staff");
  const params = await searchParams;
  const data = await loadSaleData();

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Point of sale</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {branch.code} · {branch.name} · scan or tap products, then complete payment.
        </p>
      </div>
      <SaleTerminal
        layout="desktop"
        branchId={branch.id}
        variants={data.variants}
        slots={data.slots}
        methods={data.methods}
        today={data.today}
        initialScanCode={typeof params.scan === "string" ? params.scan : undefined}
      />
    </div>
  );
}
