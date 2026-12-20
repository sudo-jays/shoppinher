import { requireWorkingBranch } from "@/lib/auth/session";

export const instant = false;

export default async function PrintPage() {
  const { branch } = await requireWorkingBranch();
  return (
    <main className="mx-auto flex max-w-lg flex-col gap-3 px-4 py-10">
      <h1 className="font-heading text-2xl font-semibold">Print center</h1>
      <p className="text-sm text-muted-foreground">
        Print routes for {branch.code} will be available with tags, receipts and forms in the
        core operations milestone.
      </p>
    </main>
  );
}
