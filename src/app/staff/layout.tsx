import { PortalBottomNav } from "@/components/portal-bottom-nav";
import { PortalHeader } from "@/components/portal-header";
import { requireWorkingBranch } from "@/lib/auth/session";
import { hasAdminAccess } from "@/lib/domain/access";

export const instant = false;

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const { staff, branch } = await requireWorkingBranch();
  const canAdmin = hasAdminAccess(staff.roles);

  return (
    <div className="flex min-h-screen flex-col bg-surface">
      <PortalHeader
        staffName={staff.fullName}
        branchCode={branch.code}
        branchName={branch.name}
      />
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col px-4 py-4 pb-24 print:max-w-none print:p-0">
        {children}
      </main>
      <PortalBottomNav canAdmin={canAdmin} canSell={canAdmin} />
    </div>
  );
}
