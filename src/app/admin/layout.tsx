import Link from "next/link";
import { requireWorkingBranch } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/domain/roles";
import { Badge } from "@/components/ui/badge";
import { SignOutButton } from "@/components/layout/sign-out-button";

// Auth gate: renders per request (docs/DESIGN.md §12, AGENTS.md conventions).
export const instant = false;

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const ctx = await requireWorkingBranch();

  return (
    <div className="flex min-h-full flex-1 flex-col bg-muted/30">
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3">
          <Link href="/admin" className="font-heading text-lg font-semibold">
            Shoppinher
          </Link>
          <Badge variant="secondary">📍 {ctx.branch.code} – {ctx.branch.name}</Badge>
          <nav className="ml-auto flex items-center gap-1 text-sm">
            {ctx.roles.includes("owner") ? (
              <Link href="/admin/staff" className="rounded-md px-3 py-1.5 hover:bg-muted">
                Staff
              </Link>
            ) : null}
            <Link href="/staff" className="rounded-md px-3 py-1.5 hover:bg-muted">
              Staff view
            </Link>
            <Link href="/select-branch" className="rounded-md px-3 py-1.5 hover:bg-muted">
              Switch branch
            </Link>
            <span className="hidden px-2 text-muted-foreground sm:inline">
              {ctx.fullName || ctx.email} · {ctx.roles.map((r) => ROLE_LABELS[r]).join(", ")}
            </span>
            <SignOutButton />
          </nav>
        </div>
      </header>
      <div className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">{children}</div>
    </div>
  );
}
