"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { hasAdminAccess, normalizeEmail } from "@/lib/domain/access";
import { roundMoney, variantUnitCost, type RecipeLine } from "@/lib/domain/costing";
import {
  lineTotal,
  normalizeMobile,
  validatePriceOverride,
} from "@/lib/domain/pricing";
import { withTransaction } from "@/lib/db/server";
import { dbErrorMessage, setAuditContext } from "@/lib/db/audit";
import { getSession } from "@/lib/auth/session";

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function fail(path: string, message: string): never {
  redirect(`${path}?error=${encodeURIComponent(message)}`);
}

function done(path: string, message: string): never {
  redirect(`${path}?notice=${encodeURIComponent(message)}`);
}

async function requireOrderStaff() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!hasAdminAccess(session.roles)) redirect("/staff");
  return session;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface VariantInfo {
  variant_id: string;
  variant_name: string;
  sku: string;
  price: string;
  misc_cost: string;
  manual_unit_cost: string | null;
  product_name: string;
  is_addon: boolean;
}

export async function createOrderAction(formData: FormData): Promise<void> {
  const session = await requireOrderStaff();
  const back = "/admin/orders/new";

  const source = str(formData, "source") || "facebook";
  const branchId = str(formData, "branch_id");
  const buyerName = str(formData, "buyer_name");
  const buyerMobileRaw = str(formData, "buyer_mobile");
  const buyerEmailRaw = str(formData, "buyer_email");
  const fbName = str(formData, "fb_name") || null;
  const fulfillmentType = str(formData, "fulfillment_type") || "pickup";
  const fulfillmentDate = str(formData, "fulfillment_date");
  const slotId = str(formData, "slot_id");
  const recipientName = str(formData, "recipient_name") || null;
  const recipientMobile = normalizeMobile(str(formData, "recipient_mobile"));
  const cardMessage = str(formData, "card_message") || null;
  const specialInstructions = str(formData, "special_instructions") || null;
  const internalNotes = str(formData, "internal_notes") || null;
  const discountTotal = Number(str(formData, "discount_total") || "0");

  if (!["facebook", "phone", "walk_in", "other"].includes(source)) {
    fail(back, "Choose a valid order source.");
  }
  if (!["pickup", "delivery"].includes(fulfillmentType)) {
    fail(back, "Choose pickup or delivery.");
  }
  if (!branchId || !session.branches.some((b) => b.id === branchId && b.isActive)) {
    fail(back, "You do not have access to that branch.");
  }
  if (!buyerName) fail(back, "Buyer name is required.");
  const buyerMobile = normalizeMobile(buyerMobileRaw);
  if (buyerMobileRaw && !buyerMobile) fail(back, "Enter a valid PH mobile number (e.g. 0917 123 4567).");
  const buyerEmail = buyerEmailRaw ? normalizeEmail(buyerEmailRaw) : null;
  if (buyerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail)) {
    fail(back, "Enter a valid email address.");
  }
  if (!DATE_RE.test(fulfillmentDate)) fail(back, "Choose a fulfillment date.");
  if (!UUID_RE.test(slotId)) fail(back, "Choose a time slot.");
  if (fulfillmentType === "delivery" && !recipientName) {
    fail(back, "Recipient name is required for delivery.");
  }
  if (!Number.isFinite(discountTotal) || discountTotal < 0) {
    fail(back, "Discount must be 0 or more.");
  }

  const variantIds = formData.getAll("variant_id").map(String);
  const qtys = formData.getAll("qty").map(String);
  const prices = formData.getAll("unit_price").map(String);
  const reasons = formData.getAll("override_reason").map(String);
  const notes = formData.getAll("override_note").map(String);

  if (variantIds.length === 0) fail(back, "Add at least one item.");
  if (variantIds.length !== qtys.length || variantIds.length !== prices.length) {
    fail(back, "Invalid item rows.");
  }

  const rawItems = variantIds.map((variantId, index) => ({
    variantId: variantId.trim(),
    qty: Number(qtys[index] ?? "0"),
    unitPrice: Number(prices[index] ?? "0"),
    reason: (reasons[index] ?? "").trim() || null,
    note: (notes[index] ?? "").trim() || null,
  }));

  for (const item of rawItems) {
    if (!UUID_RE.test(item.variantId)) fail(back, "Choose a valid variant for every row.");
    if (!Number.isFinite(item.qty) || item.qty <= 0) fail(back, "Quantity must be greater than 0.");
    if (!Number.isFinite(item.unitPrice)) fail(back, "Enter a valid unit price.");
  }

  let orderId = "";
  try {
    orderId = await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId, branchId });

      const slotResult = await client.query<{ id: string }>(
        `select id from time_slots where id = $1 and is_active`,
        [slotId],
      );
      if (!slotResult.rows[0]) throw new Error("Time slot not found or inactive.");

      const variantResult = await client.query<VariantInfo>(
        `select v.id as variant_id, v.name as variant_name, v.sku, v.price, v.misc_cost,
                v.manual_unit_cost, p.name as product_name, p.is_addon
         from product_variants v
         join products p on p.id = v.product_id
         where v.id = any($1::uuid[]) and v.is_active`,
        [rawItems.map((item) => item.variantId)],
      );
      const variantMap = new Map(variantResult.rows.map((row) => [row.variant_id, row]));
      for (const item of rawItems) {
        const info = variantMap.get(item.variantId);
        if (!info) throw new Error("One of the selected variants is not active.");
        const catalogPrice = Number(info.price);
        const overrideError = validatePriceOverride(
          catalogPrice,
          item.unitPrice,
          item.reason,
          item.note,
        );
        if (overrideError) throw new Error(overrideError);
      }

      // Match or create the customer (mobile first, then email).
      let customerId: string | null = null;
      if (buyerMobile) {
        const existing = await client.query<{ id: string }>(
          `select id from customers where mobile = $1`,
          [buyerMobile],
        );
        customerId = existing.rows[0]?.id ?? null;
      }
      if (!customerId && buyerEmail) {
        const existing = await client.query<{ id: string }>(
          `select id from customers where lower(email) = $1 order by created_at limit 1`,
          [buyerEmail],
        );
        customerId = existing.rows[0]?.id ?? null;
      }
      if (!customerId) {
        const created = await client.query<{ id: string }>(
          `insert into customers (full_name, mobile, email, fb_name, created_by)
           values ($1, $2, $3, $4, $5) returning id`,
          [buyerName, buyerMobile, buyerEmail, fbName, session.userId],
        );
        customerId = created.rows[0].id;
      }

      const orderNoResult = await client.query<{ code: string }>(
        `select next_code('SH', null, 'SH', 3) as code`,
      );
      const orderNo = orderNoResult.rows[0].code;
      const trackingToken = randomBytes(24).toString("base64url");

      const orderResult = await client.query<{ id: string }>(
        `insert into orders (
           order_no, branch_id, source, customer_id, status, payment_status,
           fulfillment_type, fulfillment_date, slot_id, recipient_name, recipient_mobile,
           card_message, special_instructions, discount_total, delivery_fee,
           delivery_fee_status, other_charges, min_payment_required, tracking_token,
           confirmed_at, internal_notes, created_by
         ) values (
           $1,$2,$3,$4,'confirmed','unpaid',$5,$6,$7,$8,$9,$10,$11,$12,0,$13,0,0,$14,
           now(),$15,$16
         ) returning id`,
        [
          orderNo,
          branchId,
          source,
          customerId,
          fulfillmentType,
          fulfillmentDate,
          slotId,
          recipientName,
          recipientMobile,
          cardMessage,
          specialInstructions,
          roundMoney(discountTotal),
          fulfillmentType === "delivery" ? "pending" : "not_applicable",
          trackingToken,
          internalNotes,
          session.userId,
        ],
      );
      const newOrderId = orderResult.rows[0].id;

      for (const item of rawItems) {
        const info = variantMap.get(item.variantId)!;
        const catalogPrice = Number(info.price);

        const recipeResult = await client.query<{ quantity: string; unit_cost: string }>(
          `select ri.quantity, m.unit_cost
           from recipe_items ri join materials m on m.id = ri.material_id
           where ri.variant_id = $1`,
          [item.variantId],
        );
        const recipeLines: RecipeLine[] = recipeResult.rows.map((row) => ({
          quantity: Number(row.quantity),
          unitCost: Number(row.unit_cost),
        }));
        const cost = variantUnitCost({
          isAddon: info.is_addon,
          miscCost: Number(info.misc_cost),
          manualUnitCost:
            info.manual_unit_cost === null ? null : Number(info.manual_unit_cost),
          recipe: recipeLines,
        });
        const total = lineTotal(item.qty, item.unitPrice);
        const itemResult = await client.query<{ id: string }>(
          `insert into order_items (
             order_id, variant_id, product_name_snap, variant_name_snap, sku_snap,
             qty, catalog_price, unit_price, override_reason, override_note,
             line_total, unit_cost_snap, fulfillment_mode, created_by
           ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
           returning id`,
          [
            newOrderId,
            item.variantId,
            info.product_name,
            info.variant_name,
            info.sku,
            item.qty,
            catalogPrice,
            roundMoney(item.unitPrice),
            roundMoney(item.unitPrice) === roundMoney(catalogPrice) ? null : item.reason,
            roundMoney(item.unitPrice) === roundMoney(catalogPrice) ? null : item.note,
            total,
            cost,
            info.is_addon ? "counted" : "made_to_order",
            session.userId,
          ],
        );
        const orderItemId = itemResult.rows[0].id;
        if (!info.is_addon) {
          // Pre-fill materials from recipe times ordered qty (FR-INV-05).
          await client.query(
            `insert into order_item_materials (order_item_id, material_id, qty)
             select $1, ri.material_id, ri.quantity * $2
             from recipe_items ri
             where ri.variant_id = $3
             on conflict (order_item_id, material_id) do nothing`,
            [orderItemId, item.qty, item.variantId],
          );
        }
      }

      await client.query(`select assign_shelf_code($1)`, [newOrderId]);
      await client.query(`select recalc_order_totals($1)`, [newOrderId]);
      await client.query(
        `insert into order_events (order_id, type, to_value, actor_kind, actor_user_id)
         values ($1, 'created', 'confirmed', 'staff', $2)`,
        [newOrderId, session.userId],
      );
      return newOrderId;
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not create the order."));
  }

  revalidatePath("/admin/orders");
  done(`/admin/orders/${orderId}`, "Order created and confirmed.");
}

