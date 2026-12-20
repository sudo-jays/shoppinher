import type { Metadata } from "next";
import { SignOutButton } from "@/components/layout/sign-out-button";

export const metadata: Metadata = { title: "No access yet" };

export default function NoAccessPage() {
  return (
    <main className="flex flex-1 items-center justify-center bg-muted/40 px-4 py-12">
      <div className="max-w-sm space-y-4 text-center">
        <h1 className="font-heading text-2xl font-semibold">No access yet</h1>
        <p className="text-muted-foreground">
          Your account is active but has no role. Please ask the owner to assign you a role and a branch.
        </p>
        <SignOutButton />
      </div>
    </main>
  );
}
