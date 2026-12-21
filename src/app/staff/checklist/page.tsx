import Link from "next/link";
import { CheckCircle2, Circle, ClipboardCheck, Camera, RotateCcw } from "lucide-react";

import { BackButton } from "@/components/back-button";
import { PageNotice, firstParam } from "@/components/page-notice";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireWorkingBranch } from "@/lib/auth/session";
import { toggleChecklistItemAction } from "@/lib/checklists/actions";
import { loadStaffChecklist, type ChecklistItemView } from "@/lib/checklists/data";
import {
  CHECKLIST_SECTIONS,
  checklistAutoRuleLabel,
  checklistSectionLabel,
  safeChecklistLinkPath,
} from "@/lib/domain/checklists";
import { formatManilaDate, formatManilaDateTime } from "@/lib/domain/format";

export const instant = false;

const SMALL_BTN =
  "inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold transition-colors";
const PRIMARY_BTN = `${SMALL_BTN} bg-primary text-primary-foreground shadow-sm hover:bg-primary-hover disabled:opacity-50`;
const SECONDARY_BTN = `${SMALL_BTN} border border-border bg-background hover:bg-secondary`;

function ChecklistItemCard({ item }: { item: ChecklistItemView }) {
  const checked = Boolean(item.checkedAt);
  const autoLabel = checklistAutoRuleLabel(item.autoRule);
  const linkPath = safeChecklistLinkPath(item.linkPath);
  const formEncType = item.photoRequired ? "multipart/form-data" : undefined;

  return (
    <li
      className={
        checked
          ? "flex min-w-0 flex-col gap-3 rounded-2xl border border-success/30 bg-success/5 p-3.5 text-sm"
          : "flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-card p-3.5 text-sm shadow-sm"
      }
    >
      <div className="flex min-w-0 items-start gap-3">
        <span
          className={
            checked
              ? "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full text-success"
              : "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground"
          }
          aria-hidden="true"
        >
          {checked ? <CheckCircle2 className="size-6" /> : <Circle className="size-6" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="break-words font-semibold leading-snug">{item.title}</p>
          {item.helpText ? (
            <p className="mt-0.5 break-words text-xs text-muted-foreground">{item.helpText}</p>
          ) : null}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {item.autoChecked ? (
              <Badge variant="secondary" className="bg-success/15 text-success">
                Auto
              </Badge>
            ) : null}
            {item.photoRequired ? (
              <Badge variant="outline" className="gap-1">
                <Camera className="size-3" aria-hidden="true" />
                Photo required
              </Badge>
            ) : null}
            {autoLabel && !checked ? (
              <span className="text-[11px] text-muted-foreground">Auto: {autoLabel}</span>
            ) : null}
          </div>
          {checked ? (
            <p className="mt-1.5 break-words text-xs text-muted-foreground">
              {item.autoChecked
                ? `Auto-checked ${item.checkedAt ? formatManilaDateTime(item.checkedAt) : ""}`
                : `Checked ${item.checkedAt ? formatManilaDateTime(item.checkedAt) : ""}${
                    item.checkedByName ? ` by ${item.checkedByName}` : ""
                  }`}
            </p>
          ) : null}
          {item.photoPath ? (
            <Link
              href={`/api/files/${item.photoPath}`}
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-flex min-h-10 items-center gap-1 text-xs font-semibold text-brand-plum underline-offset-4 hover:underline"
            >
              <Camera className="size-3.5" aria-hidden="true" />
              View photo
            </Link>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {linkPath ? (
          <Link href={linkPath} className={`${SECONDARY_BTN} min-w-0`}>
            Open screen
          </Link>
        ) : null}

        {checked ? (
          item.autoChecked ? null : (
            <form action={toggleChecklistItemAction}>
              <input type="hidden" name="run_id" value={item.runId} />
              <input type="hidden" name="item_id" value={item.itemId} />
              <button type="submit" className={SECONDARY_BTN}>
                <RotateCcw className="size-4" aria-hidden="true" />
                Undo
              </button>
            </form>
          )
        ) : (
          <form
            action={toggleChecklistItemAction}
            encType={formEncType}
            className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center"
          >
            <input type="hidden" name="run_id" value={item.runId} />
            <input type="hidden" name="item_id" value={item.itemId} />
            {item.photoRequired ? (
              <input
                name="photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                required
                className="min-h-12 w-full min-w-0 rounded-xl border border-input bg-background px-3 py-2.5 text-sm text-foreground file:mr-3 file:rounded-lg file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-foreground"
              />
            ) : null}
            <button
              type="submit"
              className={`${item.photoRequired ? SECONDARY_BTN : PRIMARY_BTN} w-full sm:w-auto`}
            >
              {item.photoRequired ? "Complete with photo" : "Mark done"}
            </button>
          </form>
        )}
      </div>
    </li>
  );
}

export default async function StaffChecklistPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { staff, branch } = await requireWorkingBranch();
  const params = await searchParams;
  const data = await loadStaffChecklist(branch.id, staff.userId);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div>
        <BackButton href="/staff" label="Home" />
        <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
          Daily checklist
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {branch.code} · {branch.name} · {formatManilaDate(data.date)} — tick items as you go;
          auto items tick themselves when the day&apos;s work is done.
        </p>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      {data.runs.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-2">
            <p className="text-sm text-muted-foreground">
              No checklist templates match your role and branch yet. Ask an owner to set them up in
              the Admin portal.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardContent className="flex min-w-0 flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">Today&apos;s progress</p>
                <p className="font-heading text-2xl font-semibold">
                  {data.overallPct.toFixed(0)}%
                </p>
              </div>
              <div
                className="h-2.5 w-full overflow-hidden rounded-full bg-secondary"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(data.overallPct)}
              >
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{ width: `${Math.min(Math.max(data.overallPct, 0), 100)}%` }}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {data.checkedItems} of {data.totalItems} items done
              </p>
            </CardContent>
          </Card>

          {data.runs.map((run) => (
            <Card key={run.id} className="min-w-0">
              <CardHeader>
                <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
                  <span className="flex min-w-0 items-center gap-2">
                    <ClipboardCheck className="size-4 shrink-0 text-brand-plum" aria-hidden="true" />
                    <span className="break-words">{run.templateName}</span>
                  </span>
                  <span className="shrink-0 text-sm font-semibold text-brand-plum-strong">
                    {run.completedPct.toFixed(0)}%
                  </span>
                </CardTitle>
                <CardDescription>
                  {run.items.filter((item) => item.checkedAt).length} of {run.items.length} done
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {CHECKLIST_SECTIONS.map((section) => {
                  const items = run.items.filter((item) => item.section === section);
                  if (items.length === 0) return null;
                  return (
                    <section key={section} className="min-w-0">
                      <h2 className="text-sm font-semibold">{checklistSectionLabel(section)}</h2>
                      <ul className="mt-2 flex flex-col gap-2.5">
                        {items.map((item) => (
                          <ChecklistItemCard key={item.runItemId} item={item} />
                        ))}
                      </ul>
                    </section>
                  );
                })}
              </CardContent>
            </Card>
          ))}
        </>
      )}
    </div>
  );
}
