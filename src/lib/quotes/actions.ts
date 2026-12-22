"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { PoolClient } from "pg";

import { getSession } from "@/lib/auth/session";
import { dbErrorMessage, setAuditContext } from "@/lib/db/audit";
import { query, withTransaction } from "@/lib/db/server";
import { hasAdminAccess } from "@/lib/domain/access";
import { roundMoney } from "@/lib/domain/costing";
import { parseCustomerDeliveryFee } from "@/lib/domain/delivery";
import {
  MAX_QUOTE_MESSAGE,
  parseQuoteExpiryHours,
  validateQuoteResponse,
} from "@/lib/domain/quotes";
import { isTrackingToken, normalizeTrackingToken } from "@/lib/domain/tracking";
import { clientIp, rateLimit } from "@/lib/security/rate";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function withParam(path: string, key: string, value: string): string {
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}${key}=${encodeURIComponent(value)}`;
}

function fail(path: string, message: string): never {
  redirect(withParam(path, "error", message));
}

function done(path: string, message: string): never {
  redirect(withParam(path, "notice", message));
}

async function requireQuoteStaff() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!hasAdminAccess(session.roles)) redirect("/staff");
  return session;
}

interface QuoteMaterialPayload {
  material_id: string;
  qty: number;
}

interface QuoteItemPayload {
  item_id: string;
  unit_price: number;
  qty: number;
  customization_notes?: string | null;
  materials?: QuoteMaterialPayload[];
}

function parseQuotePayload(raw: string): { ok: true; items: QuoteItemPayload[] } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: "Could not read the quote lines. Please refresh and try again." };
  }
  if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as { items?: unknown }).items)) {
    return { ok: false, error: "Invalid quote lines." };
  }
  const rawItems = (parsed as { items: unknown[] }).items;
  const items: QuoteItemPayload[] = [];
  for (const entry of rawItems) {
    if (!entry || typeof entry !== "object") return { ok: false, error: "Invalid quote item." };
    const item = entry as Record<string, unknown>;
    const itemId = typeof item.item_id === "string" ? item.item_id.trim() : "";
    if (!UUID_RE.test(itemId)) return { ok: false, error: "Invalid quote item." };
    const unitPrice = Number(item.unit_price);
    const qty = Number(item.qty);
    if (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 1_000_000) {
      return { ok: false, error: "Enter a valid unit price for every item." };
    }
    if (!Number.isFinite(qty) || !Number.isInteger(qty) || qty <= 0 || qty > 1000) {
      return { ok: false, error: "Enter a valid whole-number quantity for every item." };
    }
    const notesRaw =
      typeof item.customization_notes === "string" ? item.customization_notes.trim() : "";
    if (notesRaw.length > 1000) {
      return { ok: false, error: "Customization notes must be 1000 characters or fewer." };
    }
    let materials: QuoteMaterialPayload[] | undefined;
    if (Array.isArray(item.materials)) {
      materials = [];
      const seen = new Set<string>();
      for (const rawMaterial of item.materials) {
        if (!rawMaterial || typeof rawMaterial !== "object") {
          return { ok: false, error: "Invalid recipe material row." };
        }
        const mat = rawMaterial as Record<string, unknown>;
        const materialId = typeof mat.material_id === "string" ? mat.material_id.trim() : "";
        const materialQty = Number(mat.qty);
        if (!UUID_RE.test(materialId)) {
          return { ok: false, error: "Choose a valid recipe material." };
        }
        if (!Number.isFinite(materialQty) || materialQty <= 0 || materialQty > 100000) {
          return { ok: false, error: "Enter a valid recipe quantity greater than 0." };
        }
        if (seen.has(materialId)) {
          return { ok: false, error: "Each material can only appear once per item." };
        }
        seen.add(materialId);
        materials.push({ material_id: materialId, qty: Math.round(materialQty * 1000) / 1000 });
      }
    }
    items.push({
      item_id: itemId,
      unit_price: roundMoney(unitPrice),
      qty,
      customization_notes: notesRaw || null,
      materials,
    });
  }
  return { ok: true, items };
}

async function applyQuoteDraft(
  client: PoolClient,
  orderId: string,
  items: QuoteItemPayload[],
): Promise<void> {
  const itemIds = items.map((item) => item.item_id);
  const existingResult = await client.query<{
    id: string;
    variant_id: string | null;
    locked_by_quote_id: string | null;
  }>(
    `select id, variant_id, locked_by_quote_id
       from public.order_items
      where order_id = $1 and voided_at is null and id = any($2::uuid[])
      for update`,
    [orderId, itemIds],
  );
  const existing = new Map(existingResult.rows.map((row) => [row.id, row]));
  if (existing.size !== itemIds.length) {
    throw new Error("One of the quote items is no longer part of this order.");
  }

  const materialIds = Array.from(
    new Set(items.flatMap((item) => (item.materials ?? []).map((material) => material.material_id))),
  );
  const materialCosts = new Map<string, number>();
  if (materialIds.length > 0) {
    const materialResult = await client.query<{ id: string; unit_cost: string }>(
      `select id, unit_cost from public.materials where id = any($1::uuid[])`,
      [materialIds],
    );
    if (materialResult.rows.length !== materialIds.length) {
      throw new Error("One of the selected recipe materials no longer exists.");
    }
    for (const row of materialResult.rows) {
      materialCosts.set(row.id, Number(row.unit_cost));
    }
  }

  const variantIds = Array.from(
    new Set(
      items
        .map((item) => existing.get(item.item_id)?.variant_id)
        .filter((value): value is string => Boolean(value)),
    ),
  );
  const variantCosts = new Map<
    string,
    { miscCost: number; manualUnitCost: number | null; isAddon: boolean }
  >();
  if (variantIds.length > 0) {
    const variantResult = await client.query<{
      id: string;
      misc_cost: string;
      manual_unit_cost: string | null;
      is_addon: boolean;
    }>(
      `select v.id, v.misc_cost, v.manual_unit_cost, p.is_addon
         from public.product_variants v
         join public.products p on p.id = v.product_id
        where v.id = any($1::uuid[])`,
      [variantIds],
    );
    for (const row of variantResult.rows) {
      variantCosts.set(row.id, {
        miscCost: Number(row.misc_cost),
        manualUnitCost:
          row.manual_unit_cost === null ? null : Number(row.manual_unit_cost),
        isAddon: row.is_addon,
      });
    }
  }

  for (const item of items) {
    const row = existing.get(item.item_id)!;
    if (row.locked_by_quote_id) {
      throw new Error("Accepted quote lines are locked and cannot be edited.");
    }
    await client.query(
      `update public.order_items
          set unit_price = $2::numeric, qty = $3::numeric, customization_notes = $4,
              line_total = round($3::numeric * $2::numeric, 2)
        where id = $1 and order_id = $5`,
      [item.item_id, item.unit_price, item.qty, item.customization_notes, orderId],
    );
    if (item.materials !== undefined) {
      await client.query(`delete from public.order_item_materials where order_item_id = $1`, [
        item.item_id,
      ]);
      if (item.materials.length > 0) {
        await client.query(
          `insert into public.order_item_materials (order_item_id, material_id, qty)
           select $1, unnest($2::uuid[]), unnest($3::numeric[])`,
          [
            item.item_id,
            item.materials.map((material) => material.material_id),
            item.materials.map((material) => material.qty),
          ],
        );
      }
      const materialCost = item.materials.reduce(
        (sum, material) => sum + material.qty * (materialCosts.get(material.material_id) ?? 0),
        0,
      );
      const variantCost = row.variant_id ? variantCosts.get(row.variant_id) : undefined;
      const computedCost = variantCost?.isAddon
        ? (variantCost.manualUnitCost ?? 0) + variantCost.miscCost
        : materialCost + (variantCost?.miscCost ?? 0);
      await client.query(
        `update public.order_items set unit_cost_snap = $2::numeric where id = $1`,
        [item.item_id, roundMoney(computedCost)],
      );
    }
  }
  await client.query(`select 1 from public.recalc_order_totals($1)`, [orderId]);
}

export async function saveQuoteDraftAction(formData: FormData): Promise<void> {
  const session = await requireQuoteStaff();
  const orderId = str(formData, "order_id");
  const back = orderId ? `/staff/orders/${orderId}` : "/staff/orders";
  if (!UUID_RE.test(orderId)) fail("/staff/orders", "Missing order.");
  const payload = parseQuotePayload(str(formData, "payload"));
  if (!payload.ok) fail(back, payload.error);

  try {
    await withTransaction(async (client) => {
      const orderResult = await client.query<{ branch_id: string; status: string }>(
        `select branch_id, status from public.orders where id = $1 for update`,
        [orderId],
      );
      const order = orderResult.rows[0];
      if (!order) throw new Error("Order not found.");
      if (!session.branches.some((b) => b.id === order.branch_id && b.isActive)) {
        throw new Error("You do not have access to this order's branch.");
      }
      if (order.status !== "quote_pending") {
        throw new Error("The quote can only be edited while it is quote pending.");
      }
      await setAuditContext(client, { actorUserId: session.userId, branchId: order.branch_id });
      await applyQuoteDraft(client, orderId, payload.items);
      await client.query(
        `insert into public.order_events (order_id, type, note, actor_kind, actor_user_id)
         values ($1, 'quote_draft_saved', 'Quote draft lines saved', 'staff', $2)`,
        [orderId, session.userId],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not save the quote draft."));
  }
  revalidatePath(back);
  done(back, "Quote draft saved.");
}

export async function sendQuoteAction(formData: FormData): Promise<void> {
  const session = await requireQuoteStaff();
  const orderId = str(formData, "order_id");
  const back = orderId ? `/staff/orders/${orderId}` : "/staff/orders";
  if (!UUID_RE.test(orderId)) fail("/staff/orders", "Missing order.");
  const payload = parseQuotePayload(str(formData, "payload"));
  if (!payload.ok) fail(back, payload.error);
  const message = str(formData, "message");
  if (message.length > MAX_QUOTE_MESSAGE) {
    fail(back, `Keep the quote message under ${MAX_QUOTE_MESSAGE} characters.`);
  }
  const expiry = parseQuoteExpiryHours(str(formData, "expiry_hours"));
  if (!expiry.ok) fail(back, expiry.error);

  const orderResult = await query<{ branch_id: string; status: string; fulfillment_type: string }>(
    `select branch_id, status, fulfillment_type from public.orders where id = $1`,
    [orderId],
  );
  const order = orderResult.rows[0];
  if (!order) fail(back, "Order not found.");
  if (!session.branches.some((b) => b.id === order.branch_id && b.isActive)) {
    fail(back, "You do not have access to this order's branch.");
  }
  if (order.status !== "quote_pending") {
    fail(back, "The quote can only be sent while it is quote pending.");
  }
  let deliveryFee: number | null = null;
  if (order.fulfillment_type === "delivery") {
    const parsedFee = parseCustomerDeliveryFee(str(formData, "delivery_fee"));
    if (!parsedFee.ok) fail(back, parsedFee.error);
    deliveryFee = parsedFee.value;
  }

  let sentVersion = 1;
  let sentTotal = 0;
  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId, branchId: order.branch_id });
      await applyQuoteDraft(client, orderId, payload.items);
      const result = await client.query<{ version: number; total: string }>(
        `select version, total from public.send_quote($1, $2, $3, $4, $5)`,
        [orderId, session.userId, message || null, expiry.value, deliveryFee],
      );
      sentVersion = result.rows[0]?.version ?? 1;
      sentTotal = Number(result.rows[0]?.total ?? 0);
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not send the quote."));
  }
  revalidatePath(back);
  revalidatePath("/staff/orders");
  done(
    back,
    `Quote v${sentVersion} sent (${new Intl.NumberFormat("en-PH", {
      style: "currency",
      currency: "PHP",
    }).format(sentTotal)}). The customer can accept it on their tracking page.`,
  );
}

export async function resendQuoteEmailAction(formData: FormData): Promise<void> {
  const session = await requireQuoteStaff();
  const orderId = str(formData, "order_id");
  const back = orderId ? `/staff/orders/${orderId}` : "/staff/orders";
  if (!UUID_RE.test(orderId)) fail("/staff/orders", "Missing order.");
  try {
    await withTransaction(async (client) => {
      const orderResult = await client.query<{ branch_id: string }>(
        `select branch_id from public.orders where id = $1`,
        [orderId],
      );
      const order = orderResult.rows[0];
      if (!order) throw new Error("Order not found.");
      if (!session.branches.some((b) => b.id === order.branch_id && b.isActive)) {
        throw new Error("You do not have access to this order's branch.");
      }
      await setAuditContext(client, { actorUserId: session.userId, branchId: order.branch_id });
      await client.query(`select 1 from public.resend_quote($1, $2)`, [orderId, session.userId]);
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not resend the quote email."));
  }
  revalidatePath(back);
  done(back, "Quote email queued again (if the customer has an email on file).");
}

export interface QuoteResponseState {
  ok?: boolean;
  error?: string;
  message?: string;
}

export async function respondQuoteAction(
  _prev: QuoteResponseState | null,
  formData: FormData,
): Promise<QuoteResponseState> {
  const rawToken = str(formData, "token");
  const token = normalizeTrackingToken(rawToken);
  if (!token || !isTrackingToken(token)) return { error: "This tracking link is invalid." };
  const ip = await clientIp();
  if (!(await rateLimit(`tracker:quote:ip:${ip}`, 30, 600))) {
    return { error: "Too many attempts. Please wait a few minutes and try again." };
  }
  const validated = validateQuoteResponse(str(formData, "action"), str(formData, "note"));
  if (!validated.ok) return { error: validated.error };

  const orderResult = await query<{ id: string; branch_id: string; status: string }>(
    `select id, branch_id, status from public.orders where tracking_token = $1`,
    [token],
  );
  const order = orderResult.rows[0];
  if (!order) return { error: "This tracking link is invalid." };
  if (order.status !== "quoted") {
    return { error: "This quote is no longer open for a response." };
  }

  try {
    const result = await withTransaction(async (client) => {
      await setAuditContext(client, { actorKind: "customer", branchId: order.branch_id });
      const response = await client.query<{ status: string; version: number }>(
        `select status, version from public.respond_quote($1, $2, $3)`,
        [order.id, validated.action, validated.note],
      );
      return response.rows[0];
    });
    revalidatePath(`/t/${token}`);
    if (result?.status === "expired") {
      return {
        error: "This quote has expired and the order was cancelled. Please message us to request a new quote.",
      };
    }
    if (validated.action === "accept") {
      return {
        ok: true,
        message: "Quote accepted! You can now pay the minimum downpayment from this page to confirm your order.",
      };
    }
    if (validated.action === "request_changes") {
      return {
        ok: true,
        message: "Change request sent. Our team will review it and send you an updated quote.",
      };
    }
    return { ok: true, message: "Quote declined. This order is now cancelled." };
  } catch (error) {
    return { error: dbErrorMessage(error, "Could not save your quote response. Please try again.") };
  }
}
