import type { Metadata } from "next";
import Link from "next/link";
import { requireOwner } from "@/lib/auth/session";
import { getStaffDirectory } from "@/lib/admin/staff-data";
import { buttonVariants } from "@/components/ui/button";
import { InviteStaffForm } from "./invite-staff-form";
import { StaffMemberCard } from "./staff-member-card";

export const metadata: Metadata = { title: "Staff" };
export const instant = false;

export default async function StaffPage() {
  await requireOwner();
  const { members, branches, warning } = await getStaffDirectory();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold">Staff</h1>
          <p className="text-muted-foreground">
            Invite staff and manage their roles, branches and active status.
          </p>
        </div>
        <Link href="/admin" className={buttonVariants({ variant: "outline" })}>
          Back to back office
        </Link>
      </div>

      {warning ? (
        <p role="alert" className="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {warning}
        </p>
      ) : null}

      <InviteStaffForm branches={branches} />

      <div className="space-y-4">
        <h2 className="font-heading text-lg font-semibold">Staff accounts ({members.length})</h2>
        {members.length === 0 ? (
          <p className="rounded-lg bg-background p-4 text-sm text-muted-foreground">
            No staff accounts yet.
          </p>
        ) : (
          members.map((member) => (
            <StaffMemberCard
              key={[
                member.userId,
                member.fullName,
                member.mobile,
                member.roles.join(","),
                member.branchIds.join(","),
                String(member.isActive),
              ].join(":")}
              member={member}
              branches={branches}
            />
          ))
        )}
      </div>
    </div>
  );
}
