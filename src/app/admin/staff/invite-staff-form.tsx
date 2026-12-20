"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { inviteStaffAction, type InviteState } from "@/lib/auth/actions";
import { ROLE_LABELS, STAFF_ROLES } from "@/lib/domain/access";

interface BranchOption {
  id: string;
  code: string;
  name: string;
}

export function InviteStaffForm({ branches }: { branches: BranchOption[] }) {
  const [state, formAction, isPending] = useActionState<InviteState | null, FormData>(
    inviteStaffAction,
    null,
  );
  const defaultBranch = branches[0]?.id ?? "";

  return (
    <div className="flex flex-col gap-4">
      <form action={formAction} className="flex flex-col gap-4">
        {state?.error ? (
          <p
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
          >
            {state.error}
          </p>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="invite-fullName">Full name</Label>
            <Input id="invite-fullName" name="fullName" required className="h-10" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="invite-email">Email</Label>
            <Input id="invite-email" name="email" type="email" required className="h-10" />
          </div>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium">Roles</legend>
          <div className="flex flex-wrap gap-3">
            {STAFF_ROLES.map((role) => (
              <label key={role} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="roles"
                  value={role}
                  className="size-4 accent-primary"
                />
                {ROLE_LABELS[role]}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium">Branches</legend>
          <div className="flex flex-wrap gap-3">
            {branches.map((branch) => (
              <label key={branch.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="branches"
                  value={branch.id}
                  defaultChecked={branch.id === defaultBranch}
                  className="size-4 accent-primary"
                />
                {branch.code} · {branch.name}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-col gap-2 sm:max-w-xs">
          <Label htmlFor="invite-defaultBranch">Default branch</Label>
          <select
            id="invite-defaultBranch"
            name="defaultBranch"
            defaultValue={defaultBranch}
            className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
          >
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.code} · {branch.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <Button type="submit" disabled={isPending || branches.length === 0}>
            {isPending ? "Creating invite…" : "Create invite"}
          </Button>
        </div>
      </form>

      {state?.inviteUrl ? (
        <div className="rounded-xl border border-success/30 bg-success/5 p-4">
          <p className="text-sm font-medium text-success">
            Invite created for {state.invitedEmail}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Share this single-use link (expires{" "}
            {new Date(state.expiresAt ?? "").toLocaleString("en-PH", {
              timeZone: "Asia/Manila",
            })}
            ). Email sending is not configured yet, so copy it manually.
          </p>
          <input
            readOnly
            value={state.inviteUrl}
            aria-label="Invite link"
            onFocus={(event) => event.currentTarget.select()}
            className="mt-2 w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs"
          />
        </div>
      ) : null}
    </div>
  );
}
