import Link from "next/link";
import { MapPin } from "lucide-react";

import { Button } from "@/components/ui/button";
import { logoutAction } from "@/lib/auth/actions";
import { requireAdminStaff, requireWorkingBranch } from "@/lib/auth/session";
import { canManageCatalog, canManageMaterials, canViewAudit } from "@/lib/domain/access";
import { AdminNav } from "./admin-nav";

export const instant = false;

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireAdminStaff();
  const { branch } = await requireWorkingBranch();
  const isOwner = canViewAudit(staff.roles);
  const isCatalog = canManageCatalog(staff.roles);
  const isMaterials = canManageMaterials(staff.roles);

  return (
    <div className="flex min-h-screen flex-col bg-surface lg:flex-row">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-border bg-background lg:flex">
        <div className="flex items-center gap-2 border-b border-border px-5 py-4">
          <span aria-hidden="true" className="h-6 w-1 rounded-full bg-brand-gradient" />
          <div>
            <p className="font-heading text-lg font-semibold leading-tight">Shoppinher</p>
            <p className="text-xs text-muted-foreground">Back office</p>
          </div>
        </div>
        <AdminNav roles={staff.roles} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 border-b border-border bg-background">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3">
              <Link href="/admin" className="font-heading text-lg font-semibold lg:hidden">
                Shoppinher
              </Link>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-sm">
                <MapPin className="size-3.5 text-brand-plum" aria-hidden="true" />
                <span className="font-medium">{branch.code}</span>
                <span className="hidden text-muted-foreground sm:inline">{branch.name}</span>
              </span>
            </div>
            <div className="flex items-center gap-3">
              <div className="hidden text-right sm:block">
                <p className="text-sm font-medium">{staff.fullName}</p>
                <p className="text-xs text-muted-foreground">{staff.email}</p>
              </div>
              <form action={logoutAction}>
                <Button type="submit" variant="outline" size="sm" className="h-9 px-3">
                  Sign out
                </Button>
              </form>
            </div>
          </div>
          <div className="flex gap-1 overflow-x-auto border-t border-border px-3 py-1.5 lg:hidden">
            <Link
              href="/admin"
              className="rounded-lg px-3 py-1.5 text-sm text-muted-foreground hover:bg-secondary"
            >
              Overview
            </Link>
            <Link
              href="/admin/orders"
              className="rounded-lg px-3 py-1.5 text-sm text-muted-foreground hover:bg-secondary"
            >
              Orders
            </Link>
            <Link
              href="/admin/payments"
              className="rounded-lg px-3 py-1.5 text-sm text-muted-foreground hover:bg-secondary"
            >
              Payments
            </Link>
            {isCatalog ? (
              <Link
                href="/admin/products"
                className="rounded-lg px-3 py-1.5 text-sm text-muted-foreground hover:bg-secondary"
              >
                Catalog
              </Link>
            ) : null}
            {isMaterials ? (
              <Link
                href="/admin/materials"
                className="rounded-lg px-3 py-1.5 text-sm text-muted-foreground hover:bg-secondary"
              >
                Materials
              </Link>
            ) : null}
            {isOwner ? (
              <>
                <Link
                  href="/admin/staff"
                  className="rounded-lg px-3 py-1.5 text-sm text-muted-foreground hover:bg-secondary"
                >
                  Staff
                </Link>
                <Link
                  href="/admin/audit"
                  className="rounded-lg px-3 py-1.5 text-sm text-muted-foreground hover:bg-secondary"
                >
                  Audit
                </Link>
              </>
            ) : null}
            <Link
              href="/staff"
              className="rounded-lg px-3 py-1.5 text-sm text-muted-foreground hover:bg-secondary"
            >
              Staff portal
            </Link>
          </div>
        </header>
        <main className="flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
