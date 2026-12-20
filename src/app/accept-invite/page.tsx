import type { Metadata } from "next";
import { AcceptInviteForm } from "./accept-invite-form";

export const metadata: Metadata = { title: "Accept staff invite" };

export default function AcceptInvitePage() {
  return (
    <main className="flex flex-1 items-center justify-center bg-muted/40 px-4 py-12">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center">
          <h1 className="font-heading text-3xl font-semibold">Set your password</h1>
          <p className="text-muted-foreground">Finish setting up your Shoppinher staff account.</p>
        </div>
        <AcceptInviteForm />
      </div>
    </main>
  );
}
