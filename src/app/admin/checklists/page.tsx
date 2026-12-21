import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  ClipboardCheck,
  Image as ImageIcon,
  Plus,
  Trash2,
} from "lucide-react";

import { BackButton } from "@/components/back-button";
import { PageNotice, firstParam } from "@/components/page-notice";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAdminPortal } from "@/lib/auth/session";
import {
  addChecklistItemAction,
  createChecklistTemplateAction,
  deleteChecklistItemAction,
  deleteChecklistTemplateAction,
  toggleChecklistTemplateAction,
  updateChecklistItemAction,
  updateChecklistTemplateAction,
} from "@/lib/checklists/actions";
import { loadChecklistTemplates, type ChecklistItemEdit } from "@/lib/checklists/data";
import {
  canManageChecklists,
  canViewAudit,
  ROLE_LABELS,
  STAFF_ROLES,
} from "@/lib/domain/access";
import {
  CHECKLIST_AUTO_RULES,
  CHECKLIST_AUTO_RULE_LABELS,
  CHECKLIST_SECTIONS,
  CHECKLIST_SECTION_LABELS,
  checklistAutoRuleLabel,
  checklistSectionLabel,
} from "@/lib/domain/checklists";

export const instant = false;

const FIELD =
  "min-h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30";
const LABEL = "flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground";
const PRIMARY_BTN =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary-hover";
const SECONDARY_BTN =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-secondary";
const DANGER_BTN =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-destructive/30 bg-destructive/10 px-4 text-sm font-semibold text-destructive hover:bg-destructive/20";

function ItemFields({ item }: { item?: ChecklistItemEdit }) {
  return (
    <>
      <label className={LABEL}>
        Section *
        <select name="section" defaultValue={item?.section ?? "opening"} required className={FIELD}>
          {CHECKLIST_SECTIONS.map((section) => (
            <option key={section} value={section}>
              {CHECKLIST_SECTION_LABELS[section]}
            </option>
          ))}
        </select>
      </label>
      <label className={LABEL}>
        Title *
        <input name="title" defaultValue={item?.title ?? ""} required className={FIELD} />
      </label>
      <label className={LABEL}>
        Help text
        <input name="help_text" defaultValue={item?.helpText ?? ""} className={FIELD} />
      </label>
      <label className={LABEL}>
        Link path (optional internal screen)
        <input
          name="link_path"
          defaultValue={item?.linkPath ?? ""}
          placeholder="/staff/cash/drawer"
          className={`${FIELD} font-mono`}
        />
      </label>
      <label className={LABEL}>
        Auto-check rule
        <select name="auto_rule" defaultValue={item?.autoRule ?? ""} className={FIELD}>
          <option value="">None (manual tick only)</option>
          {CHECKLIST_AUTO_RULES.map((rule) => (
            <option key={rule} value={rule}>
              {CHECKLIST_AUTO_RULE_LABELS[rule]}
            </option>
          ))}
        </select>
      </label>
      <div className="grid min-w-0 grid-cols-2 gap-2">
        <label className={LABEL}>
          Sort order
          <input
            name="sort_order"
            type="number"
            min="0"
            step="1"
            defaultValue={item?.sortOrder ?? 0}
            className={FIELD}
          />
        </label>
        <label className="flex min-h-11 min-w-0 items-center gap-2 self-end rounded-xl border border-border bg-background px-3 text-sm font-medium">
          <input
            type="checkbox"
            name="photo_required"
            defaultChecked={item?.photoRequired ?? false}
            className="size-4 accent-primary"
          />
          Photo required
        </label>
      </div>
    </>
  );
}

