import { redirect } from "next/navigation";

import { SaleTerminal } from "@/components/sale/sale-terminal";
import { requireWorkingBranch } from "@/lib/auth/session";
import { loadCapacityMap } from "@/lib/capacity/data";
import { hasAdminAccess } from "@/lib/domain/access";
import { loadSaleData } from "@/lib/pos/data";

export const instant = false;

export default async function StaffSalePage({
  searchParams,
}: {
  searchParams: Promise<{ scan?: string }>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  if (!hasAdminAccess(staff.roles)) redirect("/staff");
  const params = await searchParams;
  const [data, capacity] = await Promise.all([
    loadSaleData(branch.id),
    loadCapacityMap(branch.id),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">New sale</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Scan units/SKUs, then take payment.
        </p>
      </div>
      <SaleTerminal
        layout="mobile"
        branchId={branch.id}
        variants={data.variants}
        stockUnits={data.stockUnits}
        slots={data.slots}
        methods={data.methods}
        today={data.today}
        capacity={capacity}
        initialScanCode={typeof params.scan === "string" ? params.scan : undefined}
      />
    </div>
  );
}
