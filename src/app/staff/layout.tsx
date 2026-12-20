import { PortalBottomNav } from "@/components/portal-bottom-nav";
import { PortalHeader } from "@/components/portal-header";
import { StaffDesktopNav } from "@/components/staff-desktop-nav";
import { requireWorkingBranch } from "@/lib/auth/session";
import { canManageMaterials, hasAdminAccess } from "@/lib/domain/access";

export const instant = false;

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const { staff, branch } = await requireWorkingBranch();
  const canAdmin = hasAdminAccess(staff.roles);
  const canTransfer = canManageMaterials(staff.roles);

  return (
    <div className="flex min-h-screen flex-col bg-surface">
      <PortalHeader
        staffName={staff.fullName}
        branchCode={branch.code}
        branchName={branch.name}
      />
      <StaffDesktopNav canAdmin={canAdmin} canTransfer={canTransfer} />
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col px-4 py-4 pb-24 lg:max-w-6xl lg:px-6 lg:py-6 lg:pb-10 print:max-w-none print:p-0">
        {children}
      </main>
      <PortalBottomNav canAdmin={canAdmin} canSell={canAdmin} />
    </div>
  );
}
