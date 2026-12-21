"use server";

import { revalidatePath } from "next/cache";

import { getSession } from "@/lib/auth/session";
import { generateUniqueTrackingToken } from "@/lib/tracking";
import { dbErrorMessage, setAuditContext } from "@/lib/db/audit";
import { query, withTransaction } from "@/lib/db/server";
import { hasAdminAccess } from "@/lib/domain/access";
import { extractScanCode } from "@/lib/domain/codes";
import { parseCustomerDeliveryFee } from "@/lib/domain/delivery";
import { roundMoney, variantUnitCost, type RecipeLine } from "@/lib/domain/costing";
import { isValidIsoDate } from "@/lib/domain/format";
import {
  lineTotal,
  normalizeMobile,
  validatePriceOverride,
} from "@/lib/domain/pricing";
import { resolveSaleCheckoutPayment } from "@/lib/domain/saleCheckout";
import { logScan } from "@/lib/print/log";
import type {
  SaleCheckoutInput,
  SaleCheckoutResult,
  SaleLookupResult,
} from "./types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function errorText(error: unknown, fallback: string): string {
  if (error && typeof error === "object") {
    const code = "code" in error ? (error as { code?: string }).code : undefined;
    if (!code && "message" in error) {
      const message = String((error as { message?: unknown }).message ?? "");
      if (message) return message;
    }
  }
  return dbErrorMessage(error, fallback);
}

export async function lookupSaleCodeAction(
  rawCode: string,
  branchId: string,
): Promise<SaleLookupResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Please sign in again." };
  if (!hasAdminAccess(session.roles)) return { ok: false, error: "Only owners/cashiers can sell." };
  if (!session.branches.some((b) => b.id === branchId && b.isActive)) {
    return { ok: false, error: "You do not have access to that branch." };
  }

  const code = extractScanCode(rawCode);
  if (!code) return { ok: false, error: "That doesn't look like a Shoppinher code." };

  try {
    // Variant SKU
    const variantResult = await query<{
      id: string;
      sku: string;
      name: string;
      price: string;
      product_name: string;
      is_addon: boolean;
    }>(
      `select v.id, v.sku, v.name, v.price, p.name as product_name, p.is_addon
       from product_variants v join products p on p.id = v.product_id
       where v.sku = $1 and v.is_active and p.status = 'active'
         and p.is_available_in_pos and p.is_sold_out = false`,
      [code],
    );
    const variant = variantResult.rows[0];
    if (variant) {
      await logScan({ code, context: "sale_lookup", result: "variant", userId: session.userId, branchId });
      return {
        ok: true,
        item: {
          kind: "variant",
          variantId: variant.id,
          unitId: null,
          unitCode: null,
          sku: variant.sku,
          productName: variant.product_name,
          variantName: variant.name,
          price: Number(variant.price),
          isAddon: variant.is_addon,
        },
      };
    }

    // Serialized unit or assigned generic label
    let unitLookupId: string | null = null;
    const unitDirect = await query<{ id: string }>(
      `select id from product_units where unit_code = $1`,
      [code],
    );
    if (unitDirect.rows[0]) {
      unitLookupId = unitDirect.rows[0].id;
    } else if (/^SL-/.test(code)) {
      const labelResult = await query<{
        status: string;
        product_unit_id: string | null;
      }>(`select status, product_unit_id from sku_labels where code = $1`, [code]);
      const label = labelResult.rows[0];
      if (!label) return { ok: false, error: "Label not found." };
      if (label.status === "void") return { ok: false, error: "This label was voided." };
      if (label.status === "unassigned") {
        return {
          ok: false,
          error: "This label is unassigned. Scan it in the Scan screen to assign a product first.",
        };
      }
      unitLookupId = label.product_unit_id;
    }

    if (unitLookupId) {
      const unitResult = await query<{
        id: string;
        unit_code: string;
        label_code: string | null;
        status: string;
        branch_id: string;
        variant_id: string;
        sku: string;
        variant_name: string;
        product_name: string;
        price: string;
        is_addon: boolean;
      }>(
        `select pu.id, pu.unit_code, sl.code as label_code, pu.status, pu.branch_id,
                v.id as variant_id, v.sku, v.name as variant_name,
                p.name as product_name, v.price, p.is_addon
         from product_units pu
         join product_variants v on v.id = pu.variant_id
         join products p on p.id = v.product_id
         left join sku_labels sl
           on sl.product_unit_id = pu.id and sl.status = 'assigned'
         where pu.id = $1`,
        [unitLookupId],
      );
      const unit = unitResult.rows[0];
      if (!unit) return { ok: false, error: "Unit not found." };
      if (unit.branch_id !== branchId) {
        return { ok: false, error: "That unit belongs to another branch." };
      }
      if (unit.status !== "in_stock") {
        return { ok: false, error: `That unit is not available (${unit.status}).` };
      }
      await logScan({ code, context: "sale_lookup", result: "unit", userId: session.userId, branchId });
      return {
        ok: true,
        item: {
          kind: "unit",
          variantId: unit.variant_id,
          unitId: unit.id,
          unitCode: unit.unit_code,
          labelCode: unit.label_code,
          sku: unit.sku,
          productName: unit.product_name,
          variantName: unit.variant_name,
          price: Number(unit.price),
          isAddon: unit.is_addon,
        },
      };
    }

    return { ok: false, error: "Code not recognized." };
  } catch (error) {
    return { ok: false, error: errorText(error, "Could not look up that code.") };
  }
}

