import Link from "next/link";
import { MapPin } from "lucide-react";

import { Button } from "@/components/ui/button";
import { logoutAction } from "@/lib/auth/actions";
import { requireWorkingBranch } from "@/lib/auth/session";
import { hasAdminAccess } from "@/lib/domain/access";

export const instant = false;

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const { staff, branch } = await requireWorkingBranch();

  return (
    <div className="flex min-h-screen flex-col bg-surface">
      <header className="sticky top-0 z-10 border-b border-border bg-background">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-base font-semibold">Shoppinher Staff</p>
            <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
              <MapPin className="size-3.5 text-brand-plum" aria-hidden="true" />
              {branch.code} · {staff.fullName}
            </p>
          </div>
          <form action={logoutAction}>
            <Button type="submit" variant="outline" className="h-12 px-4 text-base">
              Sign out
            </Button>
          </form>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col px-4 py-5">
        {children}
      </main>
      <footer className="border-t border-border bg-background">
        <div className="mx-auto flex max-w-lg items-center justify-center gap-3 px-4 py-2 text-sm">
          <Link
            href="/staff"
            className="flex min-h-12 items-center px-3 text-muted-foreground hover:text-foreground"
          >
            Home
          </Link>
          <Link
            href="/select-branch"
            className="flex min-h-12 items-center px-3 text-muted-foreground hover:text-foreground"
          >
            Switch branch
          </Link>
          {hasAdminAccess(staff.roles) ? (
            <Link
              href="/admin"
              className="flex min-h-12 items-center px-3 text-muted-foreground hover:text-foreground"
            >
              Back office
            </Link>
          ) : null}
        </div>
      </footer>
    </div>
  );
}
