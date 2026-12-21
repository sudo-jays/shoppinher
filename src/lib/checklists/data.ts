import "server-only";

import { query } from "@/lib/db/server";
import { getManilaToday } from "@/lib/db/manila";
import { checklistCompletionPct } from "@/lib/domain/checklists";

export interface ChecklistItemView {
  runItemId: string;
  runId: string;
  itemId: string;
  section: string;
  title: string;
  helpText: string | null;
  linkPath: string | null;
  autoRule: string | null;
  photoRequired: boolean;
  sortOrder: number;
  checkedAt: string | null;
  checkedBy: string | null;
  checkedByName: string | null;
  autoChecked: boolean;
  note: string | null;
  photoPath: string | null;
}

export interface ChecklistRunView {
  id: string;
  runDate: string;
  completedPct: number;
  templateName: string;
  templateRole: string;
  items: ChecklistItemView[];
}

export interface StaffChecklistData {
  date: string;
  runs: ChecklistRunView[];
  totalItems: number;
  checkedItems: number;
  overallPct: number;
}

export interface StaffChecklistSummary {
  date: string;
  runCount: number;
  totalItems: number;
  checkedItems: number;
  completedPct: number;
}

export interface ChecklistBoardUntickedItem {
  title: string;
  section: string;
}

export interface ChecklistBoardRun {
  id: string;
  templateName: string;
  completedPct: number;
  unticked: ChecklistBoardUntickedItem[];
}

export interface ChecklistBoardStaffRow {
  userId: string;
  fullName: string;
  runs: ChecklistBoardRun[];
}

export interface ChecklistItemEdit {
  id: string;
  section: string;
  title: string;
  helpText: string | null;
  linkPath: string | null;
  autoRule: string | null;
  photoRequired: boolean;
  sortOrder: number;
}

export interface ChecklistTemplateView {
  id: string;
  name: string;
  role: string;
  branchId: string | null;
  branchCode: string | null;
  isActive: boolean;
  items: ChecklistItemEdit[];
}

const ITEM_SORT = `case i.section when 'opening' then 1 when 'during' then 2 else 3 end`;

async function ensureRuns(branchId: string, userId: string, date: string): Promise<void> {
  await query(`select id from public.ensure_checklist_runs($1, $2, $3::date)`, [
    branchId,
    userId,
    date,
  ]);
}

export async function loadStaffChecklist(
  branchId: string,
  userId: string,
): Promise<StaffChecklistData> {
  const date = await getManilaToday();
  await ensureRuns(branchId, userId, date);

  const runsResult = await query<{
    id: string;
    run_date: string;
    completed_pct: string;
    template_name: string;
    template_role: string;
  }>(
    `select r.id, to_char(r.run_date, 'YYYY-MM-DD') as run_date, r.completed_pct,
            t.name as template_name, t.role as template_role
       from checklist_runs r
       join checklist_templates t on t.id = r.template_id
      where r.branch_id = $1 and r.user_id = $2 and r.run_date = $3::date
      order by t.name, r.id`,
    [branchId, userId, date],
  );

  const runs = runsResult.rows;
  const runIds = runs.map((run) => run.id);
  const itemsResult =
    runIds.length > 0
      ? await query<{
          run_item_id: string;
          run_id: string;
          item_id: string;
          section: string;
          title: string;
          help_text: string | null;
          link_path: string | null;
          auto_rule: string | null;
          photo_required: boolean;
          sort_order: number;
          checked_at: string | null;
          checked_by: string | null;
          checked_by_name: string | null;
          auto_checked: boolean;
          note: string | null;
          photo_path: string | null;
        }>(
          `select ri.id as run_item_id, ri.run_id, ri.item_id,
                  i.section, i.title, i.help_text, i.link_path, i.auto_rule,
                  i.photo_required, i.sort_order,
                  ri.checked_at, ri.checked_by, cb.full_name as checked_by_name,
                  ri.auto_checked, ri.note, ri.photo_path
             from checklist_run_items ri
             join checklist_items i on i.id = ri.item_id
             left join staff_profiles cb on cb.user_id = ri.checked_by
            where ri.run_id = any($1::uuid[])
            order by ${ITEM_SORT}, i.sort_order, i.title`,
          [runIds],
        )
      : { rows: [] };

  const itemsByRun = new Map<string, ChecklistItemView[]>();
  for (const row of itemsResult.rows) {
    const list = itemsByRun.get(row.run_id) ?? [];
    list.push({
      runItemId: row.run_item_id,
      runId: row.run_id,
      itemId: row.item_id,
      section: row.section,
      title: row.title,
      helpText: row.help_text,
      linkPath: row.link_path,
      autoRule: row.auto_rule,
      photoRequired: row.photo_required,
      sortOrder: row.sort_order,
      checkedAt: row.checked_at ? new Date(row.checked_at).toISOString() : null,
      checkedBy: row.checked_by,
      checkedByName: row.checked_by_name,
      autoChecked: row.auto_checked,
      note: row.note,
      photoPath: row.photo_path,
    });
    itemsByRun.set(row.run_id, list);
  }

  const runViews: ChecklistRunView[] = runs.map((run) => ({
    id: run.id,
    runDate: run.run_date,
    completedPct: Number(run.completed_pct),
    templateName: run.template_name,
    templateRole: run.template_role,
    items: itemsByRun.get(run.id) ?? [],
  }));

  const allItems = runViews.flatMap((run) => run.items);
  const checkedItems = allItems.filter((item) => item.checkedAt).length;

  return {
    date,
    runs: runViews,
    totalItems: allItems.length,
    checkedItems,
    overallPct: checklistCompletionPct(allItems.length, checkedItems),
  };
}

