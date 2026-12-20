import type { Metadata } from "next";
import { requireStaff } from "@/lib/auth/session";
import { selectBranch } from "@/lib/auth/actions";
import { SignOutButton } from "@/components/layout/sign-out-button";

export const metadata: Metadata = { title: "Choose branch" };

// Reads the session to decide what to render, so it renders per request.
export const instant = false;

export default async function SelectBranchPage({ searchParams }: PageProps<"/select-branch">) {
  const ctx = await requireStaff();
  const { next } = await searchParams;

  return (
    <main className="flex flex-1 items-center justify-center bg-muted/40 px-4 py-12">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center">
          <p className="text-muted-foreground">Hi {ctx.fullName || ctx.email}!</p>
          <h1 className="font-heading text-2xl font-semibold">Where are you working today?</h1>
        </div>

        {ctx.branches.length === 0 ? (
          <p className="rounded-lg bg-background p-4 text-center text-sm">
            You are not assigned to any branch yet. Please ask the owner.
          </p>
        ) : (
          <div className="space-y-3">
            {ctx.branches.map((branch) => (
              <form key={branch.id} action={selectBranch}>
                <input type="hidden" name="branchId" value={branch.id} />
                <input type="hidden" name="next" value={typeof next === "string" ? next : ""} />
                <button
                  type="submit"
                  className="flex min-h-16 w-full items-center justify-between rounded-xl bg-background px-5 py-4 text-left shadow-sm ring-1 ring-border transition hover:ring-primary active:scale-[0.99]"
                >
                  <span>
                    <span className="block text-lg font-semibold">{branch.name}</span>
                    <span className="block text-sm text-muted-foreground">{branch.code}</span>
                  </span>
                  <span aria-hidden className="text-2xl">→</span>
                </button>
              </form>
            ))}
          </div>
        )}

        <div className="text-center">
          <SignOutButton />
        </div>
      </div>
    </main>
  );
}
