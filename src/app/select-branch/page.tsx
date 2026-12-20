import Link from "next/link";
import { MapPin } from "lucide-react";

import { Button } from "@/components/ui/button";
import { logoutAction, selectBranchAction } from "@/lib/auth/actions";
import { requireStaff } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/domain/access";

export const instant = false;

export default async function SelectBranchPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const staff = await requireStaff();
  const params = await searchParams;
  const activeBranches = staff.branches.filter((branch) => branch.isActive);

  return (
    <main className="flex flex-1 flex-col bg-surface">
      <header className="border-b border-border bg-background">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{staff.fullName}</p>
            <p className="truncate text-xs text-muted-foreground">
              {staff.roles.map((role) => ROLE_LABELS[role]).join(" · ") || "No role"}
            </p>
          </div>
          <form action={logoutAction}>
            <Button type="submit" variant="outline" size="lg" className="h-11 px-4">
              Sign out
            </Button>
          </form>
        </div>
      </header>

      <section className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-4 py-8 sm:px-6">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          Where are you working today?
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Orders and records you create will be stamped with this branch.
        </p>

        {params.error === "invalid_branch" ? (
          <p
            role="alert"
            className="mt-4 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
          >
            That branch is not available for your account. Pick another one.
          </p>
        ) : null}

        {activeBranches.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-border bg-card p-6 text-center">
            <p className="font-medium">No active branches assigned</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Ask an owner to assign you to a branch, then sign in again.
            </p>
          </div>
        ) : (
          <form action={selectBranchAction} className="mt-6 flex flex-col gap-3">
            {activeBranches.map((branch) => {
              const isDefault = branch.id === staff.defaultBranchId;
              return (
                <label
                  key={branch.id}
                  className="flex min-h-[64px] cursor-pointer items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-sm transition-colors has-[:checked]:border-primary has-[:checked]:bg-primary/5"
                >
                  <input
                    type="radio"
                    name="branchId"
                    value={branch.id}
                    defaultChecked={isDefault}
                    required
                    className="size-5 accent-primary"
                  />
                  <span className="rounded-lg bg-secondary p-2 text-brand-plum">
                    <MapPin className="size-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{branch.name}</span>
                    <span className="block font-mono text-xs text-muted-foreground">
                      {branch.code}
                    </span>
                  </span>
                  {isDefault ? (
                    <span className="rounded-full bg-secondary px-2 py-0.5 text-xs text-muted-foreground">
                      Default
                    </span>
                  ) : null}
                </label>
              );
            })}
            <Button type="submit" size="lg" className="mt-2 h-12 text-base">
              Continue
            </Button>
          </form>
        )}

        <div className="mt-6 text-center text-sm">
          <Link href="/" className="text-brand-plum underline-offset-4 hover:underline">
            ← Back to storefront
          </Link>
        </div>
      </section>
    </main>
  );
}
