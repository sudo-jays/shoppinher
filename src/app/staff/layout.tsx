import { PortalBottomNav } from "@/components/portal-bottom-nav";
import { PortalHeader } from "@/components/portal-header";
import { StaffDesktopNav } from "@/components/staff-desktop-nav";
import { requireWorkingBranch } from "@/lib/auth/session";
import { canAccessAdminPortal, canManageMaterials, hasAdminAccess } from "@/lib/domain/access";

export const instant = false;

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const { staff, branch } = await requireWorkingBranch();
  const canSell = hasAdminAccess(staff.roles);
  const canAdmin = canAccessAdminPortal(staff.roles);
  const canTransfer = canManageMaterials(staff.roles);

  return (
    <div className="flex min-h-screen flex-col bg-surface">
      <PortalHeader
        staffName={staff.fullName}
        staffEmail={staff.email}
        branchCode={branch.code}
        branchName={branch.name}
        canAdmin={canAdmin}
      />
      <StaffDesktopNav canSell={canSell} canTransfer={canTransfer} />
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col px-4 py-4 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] lg:max-w-6xl lg:px-6 lg:py-6 lg:pb-10 print:max-w-none print:p-0">
        {children}
      </main>
      <PortalBottomNav canSell={canSell} />
    </div>
  );
}
