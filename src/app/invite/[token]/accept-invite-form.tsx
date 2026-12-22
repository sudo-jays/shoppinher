"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { acceptInviteAction, type ActionState } from "@/lib/auth/actions";
import { PASSWORD_MIN_LENGTH } from "@/lib/auth/password-policy";

export function AcceptInviteForm({
  token,
  email,
  fullName,
  mode = "invite",
}: {
  token: string;
  email: string;
  fullName: string;
  mode?: "invite" | "reset";
}) {
  const [state, formAction, isPending] = useActionState<ActionState | null, FormData>(
    acceptInviteAction,
    null,
  );
  const isReset = mode === "reset";

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="token" value={token} />

      <div className="rounded-xl border border-border bg-muted px-4 py-3">
        <p className="text-sm font-medium">{fullName}</p>
        <p className="text-sm text-muted-foreground">{email}</p>
      </div>

      {state?.error ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          {state.error}
        </p>
      ) : null}

      <div className="flex flex-col gap-2">
        <Label htmlFor="password">{isReset ? "New password" : "Create a password"}</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN_LENGTH}
          required
          className="h-11 text-base"
        />
        <p className="text-xs text-muted-foreground">
          At least {PASSWORD_MIN_LENGTH} characters. Use a strong password you don&apos;t reuse.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="confirmPassword">Confirm password</Label>
        <Input
          id="confirmPassword"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN_LENGTH}
          required
          className="h-11 text-base"
        />
      </div>

      <Button type="submit" size="lg" className="h-11 text-base" disabled={isPending}>
        {isPending
          ? isReset
            ? "Resetting password…"
            : "Setting password…"
          : isReset
            ? "Reset password & continue"
            : "Set password & continue"}
      </Button>
    </form>
  );
}