export async function recordPaymentAction(formData: FormData): Promise<void> {
  const session = await requireOrderStaff();
  const orderId = str(formData, "order_id");
  const back = orderId ? `/admin/orders/${orderId}` : "/admin/orders";
  const methodId = str(formData, "method_id");
  const kind = str(formData, "kind") || "payment";
  const amount = Number(str(formData, "amount"));
  const referenceNo = str(formData, "reference_no") || null;

  if (!UUID_RE.test(orderId)) fail("/admin/orders", "Missing order.");
  if (!UUID_RE.test(methodId)) fail(back, "Choose a payment method.");
  if (!["payment", "refund"].includes(kind)) fail(back, "Invalid payment kind.");
  if (!Number.isFinite(amount) || amount <= 0) fail(back, "Enter an amount greater than 0.");

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      const orderResult = await client.query<{ branch_id: string }>(
        `select branch_id from orders where id = $1`,
        [orderId],
      );
      const order = orderResult.rows[0];
      if (!order) throw new Error("Order not found.");
      if (!session.branches.some((b) => b.id === order.branch_id && b.isActive)) {
        throw new Error("You do not have access to this order's branch.");
      }
      const method = await client.query<{ id: string }>(
        `select id from payment_methods where id = $1 and is_active`,
        [methodId],
      );
      if (!method.rows[0]) throw new Error("Payment method is not available.");

      const paymentNoResult = await client.query<{ code: string }>(
        `select next_code('PY', null, 'PY', 4) as code`,
      );
      const paymentNo = paymentNoResult.rows[0].code;
      const paymentResult = await client.query<{ id: string }>(
        `insert into payments (
           payment_no, order_id, branch_id, method_id, kind, amount, reference_no,
           paid_at, status, submitted_by_kind, submitted_by_user_id, verified_by,
           verified_at, created_by
         ) values ($1,$2,$3,$4,$5,$6,$7,now(),'verified','staff',$8,$8,now(),$8)
         returning id`,
        [
          paymentNo,
          orderId,
          order.branch_id,
          methodId,
          kind,
          roundMoney(amount),
          referenceNo,
          session.userId,
        ],
      );
      await client.query(`select recalc_order_totals($1)`, [orderId]);
      await client.query(
        `insert into order_events (order_id, type, to_value, note, actor_kind, actor_user_id)
         values ($1, 'payment_recorded', $2, $3, 'staff', $4)`,
        [
          orderId,
          kind,
          `${paymentNo} · ${kind} ₱${roundMoney(amount).toFixed(2)}`,
          session.userId,
        ],
      );
      void paymentResult;
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not record the payment."));
  }

  revalidatePath(back);
  revalidatePath("/admin/payments");
  done(back, kind === "refund" ? "Refund recorded." : "Payment recorded.");
}

