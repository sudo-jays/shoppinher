"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getSession, type AuthStaff } from "@/lib/auth/session";
import { dbErrorMessage, setAuditContext } from "@/lib/db/audit";
import { withTransaction } from "@/lib/db/server";
import { canManageChecklists, isStaffRole } from "@/lib/domain/access";
import {
  isChecklistAutoRule,
  isChecklistSection,
  safeChecklistLinkPath,
} from "@/lib/domain/checklists";
import { deleteStoredFile, saveUploadedImage } from "@/lib/files";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STAFF_PAGE = "/staff/checklist";
const ADMIN_PAGE = "/admin/checklists";

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function redirectWith(path: string, key: "notice" | "error", value: string): never {
  redirect(`${path}?${key}=${encodeURIComponent(value)}`);
}

function revalidateChecklists(): void {
  revalidatePath(STAFF_PAGE);
  revalidatePath(ADMIN_PAGE);
  revalidatePath("/admin/checklists/board");
  revalidatePath("/staff");
  revalidatePath("/admin");
}

async function requireChecklistManager(): Promise<AuthStaff> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!canManageChecklists(session.roles)) redirect("/staff");
  return session;
}

export async function toggleChecklistItemAction(formData: FormData): Promise<void> {
  const session = await getSession();
  if (!session) redirect("/login");
  const runId = str(formData, "run_id");
  const itemId = str(formData, "item_id");
  if (!UUID_RE.test(runId) || !UUID_RE.test(itemId)) {
    redirectWith(STAFF_PAGE, "error", "Missing checklist item.");
  }
  const note = str(formData, "note");
  const upload = formData.get("photo");
  const photoFile = upload instanceof File && upload.size > 0 ? upload : null;

  let savedPath: string | null = null;
  try {
    await withTransaction(async (client) => {
      const runResult = await client.query<{ branch_id: string; user_id: string }>(
        `select branch_id, user_id from checklist_runs where id = $1 for update`,
        [runId],
      );
      const run = runResult.rows[0];
      if (!run) throw new Error("Checklist run not found.");
      if (run.user_id !== session.userId) {
        throw new Error("You can only update your own checklist.");
      }
      if (!session.branches.some((b) => b.id === run.branch_id && b.isActive)) {
        throw new Error("You do not have access to this branch.");
      }

      if (photoFile) {
        savedPath = await saveUploadedImage(photoFile, "checklists");
      }
      await setAuditContext(client, { actorUserId: session.userId, branchId: run.branch_id });
      const toggled = await client.query<{ id: string }>(
        `select id from public.toggle_checklist_run_item($1, $2, $3, $4, $5)`,
        [runId, itemId, session.userId, savedPath, note || null],
      );
      const runItemId = toggled.rows[0]?.id;
      if (!runItemId) throw new Error("Could not update the checklist item.");
      if (savedPath) {
        await client.query(
          `insert into attachments (owner_type, owner_id, path, kind, uploaded_by)
           values ('checklist_run_item', $1, $2, 'checklist_photo', $3)`,
          [runItemId, savedPath, session.userId],
        );
      }
    });
  } catch (error) {
    if (savedPath) await deleteStoredFile(savedPath);
    redirectWith(
      STAFF_PAGE,
      "error",
      dbErrorMessage(error, "Could not update the checklist item."),
    );
  }
  revalidateChecklists();
  redirectWith(STAFF_PAGE, "notice", "Checklist updated.");
}

function parseItemFields(formData: FormData):
  | {
      ok: true;
      section: string;
      title: string;
      helpText: string | null;
      linkPath: string | null;
      autoRule: string | null;
      photoRequired: boolean;
      sortOrder: number;
    }
  | { ok: false; error: string } {
  const section = str(formData, "section");
  if (!isChecklistSection(section)) return { ok: false, error: "Choose a checklist section." };
  const title = str(formData, "title");
  if (!title) return { ok: false, error: "Enter the checklist item title." };
  const helpText = str(formData, "help_text") || null;
  const rawLink = str(formData, "link_path");
  const linkPath = rawLink ? safeChecklistLinkPath(rawLink) : null;
  if (rawLink && !linkPath) {
    return {
      ok: false,
      error: "Link path must be an internal path like /staff/cash/drawer.",
    };
  }
  const rawRule = str(formData, "auto_rule");
  if (rawRule && !isChecklistAutoRule(rawRule)) {
    return { ok: false, error: "Choose a valid auto-check rule." };
  }
  const autoRule = rawRule || null;
  const photoRequired = formData.get("photo_required") === "on";
  const sortOrderRaw = str(formData, "sort_order");
  const sortOrder = sortOrderRaw ? Number(sortOrderRaw) : 0;
  if (!Number.isInteger(sortOrder) || sortOrder < 0) {
    return { ok: false, error: "Sort order must be 0 or a positive whole number." };
  }
  return {
    ok: true,
    section,
    title,
    helpText,
    linkPath,
    autoRule,
    photoRequired,
    sortOrder,
  };
}

