import { PortalHeader } from "@/components/portal-header";
import { requireAdminPortal, requireWorkingBranch } from "@/lib/auth/session";
import { AdminNav } from "./admin-nav";

export const instant = false;

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireAdminPortal();
  const { branch } = await requireWorkingBranch();

  return (
    <div className="flex min-h-screen flex-col bg-surface lg:flex-row">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-border bg-background lg:sticky lg:top-0 lg:flex lg:h-screen lg:overflow-y-auto">
        <div className="flex items-center gap-2 border-b border-border px-5 py-4">
          <span aria-hidden="true" className="h-6 w-1 rounded-full bg-brand-gradient" />
          <div>
            <p className="font-heading text-lg font-semibold leading-tight">Shoppinher</p>
            <p className="text-xs text-muted-foreground">Admin portal</p>
          </div>
        </div>
        <AdminNav roles={staff.roles} variant="sidebar" />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <PortalHeader
          staffName={staff.fullName}
          staffEmail={staff.email}
          branchCode={branch.code}
          branchName={branch.name}
          subtitle="Admin"
          canAdmin
          inAdmin
        />
        <main className="mx-auto w-full max-w-lg flex-1 px-4 py-4 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] sm:px-6 lg:max-w-none lg:px-6 lg:py-6 lg:pb-6">
          {children}
        </main>
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom,0px)] shadow-[0_-4px_16px_rgba(26,20,24,0.08)] backdrop-blur lg:hidden print:hidden">
          <AdminNav roles={staff.roles} variant="bar" />
        </div>
      </div>
    </div>
  );
}
