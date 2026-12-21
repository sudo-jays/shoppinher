import Link from "next/link";
import { CheckCircle2, ClipboardCheck } from "lucide-react";

import { BackButton } from "@/components/back-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireOwner, requireWorkingBranch } from "@/lib/auth/session";
import { loadChecklistBoard } from "@/lib/checklists/data";
import { getManilaToday } from "@/lib/db/manila";
import { checklistSectionLabel } from "@/lib/domain/checklists";
import { isValidIsoDate } from "@/lib/domain/format";

export const instant = false;

const FIELD =
  "min-h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-sm text-foreground";

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function ChecklistBoardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const staff = await requireOwner();
  const { branch: workingBranch } = await requireWorkingBranch();
  const params = await searchParams;
  const branches = staff.branches.filter((branch) => branch.isActive);

  const branchParam = firstParam(params.branch);
  const selectedBranch =
    branches.find((branch) => branch.id === branchParam) ?? workingBranch;
  const today = await getManilaToday();
  const dateParam = firstParam(params.date);
  const selectedDate = isValidIsoDate(dateParam) ? dateParam : today;

  const rows = await loadChecklistBoard(selectedBranch.id, selectedDate);
  const staffWithRuns = rows.filter((row) => row.runs.length > 0).length;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div>
        <BackButton href="/admin/checklists" label="Checklists" />
        <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
          Checklist board
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {selectedBranch.code} · {selectedBranch.name} — completion and unticked items per staff
          member.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Branch &amp; date</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            method="get"
            action="/admin/checklists/board"
            className="grid min-w-0 gap-3 sm:grid-cols-3 lg:items-end"
          >
            <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
              Branch
              <select name="branch" defaultValue={selectedBranch.id} className={FIELD}>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.code} · {branch.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
              Date
              <input name="date" type="date" defaultValue={selectedDate} className={FIELD} />
            </label>
            <button
              type="submit"
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary-hover"
            >
              Show checklist board
            </button>
          </form>
        </CardContent>
      </Card>

      {rows.length === 0 ? (
        <Card>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              No active staff assigned to {selectedBranch.code} yet.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {staffWithRuns} of {rows.length} staff have opened a checklist for this date.
          </p>
          <div className="grid min-w-0 gap-4 lg:grid-cols-2">
            {rows.map((row) => (
              <Card key={row.userId} className="min-w-0">
                <CardHeader>
                  <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
                    <span className="flex min-w-0 items-center gap-2">
                      <ClipboardCheck
                        className="size-4 shrink-0 text-brand-plum"
                        aria-hidden="true"
                      />
                      <span className="break-words">{row.fullName}</span>
                    </span>
                  </CardTitle>
                  <CardDescription>
                    {row.runs.length === 0
                      ? "Checklist not opened yet for this date"
                      : `${row.runs.length} checklist${row.runs.length === 1 ? "" : "s"}`}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  {row.runs.length === 0 ? (
                    <p className="rounded-2xl border border-border bg-background p-3 text-sm text-muted-foreground">
                      No checklist runs generated yet.
                    </p>
                  ) : (
                    row.runs.map((run) => (
                      <div
                        key={run.id}
                        className="min-w-0 rounded-2xl border border-border bg-background p-3.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="break-words text-sm font-semibold">{run.templateName}</p>
                          <Badge
                            variant="secondary"
                            className={
                              run.completedPct >= 100
                                ? "bg-success/10 text-success"
                                : "bg-warning/10 text-warning"
                            }
                          >
                            {run.completedPct.toFixed(0)}%
                          </Badge>
                        </div>
                        <div
                          className="mt-2 h-2 w-full overflow-hidden rounded-full bg-secondary"
                          role="progressbar"
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={Math.round(run.completedPct)}
                        >
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${Math.min(Math.max(run.completedPct, 0), 100)}%` }}
                          />
                        </div>
                        {run.unticked.length === 0 ? (
                          <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-success">
                            <CheckCircle2 className="size-4" aria-hidden="true" />
                            All items checked
                          </p>
                        ) : (
                          <div className="mt-2">
                            <p className="text-xs font-semibold text-muted-foreground">
                              Unticked ({run.unticked.length})
                            </p>
                            <ul className="mt-1.5 flex flex-col gap-1.5">
                              {run.unticked.map((item, index) => (
                                <li
                                  key={`${run.id}-${index}`}
                                  className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs"
                                >
                                  <Badge variant="outline">
                                    {checklistSectionLabel(item.section)}
                                  </Badge>
                                  <span className="break-words">{item.title}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      <p className="text-xs text-muted-foreground">
        Looking for templates?{" "}
        <Link
          href="/admin/checklists"
          className="font-semibold text-brand-plum underline-offset-4 hover:underline"
        >
          Manage checklist templates
        </Link>
        .
      </p>
    </div>
  );
}