export async function completeSaleAction(input: SaleCheckoutInput): Promise<SaleCheckoutResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Please sign in again." };
  if (!hasAdminAccess(session.roles)) return { ok: false, error: "Only owners/cashiers can sell." };
  if (!session.branches.some((b) => b.id === input.branchId && b.isActive)) {
    return { ok: false, error: "You do not have access to that branch." };
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    return { ok: false, error: "Add at least one item to the sale." };
  }
  if (!["takeaway", "pickup", "delivery"].includes(input.fulfillment)) {
    return { ok: false, error: "Choose take away, pickup or delivery." };
  }
  const isTakeawayInput = input.fulfillment === "takeaway";
  const isDeliveryInput = input.fulfillment === "delivery";
  const receivedInput = Number(input.payment?.amount ?? 0);
  if (!Number.isFinite(receivedInput) || receivedInput < 0) {
    return { ok: false, error: "Enter a valid amount received (0 or more)." };
  }
  const requestedPayment = roundMoney(receivedInput);
  if (requestedPayment > 0 && !UUID_RE.test(input.payment?.methodId ?? "")) {
    return { ok: false, error: "Choose a payment method." };
  }
  const discountTotal = Number(input.discountTotal ?? 0);
  if (!Number.isFinite(discountTotal) || discountTotal < 0) {
    return { ok: false, error: "Discount must be 0 or more." };
  }
  const dateParam = input.fulfillmentDate?.trim() ?? "";
  if (!isTakeawayInput && dateParam && !isValidIsoDate(dateParam)) {
    return { ok: false, error: "Enter a valid fulfillment date." };
  }

  let recipientName: string | null = null;
  let recipientMobile: string | null = null;
  let addressLine: string | null = null;
  let barangay: string | null = null;
  let municipality: string | null = null;
  let landmark: string | null = null;
  let deliveryFee = 0;
  if (isDeliveryInput) {
    recipientName = (input.recipientName ?? "").trim() || null;
    const rawRecipientMobile = (input.recipientMobile ?? "").trim();
    recipientMobile = normalizeMobile(rawRecipientMobile);
    addressLine = (input.addressLine ?? "").trim() || null;
    barangay = (input.barangay ?? "").trim() || null;
    municipality = (input.municipality ?? "").trim() || null;
    landmark = (input.landmark ?? "").trim() || null;
    if (!recipientName) return { ok: false, error: "Recipient name is required for delivery." };
    if (!rawRecipientMobile || !recipientMobile) {
      return { ok: false, error: "Enter a valid recipient mobile number." };
    }
    if (!addressLine) return { ok: false, error: "Street address is required for delivery." };
    if (!barangay) return { ok: false, error: "Barangay is required for delivery." };
    if (!municipality) return { ok: false, error: "Municipality/city is required for delivery." };
    const customerFee = parseCustomerDeliveryFee(input.deliveryFee);
    if (!customerFee.ok) return { ok: false, error: customerFee.error };
    deliveryFee = customerFee.value;
  }

  try {
    const result = await withTransaction(async (client) => {
      await setAuditContext(client, { actorUserId: session.userId, branchId: input.branchId });

      let method: { id: string; name: string; code: string } | null = null;
      if (requestedPayment > 0) {
        const methodResult = await client.query<{ id: string; name: string; code: string }>(
          `select id, name, code from payment_methods
           where id = $1 and is_active and available_in_store`,
          [input.payment.methodId],
        );
        method = methodResult.rows[0] ?? null;
        if (!method) throw new Error("That payment method is not available in store.");
      }

      const todayResult = await client.query<{ today: string }>(
        `select to_char(now() at time zone 'Asia/Manila', 'YYYY-MM-DD') as today`,
      );
      const today = todayResult.rows[0].today;
      const fulfillmentDate = isTakeawayInput ? today : dateParam || today;
      if (!isTakeawayInput && fulfillmentDate < today) {
        throw new Error("Fulfillment date cannot be in the past.");
      }

      let slotId = input.slotId?.trim() || null;
      if (slotId) {
        const slot = await client.query<{ id: string }>(
          `select id from time_slots where id = $1 and is_active`,
          [slotId],
        );
        if (!slot.rows[0]) throw new Error("Time slot not found or inactive.");
      } else {
        const firstSlot = await client.query<{ id: string }>(
          `select id from time_slots where is_active order by sort_order limit 1`,
        );
        slotId = firstSlot.rows[0]?.id ?? null;
      }

      const seenUnits = new Set<string>();
      const resolvedItems: {
        input: SaleCheckoutInput["items"][number];
        productName: string;
        variantName: string;
        sku: string;
        catalogPrice: number;
        unitCost: number;
        isAddon: boolean;
        unitId: string | null;
        lineTotalValue: number;
      }[] = [];

      for (const item of input.items) {
        if (!UUID_RE.test(item.variantId)) throw new Error("A cart item is invalid.");
        const qty = Number(item.qty);
        if (!Number.isFinite(qty) || qty <= 0) throw new Error("Quantity must be greater than 0.");
        if (item.kind === "unit" && (qty !== 1 || !item.unitId || !UUID_RE.test(item.unitId))) {
          throw new Error("A serialized unit must be sold as quantity 1.");
        }

        let unitId: string | null = null;
        let unitCost: number | null = null;
        if (item.kind === "unit") {
          if (seenUnits.has(item.unitId!)) throw new Error("Same unit scanned twice.");
          seenUnits.add(item.unitId!);
          const unitResult = await client.query<{
            id: string;
            unit_code: string;
            status: string;
            branch_id: string;
            variant_id: string;
            unit_cost: string;
            sku: string;
            variant_name: string;
            product_name: string;
            price: string;
            is_addon: boolean;
          }>(
            `select pu.id, pu.unit_code, pu.status, pu.branch_id, pu.variant_id, pu.unit_cost,
                    v.sku, v.name as variant_name, p.name as product_name, v.price, p.is_addon
             from product_units pu
             join product_variants v on v.id = pu.variant_id
             join products p on p.id = v.product_id
             where pu.id = $1 for update of pu`,
            [item.unitId],
          );
          const unit = unitResult.rows[0];
          if (!unit) throw new Error("Unit not found.");
          if (unit.variant_id !== item.variantId) throw new Error("Unit does not match item.");
          if (unit.branch_id !== input.branchId) {
            throw new Error("Unit belongs to another branch.");
          }
          if (unit.status !== "in_stock") {
            throw new Error(`Unit ${unit.unit_code} is not available (${unit.status}).`);
          }
          unitId = unit.id;
          unitCost = Number(unit.unit_cost);
          const catalogPrice = Number(unit.price);
          const overrideError = validatePriceOverride(
            catalogPrice,
            Number(item.unitPrice),
            item.overrideReason ?? null,
            item.overrideNote ?? null,
          );
          if (overrideError) throw new Error(overrideError);
          resolvedItems.push({
            input: { ...item, qty: 1 },
            productName: unit.product_name,
            variantName: unit.variant_name,
            sku: unit.sku,
            catalogPrice,
            unitCost,
            isAddon: unit.is_addon,
            unitId,
            lineTotalValue: lineTotal(1, Number(item.unitPrice)),
          });
        } else {
          const variantResult = await client.query<{
            id: string;
            sku: string;
            name: string;
            price: string;
            misc_cost: string;
            manual_unit_cost: string | null;
            product_id: string;
            product_name: string;
            is_addon: boolean;
          }>(
            `select v.id, v.sku, v.name, v.price, v.misc_cost, v.manual_unit_cost,
                    p.id as product_id, p.name as product_name, p.is_addon
             from product_variants v join products p on p.id = v.product_id
             where v.id = $1 and v.is_active and p.status = 'active'
               and p.is_available_in_pos`,
            [item.variantId],
          );
          const variant = variantResult.rows[0];
          if (!variant) throw new Error("A selected item is not available in POS.");
          const catalogPrice = Number(variant.price);
          const overrideError = validatePriceOverride(
            catalogPrice,
            Number(item.unitPrice),
            item.overrideReason ?? null,
            item.overrideNote ?? null,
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
          const cost = variantUnitCost({
            isAddon: variant.is_addon,
            miscCost: Number(variant.misc_cost),
            manualUnitCost:
              variant.manual_unit_cost === null ? null : Number(variant.manual_unit_cost),
            recipe: recipeLines,
          });
          resolvedItems.push({
            input: item,
            productName: variant.product_name,
            variantName: variant.name,
            sku: variant.sku,
            catalogPrice,
            unitCost: cost,
            isAddon: variant.is_addon,
            unitId: null,
            lineTotalValue: lineTotal(qty, Number(item.unitPrice)),
          });
        }
      }

      // Customer (optional for walk-in sales).
      const customerName = (input.customerName ?? "").trim();
      const mobileRaw = (input.customerMobile ?? "").trim();
      const mobile = normalizeMobile(mobileRaw);
      if (mobileRaw && !mobile) throw new Error("Enter a valid PH mobile number.");
      let customerId: string | null = null;
      if (mobile) {
        const existing = await client.query<{ id: string }>(
          `select id from customers where mobile = $1`,
          [mobile],
        );
        customerId = existing.rows[0]?.id ?? null;
      }
      if (!customerId && (customerName || mobile)) {
        const created = await client.query<{ id: string }>(
          `insert into customers (full_name, mobile, created_by) values ($1, $2, $3) returning id`,
          [customerName || "Walk-in customer", mobile, session.userId],
        );
        customerId = created.rows[0].id;
      }

      const orderNoResult = await client.query<{ code: string }>(
        `select next_code('SH', null, 'SH', 3) as code`,
      );
      const orderNo = orderNoResult.rows[0].code;
      const trackingToken = await generateUniqueTrackingToken(client);
      const isTakeaway = isTakeawayInput;
      const orderFulfillmentType = isTakeaway ? "pickup" : input.fulfillment;

      const orderResult = await client.query<{ id: string }>(
        `insert into orders (
           order_no, branch_id, source, customer_id, status, payment_status,
           fulfillment_type, fulfillment_date, slot_id, recipient_name, recipient_mobile,
           discount_total, delivery_fee, delivery_fee_status, min_payment_required, tracking_token,
           confirmed_at, completed_at, created_by
         ) values ($1,$2,'walk_in',$3,$4,'unpaid',$5,$6,$7,$8,$9,$10,$11,$12,0,$13,
           now(), case when $4 = 'completed' then now() else null end, $14)
         returning id`,
        [
          orderNo,
          input.branchId,
          customerId,
          isTakeaway ? "completed" : "confirmed",
          orderFulfillmentType,
          fulfillmentDate,
          slotId,
          recipientName,
          recipientMobile,
          roundMoney(discountTotal),
          isDeliveryInput ? deliveryFee : 0,
          isDeliveryInput ? "set" : "not_applicable",
          trackingToken,
          session.userId,
        ],
      );
      const orderId = orderResult.rows[0].id;

      for (const item of resolvedItems) {
        const insertResult = await client.query<{ id: string }>(
          `insert into order_items (
             order_id, variant_id, product_name_snap, variant_name_snap, sku_snap,
             qty, catalog_price, unit_price, override_reason, override_note,
             line_total, unit_cost_snap, fulfillment_mode, product_unit_id, created_by
           ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
           returning id`,
          [
            orderId,
            item.input.variantId,
            item.productName,
            item.variantName,
            item.sku,
            item.input.qty,
            item.catalogPrice,
            roundMoney(Number(item.input.unitPrice)),
            roundMoney(Number(item.input.unitPrice)) === roundMoney(item.catalogPrice)
              ? null
              : (item.input.overrideReason ?? null),
            roundMoney(Number(item.input.unitPrice)) === roundMoney(item.catalogPrice)
              ? null
              : (item.input.overrideNote ?? null),
            item.lineTotalValue,
            item.unitCost,
            item.unitId ? "from_unit" : item.isAddon ? "counted" : "made_to_order",
            item.unitId,
            session.userId,
          ],
        );
        const orderItemId = insertResult.rows[0].id;

        if (item.unitId) {
          await client.query(
            `update product_units set status = 'sold', sold_order_item_id = $2 where id = $1`,
            [item.unitId, orderItemId],
          );
          await client.query(
            `insert into finished_movements (
               branch_id, variant_id, product_unit_id, type, qty, unit_cost,
               ref_type, ref_id, created_by
             )
             select $1, variant_id, id, 'sold', -1, $2, 'order_item', $3, $4
             from product_units where id = $5`,
            [input.branchId, item.unitCost, orderItemId, session.userId, item.unitId],
          );
        } else if (!item.isAddon) {
          await client.query(
            `insert into order_item_materials (order_item_id, material_id, qty)
             select $1, ri.material_id, ri.quantity * $2
             from recipe_items ri where ri.variant_id = $3
             on conflict (order_item_id, material_id) do nothing`,
            [orderItemId, item.input.qty, item.input.variantId],
          );
        }
      }

      if (isDeliveryInput) {
        await client.query(
          `insert into deliveries (
             order_id, status, address_line, barangay, municipality, landmark, rider_fee, created_by
           ) values ($1, 'pending', $2, $3, $4, $5, 0, $6)`,
          [orderId, addressLine, barangay, municipality, landmark, session.userId],
        );
      }

      if (!isTakeaway) {
        await client.query(`select assign_shelf_code($1)`, [orderId]);
      }
      const totals = await client.query<{ total: string }>(
        `select total from public.recalc_order_totals($1)`,
        [orderId],
      );
      const total = Number(totals.rows[0].total);
      const resolution = resolveSaleCheckoutPayment({
        fulfillment: input.fulfillment,
        total,
        received: requestedPayment,
        isCash: method?.code === "cash",
      });
      if (!resolution.ok) throw new Error(resolution.error);

      if (resolution.paymentAmount > 0) {
        if (!method) throw new Error("Choose a payment method.");
        await client.query(
          `select 1 from public.record_staff_payment($1, $2, 'payment', $3, $4, $5)`,
          [
            orderId,
            method.id,
            resolution.paymentAmount,
            (input.payment.referenceNo ?? "").trim() || null,
            session.userId,
          ],
        );
      }

      if (isTakeaway) {
        await client.query(`select consume_order_materials($1, $2)`, [orderId, session.userId]);
      }

      const finalResult = await client.query<{
        total: string;
        amount_paid: string;
        balance: string;
        payment_status: string;
      }>(
        `select total, amount_paid, balance, payment_status from orders where id = $1`,
        [orderId],
      );
      const finalOrder = finalResult.rows[0];
      if (!finalOrder) throw new Error("Order not found.");
      const finalTotal = Number(finalOrder.total);
      const finalPaid = Number(finalOrder.amount_paid);
      const finalBalance = Number(finalOrder.balance);
      const paymentNote =
        resolution.paymentAmount > 0 && method
          ? `${method.name} · paid ₱${resolution.paymentAmount.toFixed(2)}`
          : "No payment yet";

      await client.query(
        `insert into order_events (order_id, type, to_value, note, actor_kind, actor_user_id)
         values ($1, 'sale_completed', $2, $3, 'staff', $4)`,
        [
          orderId,
          isTakeaway ? "completed" : "confirmed",
          `${paymentNote} · ${orderFulfillmentType} · total ₱${finalTotal.toFixed(2)} · balance ₱${finalBalance.toFixed(2)}`,
          session.userId,
        ],
      );

      return {
        orderId,
        orderNo,
        total: finalTotal,
        change: resolution.change,
        amountPaid: finalPaid,
        balance: finalBalance,
        fulfillment: input.fulfillment,
        paymentStatus: finalOrder.payment_status,
      };
    });

    revalidatePath("/staff/sale");
    revalidatePath("/staff/orders");
    revalidatePath("/staff");
    revalidatePath("/staff/payments");
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, error: errorText(error, "Could not complete the sale.") };
  }
}