export async function verifyPaymentAction(formData: FormData): Promise<void> {
  const session = await requireOrderStaff();
  const paymentId = str(formData, "payment_id");
  if (!UUID_RE.test(paymentId)) fail("/admin/payments", "Missing payment.");
  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      const result = await client.query<{ order_id: string }>(
        `select (public.verify_payment($1, $2)).order_id`,
        [paymentId, session.userId],
      );
      if (result.rows[0]) {
        await client.query(
          `insert into order_events (order_id, type, to_value, actor_kind, actor_user_id)
           values ($1, 'payment_verified', $2, 'staff', $3)`,
          [result.rows[0].order_id, paymentId, session.userId],
        );
      }
    });
  } catch (error) {
    fail("/admin/payments", dbErrorMessage(error, "Could not verify the payment."));
  }
  revalidatePath("/admin/payments");
  done("/admin/payments", "Payment verified.");
}

export async function rejectPaymentAction(formData: FormData): Promise<void> {
  const session = await requireOrderStaff();
  const paymentId = str(formData, "payment_id");
  const reason = str(formData, "reason");
  if (!UUID_RE.test(paymentId)) fail("/admin/payments", "Missing payment.");
  if (!reason) fail("/admin/payments", "Enter a rejection reason.");
  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      const result = await client.query<{ order_id: string }>(
        `select (public.reject_payment($1, $2, $3)).order_id`,
        [paymentId, session.userId, reason],
      );
      if (result.rows[0]) {
        await client.query(
          `insert into order_events (order_id, type, note, actor_kind, actor_user_id)
           values ($1, 'payment_rejected', $2, 'staff', $3)`,
          [result.rows[0].order_id, reason, session.userId],
        );
      }
    });
  } catch (error) {
    fail("/admin/payments", dbErrorMessage(error, "Could not reject the payment."));
  }
  revalidatePath("/admin/payments");
  done("/admin/payments", "Payment rejected.");
}