export default async function AdminChecklistsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const staff = await requireAdminPortal();
  if (!canManageChecklists(staff.roles)) redirect("/admin");
  const isOwner = canViewAudit(staff.roles);
  const params = await searchParams;
  const templates = await loadChecklistTemplates();
  const branches = staff.branches.filter((branch) => branch.isActive);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <BackButton href="/admin" label="Admin" />
          <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight lg:text-3xl">
            Checklists
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Templates per role and branch, with optional auto-check rules. Daily runs are generated
            when a staff member first opens their checklist.
          </p>
        </div>
        {isOwner ? (
          <Link
            href="/admin/checklists/board"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary-hover"
          >
            Checklist board
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        ) : null}
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Plus className="size-4 text-brand-plum" aria-hidden="true" />
            New checklist template
          </CardTitle>
          <CardDescription>
            Choose a role; leave branch blank to apply to all branches.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            action={createChecklistTemplateAction}
            className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end"
          >
            <label className={LABEL}>
              Template name *
              <input name="name" required placeholder="e.g. Cashier Daily Checklist" className={FIELD} />
            </label>
            <label className={LABEL}>
              Role *
              <select name="role" required defaultValue="cashier" className={FIELD}>
                {STAFF_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {ROLE_LABELS[role]}
                  </option>
                ))}
              </select>
            </label>
            <label className={LABEL}>
              Branch
              <select name="branch_id" defaultValue="" className={FIELD}>
                <option value="">All branches</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.code} · {branch.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className={PRIMARY_BTN}>
              Create template
            </button>
          </form>
        </CardContent>
      </Card>

      {templates.length === 0 ? (
        <Card>
          <CardContent>
            <p className="text-sm text-muted-foreground">No checklist templates yet.</p>
          </CardContent>
        </Card>
      ) : (
        templates.map((template) => (
          <Card key={template.id} className="min-w-0">
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                    <ClipboardCheck className="size-4 shrink-0 text-brand-plum" aria-hidden="true" />
                    <span className="break-words">{template.name}</span>
                    <Badge variant="secondary">{ROLE_LABELS[template.role as keyof typeof ROLE_LABELS] ?? template.role}</Badge>
                    <Badge variant="outline">{template.branchCode ?? "All branches"}</Badge>
                    {template.isActive ? (
                      <Badge variant="secondary" className="bg-success/10 text-success">
                        Active
                      </Badge>
                    ) : (
                      <Badge variant="outline">Inactive</Badge>
                    )}
                  </CardTitle>
                  <CardDescription>
                    {template.items.length} item{template.items.length === 1 ? "" : "s"}
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <form action={toggleChecklistTemplateAction}>
                    <input type="hidden" name="template_id" value={template.id} />
                    <button type="submit" className={SECONDARY_BTN}>
                      {template.isActive ? "Deactivate" : "Activate"}
                    </button>
                  </form>
                  <form action={deleteChecklistTemplateAction}>
                    <input type="hidden" name="template_id" value={template.id} />
                    <button type="submit" className={DANGER_BTN}>
                      <Trash2 className="size-4" aria-hidden="true" />
                      Delete
                    </button>
                  </form>
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <details className="rounded-2xl border border-border bg-background p-3.5">
                <summary className="inline-flex min-h-10 cursor-pointer items-center rounded-lg px-2 text-xs font-semibold text-brand-plum hover:bg-secondary">
                  Edit template details…
                </summary>
                <form
                  action={updateChecklistTemplateAction}
                  className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end"
                >
                  <input type="hidden" name="template_id" value={template.id} />
                  <label className={LABEL}>
                    Template name *
                    <input name="name" defaultValue={template.name} required className={FIELD} />
                  </label>
                  <label className={LABEL}>
                    Role *
                    <select name="role" defaultValue={template.role} required className={FIELD}>
                      {STAFF_ROLES.map((role) => (
                        <option key={role} value={role}>
                          {ROLE_LABELS[role]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={LABEL}>
                    Branch
                    <select name="branch_id" defaultValue={template.branchId ?? ""} className={FIELD}>
                      <option value="">All branches</option>
                      {branches.map((branch) => (
                        <option key={branch.id} value={branch.id}>
                          {branch.code} · {branch.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="submit" className={PRIMARY_BTN}>
                    Save template
                  </button>
                </form>
              </details>

              {template.items.length === 0 ? (
                <p className="rounded-2xl border border-border bg-background p-4 text-sm text-muted-foreground">
                  No items yet. Add the first checklist item below.
                </p>
              ) : (
                CHECKLIST_SECTIONS.map((section) => {
                  const items = template.items.filter((item) => item.section === section);
                  if (items.length === 0) return null;
                  return (
                    <section key={section} className="min-w-0">
                      <h2 className="text-sm font-semibold">{checklistSectionLabel(section)}</h2>
                      <ul className="mt-2 flex flex-col gap-2.5">
                        {items.map((item) => {
                          const autoLabel = checklistAutoRuleLabel(item.autoRule);
                          return (
                            <li
                              key={item.id}
                              className="min-w-0 rounded-2xl border border-border bg-background p-3.5 text-sm"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <p className="break-words font-semibold">{item.title}</p>
                                  {item.helpText ? (
                                    <p className="mt-0.5 break-words text-xs text-muted-foreground">
                                      {item.helpText}
                                    </p>
                                  ) : null}
                                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                    {autoLabel ? (
                                      <Badge variant="secondary" className="bg-success/10 text-success">
                                        Auto: {autoLabel}
                                      </Badge>
                                    ) : null}
                                    {item.photoRequired ? (
                                      <Badge variant="outline" className="gap-1">
                                        <ImageIcon className="size-3" aria-hidden="true" />
                                        Photo required
                                      </Badge>
                                    ) : null}
                                    {item.linkPath ? (
                                      <span className="break-all font-mono text-[11px] text-muted-foreground">
                                        {item.linkPath}
                                      </span>
                                    ) : null}
                                  </div>
                                </div>
                                <span className="shrink-0 text-xs text-muted-foreground">
                                  #{item.sortOrder}
                                </span>
                              </div>
                              <details className="mt-2">
                                <summary className="inline-flex min-h-10 cursor-pointer items-center rounded-lg px-2 text-xs font-semibold text-brand-plum hover:bg-secondary">
                                  Edit item…
                                </summary>
                                <div className="mt-2 flex min-w-0 flex-col gap-3">
                                  <form
                                    action={updateChecklistItemAction}
                                    className="grid min-w-0 gap-3 sm:grid-cols-2"
                                  >
                                    <input type="hidden" name="item_id" value={item.id} />
                                    <ItemFields item={item} />
                                    <div className="sm:col-span-2">
                                      <button type="submit" className={PRIMARY_BTN}>
                                        Save item
                                      </button>
                                    </div>
                                  </form>
                                  <form action={deleteChecklistItemAction}>
                                    <input type="hidden" name="item_id" value={item.id} />
                                    <button type="submit" className={DANGER_BTN}>
                                      <Trash2 className="size-4" aria-hidden="true" />
                                      Delete item
                                    </button>
                                  </form>
                                </div>
                              </details>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  );
                })
              )}

              <details className="rounded-2xl border border-dashed border-border bg-background p-3.5">
                <summary className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-brand-plum hover:bg-secondary">
                  <Plus className="size-4" aria-hidden="true" />
                  Add item
                </summary>
                <form
                  action={addChecklistItemAction}
                  className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2"
                >
                  <input type="hidden" name="template_id" value={template.id} />
                  <ItemFields />
                  <div className="sm:col-span-2">
                    <button type="submit" className={PRIMARY_BTN}>
                      Add checklist item
                    </button>
                  </div>
                </form>
              </details>
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
