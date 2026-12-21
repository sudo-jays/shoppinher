"use server";

import type { PoolClient } from "pg";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getSession, type AuthStaff } from "@/lib/auth/session";
import { dbErrorMessage, setAuditContext } from "@/lib/db/audit";
import { withTransaction } from "@/lib/db/server";
import { canViewAudit, hasAdminAccess } from "@/lib/domain/access";
import {
  isCashAdvanceType,
  parseMoneyInput,
  validateAdvanceCounterparty,
} from "@/lib/domain/cash";
import { isValidIsoDate } from "@/lib/domain/format";
import { deleteStoredFile, saveUploadedImage } from "@/lib/files";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DRAWER_PAGE = "/staff/cash/drawer";
const EXPENSE_PAGE = "/staff/cash/expense";
const ADVANCE_PAGE = "/staff/cash/advance";
const MY_ADVANCES_PAGE = "/staff/cash/my-advances";

const REVALIDATE_PATHS = [
  "/staff/cash",
  DRAWER_PAGE,
  EXPENSE_PAGE,
  ADVANCE_PAGE,
  MY_ADVANCES_PAGE,
  "/staff/cash/history",
  "/staff",
  "/staff/payouts",
  "/staff/payments",
  "/admin",
];

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function redirectWith(
  path: string,
  key: "notice" | "error",
  value: string,
): never {
  redirect(`${path}?${key}=${encodeURIComponent(value)}`);
}

function revalidateCash(): void {
  for (const path of REVALIDATE_PATHS) revalidatePath(path);
}

async function requireCashStaff(): Promise<AuthStaff> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!hasAdminAccess(session.roles)) redirect("/staff");
  return session;
}

async function requireAnyStaff(): Promise<AuthStaff> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

async function requireOwnerStaff(): Promise<AuthStaff> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!canViewAudit(session.roles)) redirect("/staff");
  return session;
}

function hasActiveBranch(session: AuthStaff, branchId: string): boolean {
  return session.branches.some((branch) => branch.id === branchId && branch.isActive);
}

async function resolveBranchIdForRow(
  client: PoolClient,
  table: "expenses" | "cash_advances" | "cash_sessions",
  id: string,
): Promise<string> {
  const result = await client.query<{ branch_id: string }>(
    `select branch_id from ${table} where id = $1`,
    [id],
  );
  const branchId = result.rows[0]?.branch_id;
  if (!branchId) throw new Error("Record not found.");
  return branchId;
}

export async function openCashSessionAction(formData: FormData): Promise<void> {
  const session = await requireCashStaff();
  const branchId = str(formData, "branch_id");
  if (!UUID_RE.test(branchId) || !hasActiveBranch(session, branchId)) {
    redirectWith(DRAWER_PAGE, "error", "You do not have access to this branch.");
  }
  const opening = parseMoneyInput(str(formData, "opening_cash"), {
    allowZero: true,
    label: "starting cash count",
  });
  if (!opening.ok) redirectWith(DRAWER_PAGE, "error", opening.error);

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId, branchId });
      await client.query(
        `select 1 from public.open_cash_session($1, $2, $3)`,
        [branchId, opening.value, session.userId],
      );
    });
  } catch (error) {
    redirectWith(DRAWER_PAGE, "error", dbErrorMessage(error, "Could not open the cash drawer."));
  }
  revalidateCash();
  redirectWith(DRAWER_PAGE, "notice", "Cash drawer opened.");
}

export async function closeCashSessionAction(formData: FormData): Promise<void> {
  const session = await requireCashStaff();
  const sessionId = str(formData, "session_id");
  if (!UUID_RE.test(sessionId)) redirectWith(DRAWER_PAGE, "error", "Missing cash session.");
  const counted = parseMoneyInput(str(formData, "counted_cash"), {
    allowZero: true,
    label: "counted cash",
  });
  if (!counted.ok) redirectWith(DRAWER_PAGE, "error", counted.error);
  const note = str(formData, "variance_note");

  try {
    await withTransaction(async (client) => {
      const branchId = await resolveBranchIdForRow(client, "cash_sessions", sessionId);
      if (!hasActiveBranch(session, branchId)) {
        throw new Error("You do not have access to this branch.");
      }
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId,
        reason: note || null,
      });
      await client.query(
        `select 1 from public.close_cash_session($1, $2, $3, $4)`,
        [sessionId, counted.value, note || null, session.userId],
      );
    });
  } catch (error) {
    redirectWith(DRAWER_PAGE, "error", dbErrorMessage(error, "Could not close the cash drawer."));
  }
  revalidateCash();
  redirectWith(DRAWER_PAGE, "notice", "Cash drawer closed.");
}

