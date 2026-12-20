import Link from "next/link";
import { requireWorkingBranch } from "@/lib/auth/session";
import { SignOutButton } from "@/components/layout/sign-out-button";

// Auth gate: renders per request (docs/DESIGN.md §12, AGENTS.md conventions).
export const instant = false;

export default async function StaffLayout({ children }: LayoutProps<"/staff">) {
  const ctx = await requireWorkingBranch();

  return (
    <div className="mx-auto flex min-h-full w-full max-w-md flex-1 flex-col bg-background">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b bg-background/95 px-4 py-3 backdrop-blur">
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold">📍 {ctx.branch.name}</p>
          <p className="truncate text-sm text-muted-foreground">{ctx.fullName || ctx.email}</p>
        </div>
        <Link href="/select-branch" className="rounded-lg px-3 py-2 text-sm font-medium hover:bg-muted">
          Switch
        </Link>
        <SignOutButton className="h-10" />
      </header>
      <main className="flex-1 px-4 py-5">{children}</main>
    </div>
  );
}
