"use server";

import { revalidatePath } from "next/cache";

import { dbErrorMessage, setAuditContext } from "@/lib/db/audit";
import { query, withTransaction } from "@/lib/db/server";
import { roundMoney } from "@/lib/domain/costing";
import {
  cashIntentForFulfillment,
  paymentIntentLabel,
  requiresMinimumDownpaymentBeforeCash,
} from "@/lib/domain/paymentIntent";
import { saveUploadedImage } from "@/lib/files";
import { isTrackingToken, normalizeTrackingToken } from "@/lib/domain/tracking";
import { clientIp, rateLimit } from "@/lib/security/rate";

export interface CustomerPaymentState {
  error?: string;
  ok?: boolean;
  mode?: "online" | "cash";
  message?: string;
  submittedAmount?: number;
  submittedReference?: string;
  submittedMethod?: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

/**
 * Public (tracking-token) payment submission: customer picks a payment method,
 * enters amount + reference no., attaches a screenshot, and the payment enters
 * the staff verification queue as `submitted`.
 */
export async function submitCustomerPaymentAction(
  _prev: CustomerPaymentState | null,
  formData: FormData,
): Promise<CustomerPaymentState> {
  const rawToken = str(formData, "token");
  const paymentChoice = str(formData, "payment_choice") === "cash" ? "cash" : "online";
  const token = normalizeTrackingToken(rawToken);
  if (!token || !isTrackingToken(token)) return { error: "This tracking link is invalid." };
  const ip = await clientIp();
  if (!(await rateLimit(`tracker:pay:ip:${ip}`, 20, 600))) {
    return { error: "Too many payment attempts. Please wait a few minutes and try again." };
  }

  if (paymentChoice === "cash") {
    const orderResult = await query<{
      id: string;
      branch_id: string;
      status: string;
      balance: string;
      amount_paid: string;
      min_payment_required: string;
      fulfillment_type: "pickup" | "delivery";
      expires_at: Date | string | null;
    }>(
      `select id, branch_id, status, balance, amount_paid, min_payment_required,
              fulfillment_type, expires_at
         from orders where tracking_token = $1`,
      [token],
    );
    const order = orderResult.rows[0];
    if (!order) return { error: "This tracking link is invalid." };
    if (["quote_pending", "quoted"].includes(order.status)) {
      return { error: "Accept your custom quote first before choosing a payment method." };
    }
    if (["cancelled", "expired"].includes(order.status)) {
      return { error: "This order is closed and cannot accept payments." };
    }
    if (order.status === "awaiting_payment" && order.expires_at && new Date(order.expires_at).getTime() <= Date.now()) {
      return { error: "This order has expired. Please place a new order." };
    }
    const balance = Number(order.balance);
    if (balance <= 0) return { error: "There is no balance due on this order." };
    const minRequired = Number(order.min_payment_required ?? 0);
    if (
      requiresMinimumDownpaymentBeforeCash({
        status: order.status,
        minPaymentRequired: minRequired,
        verifiedPaid: Number(order.amount_paid ?? 0),
      })
    ) {
      return {
        error: `Pay at least ₱${minRequired.toFixed(2)} downpayment via QR first to confirm your order. If you paid directly at the store, our staff will record it and confirm your order shortly — you can then select cash for any remaining balance.`,
      };
    }

    const cashResult = await query<{ available: boolean }>(
      `select exists(select 1 from payment_methods where code = 'cash' and is_active) as available`,
    );
    if (!cashResult.rows[0]?.available) {
      return { error: "Cash payment is not available right now. Please message us." };
    }

    const intent = cashIntentForFulfillment(order.fulfillment_type);
    try {
      await withTransaction(async (client) => {
        await setAuditContext(client, {
          actorUserId: null,
          actorKind: "customer",
          branchId: order.branch_id,
        });
        await client.query(
          `update orders set payment_intent = $2, payment_intent_at = now() where id = $1`,
          [order.id, intent],
        );
        await client.query(
          `insert into order_events (order_id, type, to_value, note, actor_kind)
           values ($1, 'payment_intent_declared', $2, $3, 'customer')`,
          [
            order.id,
            intent,
            `${paymentIntentLabel(intent)} · ₱${balance.toFixed(2)} · no online proof needed`,
          ],
        );
      });
    } catch (error) {
      return { error: dbErrorMessage(error, "Could not save your payment preference.") };
    }
    revalidatePath(`/t/${token}`);
    return {
      ok: true,
      mode: "cash",
      message:
        intent === "cash_on_delivery"
          ? `Cash on Delivery selected. Please prepare ₱${balance.toFixed(2)} in cash for the rider when your order arrives.`
          : `Cash on Pickup selected. Please prepare ₱${balance.toFixed(2)} in cash when you pick up your order at the shop.`,
    };
  }

  const methodId = str(formData, "method_id");
  const amount = Number(str(formData, "amount"));
  const referenceNo = str(formData, "reference_no");
  const proof = formData.get("proof");

  if (!UUID_RE.test(methodId)) return { error: "Choose a payment method." };
  if (!Number.isFinite(amount) || amount <= 0) return { error: "Enter a valid amount." };
  if (!referenceNo) return { error: "Enter the payment reference number." };
  if (!(proof instanceof File) || proof.size === 0) {
    return { error: "Attach a screenshot of your payment reference." };
  }

  const orderResult = await query<{
    id: string;
    branch_id: string;
    status: string;
    balance: string;
    min_payment_required: string;
    expires_at: Date | string | null;
  }>(
    `select id, branch_id, status, balance, min_payment_required, expires_at
       from orders where tracking_token = $1`,
    [token],
  );
  const order = orderResult.rows[0];
  if (!order) return { error: "This tracking link is invalid." };
  if (["quote_pending", "quoted"].includes(order.status)) {
    return { error: "Accept your custom quote first before submitting a payment." };
  }
  if (["cancelled", "expired"].includes(order.status)) {
    return { error: "This order is closed and cannot accept payments." };
  }
  if (order.status === "awaiting_payment" && order.expires_at && new Date(order.expires_at).getTime() <= Date.now()) {
    return { error: "This order has expired. Please place a new order." };
  }
  const balance = Number(order.balance);
  if (balance <= 0) return { error: "There is no balance due on this order." };
  const roundedAmount = roundMoney(amount);
  if (roundedAmount > roundMoney(balance)) {
    return { error: `Amount cannot be more than the remaining balance (₱${balance.toFixed(2)}).` };
  }
  const minRequired = Number(order.min_payment_required ?? 0);
  if (order.status === "awaiting_payment" && minRequired > 0 && roundedAmount < roundMoney(minRequired)) {
    return {
      error: `Enter at least ₱${minRequired.toFixed(2)} — the minimum downpayment required to confirm your order.`,
    };
  }

  const methodResult = await query<{ id: string; name: string }>(
    `select id, name from payment_methods
      where id = $1 and is_active and available_online and code <> 'cash'`,
    [methodId],
  );
  const method = methodResult.rows[0];
  if (!method) return { error: "That payment method is not available online." };

  let proofPath: string;
  try {
    proofPath = await saveUploadedImage(proof, "payment-proofs");
  } catch (error) {
    return { error: dbErrorMessage(error, "Could not upload the payment screenshot.") };
  }

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, {
        actorUserId: null,
        actorKind: "customer",
        branchId: order.branch_id,
      });
      const paymentNoResult = await client.query<{ code: string }>(
        `select next_code('PY', null, 'PY', 4) as code`,
      );
      const paymentNo = paymentNoResult.rows[0].code;
      const paymentResult = await client.query<{ id: string }>(
        `insert into payments (
           payment_no, order_id, branch_id, method_id, kind, amount, reference_no,
           paid_at, status, submitted_by_kind, created_by
         ) values ($1,$2,$3,$4,'payment',$5,$6,now(),'submitted','customer',null)
         returning id`,
        [paymentNo, order.id, order.branch_id, methodId, roundedAmount, referenceNo],
      );
      const paymentId = paymentResult.rows[0].id;
      await client.query(
        `insert into attachments (owner_type, owner_id, path, kind)
         values ('payment', $1, $2, 'payment_proof')`,
        [paymentId, proofPath],
      );
      await client.query(
        `update orders set payment_intent = 'online', payment_intent_at = now() where id = $1`,
        [order.id],
      );
      await client.query(
        `insert into order_events (order_id, type, to_value, note, actor_kind)
         values ($1, 'payment_submitted', $2, $3, 'customer')`,
        [
          order.id,
          `₱${roundedAmount.toFixed(2)}`,
          `${method.name} · ref ${referenceNo} · awaiting verification`,
        ],
      );
    });
  } catch (error) {
    return { error: dbErrorMessage(error, "Could not submit the payment. Please try again.") };
  }

  revalidatePath(`/t/${token}`);
  return {
    ok: true,
    mode: "online",
    submittedAmount: roundedAmount,
    submittedReference: referenceNo,
    submittedMethod: method.name,
  };
}