export async function createChecklistTemplateAction(formData: FormData): Promise<void> {
  const session = await requireChecklistManager();
  const name = str(formData, "name");
  if (!name) redirectWith(ADMIN_PAGE, "error", "Enter a template name.");
  const role = str(formData, "role");
  if (!isStaffRole(role)) redirectWith(ADMIN_PAGE, "error", "Choose a staff role.");
  const branchRaw = str(formData, "branch_id");
  const branchId = branchRaw && UUID_RE.test(branchRaw) ? branchRaw : null;

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId,
      });
      await client.query(
        `insert into checklist_templates (name, role, branch_id, is_active, created_by)
         values ($1, $2, $3, true, $4)`,
        [name, role, branchId, session.userId],
      );
    });
  } catch (error) {
    redirectWith(ADMIN_PAGE, "error", dbErrorMessage(error, "Could not create the template."));
  }
  revalidateChecklists();
  redirectWith(ADMIN_PAGE, "notice", "Checklist template created.");
}

export async function updateChecklistTemplateAction(formData: FormData): Promise<void> {
  const session = await requireChecklistManager();
  const templateId = str(formData, "template_id");
  if (!UUID_RE.test(templateId)) {
    redirectWith(ADMIN_PAGE, "error", "Missing checklist template.");
  }
  const name = str(formData, "name");
  if (!name) redirectWith(ADMIN_PAGE, "error", "Enter a template name.");
  const role = str(formData, "role");
  if (!isStaffRole(role)) redirectWith(ADMIN_PAGE, "error", "Choose a staff role.");
  const branchRaw = str(formData, "branch_id");
  if (branchRaw && !UUID_RE.test(branchRaw)) {
    redirectWith(ADMIN_PAGE, "error", "Choose a valid branch.");
  }
  const branchId = branchRaw || null;

  try {
    await withTransaction(async (client) => {
      const found = await client.query<{ branch_id: string | null }>(
        `select branch_id from checklist_templates where id = $1 for update`,
        [templateId],
      );
      if (!found.rows[0]) throw new Error("Checklist template not found.");
      if (branchId) {
        const branch = await client.query(`select 1 from branches where id = $1 and is_active`, [
          branchId,
        ]);
        if (!branch.rows[0]) throw new Error("Branch not found or inactive.");
      }
      await setAuditContext(client, { actorUserId: session.userId, branchId });
      await client.query(
        `update checklist_templates set name = $2, role = $3, branch_id = $4 where id = $1`,
        [templateId, name, role, branchId],
      );
    });
  } catch (error) {
    redirectWith(ADMIN_PAGE, "error", dbErrorMessage(error, "Could not update the template."));
  }
  revalidateChecklists();
  redirectWith(ADMIN_PAGE, "notice", "Checklist template updated.");
}

export async function toggleChecklistTemplateAction(formData: FormData): Promise<void> {
  const session = await requireChecklistManager();
  const templateId = str(formData, "template_id");
  if (!UUID_RE.test(templateId)) {
    redirectWith(ADMIN_PAGE, "error", "Missing checklist template.");
  }
  try {
    await withTransaction(async (client) => {
      const found = await client.query<{ branch_id: string | null }>(
        `select branch_id from checklist_templates where id = $1 for update`,
        [templateId],
      );
      if (!found.rows[0]) throw new Error("Checklist template not found.");
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId: found.rows[0].branch_id,
      });
      await client.query(
        `update checklist_templates set is_active = not is_active where id = $1`,
        [templateId],
      );
    });
  } catch (error) {
    redirectWith(ADMIN_PAGE, "error", dbErrorMessage(error, "Could not update the template."));
  }
  revalidateChecklists();
  redirectWith(ADMIN_PAGE, "notice", "Checklist template updated.");
}

