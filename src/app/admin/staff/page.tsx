import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireOwner } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { isStaffRole, ROLE_LABELS } from "@/lib/domain/access";
import { InviteStaffForm } from "./invite-staff-form";

export const instant = false;

interface StaffRow {
  user_id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  default_branch_id: string | null;
  roles: string[];
  branches: string[];
  pending_invite_expires: Date | string | null;
  has_password: boolean;
}

export default async function StaffPage() {
  await requireOwner();

  const [staffResult, branchesResult] = await Promise.all([
    query<StaffRow>(
      `select sp.user_id, sp.email, sp.full_name, sp.is_active, sp.default_branch_id,
              (sp.password_hash is not null) as has_password,
              coalesce(
                (select array_agg(sr.role order by sr.role) from staff_roles sr where sr.user_id = sp.user_id),
                '{}'
              ) as roles,
              coalesce(
                (select array_agg(b.code order by b.code)
                 from staff_branches sb join branches b on b.id = sb.branch_id
                 where sb.user_id = sp.user_id),
                '{}'
              ) as branches,
              (select max(si.expires_at) from staff_invites si
               where si.user_id = sp.user_id and si.used_at is null and si.expires_at > now()) as pending_invite_expires
       from staff_profiles sp
       order by sp.is_active desc, sp.full_name`,
    ),
    query<{ id: string; code: string; name: string }>(
      `select id, code, name from branches where is_active order by code`,
    ),
  ]);

  const staff = staffResult.rows;
  const branches = branchesResult.rows;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Staff &amp; access</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Invite staff by email, set roles and branches, and activate or deactivate accounts.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Invite a staff member</CardTitle>
        </CardHeader>
        <CardContent>
          {branches.length === 0 ? (
            <p className="text-sm text-destructive">
              No active branches found. Run the foundation migration before inviting staff.
            </p>
          ) : (
            <InviteStaffForm branches={branches} />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Staff accounts ({staff.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {staff.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No staff accounts yet. Use the form above to send the first invite.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-2 py-2 font-medium">Name</th>
                    <th className="px-2 py-2 font-medium">Roles</th>
                    <th className="px-2 py-2 font-medium">Branches</th>
                    <th className="px-2 py-2 font-medium">Status</th>
                    <th className="px-2 py-2 font-medium">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {staff.map((member) => (
                    <tr key={member.user_id} className="border-b border-border/70 last:border-0">
                      <td className="px-2 py-3">
                        <p className="font-medium">{member.full_name}</p>
                        <p className="text-xs text-muted-foreground">{member.email}</p>
                      </td>
                      <td className="px-2 py-3">
                        <div className="flex flex-wrap gap-1">
                          {member.roles.filter(isStaffRole).map((role) => (
                            <Badge key={role} variant="secondary">
                              {ROLE_LABELS[role]}
                            </Badge>
                          ))}
                        </div>
                      </td>
                      <td className="px-2 py-3 font-mono text-xs">
                        {member.branches.join(", ") || "—"}
                      </td>
                      <td className="px-2 py-3">
                        {!member.is_active ? (
                          <Badge variant="outline">Inactive</Badge>
                        ) : !member.has_password ? (
                          <Badge variant="outline">Invite pending</Badge>
                        ) : (
                          <Badge variant="secondary">Active</Badge>
                        )}
                      </td>
                      <td className="px-2 py-3 text-right">
                        <Link
                          href={`/admin/staff/${member.user_id}`}
                          className="text-sm font-medium text-brand-plum underline-offset-4 hover:underline"
                        >
                          Edit
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
