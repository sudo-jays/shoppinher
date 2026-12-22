"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { hasAdminAccess, normalizeEmail } from "@/lib/domain/access";
import { extractScanCode } from "@/lib/domain/codes";
import { parseCoordinates, parseCustomerDeliveryFee } from "@/lib/domain/delivery";
import { isValidIsoDate } from "@/lib/domain/format";
import { roundMoney, variantUnitCost, type RecipeLine } from "@/lib/domain/costing";
import {
  lineTotal,
  normalizeMobile,
  validatePriceOverride,
} from "@/lib/domain/pricing";
import { convertPaymentIntentForFulfillment } from "@/lib/domain/paymentIntent";
import { canChangeFulfillmentType, type OrderStatus } from "@/lib/domain/statusGates";
import { query, withTransaction } from "@/lib/db/server";
import { dbErrorMessage, setAuditContext } from "@/lib/db/audit";
import { getSession } from "@/lib/auth/session";
import { generateUniqueTrackingToken } from "@/lib/tracking";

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

export interface CreateOrderState {
  error?: string;
}

export async function createOrderAction(
  _prev: CreateOrderState | null,
  formData: FormData,
): Promise<CreateOrderState> {
  const session = await requireOrderStaff();
  const err = (message: string): CreateOrderState => ({ error: message });

  const source = str(formData, "source") || "facebook";
  const branchId = str(formData, "branch_id");
  const buyerName = str(formData, "buyer_name");
  const buyerMobileRaw = str(formData, "buyer_mobile");
  const buyerEmailRaw = str(formData, "buyer_email");
  const fbName = str(formData, "fb_name") || null;
  const fbUrl = str(formData, "fb_conversation_url") || null;
  const fulfillmentType = str(formData, "fulfillment_type") || "pickup";
  const fulfillmentDate = str(formData, "fulfillment_date");
  const slotId = str(formData, "slot_id");
  const recipientNameRaw = str(formData, "recipient_name");
  const recipientMobileRaw = str(formData, "recipient_mobile");
  const addressLine = str(formData, "address_line");
  const barangay = str(formData, "barangay");
  const municipality = str(formData, "municipality");
  const landmark = str(formData, "landmark") || null;
  const latRaw = str(formData, "lat");
  const lngRaw = str(formData, "lng");
  const cardMessage = str(formData, "card_message") || null;
  const specialInstructions = str(formData, "special_instructions") || null;
  const internalNotes = str(formData, "internal_notes") || null;
  const discountTotal = Number(str(formData, "discount_total") || "0");
  const amountReceivedRaw = str(formData, "amount_received");
  const amountReceived = amountReceivedRaw === "" ? 0 : Number(amountReceivedRaw);
  const paymentMethodId = str(formData, "payment_method_id");
  const paymentReference = str(formData, "payment_reference") || null;
  const saveAsQuote = formData.get("save_as_quote") === "on";
  let deliveryFee = 0;

  if (!["facebook", "phone", "walk_in", "other"].includes(source)) {
    return err("Choose a valid order source.");
  }
  if (!["pickup", "delivery"].includes(fulfillmentType)) {
    return err("Choose pickup or delivery.");
  }
  if (!branchId || !session.branches.some((b) => b.id === branchId && b.isActive)) {
    return err("You do not have access to that branch.");
  }
  if (!buyerName) return err("Buyer name is required.");
  const buyerMobile = normalizeMobile(buyerMobileRaw);
  if (buyerMobileRaw && !buyerMobile) {
    return err("Enter a valid PH mobile number (e.g. 0917 123 4567).");
  }
  const buyerEmail = buyerEmailRaw ? normalizeEmail(buyerEmailRaw) : null;
  if (buyerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail)) {
    return err("Enter a valid email address.");
  }
  if (fbUrl && !/^https?:\/\/\S+$/i.test(fbUrl)) {
    return err("Facebook conversation link must start with http:// or https://.");
  }
  if (!isValidIsoDate(fulfillmentDate)) {
    return err("Choose a valid fulfillment date.");
  }
  if (!UUID_RE.test(slotId)) return err("Choose a time slot.");

  let recipientName: string | null = null;
  let recipientMobile: string | null = null;
  let deliveryAddress: string | null = null;
  let deliveryBarangay: string | null = null;
  let deliveryMunicipality: string | null = null;
  let deliveryLandmark: string | null = null;
  let deliveryLat: number | null = null;
  let deliveryLng: number | null = null;

  if (fulfillmentType === "delivery") {
    if (!recipientNameRaw) return err("Recipient name is required for delivery.");
    recipientName = recipientNameRaw;
    recipientMobile = normalizeMobile(recipientMobileRaw);
    if (!recipientMobileRaw || !recipientMobile) {
      return err("Enter a valid recipient mobile number (e.g. 0917 123 4567).");
    }
    if (!addressLine) return err("Street address is required for delivery.");
    if (!barangay) return err("Barangay is required for delivery.");
    if (!municipality) return err("Municipality/city is required for delivery.");
    const coords = parseCoordinates(latRaw, lngRaw);
    if (coords === "invalid") {
      return err("Enter a valid map pin (latitude/longitude) or clear it.");
    }
    if (coords) {
      deliveryLat = coords.lat;
      deliveryLng = coords.lng;
    }
    deliveryAddress = addressLine;
    deliveryBarangay = barangay;
    deliveryMunicipality = municipality;
    deliveryLandmark = landmark;
    const rawFee = str(formData, "delivery_fee");
    if (!saveAsQuote) {
      const customerFee = parseCustomerDeliveryFee(rawFee);
      if (!customerFee.ok) return err(customerFee.error);
      deliveryFee = customerFee.value;
    } else if (rawFee !== "") {
      const customerFee = parseCustomerDeliveryFee(rawFee);
      if (!customerFee.ok) return err(customerFee.error);
      deliveryFee = customerFee.value;
    }
  }
  if (!Number.isFinite(discountTotal) || discountTotal < 0) {
    return err("Discount must be 0 or more.");
  }
  if (!Number.isFinite(amountReceived) || amountReceived < 0) {
    return err("Enter a valid downpayment amount (0 or more).");
  }
  if (saveAsQuote) {
    const settingResult = await query<{ value: unknown }>(
      `select value from settings where key = 'custom_orders_enabled'`,
    );
    if (settingResult.rows[0]?.value === false) {
      return err("Custom order requests are currently disabled in Storefront settings.");
    }
  }
  if (saveAsQuote && roundMoney(amountReceived) > 0) {
    return err("Quotes are created without payments. Clear the downpayment amount to create a quote.");
  }
  if (roundMoney(amountReceived) > 0 && !UUID_RE.test(paymentMethodId)) {
    return err("Choose the payment method for the downpayment.");
  }

  const variantIds = formData.getAll("variant_id").map(String);
  const qtys = formData.getAll("qty").map(String);
  const prices = formData.getAll("unit_price").map(String);
  const reasons = formData.getAll("override_reason").map(String);
  const notes = formData.getAll("override_note").map(String);

  if (variantIds.length === 0) return err("Add at least one item.");
  if (variantIds.length !== qtys.length || variantIds.length !== prices.length) {
    return err("Invalid item rows.");
  }

  const rawItems = variantIds.map((variantId, index) => ({
    variantId: variantId.trim(),
    qty: Number(qtys[index] ?? "0"),
    unitPrice: Number(prices[index] ?? "0"),
    reason: (reasons[index] ?? "").trim() || null,
    note: (notes[index] ?? "").trim() || null,
  }));
  for (const item of rawItems) {
    if (!UUID_RE.test(item.variantId)) return err("Choose a valid variant for every row.");
    if (!Number.isFinite(item.qty) || item.qty <= 0 || item.qty > 10000) {
      return err("Quantity must be greater than 0 and at most 10000.");
    }
    if (!Number.isFinite(item.unitPrice)) return err("Enter a valid unit price.");
  }

  const todayResult = await query<{ today: string }>(
    `select to_char(now() at time zone 'Asia/Manila', 'YYYY-MM-DD') as today`,
  );
  const today = todayResult.rows[0]?.today ?? "";
  if (today && fulfillmentDate < today) {
    return err("Fulfillment date cannot be in the past.");
  }

  let createdOrderId = "";
  try {
    createdOrderId = await withTransaction(async (client) => {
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
         where v.id = any($1::uuid[]) and v.is_active and p.status = 'active'`,
        [rawItems.map((item) => item.variantId)],
      );
      const variantMap = new Map(variantResult.rows.map((row) => [row.variant_id, row]));
      let subtotal = 0;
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
        subtotal += lineTotal(item.qty, item.unitPrice);
      }
      if (roundMoney(discountTotal) > roundMoney(subtotal)) {
        throw new Error("Discount cannot be greater than the items subtotal.");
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
      const trackingToken = await generateUniqueTrackingToken(client);

      const orderResult = await client.query<{ id: string }>(
        `insert into orders (
           order_no, branch_id, source, customer_id, status, payment_status,
           fulfillment_type, fulfillment_date, slot_id, recipient_name, recipient_mobile,
           card_message, special_instructions, discount_total, delivery_fee,
           delivery_fee_status, other_charges, min_payment_required, tracking_token,
           expires_at, confirmed_at, internal_notes, fb_conversation_url, created_by
         ) values (
           $1,$2,$3,$4,$5,'unpaid',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,0,0,$16,
           null,null,$17,$18,$19
         ) returning id`,
        [
          orderNo,
          branchId,
          source,
          customerId,
          saveAsQuote ? "quote_pending" : "awaiting_payment",
          fulfillmentType,
          fulfillmentDate,
          slotId,
          recipientName,
          recipientMobile,
          cardMessage,
          specialInstructions,
          roundMoney(discountTotal),
          fulfillmentType === "delivery" ? deliveryFee : 0,
          saveAsQuote
            ? fulfillmentType === "delivery"
              ? "pending"
              : "not_applicable"
            : fulfillmentType === "delivery"
              ? "set"
              : "not_applicable",
          trackingToken,
          internalNotes,
          fbUrl,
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

      if (fulfillmentType === "delivery") {
        await client.query(
          `insert into deliveries (
             order_id, status, address_line, barangay, municipality, landmark,
             lat, lng, rider_fee, created_by
           ) values ($1, 'pending', $2, $3, $4, $5, $6, $7, 0, $8)`,
          [
            newOrderId,
            deliveryAddress,
            deliveryBarangay,
            deliveryMunicipality,
            deliveryLandmark,
            deliveryLat,
            deliveryLng,
            session.userId,
          ],
        );
      }

      const recalculated = await client.query<{
        total: string;
        min_payment_required: string;
        balance: string;
        status: string;
      }>(
        `select total, min_payment_required, balance, status
           from public.recalc_order_totals($1)`,
        [newOrderId],
      );
      const total = roundMoney(Number(recalculated.rows[0]?.total ?? 0));
      const minRequired = roundMoney(Number(recalculated.rows[0]?.min_payment_required ?? 0));
      const received = roundMoney(amountReceived);
      if (received > total) {
        throw new Error("Downpayment cannot be more than the order total.");
      }
      let paymentNote = "";
      if (saveAsQuote) {
        paymentNote = " · quote requested (price to follow)";
      } else if (received > 0) {
        const methodResult = await client.query<{ id: string; name: string }>(
          `select id, name from payment_methods
            where id = $1 and is_active and available_in_store`,
          [paymentMethodId],
        );
        const method = methodResult.rows[0];
        if (!method) throw new Error("That payment method is not available in store.");
        await client.query(
          `select 1 from public.record_staff_payment($1, $2, 'payment', $3, $4, $5)`,
          [newOrderId, paymentMethodId, received, paymentReference, session.userId],
        );
        paymentNote = ` · downpayment ₱${received.toFixed(2)} via ${method.name}`;
      } else {
        paymentNote = " · awaiting downpayment";
      }
      const finalOrder = await client.query<{ status: string }>(
        `select status from orders where id = $1`,
        [newOrderId],
      );
      const finalStatus = finalOrder.rows[0]?.status ?? "awaiting_payment";
      await client.query(
        `insert into order_events (order_id, type, to_value, note, actor_kind, actor_user_id)
         values ($1, 'created', $2, $3, 'staff', $4)`,
        [
          newOrderId,
          finalStatus,
          `Encoded via ${source} · ${fulfillmentType}${paymentNote}${
            finalStatus === "awaiting_payment"
              ? ` · minimum downpayment ₱${minRequired.toFixed(2)}`
              : ""
          }`,
          session.userId,
        ],
      );
      return newOrderId;
    });
  } catch (error) {
    return err(dbErrorMessage(error, "Could not create the order."));
  }

  revalidatePath("/staff/orders");
  revalidatePath("/staff/payments");
  const noticeResult = await query<{ status: string; min_payment_required: string }>(
    `select status, min_payment_required from orders where id = $1`,
    [createdOrderId],
  );
  const createdStatus = noticeResult.rows[0]?.status ?? "awaiting_payment";
  const minNotice = Number(noticeResult.rows[0]?.min_payment_required ?? 0);
  redirect(
    `/staff/orders/${createdOrderId}?notice=${encodeURIComponent(
      createdStatus === "quote_pending"
        ? "Quote created — add items, set prices and delivery fee, then send the quote to the customer."
        : createdStatus === "confirmed"
          ? "Order created and confirmed."
          : `Order created — awaiting payment confirmation (minimum downpayment ₱${minNotice.toFixed(2)}).`,
    )}`,
  );
}

export async function recordPaymentAction(formData: FormData): Promise<void> {
  const session = await requireOrderStaff();
  const orderId = str(formData, "order_id");
  const back = orderId ? `/staff/orders/${orderId}` : "/staff/orders";
  const methodId = str(formData, "method_id");
  const kind = str(formData, "kind") || "payment";
  const amount = Number(str(formData, "amount"));
  const referenceNo = str(formData, "reference_no") || null;

  if (!UUID_RE.test(orderId)) fail("/staff/orders", "Missing order.");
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
      await client.query(
        `select 1 from public.record_staff_payment($1, $2, $3, $4, $5, $6)`,
        [orderId, methodId, kind, roundMoney(amount), referenceNo, session.userId],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not record the payment."));
  }

  revalidatePath(back);
  revalidatePath(`/staff/orders/${orderId}`);
  revalidatePath("/staff/payments");
  done(back, kind === "refund" ? "Refund recorded." : "Payment recorded.");
}

export async function confirmCashPaymentAction(formData: FormData): Promise<void> {
  const session = await requireOrderStaff();
  const orderId = str(formData, "order_id");
  const back = safeReturn(
    str(formData, "return_to"),
    orderId ? `/staff/orders/${orderId}` : "/staff/orders",
  );
  if (!UUID_RE.test(orderId)) fail("/staff/orders", "Missing order.");

  let paidAmount = 0;
  try {
    paidAmount = await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      const orderResult = await client.query<{ branch_id: string; order_no: string }>(
        `select branch_id, order_no from orders where id = $1`,
        [orderId],
      );
      const order = orderResult.rows[0];
      if (!order) throw new Error("Order not found.");
      if (!session.branches.some((b) => b.id === order.branch_id && b.isActive)) {
        throw new Error("You do not have access to this order's branch.");
      }
      const result = await client.query<{ payment_no: string; amount: string }>(
        `select payment_no, amount from public.confirm_cash_payment($1, $2)`,
        [orderId, session.userId],
      );
      const payment = result.rows[0];
      if (!payment) throw new Error("Could not confirm the cash payment.");
      await client.query(
        `insert into scan_log (code, context, result, user_id, branch_id)
         values ($1, 'cash_payment', $2, $3, $4)`,
        [order.order_no, payment.payment_no, session.userId, order.branch_id],
      );
      return Number(payment.amount);
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not confirm the cash payment."));
  }

  revalidatePath(back);
  revalidatePath(`/staff/orders/${orderId}`);
  revalidatePath("/staff/orders");
  revalidatePath("/staff/payments");
  done(back, `Cash payment ₱${paidAmount.toFixed(2)} confirmed.`);
}

export async function verifyPaymentAction(formData: FormData): Promise<void> {
  const session = await requireOrderStaff();
  const paymentId = str(formData, "payment_id");
  if (!UUID_RE.test(paymentId)) fail("/staff/payments", "Missing payment.");
  try {
    await withTransaction(async (client) => {
      const paymentInfo = await client.query<{ branch_id: string }>(
        `select o.branch_id from payments p join orders o on o.id = p.order_id
          where p.id = $1`,
        [paymentId],
      );
      const branchId = paymentInfo.rows[0]?.branch_id;
      if (!branchId) throw new Error("Payment not found.");
      if (!session.branches.some((b) => b.id === branchId && b.isActive)) {
        throw new Error("You do not have access to this payment's branch.");
      }
      await setAuditContext(client, { actorUserId: session.userId, branchId });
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
    fail("/staff/payments", dbErrorMessage(error, "Could not verify the payment."));
  }
  revalidatePath("/staff/payments");
  done("/staff/payments", "Payment verified.");
}

export async function rejectPaymentAction(formData: FormData): Promise<void> {
  const session = await requireOrderStaff();
  const paymentId = str(formData, "payment_id");
  const reason = str(formData, "reason");
  if (!UUID_RE.test(paymentId)) fail("/staff/payments", "Missing payment.");
  if (!reason) fail("/staff/payments", "Enter a rejection reason.");
  try {
    await withTransaction(async (client) => {
      const paymentInfo = await client.query<{ branch_id: string }>(
        `select o.branch_id from payments p join orders o on o.id = p.order_id
          where p.id = $1`,
        [paymentId],
      );
      const branchId = paymentInfo.rows[0]?.branch_id;
      if (!branchId) throw new Error("Payment not found.");
      if (!session.branches.some((b) => b.id === branchId && b.isActive)) {
        throw new Error("You do not have access to this payment's branch.");
      }
      await setAuditContext(client, { actorUserId: session.userId, branchId, reason });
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
    fail("/staff/payments", dbErrorMessage(error, "Could not reject the payment."));
  }
  revalidatePath("/staff/payments");
  done("/staff/payments", "Payment rejected.");
}

function safeReturn(value: string, fallback: string): string {
  return value.startsWith("/") && !value.startsWith("//") ? value : fallback;
}

function roleFlags(roles: readonly string[]) {
  return {
    owner: roles.includes("owner"),
    cashier: roles.includes("cashier"),
    florist: roles.includes("florist"),
  };
}

export async function setOrderStatusAction(formData: FormData): Promise<void> {
  const session = await getSession();
  if (!session) redirect("/login");
  const orderId = str(formData, "order_id");
  const to = str(formData, "to");
  const reason = str(formData, "reason") || null;
  const override = formData.get("override") === "true";
  const back = safeReturn(str(formData, "return_to"), orderId ? `/staff/orders/${orderId}` : "/staff/orders");
  if (!UUID_RE.test(orderId)) fail("/staff/orders", "Missing order.");

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, {
        actorUserId: session.userId,
        branchId: session.defaultBranchId,
        reason,
      });
      const orderBranch = await client.query<{ branch_id: string }>(
        `select branch_id from orders where id = $1`,
        [orderId],
      );
      const branchId = orderBranch.rows[0]?.branch_id;
      if (!branchId) throw new Error("Order not found.");
      if (!session.branches.some((b) => b.id === branchId && b.isActive)) {
        throw new Error("You do not have access to this order's branch.");
      }
      const flags = roleFlags(session.roles);
      await client.query(
        `select public.set_order_status($1, $2, $3, $4, $5, $6, $7, $8)`,
        [orderId, to, session.userId, flags.owner, flags.cashier, flags.florist, reason, override],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not update the order status."));
  }
  revalidatePath(back);
  revalidatePath(`/staff/orders/${orderId}`);
  revalidatePath(`/staff/orders/${orderId}`);
  revalidatePath("/staff/orders");
  revalidatePath("/staff/production");
  revalidatePath("/staff/orders");
  done(back, `Status updated to ${to.replaceAll("_", " ")}.`);
}

export async function reassignOrderScheduleAction(formData: FormData): Promise<void> {
  const session = await requireOrderStaff();
  const orderId = str(formData, "order_id");
  const date = str(formData, "fulfillment_date");
  const slotId = str(formData, "slot_id");
  const back = `/staff/orders/${orderId}`;
  if (!UUID_RE.test(orderId)) fail("/staff/orders", "Missing order.");
  if (!DATE_RE.test(date)) fail(back, "Choose a fulfillment date.");
  if (!UUID_RE.test(slotId)) fail(back, "Choose a time slot.");

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      const orderResult = await client.query<{
        branch_id: string;
        fulfillment_date: string;
        slot_id: string | null;
        status: string;
        shelf_no: string | null;
      }>(
        `select branch_id, to_char(fulfillment_date, 'YYYY-MM-DD') as fulfillment_date,
                slot_id, status, shelf_no
         from orders where id = $1 for update`,
        [orderId],
      );
      const order = orderResult.rows[0];
      if (!order) throw new Error("Order not found.");
      if (["completed", "cancelled", "expired"].includes(order.status)) {
        throw new Error("Completed or cancelled orders cannot be rescheduled.");
      }
      const slot = await client.query<{ id: string }>(
        `select id from time_slots where id = $1 and is_active`,
        [slotId],
      );
      if (!slot.rows[0]) throw new Error("Time slot not found or inactive.");

      const changed = order.fulfillment_date !== date || order.slot_id !== slotId;
      if (!changed) return;
      if (order.shelf_no) {
        await client.query(`update orders set shelf_no = null, tag_outdated = true where id = $1`, [
          orderId,
        ]);
      }
      await client.query(
        `update orders set fulfillment_date = $2, slot_id = $3 where id = $1`,
        [orderId, date, slotId],
      );
      const needsShelf = !["quote_pending", "quoted"].includes(order.status);
      const newShelf = needsShelf
        ? await client.query<{ shelf: string }>(
            `select public.assign_shelf_code($1) as shelf`,
            [orderId],
          )
        : { rows: [{ shelf: "—" }] };
      await client.query(
        `insert into order_events (order_id, type, from_value, to_value, note, actor_kind, actor_user_id)
         values ($1, 'rescheduled', $2, $3, $4, 'staff', $5)`,
        [
          orderId,
          `${order.fulfillment_date}`,
          `${date}${needsShelf ? ` · shelf ${newShelf.rows[0]?.shelf ?? "—"}` : ""}`,
          order.shelf_no ? "Shelf code reassigned; tag outdated" : null,
          session.userId,
        ],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not reschedule the order."));
  }
  revalidatePath(back);
  done(back, "Schedule saved and shelf code updated.");
}

export async function setDeliveryFeeAction(formData: FormData): Promise<void> {
  const session = await requireOrderStaff();
  const orderId = str(formData, "order_id");
  const back = `/staff/orders/${orderId}`;
  const customerFeeResult = parseCustomerDeliveryFee(str(formData, "delivery_fee"));
  const riderFeeRaw = str(formData, "rider_fee");
  let riderFee: number | null = null;
  if (riderFeeRaw !== "") {
    const parsed = Number(riderFeeRaw);
    if (!Number.isFinite(parsed) || parsed < 0) fail(back, "Enter a valid rider fee.");
    riderFee = roundMoney(parsed);
  }
  if (!UUID_RE.test(orderId)) fail("/staff/orders", "Missing order.");
  if (!customerFeeResult.ok) fail(back, customerFeeResult.error);
  const customerFee = customerFeeResult.value;

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      const orderResult = await client.query<{
        fulfillment_type: string;
        status: string;
        accepted_quote_id: string | null;
      }>(
        `select fulfillment_type, status, accepted_quote_id
           from orders where id = $1 for update`,
        [orderId],
      );
      const order = orderResult.rows[0];
      if (!order) throw new Error("Order not found.");
      if (order.fulfillment_type !== "delivery") {
        throw new Error("Only delivery orders have a delivery fee.");
      }
      if (["quote_pending", "quoted"].includes(order.status)) {
        throw new Error("Set the delivery fee in the quote editor and send the quote.");
      }
      if (order.accepted_quote_id) {
        throw new Error("Delivery fee is locked by the customer's accepted quote.");
      }
      if (["completed", "cancelled", "expired"].includes(order.status)) {
        throw new Error("Delivery fee cannot be changed on a completed or cancelled order.");
      }
      await client.query(
        `update orders set delivery_fee = $2, delivery_fee_status = 'set' where id = $1`,
        [orderId, roundMoney(customerFee)],
      );
      await client.query(
        `insert into deliveries (order_id, status) values ($1, 'pending')
         on conflict (order_id) do nothing`,
        [orderId],
      );
      const deliveryResult = await client.query<{
        carrier_type: string | null;
        rider_fee: string;
        rider_fee_status: string;
      }>(
        `select carrier_type, rider_fee, rider_fee_status
           from deliveries where order_id = $1 for update`,
        [orderId],
      );
      const delivery = deliveryResult.rows[0]!;
      let riderFeeNote = `Rider fee unchanged (₱${Number(delivery.rider_fee).toFixed(2)})`;
      if (riderFee !== null) {
        const sameAccepted =
          delivery.rider_fee_status === "accepted" &&
          roundMoney(Number(delivery.rider_fee)) === riderFee;
        if (!sameAccepted) {
          const courierFee = delivery.carrier_type === "courier";
          await client.query(
            `update deliveries set
               rider_fee = $2,
               rider_fee_status = $3,
               rider_fee_proposed = null,
               rider_fee_note = null,
               rider_fee_accepted_at = case when $3 = 'accepted' then coalesce(rider_fee_accepted_at, now()) else null end
             where order_id = $1`,
            [orderId, riderFee, courierFee ? "accepted" : "pending"],
          );
          riderFeeNote = courierFee
            ? `Courier fee ₱${riderFee.toFixed(2)}`
            : `Rider fee ₱${riderFee.toFixed(2)} — waiting for rider acceptance`;
        } else {
          riderFeeNote = `Rider fee ₱${riderFee.toFixed(2)} accepted`;
        }
      }
      const recalc = await client.query<{ total: string; amount_paid: string }>(
        `select total, amount_paid from public.recalc_order_totals($1)`,
        [orderId],
      );
      if (Number(recalc.rows[0]?.amount_paid ?? 0) > Number(recalc.rows[0]?.total ?? 0)) {
        await client.query(`update orders set refund_due = true where id = $1`, [orderId]);
      }
      await client.query(
        `insert into order_events (order_id, type, to_value, note, actor_kind, actor_user_id)
         values ($1, 'delivery_fee_set', $2, $3, 'staff', $4)`,
        [orderId, String(roundMoney(customerFee)), riderFeeNote, session.userId],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not set the delivery fee."));
  }
  revalidatePath(back);
  revalidatePath("/staff/dispatch");
  done(back, "Delivery fee set and totals recalculated.");
}

export async function approveRiderFeeAction(formData: FormData): Promise<void> {
  const session = await requireOrderStaff();
  const orderId = str(formData, "order_id");
  const back = safeReturn(
    str(formData, "return_to"),
    orderId ? `/staff/orders/${orderId}` : "/staff/dispatch",
  );
  if (!UUID_RE.test(orderId)) fail("/staff/orders", "Missing order.");
  let approvedFee = 0;
  let feePromoted = false;
  try {
    const result = await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId });
      const orderResult = await client.query<{
        branch_id: string;
        delivery_fee_status: string;
        delivery_rider_fee_status: string | null;
      }>(
        `select o.branch_id, o.delivery_fee_status, d.rider_fee_status as delivery_rider_fee_status
           from orders o
           left join deliveries d on d.order_id = o.id
          where o.id = $1`,
        [orderId],
      );
      const order = orderResult.rows[0];
      if (!order) throw new Error("Order not found.");
      if (!session.branches.some((b) => b.id === order.branch_id && b.isActive)) {
        throw new Error("You do not have access to this order's branch.");
      }
      const approved = await client.query<{ rider_fee: string }>(
        `select rider_fee from public.staff_approve_rider_fee($1, $2)`,
        [orderId, session.userId],
      );
      return {
        fee: Number(approved.rows[0]?.rider_fee ?? 0),
        promoted:
          order.delivery_fee_status === "pending" &&
          order.delivery_rider_fee_status !== "accepted",
      };
    });
    approvedFee = result.fee;
    feePromoted = result.promoted;
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not approve the rider fee."));
  }
  revalidatePath(back);
  revalidatePath(`/staff/orders/${orderId}`);
  revalidatePath("/staff/dispatch");
  done(
    back,
    feePromoted
      ? `Rider fee ₱${approvedFee.toFixed(2)} approved and customer delivery fee set to ₱${approvedFee.toFixed(2)}.`
      : `Rider fee ₱${approvedFee.toFixed(2)} approved.`,
  );
}

export async function setDeliveryCarrierAction(formData: FormData): Promise<void> {
  const session = await requireOrderStaff();
  const orderId = str(formData, "order_id");
  const back = safeReturn(
    str(formData, "return_to"),
    orderId ? `/staff/orders/${orderId}` : "/staff/orders",
  );
  const carrierType = str(formData, "carrier_type");
  const courierName = str(formData, "courier_name") || null;
  const courierRef = str(formData, "courier_ref") || null;
  const riderId = str(formData, "rider_id");
  const riderFeeRaw = str(formData, "rider_fee");

  if (!UUID_RE.test(orderId)) fail("/staff/orders", "Missing order.");
  if (!["rider", "courier"].includes(carrierType)) fail(back, "Choose rider or courier.");
  if (carrierType === "courier" && !courierName) fail(back, "Enter the courier name.");
  if (carrierType === "rider" && !UUID_RE.test(riderId)) fail(back, "Choose a rider.");

  let riderFee: number | null = null;
  if (riderFeeRaw !== "") {
    const parsedFee = Number(riderFeeRaw);
    if (!Number.isFinite(parsedFee) || parsedFee < 0) fail(back, "Enter a valid rider fee.");
    riderFee = roundMoney(parsedFee);
  }

  let controlNo: string | null = null;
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
      const result = await client.query<{ control_no: string | null }>(
        `select control_no from public.assign_delivery_carrier($1, $2, $3::uuid, $4, $5, $6::numeric, $7)`,
        [
          orderId,
          carrierType,
          carrierType === "rider" ? riderId : null,
          courierName,
          courierRef,
          riderFee,
          session.userId,
        ],
      );
      controlNo = result.rows[0]?.control_no ?? null;
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not assign the courier."));
  }
  revalidatePath(back);
  revalidatePath(`/staff/orders/${orderId}`);
  revalidatePath("/staff/orders");
  revalidatePath("/staff/dispatch");
  done(back, `Courier assigned${controlNo ? ` · ${controlNo}` : ""}.`);
}

export async function requestBalanceAction(formData: FormData): Promise<void> {
  const session = await requireOrderStaff();
  const orderId = str(formData, "order_id");
  const back = `/staff/orders/${orderId}`;
  if (!UUID_RE.test(orderId)) fail("/staff/orders", "Missing order.");
  try {
    await withTransaction(async (client) => {
      const orderInfo = await client.query<{ branch_id: string; status: string; balance: string }>(
        `select branch_id, status, balance from orders where id = $1`,
        [orderId],
      );
      const branchId = orderInfo.rows[0]?.branch_id;
      if (!branchId) throw new Error("Order not found.");
      if (!session.branches.some((b) => b.id === branchId && b.isActive)) {
        throw new Error("You do not have access to this order's branch.");
      }
      if (["quote_pending", "quoted"].includes(orderInfo.rows[0].status)) {
        throw new Error("Accept the quote first before requesting a balance payment.");
      }
      if (Number(orderInfo.rows[0].balance) <= 0) {
        throw new Error("This order has no balance due.");
      }
      await setAuditContext(client, { actorUserId: session.userId, branchId });
      const result = await client.query<{ balance: string }>(
        `update orders set balance_requested_at = now() where id = $1 returning balance`,
        [orderId],
      );
      if (!result.rows[0]) throw new Error("Order not found.");
      await client.query(
        `insert into order_events (order_id, type, note, actor_kind, actor_user_id)
         values ($1, 'balance_requested', $2, 'staff', $3)`,
        [orderId, `Balance due ₱${Number(result.rows[0].balance).toFixed(2)}`, session.userId],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not request the balance payment."));
  }
  revalidatePath(back);
  done(back, "Balance request logged. Copy the Messenger message to send it.");
}

export async function fulfillItemFromUnitAction(formData: FormData): Promise<void> {
  const session = await requireOrderStaff();
  const orderId = str(formData, "order_id");
  const orderItemId = str(formData, "order_item_id");
  const unitCodeRaw = str(formData, "unit_code");
  const back = orderId ? `/staff/orders/${orderId}` : "/staff/orders";
  if (!UUID_RE.test(orderId) || !UUID_RE.test(orderItemId)) fail(back, "Missing order item.");
  const code = extractScanCode(unitCodeRaw);
  if (!code) fail(back, "Scan a valid unit label QR (PU-… or assigned SL-…).");

  try {
    await withTransaction(async (client) => {
      const orderResult = await client.query<{
        id: string;
        branch_id: string;
        status: string;
      }>(`select id, branch_id, status from orders where id = $1 for update`, [orderId]);
      const order = orderResult.rows[0];
      if (!order) throw new Error("Order not found.");
      if (!session.branches.some((b) => b.id === order.branch_id && b.isActive)) {
        throw new Error("You do not have access to this order's branch.");
      }
      if (!["confirmed", "in_production"].includes(order.status)) {
        throw new Error("Fulfill from stock before marking the order Ready.");
      }
      await setAuditContext(client, { actorUserId: session.userId, branchId: order.branch_id });

      const itemResult = await client.query<{
        id: string;
        variant_id: string | null;
        qty: string;
        fulfillment_mode: string;
      }>(
        `select id, variant_id, qty, fulfillment_mode from order_items
         where id = $1 and order_id = $2 and voided_at is null for update`,
        [orderItemId, orderId],
      );
      const item = itemResult.rows[0];
      if (!item) throw new Error("Order item not found.");
      if (item.fulfillment_mode === "from_unit") {
        throw new Error("This line is already fulfilled by a unit.");
      }
      if (Number(item.qty) !== 1) {
        throw new Error("Fulfill-from-unit works on lines with quantity 1.");
      }

      let unitId: string | null = null;
      if (code.startsWith("SL-")) {
        const label = await client.query<{ product_unit_id: string | null }>(
          `select product_unit_id from sku_labels where code = $1 and status = 'assigned'`,
          [code],
        );
        unitId = label.rows[0]?.product_unit_id ?? null;
      } else {
        const direct = await client.query<{ id: string }>(
          `select id from product_units where unit_code = $1`,
          [code],
        );
        unitId = direct.rows[0]?.id ?? null;
      }
      if (!unitId) throw new Error("Unit not found for that code.");

      const unitResult = await client.query<{
        id: string;
        unit_code: string;
        variant_id: string;
        branch_id: string;
        status: string;
        unit_cost: string;
      }>(
        `select id, unit_code, variant_id, branch_id, status, unit_cost
         from product_units where id = $1 for update`,
        [unitId],
      );
      const unit = unitResult.rows[0];
      if (!unit) throw new Error("Unit not found.");
      if (unit.variant_id !== item.variant_id) {
        throw new Error("That unit does not match this line's variant.");
      }
      if (unit.branch_id !== order.branch_id) {
        throw new Error("That unit belongs to another branch.");
      }
      if (unit.status !== "in_stock") {
        throw new Error(`Unit is not available (${unit.status}).`);
      }

      await client.query(
        `update order_items set fulfillment_mode = 'from_unit', product_unit_id = $2,
           unit_cost_snap = $3, item_status = 'ready' where id = $1`,
        [orderItemId, unit.id, unit.unit_cost],
      );
      await client.query(
        `delete from order_item_materials where order_item_id = $1`,
        [orderItemId],
      );
      await client.query(
        `update product_units set status = 'sold', sold_order_item_id = $2 where id = $1`,
        [unit.id, orderItemId],
      );
      await client.query(
        `insert into finished_movements (
           branch_id, variant_id, product_unit_id, type, qty, unit_cost, ref_type, ref_id, created_by
         ) values ($1,$2,$3,'sold',-1,$4,'order_item',$5,$6)`,
        [order.branch_id, item.variant_id, unit.id, unit.unit_cost, orderItemId, session.userId],
      );
      await client.query(
        `insert into order_events (order_id, type, to_value, note, actor_kind, actor_user_id)
         values ($1, 'fulfilled_from_unit', $2, $3, 'staff', $4)`,
        [orderId, unit.unit_code, "Item fulfilled from display stock", session.userId],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not fulfill the item from stock."));
  }
  revalidatePath(back);
  revalidatePath(`/staff/orders/${orderId}`);
  done(back, "Item fulfilled from display unit.");
}

export interface FulfillmentChangeState {
  error?: string;
}

export async function changeOrderFulfillmentAction(
  _prev: FulfillmentChangeState | null,
  formData: FormData,
): Promise<FulfillmentChangeState> {
  const session = await requireOrderStaff();
  const orderId = str(formData, "order_id");
  const nextType = str(formData, "fulfillment_type");
  if (!UUID_RE.test(orderId)) return { error: "Missing order." };
  if (!["pickup", "delivery"].includes(nextType)) {
    return { error: "Choose pickup or delivery." };
  }

  const recipientNameRaw = str(formData, "recipient_name");
  const recipientMobileRaw = str(formData, "recipient_mobile");
  const addressLine = str(formData, "address_line");
  const barangay = str(formData, "barangay");
  const municipality = str(formData, "municipality");
  const landmark = str(formData, "landmark") || null;
  const latRaw = str(formData, "lat");
  const lngRaw = str(formData, "lng");

  let recipientMobile: string | null = null;
  let deliveryLat: number | null = null;
  let deliveryLng: number | null = null;
  if (nextType === "delivery") {
    if (!recipientNameRaw) return { error: "Recipient name is required for delivery." };
    recipientMobile = normalizeMobile(recipientMobileRaw);
    if (!recipientMobileRaw || !recipientMobile) {
      return { error: "Enter a valid recipient mobile number (e.g. 0917 123 4567)." };
    }
    if (!addressLine) return { error: "Street address is required for delivery." };
    if (!barangay) return { error: "Barangay is required for delivery." };
    if (!municipality) return { error: "Municipality/city is required for delivery." };
    const coords = parseCoordinates(latRaw, lngRaw);
    if (coords === "invalid") {
      return { error: "Enter a valid map pin (latitude/longitude) or clear it." };
    }
    if (coords) {
      deliveryLat = coords.lat;
      deliveryLng = coords.lng;
    }
  }

  try {
    await withTransaction(async (client) => {
      const orderResult = await client.query<{
        id: string;
        branch_id: string;
        source: string;
        status: string;
        fulfillment_type: string;
        payment_intent: string | null;
        total: string;
      }>(
        `select id, branch_id, source, status, fulfillment_type, payment_intent, total
         from orders where id = $1 for update`,
        [orderId],
      );
      const order = orderResult.rows[0];
      if (!order) throw new Error("Order not found.");
      if (!session.branches.some((b) => b.id === order.branch_id && b.isActive)) {
        throw new Error("You do not have access to this order's branch.");
      }
      if (!canChangeFulfillmentType(order.status as OrderStatus)) {
        throw new Error(
          "Fulfillment type can only be changed before dispatch or completion.",
        );
      }
      const changed = order.fulfillment_type !== nextType;
      if (!changed && nextType === "pickup") {
        throw new Error("This order is already for pickup.");
      }

      await setAuditContext(client, { actorUserId: session.userId, branchId: order.branch_id });
      const nextPaymentIntent = convertPaymentIntentForFulfillment(
        order.payment_intent,
        nextType as "pickup" | "delivery",
      );

      if (nextType === "delivery") {
        await client.query(
          `update orders set
             fulfillment_type = 'delivery',
             recipient_name = $2,
             recipient_mobile = $3,
             delivery_fee = case when $4 then 0 else delivery_fee end,
             delivery_fee_status = case when $4 then 'pending' else delivery_fee_status end,
             tag_outdated = case when $4 then true else tag_outdated end,
             payment_intent = $5,
             payment_intent_at = case when payment_intent <> $5 then now() else payment_intent_at end
           where id = $1`,
          [orderId, recipientNameRaw, recipientMobile, changed, nextPaymentIntent],
        );
        await client.query(
          `insert into deliveries (
             order_id, status, address_line, barangay, municipality, landmark,
             lat, lng, rider_fee, created_by
           ) values ($1, 'pending', $2, $3, $4, $5, $6, $7, 0, $8)
           on conflict (order_id) do update set
             address_line = excluded.address_line,
             barangay = excluded.barangay,
             municipality = excluded.municipality,
             landmark = excluded.landmark,
             lat = excluded.lat,
             lng = excluded.lng`,
          [
            orderId,
            addressLine,
            barangay,
            municipality,
            landmark,
            deliveryLat,
            deliveryLng,
            session.userId,
          ],
        );
      } else {
        await client.query(
          `update orders set
             fulfillment_type = 'pickup',
             recipient_name = null,
             recipient_mobile = null,
             delivery_fee = 0,
             delivery_fee_status = 'not_applicable',
             tag_outdated = case when $2 then true else tag_outdated end,
             payment_intent = $3,
             payment_intent_at = case when payment_intent <> $3 then now() else payment_intent_at end
           where id = $1`,
          [orderId, changed, nextPaymentIntent],
        );
        await client.query(`delete from deliveries where order_id = $1`, [orderId]);
      }

      const recalc = await client.query<{ total: string; amount_paid: string }>(
        `select total, amount_paid from public.recalc_order_totals($1)`,
        [orderId],
      );
      const total = Number(recalc.rows[0]?.total ?? 0);
      const amountPaid = Number(recalc.rows[0]?.amount_paid ?? 0);

      // min_payment_required is maintained centrally by recalc_order_totals().
      await client.query(
        `update orders set refund_due = $2 > $3 where id = $1`,
        [orderId, amountPaid, total],
      );

      await client.query(
        `insert into order_events (order_id, type, from_value, to_value, note, actor_kind, actor_user_id)
         values ($1, 'fulfillment_changed', $2, $3, $4, 'staff', $5)`,
        [
          orderId,
          order.fulfillment_type,
          nextType,
          changed
            ? nextType === "delivery"
              ? "Converted to delivery; fee reset to pending and tag marked outdated"
              : "Converted to pickup; delivery fee cleared and tag marked outdated"
            : "Delivery address updated",
          session.userId,
        ],
      );
    });
  } catch (error) {
    return { error: dbErrorMessage(error, "Could not update fulfillment.") };
  }

  revalidatePath(`/staff/orders/${orderId}`);
  revalidatePath("/staff/orders");
  redirect(
    `/staff/orders/${orderId}?notice=${encodeURIComponent(
      nextType === "delivery" ? "Fulfillment updated to delivery." : "Fulfillment updated to pickup.",
    )}`,
  );
}

export async function addOrderItemAction(formData: FormData): Promise<void> {
  const session = await requireOrderStaff();
  const orderId = str(formData, "order_id");
  const itemKind = str(formData, "item_kind");
  const unitId = str(formData, "unit_id");
  const variantId = str(formData, "variant_id");
  const back = orderId ? `/staff/orders/${orderId}` : "/staff/orders";
  if (!UUID_RE.test(orderId)) fail("/staff/orders", "Missing order.");
  if (!["unit", "variant"].includes(itemKind)) {
    fail(back, "Choose a product or stock unit.");
  }

  let addedLabel = "";
  try {
    addedLabel = await withTransaction(async (client) => {
      const orderResult = await client.query<{
        id: string;
        branch_id: string;
        status: string;
        source: string;
        fulfillment_type: string;
      }>(
        `select id, branch_id, status, source, fulfillment_type
           from orders where id = $1 for update`,
        [orderId],
      );
      const order = orderResult.rows[0];
      if (!order) throw new Error("Order not found.");
      if (!session.branches.some((b) => b.id === order.branch_id && b.isActive)) {
        throw new Error("You do not have access to this order's branch.");
      }
      if (!["confirmed", "in_production", "ready", "quote_pending"].includes(order.status)) {
        throw new Error(
          "Items can only be added while the order is quote pending, confirmed, in production or ready.",
        );
      }
      if (order.status === "quote_pending" && itemKind === "unit") {
        throw new Error("Stock units can only be added after the customer accepts the quote.");
      }
      await setAuditContext(client, { actorUserId: session.userId, branchId: order.branch_id });

      if (order.status === "ready") {
        await client.query(
          `select 1 from public.set_order_status($1, 'in_production', $2, $3, $4, $5, $6, false)`,
          [
            orderId,
            session.userId,
            session.roles.includes("owner"),
            session.roles.includes("cashier"),
            session.roles.includes("florist"),
            "Item added — reopened production",
          ],
        );
      }

      const qty = itemKind === "unit" ? 1 : Number(str(formData, "qty") || "1");
      if (!Number.isFinite(qty) || qty <= 0 || qty > 1000) {
        throw new Error("Quantity must be greater than 0 and at most 1000.");
      }
      const priceRaw = str(formData, "unit_price");
      const overrideReason = str(formData, "override_reason") || null;
      const overrideNote = str(formData, "override_note") || null;
      let label = "";

      if (itemKind === "unit") {
        if (!UUID_RE.test(unitId)) throw new Error("Choose a stock unit.");
        const unitResult = await client.query<{
          id: string;
          unit_code: string;
          status: string;
          branch_id: string;
          variant_id: string;
          unit_cost: string;
          variant_name: string;
          sku: string;
          product_name: string;
          price: string;
          is_addon: boolean;
        }>(
          `select pu.id, pu.unit_code, pu.status, pu.branch_id, pu.variant_id, pu.unit_cost,
                  v.name as variant_name, v.sku, p.name as product_name, v.price, p.is_addon
             from product_units pu
             join product_variants v on v.id = pu.variant_id
             join products p on p.id = v.product_id
            where pu.id = $1
            for update of pu`,
          [unitId],
        );
        const unit = unitResult.rows[0];
        if (!unit) throw new Error("Stock unit not found.");
        if (unit.branch_id !== order.branch_id) throw new Error("That unit belongs to another branch.");
        if (unit.status !== "in_stock") {
          throw new Error(`Unit ${unit.unit_code} is not available (${unit.status}).`);
        }
        if (unit.is_addon) {
          throw new Error("Add-on products use counted quantity, not serialized units.");
        }
        const catalogPrice = Number(unit.price);
        const unitPrice = priceRaw ? Number(priceRaw) : catalogPrice;
        if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
          throw new Error("Enter a valid unit price.");
        }
        const overrideError = validatePriceOverride(
          catalogPrice,
          unitPrice,
          overrideReason,
          overrideNote,
        );
        if (overrideError) throw new Error(overrideError);

        const inserted = await client.query<{ id: string }>(
          `insert into order_items (
             order_id, variant_id, product_name_snap, variant_name_snap, sku_snap, qty,
             catalog_price, unit_price, override_reason, override_note, line_total,
             unit_cost_snap, fulfillment_mode, product_unit_id, item_status, created_by
           ) values ($1,$2,$3,$4,$5,1,$6,$7,$8,$9,$10,$11,'from_unit',$12,'ready',$13)
           returning id`,
          [
            orderId,
            unit.variant_id,
            unit.product_name,
            unit.variant_name,
            unit.sku,
            catalogPrice,
            roundMoney(unitPrice),
            roundMoney(unitPrice) === roundMoney(catalogPrice) ? null : overrideReason,
            roundMoney(unitPrice) === roundMoney(catalogPrice) ? null : overrideNote,
            lineTotal(1, unitPrice),
            unit.unit_cost,
            unit.id,
            session.userId,
          ],
        );
        const itemId = inserted.rows[0].id;
        await client.query(
          `update product_units set status = 'sold', sold_order_item_id = $2 where id = $1`,
          [unit.id, itemId],
        );
        await client.query(
          `insert into finished_movements (
             branch_id, variant_id, product_unit_id, type, qty, unit_cost,
             ref_type, ref_id, reason, created_by
           ) values ($1,$2,$3,'sold',-1,$4,'order_item',$5,'Added to order from stock unit',$6)`,
          [order.branch_id, unit.variant_id, unit.id, unit.unit_cost, itemId, session.userId],
        );
        label = `${unit.product_name} — ${unit.variant_name} (${unit.unit_code})`;
      } else {
        if (!UUID_RE.test(variantId)) throw new Error("Choose a product/variant.");
        const variantResult = await client.query<{
          id: string;
          sku: string;
          name: string;
          price: string;
          misc_cost: string;
          manual_unit_cost: string | null;
          product_name: string;
          is_addon: boolean;
        }>(
          `select v.id, v.sku, v.name, v.price, v.misc_cost, v.manual_unit_cost,
                  p.name as product_name, p.is_addon
             from product_variants v
             join products p on p.id = v.product_id
            where v.id = $1 and v.is_active and p.status = 'active'`,
          [variantId],
        );
        const variant = variantResult.rows[0];
        if (!variant) throw new Error("Product variant is not active.");
        const catalogPrice = Number(variant.price);
        const unitPrice = priceRaw ? Number(priceRaw) : catalogPrice;
        if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
          throw new Error("Enter a valid unit price.");
        }
        const overrideError = validatePriceOverride(
          catalogPrice,
          unitPrice,
          overrideReason,
          overrideNote,
        );
        if (overrideError) throw new Error(overrideError);
        const recipeResult = await client.query<{ quantity: string; unit_cost: string }>(
          `select ri.quantity, m.unit_cost
             from recipe_items ri join materials m on m.id = ri.material_id
            where ri.variant_id = $1`,
          [variant.id],
        );
        const recipeLines: RecipeLine[] = recipeResult.rows.map((row) => ({
          quantity: Number(row.quantity),
          unitCost: Number(row.unit_cost),
        }));
        const unitCost = variantUnitCost({
          isAddon: variant.is_addon,
          miscCost: Number(variant.misc_cost),
          manualUnitCost:
            variant.manual_unit_cost === null ? null : Number(variant.manual_unit_cost),
          recipe: recipeLines,
        });
        const inserted = await client.query<{ id: string }>(
          `insert into order_items (
             order_id, variant_id, product_name_snap, variant_name_snap, sku_snap, qty,
             catalog_price, unit_price, override_reason, override_note, line_total,
             unit_cost_snap, fulfillment_mode, item_status, created_by
           ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'pending',$14)
           returning id`,
          [
            orderId,
            variant.id,
            variant.product_name,
            variant.name,
            variant.sku,
            qty,
            catalogPrice,
            roundMoney(unitPrice),
            roundMoney(unitPrice) === roundMoney(catalogPrice) ? null : overrideReason,
            roundMoney(unitPrice) === roundMoney(catalogPrice) ? null : overrideNote,
            lineTotal(qty, unitPrice),
            unitCost,
            variant.is_addon ? "counted" : "made_to_order",
            session.userId,
          ],
        );
        const itemId = inserted.rows[0].id;
        if (!variant.is_addon) {
          await client.query(
            `insert into order_item_materials (order_item_id, material_id, qty, created_by)
             select $1, ri.material_id, ri.quantity * $2, $3
               from recipe_items ri
              where ri.variant_id = $4
             on conflict (order_item_id, material_id) do nothing`,
            [itemId, qty, session.userId, variant.id],
          );
        }
        label = `${variant.product_name} — ${variant.name}`;
      }

      const recalc = await client.query<{ total: string; amount_paid: string }>(
        `select total, amount_paid from public.recalc_order_totals($1)`,
        [orderId],
      );
      const total = Number(recalc.rows[0]?.total ?? 0);
      const amountPaid = Number(recalc.rows[0]?.amount_paid ?? 0);
      await client.query(
        `update orders set refund_due = $2 > $3 where id = $1`,
        [orderId, amountPaid, total],
      );

      await client.query(
        `insert into order_events (order_id, type, note, actor_kind, actor_user_id)
         values ($1, 'item_added', $2, 'staff', $3)`,
        [orderId, `${label} added to order`, session.userId],
      );
      return label;
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not add the item to the order."));
  }

  revalidatePath(back);
  revalidatePath(`/staff/orders/${orderId}`);
  revalidatePath("/staff/orders");
  revalidatePath("/staff/production");
  revalidatePath("/staff/production/stock");
  done(back, `${addedLabel} added to the order.`);
}

export async function removeOrderItemAction(formData: FormData): Promise<void> {
  const session = await requireOrderStaff();
  const orderId = str(formData, "order_id");
  const itemId = str(formData, "item_id");
  const reason = str(formData, "reason") || null;
  const back = orderId ? `/staff/orders/${orderId}` : "/staff/orders";
  if (!UUID_RE.test(orderId) || !UUID_RE.test(itemId)) fail(back, "Missing order item.");
  try {
    await withTransaction(async (client) => {
      const orderResult = await client.query<{ branch_id: string }>(
        `select branch_id from orders where id = $1`,
        [orderId],
      );
      const order = orderResult.rows[0];
      if (!order) throw new Error("Order not found.");
      if (!session.branches.some((b) => b.id === order.branch_id && b.isActive)) {
        throw new Error("You do not have access to this order's branch.");
      }
      await setAuditContext(client, { actorUserId: session.userId, branchId: order.branch_id });
      await client.query(
        `select 1 from public.remove_order_item($1, $2, $3, $4)`,
        [orderId, itemId, reason, session.userId],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not remove the item."));
  }
  revalidatePath(back);
  revalidatePath("/staff/orders");
  revalidatePath("/staff/production");
  revalidatePath("/staff/production/stock");
  done(back, "Item removed from the order.");
}

export async function undoOrderItemUnitAction(formData: FormData): Promise<void> {
  const session = await requireOrderStaff();
  const orderId = str(formData, "order_id");
  const itemId = str(formData, "item_id");
  const back = orderId ? `/staff/orders/${orderId}` : "/staff/orders";
  if (!UUID_RE.test(orderId) || !UUID_RE.test(itemId)) fail(back, "Missing order item.");
  try {
    await withTransaction(async (client) => {
      const orderResult = await client.query<{ branch_id: string }>(
        `select branch_id from orders where id = $1`,
        [orderId],
      );
      const order = orderResult.rows[0];
      if (!order) throw new Error("Order not found.");
      if (!session.branches.some((b) => b.id === order.branch_id && b.isActive)) {
        throw new Error("You do not have access to this order's branch.");
      }
      await setAuditContext(client, { actorUserId: session.userId, branchId: order.branch_id });
      await client.query(
        `select 1 from public.undo_order_item_unit($1, $2, $3)`,
        [orderId, itemId, session.userId],
      );
    });
  } catch (error) {
    fail(back, dbErrorMessage(error, "Could not undo the unit fulfillment."));
  }
  revalidatePath(back);
  revalidatePath("/staff/orders");
  revalidatePath("/staff/production");
  revalidatePath("/staff/production/stock");
  done(back, "Unit fulfillment undone — line is back to made-to-order.");
}