/** Lightweight summary for the staff home Checklist card (also generates runs on first login). */
export async function loadStaffChecklistSummary(
  branchId: string,
  userId: string,
): Promise<StaffChecklistSummary> {
  const date = await getManilaToday();
  await ensureRuns(branchId, userId, date);
  const result = await query<{
    run_count: number;
    total_items: number;
    checked_items: number;
  }>(
    `select count(distinct r.id)::int as run_count,
            count(ri.id)::int as total_items,
            count(ri.id) filter (where ri.checked_at is not null)::int as checked_items
       from checklist_runs r
       left join checklist_run_items ri on ri.run_id = r.id
      where r.branch_id = $1 and r.user_id = $2 and r.run_date = $3::date`,
    [branchId, userId, date],
  );
  const row = result.rows[0];
  const totalItems = row?.total_items ?? 0;
  const checkedItems = row?.checked_items ?? 0;
  return {
    date,
    runCount: row?.run_count ?? 0,
    totalItems,
    checkedItems,
    completedPct: checklistCompletionPct(totalItems, checkedItems),
  };
}

export async function loadChecklistTemplates(): Promise<ChecklistTemplateView[]> {
  const [templatesResult, itemsResult] = await Promise.all([
    query<{
      id: string;
      name: string;
      role: string;
      branch_id: string | null;
      branch_code: string | null;
      is_active: boolean;
    }>(
      `select t.id, t.name, t.role, t.branch_id, b.code as branch_code, t.is_active
         from checklist_templates t
         left join branches b on b.id = t.branch_id
        order by t.role, b.code nulls first, t.name`,
    ),
    query<{
      id: string;
      template_id: string;
      section: string;
      title: string;
      help_text: string | null;
      link_path: string | null;
      auto_rule: string | null;
      photo_required: boolean;
      sort_order: number;
    }>(
      `select i.id, i.template_id, i.section, i.title, i.help_text, i.link_path,
              i.auto_rule, i.photo_required, i.sort_order
         from checklist_items i
         join checklist_templates t on t.id = i.template_id
        order by t.name,
                 case i.section when 'opening' then 1 when 'during' then 2 else 3 end,
                 i.sort_order, i.title`,
    ),
  ]);

  const itemsByTemplate = new Map<string, ChecklistItemEdit[]>();
  for (const item of itemsResult.rows) {
    const list = itemsByTemplate.get(item.template_id) ?? [];
    list.push({
      id: item.id,
      section: item.section,
      title: item.title,
      helpText: item.help_text,
      linkPath: item.link_path,
      autoRule: item.auto_rule,
      photoRequired: item.photo_required,
      sortOrder: item.sort_order,
    });
    itemsByTemplate.set(item.template_id, list);
  }

  return templatesResult.rows.map((template) => ({
    id: template.id,
    name: template.name,
    role: template.role,
    branchId: template.branch_id,
    branchCode: template.branch_code,
    isActive: template.is_active,
    items: itemsByTemplate.get(template.id) ?? [],
  }));
}

export async function loadChecklistBoard(
  branchId: string,
  date: string,
): Promise<ChecklistBoardStaffRow[]> {
  const [staffResult, itemsResult] = await Promise.all([
    query<{
      user_id: string;
      full_name: string;
      run_id: string | null;
      completed_pct: string | null;
      template_name: string | null;
    }>(
      `select sp.user_id, sp.full_name, r.id as run_id, r.completed_pct,
              t.name as template_name
         from staff_profiles sp
         join staff_branches sb on sb.user_id = sp.user_id and sb.branch_id = $1
         left join checklist_runs r
           on r.user_id = sp.user_id and r.branch_id = $1 and r.run_date = $2::date
         left join checklist_templates t on t.id = r.template_id
        where sp.is_active
        order by sp.full_name, t.name nulls last, r.id`,
      [branchId, date],
    ),
    query<{ run_id: string; title: string; section: string }>(
      `select ri.run_id, i.title, i.section
         from checklist_run_items ri
         join checklist_items i on i.id = ri.item_id
         join checklist_runs r on r.id = ri.run_id
        where r.branch_id = $1 and r.run_date = $2::date and ri.checked_at is null
        order by ${ITEM_SORT}, i.sort_order, i.title`,
      [branchId, date],
    ),
  ]);

  const untickedByRun = new Map<string, ChecklistBoardUntickedItem[]>();
  for (const row of itemsResult.rows) {
    const list = untickedByRun.get(row.run_id) ?? [];
    list.push({ title: row.title, section: row.section });
    untickedByRun.set(row.run_id, list);
  }

  const rows = new Map<string, ChecklistBoardStaffRow>();
  for (const row of staffResult.rows) {
    let entry = rows.get(row.user_id);
    if (!entry) {
      entry = { userId: row.user_id, fullName: row.full_name, runs: [] };
      rows.set(row.user_id, entry);
    }
    if (row.run_id && row.template_name) {
      if (!entry.runs.some((run) => run.id === row.run_id)) {
        entry.runs.push({
          id: row.run_id,
          templateName: row.template_name,
          completedPct: Number(row.completed_pct ?? 0),
          unticked: untickedByRun.get(row.run_id) ?? [],
        });
      }
    }
  }
  return [...rows.values()];
}
