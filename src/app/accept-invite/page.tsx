import type { Metadata } from "next";
import { Card, CardContent } from "@/components/ui/card";
import { AcceptInviteForm } from "./accept-invite-form";

export const metadata: Metadata = { title: "Accept staff invite" };
export const instant = false;

export default async function AcceptInvitePage({ searchParams }: PageProps<"/accept-invite">) {
  const { token } = await searchParams;
  const inviteToken = typeof token === "string" ? token : "";

  return (
    <main className="flex flex-1 items-center justify-center bg-muted/40 px-4 py-12">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center">
          <h1 className="font-heading text-3xl font-semibold">Set your password</h1>
          <p className="text-muted-foreground">Finish setting up your Shoppinher staff account.</p>
        </div>
        {inviteToken ? (
          <AcceptInviteForm token={inviteToken} />
        ) : (
          <Card>
            <CardContent className="space-y-3 text-center">
              <p role="alert" className="text-sm text-destructive">
                This invite link is missing its token. Ask the owner to send a new invite.
              </p>
            </CardContent>
          </Card>
        )}
      </div>
    </main>
  );
}