export async function deleteChecklistTemplateAction(formData: FormData): Promise<void> {
  const session = await requireChecklistManager();
  const templateId = str(formData, "template_id");
  if (!UUID_RE.test(templateId)) {
    redirectWith(ADMIN_PAGE, "error", "Missing checklist template.");
  }
  try {
    await withTransaction(async (client) => {
      const found = await client.query<{ branch_id: string | null }>(
        `select branch_id from checklist_templates where id = $1`,
        [templateId],
      );
      if (!found.rows[0]) throw new Error("Checklist template not found.");
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId: found.rows[0].branch_id,
      });
      await client.query(`delete from checklist_templates where id = $1`, [templateId]);
    });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "23503") {
      redirectWith(
        ADMIN_PAGE,
        "error",
        "This template has checklist runs and cannot be deleted. Turn it inactive instead.",
      );
    }
    redirectWith(ADMIN_PAGE, "error", dbErrorMessage(error, "Could not delete the template."));
  }
  revalidateChecklists();
  redirectWith(ADMIN_PAGE, "notice", "Checklist template deleted.");
}

export async function addChecklistItemAction(formData: FormData): Promise<void> {
  const session = await requireChecklistManager();
  const templateId = str(formData, "template_id");
  if (!UUID_RE.test(templateId)) redirectWith(ADMIN_PAGE, "error", "Missing checklist template.");
  const parsed = parseItemFields(formData);
  if (!parsed.ok) redirectWith(ADMIN_PAGE, "error", parsed.error);

  try {
    await withTransaction(async (client) => {
      const found = await client.query<{ branch_id: string | null }>(
        `select branch_id from checklist_templates where id = $1`,
        [templateId],
      );
      if (!found.rows[0]) throw new Error("Checklist template not found.");
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId: found.rows[0].branch_id,
      });
      await client.query(
        `insert into checklist_items (
           template_id, section, title, help_text, link_path, auto_rule,
           photo_required, sort_order, created_by
         ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          templateId,
          parsed.section,
          parsed.title,
          parsed.helpText,
          parsed.linkPath,
          parsed.autoRule,
          parsed.photoRequired,
          parsed.sortOrder,
          session.userId,
        ],
      );
    });
  } catch (error) {
    redirectWith(ADMIN_PAGE, "error", dbErrorMessage(error, "Could not add the checklist item."));
  }
  revalidateChecklists();
  redirectWith(ADMIN_PAGE, "notice", "Checklist item added.");
}

export async function updateChecklistItemAction(formData: FormData): Promise<void> {
  const session = await requireChecklistManager();
  const itemId = str(formData, "item_id");
  if (!UUID_RE.test(itemId)) redirectWith(ADMIN_PAGE, "error", "Missing checklist item.");
  const parsed = parseItemFields(formData);
  if (!parsed.ok) redirectWith(ADMIN_PAGE, "error", parsed.error);

  try {
    await withTransaction(async (client) => {
      const found = await client.query<{ branch_id: string | null }>(
        `select t.branch_id
           from checklist_items i
           join checklist_templates t on t.id = i.template_id
          where i.id = $1`,
        [itemId],
      );
      if (!found.rows[0]) throw new Error("Checklist item not found.");
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId: found.rows[0].branch_id,
      });
      await client.query(
        `update checklist_items set
           section = $2, title = $3, help_text = $4, link_path = $5,
           auto_rule = $6, photo_required = $7, sort_order = $8
         where id = $1`,
        [
          itemId,
          parsed.section,
          parsed.title,
          parsed.helpText,
          parsed.linkPath,
          parsed.autoRule,
          parsed.photoRequired,
          parsed.sortOrder,
        ],
      );
    });
  } catch (error) {
    redirectWith(ADMIN_PAGE, "error", dbErrorMessage(error, "Could not update the checklist item."));
  }
  revalidateChecklists();
  redirectWith(ADMIN_PAGE, "notice", "Checklist item updated.");
}

export async function deleteChecklistItemAction(formData: FormData): Promise<void> {
  const session = await requireChecklistManager();
  const itemId = str(formData, "item_id");
  if (!UUID_RE.test(itemId)) redirectWith(ADMIN_PAGE, "error", "Missing checklist item.");
  try {
    await withTransaction(async (client) => {
      const found = await client.query<{ branch_id: string | null }>(
        `select t.branch_id
           from checklist_items i
           join checklist_templates t on t.id = i.template_id
          where i.id = $1`,
        [itemId],
      );
      if (!found.rows[0]) throw new Error("Checklist item not found.");
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId: found.rows[0].branch_id,
      });
      await client.query(`delete from checklist_items where id = $1`, [itemId]);
    });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "23503") {
      redirectWith(
        ADMIN_PAGE,
        "error",
        "This item is already used by a checklist run and cannot be deleted. Edit it or deactivate the template instead.",
      );
    }
    redirectWith(ADMIN_PAGE, "error", dbErrorMessage(error, "Could not delete the checklist item."));
  }
  revalidateChecklists();
  redirectWith(ADMIN_PAGE, "notice", "Checklist item deleted.");
}