export async function recordExpenseAction(formData: FormData): Promise<void> {
  const session = await requireCashStaff();
  const branchId = str(formData, "branch_id");
  if (!UUID_RE.test(branchId) || !hasActiveBranch(session, branchId)) {
    redirectWith(EXPENSE_PAGE, "error", "You do not have access to this branch.");
  }
  const categoryId = str(formData, "category_id");
  if (!UUID_RE.test(categoryId)) redirectWith(EXPENSE_PAGE, "error", "Choose an expense category.");
  const accountId = str(formData, "paid_from_account_id");
  if (!UUID_RE.test(accountId)) {
    redirectWith(EXPENSE_PAGE, "error", "Choose where the expense was paid from.");
  }
  const amount = parseMoneyInput(str(formData, "amount"), { label: "expense amount" });
  if (!amount.ok) redirectWith(EXPENSE_PAGE, "error", amount.error);
  const incurredOnRaw = str(formData, "incurred_on");
  if (incurredOnRaw && !isValidIsoDate(incurredOnRaw)) {
    redirectWith(EXPENSE_PAGE, "error", "Enter a valid expense date.");
  }
  const incurredOn = incurredOnRaw || null;
  const note = str(formData, "note");

  const upload = formData.get("receipt");
  const receiptFile = upload instanceof File && upload.size > 0 ? upload : null;

  let savedPath: string | null = null;
  try {
    if (receiptFile) {
      savedPath = await saveUploadedImage(receiptFile, "expenses");
    }
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId, branchId });
      const result = await client.query<{ id: string }>(
        `select id from public.record_expense($1, $2, $3, $4, $5::date, $6, $7, $8)`,
        [
          branchId,
          categoryId,
          amount.value,
          accountId,
          incurredOn,
          note || null,
          savedPath,
          session.userId,
        ],
      );
      const expenseId = result.rows[0]?.id;
      if (!expenseId) throw new Error("Could not record the expense.");
      if (savedPath) {
        await client.query(
          `insert into attachments (owner_type, owner_id, path, kind, uploaded_by)
           values ('expense', $1, $2, 'expense_receipt', $3)`,
          [expenseId, savedPath, session.userId],
        );
      }
    });
  } catch (error) {
    if (savedPath) await deleteStoredFile(savedPath);
    redirectWith(EXPENSE_PAGE, "error", dbErrorMessage(error, "Could not record the expense."));
  }
  revalidateCash();
  redirectWith(EXPENSE_PAGE, "notice", "Expense recorded.");
}

export async function recordCashAdvanceAction(formData: FormData): Promise<void> {
  const session = await requireCashStaff();
  const type = str(formData, "type");
  if (!isCashAdvanceType(type)) redirectWith(ADVANCE_PAGE, "error", "Choose a cash entry type.");
  const branchId = str(formData, "branch_id");
  if (!UUID_RE.test(branchId) || !hasActiveBranch(session, branchId)) {
    redirectWith(ADVANCE_PAGE, "error", "You do not have access to this branch.");
  }
  const amount = parseMoneyInput(str(formData, "amount"), { label: "amount" });
  if (!amount.ok) redirectWith(ADVANCE_PAGE, "error", amount.error);
  const purpose = str(formData, "purpose");
  if (!purpose) redirectWith(ADVANCE_PAGE, "error", "Enter the purpose of this cash entry.");
  const counterpartyId = str(formData, "counterparty_user_id");
  const partyError = validateAdvanceCounterparty(session.userId, counterpartyId);
  if (partyError) redirectWith(ADVANCE_PAGE, "error", partyError);
  if (!UUID_RE.test(counterpartyId)) {
    redirectWith(ADVANCE_PAGE, "error", "Choose the counter-party who receives or gives the cash.");
  }

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId, branchId });
      await client.query(
        `select 1 from public.record_cash_advance($1, $2, $3, $4, $5, $6)`,
        [type, branchId, amount.value, purpose, counterpartyId, session.userId],
      );
    });
  } catch (error) {
    redirectWith(ADVANCE_PAGE, "error", dbErrorMessage(error, "Could not record the cash entry."));
  }
  revalidateCash();
  redirectWith(
    ADVANCE_PAGE,
    "notice",
    "Cash entry recorded — waiting for the counter-party to acknowledge.",
  );
}

