"use client";

import { useActionState, useEffect, useRef } from "react";
import { inviteStaffAction, type StaffFormState } from "./actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ROLE_LABELS, STAFF_ROLES } from "@/lib/domain/roles";

type BranchOption = { id: string; code: string; name: string; isActive: boolean };

export function InviteStaffForm({ branches }: { branches: BranchOption[] }) {
  const [state, formAction, pending] = useActionState<StaffFormState, FormData>(
    inviteStaffAction,
    {},
  );
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.success) formRef.current?.reset();
  }, [state.success]);

  const defaultBranchId = branches.length === 1 ? branches[0].id : undefined;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Invite staff</CardTitle>
        <CardDescription>
          Send an email invite, then the new staff member sets their own password.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form ref={formRef} action={formAction} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="invite-email">Email</Label>
              <Input
                id="invite-email"
                name="email"
                type="email"
                autoComplete="off"
                required
                className="h-10"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-name">Full name</Label>
              <Input id="invite-name" name="fullName" required className="h-10" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-mobile">Mobile (optional)</Label>
              <Input id="invite-mobile" name="mobile" type="tel" className="h-10" />
            </div>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Roles</legend>
            <div className="flex flex-wrap gap-4">
              {STAFF_ROLES.map((role) => (
                <Label key={role} htmlFor={`invite-role-${role}`} className="font-normal">
                  <input
                    id={`invite-role-${role}`}
                    type="checkbox"
                    name="roles"
                    value={role}
                    className="size-4 accent-primary"
                  />
                  {ROLE_LABELS[role]}
                </Label>
              ))}
            </div>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Branches</legend>
            <div className="flex flex-wrap gap-4">
              {branches.map((branch) => (
                <Label key={branch.id} htmlFor={`invite-branch-${branch.id}`} className="font-normal">
                  <input
                    id={`invite-branch-${branch.id}`}
                    type="checkbox"
                    name="branchIds"
                    value={branch.id}
                    defaultChecked={branch.id === defaultBranchId}
                    className="size-4 accent-primary"
                  />
                  {branch.code} – {branch.name}
                  {branch.isActive ? "" : " (inactive)"}
                </Label>
              ))}
            </div>
          </fieldset>

          {state.error ? (
            <p role="alert" className="text-sm text-destructive">
              {state.error}
            </p>
          ) : null}
          {state.success ? (
            <p role="status" className="text-sm text-emerald-700">
              {state.success}
            </p>
          ) : null}

          <Button type="submit" disabled={pending} className="h-10">
            {pending ? "Sending invite…" : "Send invite"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
