import { BackButton } from "@/components/back-button";
import { notFound } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireOwner } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import { isStaffRole, type StaffRole } from "@/lib/domain/access";
import { ReissueInviteForm, StaffEditForm } from "../staff-edit-form";

export const instant = false;

interface ProfileRow {
  user_id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  default_branch_id: string | null;
  password_hash: string | null;
}

export default async function StaffDetailPage({
  params,
}: {
  params: Promise<{ userId: string }>;
}) {
  await requireOwner();
  const { userId } = await params;

  const [profileResult, rolesResult, branchesResult, allBranchesResult, invitesResult] =
    await Promise.all([
      query<ProfileRow>(
        `select user_id, email, full_name, is_active, default_branch_id, password_hash
         from staff_profiles where user_id = $1`,
        [userId],
      ),
      query<{ role: string }>(`select role from staff_roles where user_id = $1`, [userId]),
      query<{ branch_id: string }>(
        `select sb.branch_id
         from staff_branches sb join branches b on b.id = sb.branch_id
         where sb.user_id = $1 and b.is_active`,
        [userId],
      ),
      query<{ id: string; code: string; name: string }>(
        `select id, code, name from branches where is_active order by code`,
      ),
      query<{
        id: string;
        expires_at: Date | string;
        created_at: Date | string;
      }>(
        `select id, expires_at, created_at
         from staff_invites
         where user_id = $1 and used_at is null and expires_at > now()
         order by created_at desc limit 1`,
        [userId],
      ),
    ]);

  const profile = profileResult.rows[0];
  if (!profile) notFound();

  const roles = rolesResult.rows.map((row) => row.role).filter(isStaffRole) as StaffRole[];
  const selectedBranchIds = branchesResult.rows.map((row) => row.branch_id);
  const allBranches = allBranchesResult.rows;
  const pendingInvite = invitesResult.rows[0] ?? null;
  const accepted = profile.password_hash !== null;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <BackButton href="/admin/staff" label="Staff & access" />
        <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight">
          {profile.full_name}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{profile.email}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Role, branches &amp; status</CardTitle>
        </CardHeader>
        <CardContent>
          <StaffEditForm
            userId={profile.user_id}
            email={profile.email}
            fullName={profile.full_name}
            isActive={profile.is_active}
            selectedRoles={roles}
            branches={allBranches}
            selectedBranchIds={selectedBranchIds}
            defaultBranchId={profile.default_branch_id}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{accepted ? "Password reset" : "Invite status"}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {accepted ? (
            <>
              <p className="text-muted-foreground">
                This staff member can sign in. To reset their password, create a single-use reset
                link and share it with them; opening the link lets them set a new password and
                signs out all existing sessions.
              </p>
              <ReissueInviteForm userId={profile.user_id} accepted />
            </>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <Badge variant="outline">Invite pending</Badge>
                {pendingInvite ? (
                  <span className="text-xs text-muted-foreground">
                    Expires{" "}
                    {new Date(pendingInvite.expires_at).toLocaleString("en-PH", {
                      timeZone: "Asia/Manila",
                    })}
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">No active invite link</span>
                )}
              </div>
              <p className="text-muted-foreground">
                The staff member must open an invite link and set a password before they can sign
                in. If the link expired, create a new one below.
              </p>
              <ReissueInviteForm userId={profile.user_id} accepted={false} />
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