export async function acknowledgeCashAdvanceAction(formData: FormData): Promise<void> {
  const session = await requireAnyStaff();
  const advanceId = str(formData, "advance_id");
  if (!UUID_RE.test(advanceId)) redirectWith(MY_ADVANCES_PAGE, "error", "Missing cash entry.");
  try {
    await withTransaction(async (client) => {
      const branchId = await resolveBranchIdForRow(client, "cash_advances", advanceId);
      await setAuditContext(client, { actorUserId: session.userId, branchId });
      await client.query(
        `select 1 from public.acknowledge_cash_advance($1, $2)`,
        [advanceId, session.userId],
      );
    });
  } catch (error) {
    redirectWith(
      MY_ADVANCES_PAGE,
      "error",
      dbErrorMessage(error, "Could not acknowledge the cash entry."),
    );
  }
  revalidateCash();
  redirectWith(MY_ADVANCES_PAGE, "notice", "Cash entry acknowledged.");
}

export async function disputeCashAdvanceAction(formData: FormData): Promise<void> {
  const session = await requireAnyStaff();
  const advanceId = str(formData, "advance_id");
  if (!UUID_RE.test(advanceId)) redirectWith(MY_ADVANCES_PAGE, "error", "Missing cash entry.");
  const note = str(formData, "note");
  if (!note) redirectWith(MY_ADVANCES_PAGE, "error", "Enter a note explaining the dispute.");
  try {
    await withTransaction(async (client) => {
      const branchId = await resolveBranchIdForRow(client, "cash_advances", advanceId);
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId,
        reason: note,
      });
      await client.query(
        `select 1 from public.dispute_cash_advance($1, $2, $3)`,
        [advanceId, note, session.userId],
      );
    });
  } catch (error) {
    redirectWith(
      MY_ADVANCES_PAGE,
      "error",
      dbErrorMessage(error, "Could not dispute the cash entry."),
    );
  }
  revalidateCash();
  redirectWith(MY_ADVANCES_PAGE, "notice", "Cash entry disputed.");
}

export async function voidExpenseAction(formData: FormData): Promise<void> {
  const session = await requireOwnerStaff();
  const expenseId = str(formData, "expense_id");
  if (!UUID_RE.test(expenseId)) redirectWith(EXPENSE_PAGE, "error", "Missing expense.");
  const reason = str(formData, "reason");
  if (!reason) redirectWith(EXPENSE_PAGE, "error", "Enter a reason for voiding this expense.");
  try {
    await withTransaction(async (client) => {
      const branchId = await resolveBranchIdForRow(client, "expenses", expenseId);
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId,
        reason,
      });
      await client.query(`select 1 from public.void_expense($1, $2, $3)`, [
        expenseId,
        reason,
        session.userId,
      ]);
    });
  } catch (error) {
    redirectWith(EXPENSE_PAGE, "error", dbErrorMessage(error, "Could not void the expense."));
  }
  revalidateCash();
  redirectWith(EXPENSE_PAGE, "notice", "Expense voided.");
}

export async function voidCashAdvanceAction(formData: FormData): Promise<void> {
  const session = await requireOwnerStaff();
  const advanceId = str(formData, "advance_id");
  if (!UUID_RE.test(advanceId)) redirectWith(ADVANCE_PAGE, "error", "Missing cash entry.");
  const reason = str(formData, "reason");
  if (!reason) {
    redirectWith(ADVANCE_PAGE, "error", "Enter a reason for voiding this cash entry.");
  }
  try {
    await withTransaction(async (client) => {
      const branchId = await resolveBranchIdForRow(client, "cash_advances", advanceId);
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId,
        reason,
      });
      await client.query(`select 1 from public.void_cash_advance($1, $2, $3)`, [
        advanceId,
        reason,
        session.userId,
      ]);
    });
  } catch (error) {
    redirectWith(ADVANCE_PAGE, "error", dbErrorMessage(error, "Could not void the cash entry."));
  }
  revalidateCash();
  redirectWith(ADVANCE_PAGE, "notice", "Cash entry voided.");
}
