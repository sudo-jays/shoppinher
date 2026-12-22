"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createInviteForStaffAction,
  updateStaffAction,
  type ActionState,
  type InviteState,
} from "@/lib/auth/actions";
import { ROLE_LABELS, STAFF_ROLES, type StaffRole } from "@/lib/domain/access";

interface BranchOption {
  id: string;
  code: string;
  name: string;
}

export function StaffEditForm({
  userId,
  email,
  fullName,
  isActive,
  selectedRoles,
  branches,
  selectedBranchIds,
  defaultBranchId,
}: {
  userId: string;
  email: string;
  fullName: string;
  isActive: boolean;
  selectedRoles: StaffRole[];
  branches: BranchOption[];
  selectedBranchIds: string[];
  defaultBranchId: string | null;
}) {
  const [state, formAction, isPending] = useActionState<ActionState | null, FormData>(
    updateStaffAction,
    null,
  );
  const fallbackDefault =
    defaultBranchId && selectedBranchIds.includes(defaultBranchId)
      ? defaultBranchId
      : (selectedBranchIds[0] ?? branches[0]?.id ?? "");

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="userId" value={userId} />

      {state?.error ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          {state.error}
        </p>
      ) : null}
      {state?.ok ? (
        <p
          role="status"
          className="rounded-lg border border-success/30 bg-success/5 px-3 py-2 text-sm text-success"
        >
          Changes saved.
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="staff-fullName">Full name</Label>
          <Input
            id="staff-fullName"
            name="fullName"
            defaultValue={fullName}
            required
            className="h-10"
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label>Email</Label>
          <p className="flex h-10 items-center rounded-lg border border-border bg-muted px-3 text-sm text-muted-foreground">
            {email}
          </p>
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
                defaultChecked={selectedRoles.includes(role)}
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
                defaultChecked={selectedBranchIds.includes(branch.id)}
                className="size-4 accent-primary"
              />
              {branch.code} · {branch.name}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="staff-defaultBranch">Default branch</Label>
          <select
            id="staff-defaultBranch"
            name="defaultBranch"
            defaultValue={fallbackDefault}
            className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
          >
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.code} · {branch.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-end pb-2">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              name="isActive"
              defaultChecked={isActive}
              className="size-4 accent-primary"
            />
            Account active
          </label>
        </div>
      </div>

      <div>
        <Button type="submit" disabled={isPending}>
          {isPending ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}

export function ReissueInviteForm({ userId, accepted }: { userId: string; accepted: boolean }) {
  const [state, formAction, isPending] = useActionState<InviteState | null, FormData>(
    createInviteForStaffAction,
    null,
  );

  return (
    <div className="flex flex-col gap-3">
      <form action={formAction}>
        <input type="hidden" name="userId" value={userId} />
        <Button type="submit" variant={accepted ? "default" : "outline"} disabled={isPending}>
          {isPending
            ? accepted
              ? "Creating reset link…"
              : "Creating link…"
            : accepted
              ? "Create password reset link"
              : "Create new invite link"}
        </Button>
      </form>
      {state?.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : null}
      {state?.inviteUrl ? (
        <div className="rounded-xl border border-success/30 bg-success/5 p-4">
          <p className="text-sm font-medium text-success">
            {accepted ? "Password reset link ready" : "New invite link ready"}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Single-use link. Share it manually; it expires{" "}
            {state.expiresAt
              ? new Date(state.expiresAt).toLocaleString("en-PH", {
                  timeZone: "Asia/Manila",
                })
              : "soon"}
            .
          </p>
          <input
            readOnly
            value={state.inviteUrl}
            aria-label={accepted ? "Password reset link" : "Invite link"}
            onFocus={(event) => event.currentTarget.select()}
            className="mt-2 w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs"
          />
        </div>
      ) : null}
    </div>
  );
}
