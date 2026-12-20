"use client";

import { useActionState } from "react";
import { updateStaffAction, type StaffFormState } from "./actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ROLE_LABELS, STAFF_ROLES, type StaffRole } from "@/lib/domain/roles";

type BranchOption = { id: string; code: string; name: string; isActive: boolean };

type StaffMemberCardProps = {
  member: {
    userId: string;
    email: string;
    fullName: string;
    mobile: string;
    isActive: boolean;
    roles: StaffRole[];
    branchIds: string[];
    isSelf: boolean;
  };
  branches: BranchOption[];
};

export function StaffMemberCard({ member, branches }: StaffMemberCardProps) {
  const [state, formAction, pending] = useActionState<StaffFormState, FormData>(
    updateStaffAction,
    {},
  );

  return (
    <Card>
      <CardHeader className="gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>{member.fullName || "Unnamed staff"}</CardTitle>
          {member.isSelf ? <Badge variant="outline">You</Badge> : null}
          <Badge variant={member.isActive ? "secondary" : "destructive"}>
            {member.isActive ? "Active" : "Inactive"}
          </Badge>
        </div>
        <p className="text-sm text-muted-foreground">{member.email || "Email unavailable"}</p>
      </CardHeader>
      <CardContent>
        <form action={formAction} className="space-y-4">
          <input type="hidden" name="userId" value={member.userId} />

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor={`name-${member.userId}`}>Full name</Label>
              <Input
                id={`name-${member.userId}`}
                name="fullName"
                defaultValue={member.fullName}
                required
                className="h-10"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`mobile-${member.userId}`}>Mobile</Label>
              <Input
                id={`mobile-${member.userId}`}
                name="mobile"
                type="tel"
                defaultValue={member.mobile}
                className="h-10"
              />
            </div>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Roles</legend>
            <div className="flex flex-wrap gap-4">
              {STAFF_ROLES.map((role) => (
                <Label
                  key={role}
                  htmlFor={`role-${member.userId}-${role}`}
                  className="font-normal"
                >
                  <input
                    id={`role-${member.userId}-${role}`}
                    type="checkbox"
                    name="roles"
                    value={role}
                    defaultChecked={member.roles.includes(role)}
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
                <Label
                  key={branch.id}
                  htmlFor={`branch-${member.userId}-${branch.id}`}
                  className="font-normal"
                >
                  <input
                    id={`branch-${member.userId}-${branch.id}`}
                    type="checkbox"
                    name="branchIds"
                    value={branch.id}
                    defaultChecked={member.branchIds.includes(branch.id)}
                    className="size-4 accent-primary"
                  />
                  {branch.code} – {branch.name}
                  {branch.isActive ? "" : " (inactive)"}
                </Label>
              ))}
            </div>
          </fieldset>

          <Label htmlFor={`active-${member.userId}`} className="font-normal">
            <input
              id={`active-${member.userId}`}
              type="checkbox"
              name="isActive"
              defaultChecked={member.isActive}
              className="size-4 accent-primary"
            />
            Account is active
          </Label>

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
            {pending ? "Saving…" : "Save changes"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
