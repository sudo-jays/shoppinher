import { PortalHeader } from "@/components/portal-header";
import { requireAdminPortal, requireWorkingBranch } from "@/lib/auth/session";
import { AdminNav } from "./admin-nav";

export const instant = false;

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireAdminPortal();
  const { branch } = await requireWorkingBranch();

  return (
    <div className="flex min-h-screen flex-col bg-surface lg:flex-row">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-border bg-background lg:flex">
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
        <div className="border-b border-border bg-background lg:hidden">
          <AdminNav roles={staff.roles} variant="bar" />
        </div>
        <main className="mx-auto w-full max-w-lg flex-1 px-4 py-4 sm:px-6 lg:max-w-none lg:px-6 lg:py-6">
          {children}
        </main>
      </div>
    </div>
  );
}
