import Link from "next/link";
import { MapPin, ScrollText, Users } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireWorkingBranch } from "@/lib/auth/session";
import { canViewAudit, ROLE_LABELS } from "@/lib/domain/access";

export const instant = false;

export default async function AdminHomePage() {
  const { staff, branch } = await requireWorkingBranch();
  const isOwner = canViewAudit(staff.roles);

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          Welcome, {staff.fullName.split(" ")[0]}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          You&apos;re working at {branch.name} ({branch.code}). Use Staff &amp; access to invite
          staff and assign roles or branches.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <MapPin className="size-4 text-brand-plum" aria-hidden="true" />
              Working branch
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <p className="font-medium">{branch.name}</p>
            <p className="font-mono text-xs text-muted-foreground">{branch.code}</p>
            <Link
              href="/select-branch"
              className="mt-3 inline-block text-sm text-brand-plum underline-offset-4 hover:underline"
            >
              Switch branch
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Your access</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <p className="font-medium">
              {staff.roles.map((role) => ROLE_LABELS[role]).join(" · ")}
            </p>
            <p className="mt-1 text-muted-foreground">{staff.email}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {staff.branches
                .filter((b) => b.isActive)
                .map((b) => b.code)
                .join(", ") || "No branches"}
            </p>
          </CardContent>
        </Card>

        {isOwner ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Owner tools</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm">
              <Link
                href="/admin/staff"
                className="flex items-center gap-2 text-brand-plum underline-offset-4 hover:underline"
              >
                <Users className="size-4" aria-hidden="true" />
                Staff &amp; access
              </Link>
              <Link
                href="/admin/audit"
                className="flex items-center gap-2 text-brand-plum underline-offset-4 hover:underline"
              >
                <ScrollText className="size-4" aria-hidden="true" />
                Audit log
              </Link>
            </CardContent>
          </Card>
        ) : null}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Coming next</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Catalog, orders, payments, production and reports arrive in the next milestones. The
          staff mobile portal is available at{" "}
          <Link href="/staff" className="text-brand-plum underline-offset-4 hover:underline">
            /staff
          </Link>
          .
        </CardContent>
      </Card>
    </div>
  );
}
