import Image from "next/image";
import Link from "next/link";
import { Home, LayoutDashboard, MapPin, ScanLine } from "lucide-react";

import { Button } from "@/components/ui/button";
import { logoutAction } from "@/lib/auth/actions";
import { requireWorkingBranch } from "@/lib/auth/session";
import { hasAdminAccess } from "@/lib/domain/access";

export const instant = false;

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const { staff, branch } = await requireWorkingBranch();
  const canAdmin = hasAdminAccess(staff.roles);
  const isOwner = staff.roles.includes("owner");

  return (
    <div className="flex min-h-screen flex-col bg-surface">
      <header className="sticky top-0 z-10 border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-2 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <Image
              src="/brand/shoppinher-logo.jpg"
              alt=""
              width={36}
              height={36}
              unoptimized
              className="size-8 rounded-full object-cover"
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold leading-tight">Shoppinher</p>
              <p className="flex items-center gap-1 truncate text-[11px] text-muted-foreground">
                <MapPin className="size-3" aria-hidden="true" />
                {branch.code}
                <span className="text-muted-foreground/60">·</span>
                {staff.fullName}
              </p>
            </div>
          </div>
          <form action={logoutAction}>
            <Button type="submit" variant="outline" className="h-10 px-3 text-sm">
              Sign out
            </Button>
          </form>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col px-4 py-4 pb-24">
        {children}
      </main>

      <nav
        aria-label="Staff portal"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur print:hidden"
      >
        <div className="mx-auto flex max-w-lg items-stretch justify-around px-2">
          <Link
            href="/staff"
            className="flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 px-2 text-[11px] text-muted-foreground hover:text-foreground"
          >
            <Home className="size-5" aria-hidden="true" />
            Home
          </Link>
          <Link
            href="/staff/scan"
            className="flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 px-2 text-[11px] font-medium text-brand-plum"
          >
            <ScanLine className="size-5" aria-hidden="true" />
            Scan
          </Link>
          <Link
            href="/select-branch"
            className="flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 px-2 text-[11px] text-muted-foreground hover:text-foreground"
          >
            <MapPin className="size-5" aria-hidden="true" />
            Branch
          </Link>
          {canAdmin ? (
            <Link
              href="/admin"
              className="flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 px-2 text-[11px] text-muted-foreground hover:text-foreground"
            >
              <LayoutDashboard className="size-5" aria-hidden="true" />
              {isOwner ? "Back office" : "Admin"}
            </Link>
          ) : null}
        </div>
      </nav>
    </div>
  );
}
