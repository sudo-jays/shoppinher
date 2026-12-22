"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { dbErrorMessage, setAuditContext } from "@/lib/db/audit";
import { query, withTransaction } from "@/lib/db/server";
import { extractScanCode } from "@/lib/domain/codes";
import { roundMoney } from "@/lib/domain/costing";
import {
  classifyRiderScan,
  mobileLast4Matches,
  pinLockRemainingMinutes,
  RIDER_PIN_LOCK_MINUTES,
  RIDER_PIN_MAX_ATTEMPTS,
  validateRiderPin,
} from "@/lib/domain/rider";
import { saveUploadedImage } from "@/lib/files";
import { logRiderScan } from "@/lib/print/log";
import {
  createRiderSession,
  destroyRiderSession,
  requireRider,
} from "./session";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

export interface RiderAuthActionState {
  error?: string;
}

export interface RiderScanState {
  error?: string;
  caution?: {
    orderId: string;
    orderNo: string;
    message: string;
    reason: "unassigned" | "different_rider";
  };
}

export interface RiderDeliveryState {
  error?: string;
}

export interface RiderRemittanceState {
  error?: string;
}

function withParam(path: string, key: string, value: string): string {
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}${key}=${encodeURIComponent(value)}`;
}

// ---------------------------------------------------------------------------
// Access: name + PIN (first-time PIN setup requires registered mobile last 4)
// ---------------------------------------------------------------------------

export async function setupRiderPinAction(
  _prev: RiderAuthActionState | null,
  formData: FormData,
): Promise<RiderAuthActionState> {
  const riderId = str(formData, "rider_id");
  const last4 = str(formData, "mobile_last4");
  const pin = str(formData, "pin");
  const pinConfirm = str(formData, "pin_confirm");

  if (!UUID_RE.test(riderId)) return { error: "Choose your name from the list." };
  if (pin !== pinConfirm) return { error: "PIN entries do not match." };
  const pinError = validateRiderPin(pin);
  if (pinError) return { error: pinError };

  const riderResult = await query<{
    id: string;
    full_name: string;
    mobile: string | null;
    pin_hash: string | null;
    pin_failed_attempts: number;
    pin_locked_until: Date | string | null;
    is_active: boolean;
  }>(
    `select id, full_name, mobile, pin_hash, pin_failed_attempts, pin_locked_until, is_active
       from riders where id = $1`,
    [riderId],
  );
  const rider = riderResult.rows[0];
  if (!rider || !rider.is_active) {
    return { error: "Rider not found or inactive. Ask shop staff for help." };
  }
  if (rider.pin_hash) {
    return { error: "A PIN is already set for this rider. Enter your PIN to sign in." };
  }
  const remaining = pinLockRemainingMinutes(rider.pin_locked_until);
  if (remaining > 0) {
    return {
      error: `Too many wrong attempts. Try again in ${remaining} minute(s) or ask staff to reset your PIN.`,
    };
  }
  if (!rider.mobile) {
    return {
      error:
        "Your rider record has no mobile number yet. Ask shop staff to add it before creating a PIN.",
    };
  }
  if (!mobileLast4Matches(rider.mobile, last4)) {
    const attempts = Number(rider.pin_failed_attempts) + 1;
    if (attempts >= RIDER_PIN_MAX_ATTEMPTS) {
      await query(
        `update riders set pin_failed_attempts = 0,
           pin_locked_until = now() + make_interval(mins => $2)
         where id = $1`,
        [riderId, RIDER_PIN_LOCK_MINUTES],
      );
      return {
        error: `Too many wrong attempts. PIN setup locked for ${RIDER_PIN_LOCK_MINUTES} minutes — or ask staff to reset it.`,
      };
    }
    await query(`update riders set pin_failed_attempts = $2 where id = $1`, [riderId, attempts]);
    return {
      error: `The last 4 digits do not match the mobile number on your rider record. ${
        RIDER_PIN_MAX_ATTEMPTS - attempts
      } attempt(s) left.`,
    };
  }

  let pinHash: string;
  try {
    pinHash = await hashPassword(pin);
  } catch {
    return { error: "Could not create your PIN. Please try again." };
  }

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, { actorKind: "rider", actorRiderId: riderId });
      const updated = await client.query<{ id: string }>(
        `update riders set
           pin_hash = $2,
           pin_set_at = now(),
           pin_failed_attempts = 0,
           pin_locked_until = null
         where id = $1 and pin_hash is null and is_active
         returning id`,
        [riderId, pinHash],
      );
      if (!updated.rows[0]) throw new Error("PIN was already set. Enter your PIN to sign in.");
    });
  } catch (error) {
    return { error: dbErrorMessage(error, "Could not save your PIN. Please try again.") };
  }

  await createRiderSession(riderId);
  redirect(withParam("/rider/home", "notice", "PIN created — welcome!"));
}

export async function riderLoginAction(
  _prev: RiderAuthActionState | null,
  formData: FormData,
): Promise<RiderAuthActionState> {
  const riderId = str(formData, "rider_id");
  const pin = str(formData, "pin");
  if (!UUID_RE.test(riderId)) return { error: "Choose your name from the list." };
  if (!pin) return { error: "Enter your PIN." };

  const riderResult = await query<{
    id: string;
    pin_hash: string | null;
    pin_failed_attempts: number;
    pin_locked_until: Date | string | null;
    is_active: boolean;
  }>(
    `select id, pin_hash, pin_failed_attempts, pin_locked_until, is_active
       from riders where id = $1`,
    [riderId],
  );
  const rider = riderResult.rows[0];
  if (!rider || !rider.is_active) {
    return { error: "Rider not found or inactive. Ask shop staff for help." };
  }
  if (!rider.pin_hash) {
    return { error: "No PIN set yet. Choose your name again to create your PIN." };
  }
  const remaining = pinLockRemainingMinutes(rider.pin_locked_until);
  if (remaining > 0) {
    return {
      error: `Too many wrong attempts. Try again in ${remaining} minute(s) or ask staff to reset your PIN.`,
    };
  }

  const valid = await verifyPassword(pin, rider.pin_hash);
  if (!valid) {
    const attempts = Number(rider.pin_failed_attempts) + 1;
    if (attempts >= RIDER_PIN_MAX_ATTEMPTS) {
      await query(
        `update riders set pin_failed_attempts = 0,
           pin_locked_until = now() + make_interval(mins => $2)
         where id = $1`,
        [riderId, RIDER_PIN_LOCK_MINUTES],
      );
      return {
        error: `Too many wrong attempts. PIN locked for ${RIDER_PIN_LOCK_MINUTES} minutes — or ask staff to reset it.`,
      };
    }
    await query(`update riders set pin_failed_attempts = $2 where id = $1`, [riderId, attempts]);
    return {
      error: `Incorrect PIN. ${RIDER_PIN_MAX_ATTEMPTS - attempts} attempt(s) left before a temporary lock.`,
    };
  }

  await query(
    `update riders set pin_failed_attempts = 0, pin_locked_until = null where id = $1`,
    [riderId],
  );
  await createRiderSession(riderId);
  redirect("/rider/home");
}

export async function riderLogoutAction(): Promise<void> {
  await destroyRiderSession();
  redirect("/rider");
}

// ---------------------------------------------------------------------------
// Delivery scan / claim / pick up / deliver
// ---------------------------------------------------------------------------

interface ScanOrderRow {
  order_id: string;
  order_no: string;
  fulfillment_type: string;
  order_status: string;
  branch_id: string;
  recipient_name: string | null;
  recipient_mobile: string | null;
  delivery_id: string | null;
  control_no: string | null;
  carrier_type: string | null;
  rider_id: string | null;
  assigned_rider_name: string | null;
  courier_name: string | null;
}

export async function riderScanAction(
  _prev: RiderScanState | null,
  formData: FormData,
): Promise<RiderScanState> {
  const rider = await requireRider();
  const rawCode = str(formData, "code");
  const code = extractScanCode(rawCode);
  if (!code) return { error: "That does not look like a Shoppinher order or DL stub code." };

  const orderResult = await query<ScanOrderRow>(
    `select o.id as order_id, o.order_no, o.fulfillment_type, o.status as order_status,
            o.branch_id, o.recipient_name, o.recipient_mobile,
            d.id as delivery_id, d.control_no, d.carrier_type, d.rider_id,
            r.full_name as assigned_rider_name, d.courier_name
       from orders o
       left join deliveries d on d.order_id = o.id
       left join riders r on r.id = d.rider_id
      where o.order_no = $1 or d.control_no = $1
      limit 1`,
    [code],
  );
  const order = orderResult.rows[0];
  if (!order) {
    await logRiderScan({
      code,
      context: "rider_scan",
      result: "not_found",
      riderId: rider.riderId,
      branchId: null,
    });
    return { error: "No order or delivery matches that code." };
  }

  const decision = classifyRiderScan({
    fulfillmentType: order.fulfillment_type,
    orderStatus: order.order_status,
    carrierType: order.carrier_type,
    assignedRiderId: order.rider_id,
    assignedRiderName: order.assigned_rider_name,
    courierName: order.courier_name,
    currentRiderId: rider.riderId,
  });

  if (decision.kind === "blocked") {
    await logRiderScan({
      code,
      context: "rider_scan",
      result: `blocked:${order.order_no}`,
      riderId: rider.riderId,
      branchId: order.branch_id,
    });
    return { error: decision.message };
  }

  if (decision.kind === "confirm") {
    await logRiderScan({
      code,
      context: "rider_scan",
      result: `confirm_${decision.reason}:${order.order_no}`,
      riderId: rider.riderId,
      branchId: order.branch_id,
    });
    return {
      caution: {
        orderId: order.order_id,
        orderNo: order.order_no,
        message: decision.message,
        reason: decision.reason,
      },
    };
  }

  // Delivery is already assigned to this rider. Ready orders are opened for
  // review — pickup is an explicit confirmation on the delivery page (never
  // auto-started by a scan).
  if (order.order_status === "ready") {
    await logRiderScan({
      code,
      context: "rider_scan",
      result: `ready_review:${order.order_no}`,
      riderId: rider.riderId,
      branchId: order.branch_id,
    });
    redirect(
      withParam(
        `/rider/deliveries/${order.order_id}`,
        "notice",
        "Order is ready — review the details and confirm pickup on this page.",
      ),
    );
  }

  await logRiderScan({
    code,
    context: "rider_scan",
    result: `open:${order.order_no}`,
    riderId: rider.riderId,
    branchId: order.branch_id,
  });
  redirect(`/rider/deliveries/${order.order_id}`);
}

export async function riderConfirmClaimAction(
  _prev: RiderScanState | null,
  formData: FormData,
): Promise<RiderScanState> {
  const rider = await requireRider();
  const orderId = str(formData, "order_id");
  const confirmed = formData.get("confirm") === "on";
  if (!UUID_RE.test(orderId)) return { error: "Missing order." };
  if (!confirmed) {
    return { error: "Please confirm with staff before taking this delivery." };
  }

  const orderResult = await query<{
    order_no: string;
    branch_id: string;
    status: string;
    delivery_fee_status: string;
  }>(
    `select order_no, branch_id, status, delivery_fee_status from orders where id = $1`,
    [orderId],
  );
  const order = orderResult.rows[0];
  if (!order) return { error: "Order not found." };

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, {
        actorKind: "rider",
        actorRiderId: rider.riderId,
        branchId: order.branch_id,
      });
      await client.query(`select 1 from public.rider_claim_delivery($1, $2, true)`, [
        orderId,
        rider.riderId,
      ]);
    });
  } catch (error) {
    return { error: dbErrorMessage(error, "Could not assign this delivery to you.") };
  }
  await logRiderScan({
    code: order.order_no,
    context: "rider_claim",
    result: `claimed:${order.order_no}`,
    riderId: rider.riderId,
    branchId: order.branch_id,
  });

  const current = await query<{ status: string; delivery_fee_status: string }>(
    `select status, delivery_fee_status from orders where id = $1`,
    [orderId],
  );
  const status = current.rows[0]?.status ?? order.status;
  const feeStatus = current.rows[0]?.delivery_fee_status ?? order.delivery_fee_status;
  let notice = "Assigned to you. Order is not ready yet — ask staff.";

  if (status === "out_for_delivery") {
    notice = "Assigned to you. Delivery is already out for delivery.";
  } else if (status === "ready" && feeStatus === "set") {
    notice = "Assigned to you — review the details and confirm pickup on this page.";
  } else if (status === "ready") {
    notice = "Assigned to you. Delivery fee is not set yet — ask staff before picking up.";
  } else if (["awaiting_payment", "quote_pending", "quoted"].includes(status)) {
    notice = "Assigned to you. Order is not confirmed yet — staff must confirm payment first.";
  }

  redirect(withParam(`/rider/deliveries/${orderId}`, "notice", notice));
}

export async function riderStartDeliveryAction(formData: FormData): Promise<void> {
  const rider = await requireRider();
  const orderId = str(formData, "order_id");
  if (!UUID_RE.test(orderId)) redirect("/rider/deliveries?error=Missing+order.");
  if (str(formData, "confirm_pickup") !== "yes") {
    redirect(
      withParam(
        `/rider/deliveries/${orderId}`,
        "error",
        "Confirm pickup before starting the delivery.",
      ),
    );
  }

  const info = await query<{ order_no: string; branch_id: string }>(
    `select order_no, branch_id from orders where id = $1`,
    [orderId],
  );
  const order = info.rows[0];
  if (!order) redirect("/rider/deliveries?error=Order+not+found.");

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, {
        actorKind: "rider",
        actorRiderId: rider.riderId,
        branchId: order.branch_id,
      });
      await client.query(`select 1 from public.rider_start_delivery($1, $2)`, [
        orderId,
        rider.riderId,
      ]);
    });
  } catch (error) {
    redirect(
      withParam(
        `/rider/deliveries/${orderId}`,
        "error",
        dbErrorMessage(error, "Could not start the delivery."),
      ),
    );
  }
  await logRiderScan({
    code: order.order_no,
    context: "rider_start",
    result: `started:${order.order_no}`,
    riderId: rider.riderId,
    branchId: order.branch_id,
  });
  revalidatePath(`/rider/deliveries/${orderId}`);
  revalidatePath("/rider/home");
  redirect(
    withParam(
      `/rider/deliveries/${orderId}`,
      "notice",
      "Picked up — order is out for delivery.",
    ),
  );
}

export async function riderUndoPickupAction(formData: FormData): Promise<void> {
  const rider = await requireRider();
  const orderId = str(formData, "order_id");
  const back = UUID_RE.test(orderId) ? `/rider/deliveries/${orderId}` : "/rider/deliveries";
  if (!UUID_RE.test(orderId)) redirect("/rider/deliveries?error=Missing+order.");
  if (str(formData, "confirm_undo") !== "yes") {
    redirect(withParam(back, "error", "Confirm undo pickup first."));
  }

  const info = await query<{ order_no: string; branch_id: string }>(
    `select order_no, branch_id from orders where id = $1`,
    [orderId],
  );
  const order = info.rows[0];
  if (!order) redirect("/rider/deliveries?error=Order+not+found.");

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, {
        actorKind: "rider",
        actorRiderId: rider.riderId,
        branchId: order.branch_id,
      });
      await client.query(`select 1 from public.rider_undo_pickup($1, $2)`, [
        orderId,
        rider.riderId,
      ]);
    });
  } catch (error) {
    redirect(
      withParam(
        back,
        "error",
        dbErrorMessage(error, "Could not undo pickup."),
      ),
    );
  }
  await logRiderScan({
    code: order.order_no,
    context: "rider_undo_pickup",
    result: `pickup_undone:${order.order_no}`,
    riderId: rider.riderId,
    branchId: order.branch_id,
  });
  revalidatePath(back);
  revalidatePath("/rider/home");
  revalidatePath("/rider/deliveries");
  revalidatePath("/staff/orders");
  revalidatePath("/staff/dispatch");
  redirect(
    withParam(back, "notice", "Pickup undone — order is back to Ready."),
  );
}

export async function riderAcceptFeeAction(formData: FormData): Promise<void> {
  const rider = await requireRider();
  const orderId = str(formData, "order_id");
  if (!UUID_RE.test(orderId)) redirect("/rider/deliveries?error=Missing+order.");

  try {
    await withTransaction(async (client) => {
      const orderResult = await client.query<{ branch_id: string; order_no: string }>(
        `select branch_id, order_no from orders where id = $1`,
        [orderId],
      );
      const order = orderResult.rows[0];
      if (!order) throw new Error("Order not found.");
      await setAuditContext(client, {
        actorKind: "rider",
        actorRiderId: rider.riderId,
        branchId: order.branch_id,
      });
      await client.query(`select 1 from public.rider_accept_rider_fee($1, $2)`, [
        orderId,
        rider.riderId,
      ]);
      await logRiderScan({
        code: order.order_no,
        context: "rider_fee_accept",
        result: `accepted:${order.order_no}`,
        riderId: rider.riderId,
        branchId: order.branch_id,
      });
    });
  } catch (error) {
    redirect(
      withParam(
        `/rider/deliveries/${orderId}`,
        "error",
        dbErrorMessage(error, "Could not accept the rider fee."),
      ),
    );
  }
  revalidatePath(`/rider/deliveries/${orderId}`);
  revalidatePath("/rider/home");
  revalidatePath("/staff/dispatch");
  redirect(
    withParam(
      `/rider/deliveries/${orderId}`,
      "notice",
      "Rider fee accepted. You can pick up once the order is ready.",
    ),
  );
}

export async function riderRequestFeeChangeAction(formData: FormData): Promise<void> {
  const rider = await requireRider();
  const orderId = str(formData, "order_id");
  const proposed = Number(str(formData, "proposed_fee"));
  const note = str(formData, "note") || null;
  if (!UUID_RE.test(orderId)) redirect("/rider/deliveries?error=Missing+order.");
  if (!Number.isFinite(proposed) || proposed <= 0) {
    redirect(
      withParam(
        `/rider/deliveries/${orderId}`,
        "error",
        "Enter a rider fee greater than 0.",
      ),
    );
  }

  try {
    await withTransaction(async (client) => {
      const orderResult = await client.query<{ branch_id: string; order_no: string }>(
        `select branch_id, order_no from orders where id = $1`,
        [orderId],
      );
      const order = orderResult.rows[0];
      if (!order) throw new Error("Order not found.");
      await setAuditContext(client, {
        actorKind: "rider",
        actorRiderId: rider.riderId,
        branchId: order.branch_id,
      });
      await client.query(`select 1 from public.rider_request_rider_fee($1, $2, $3, $4)`, [
        orderId,
        rider.riderId,
        roundMoney(proposed),
        note,
      ]);
      await logRiderScan({
        code: order.order_no,
        context: "rider_fee_request",
        result: `requested:${order.order_no}`,
        riderId: rider.riderId,
        branchId: order.branch_id,
      });
    });
  } catch (error) {
    redirect(
      withParam(
        `/rider/deliveries/${orderId}`,
        "error",
        dbErrorMessage(error, "Could not send the rider fee request."),
      ),
    );
  }
  revalidatePath(`/rider/deliveries/${orderId}`);
  revalidatePath("/rider/home");
  revalidatePath("/staff/dispatch");
  redirect(
    withParam(
      `/rider/deliveries/${orderId}`,
      "notice",
      "Rider fee request sent to staff for approval.",
    ),
  );
}

export async function riderMarkDeliveredAction(
  _prev: RiderDeliveryState | null,
  formData: FormData,
): Promise<RiderDeliveryState> {
  const rider = await requireRider();
  const orderId = str(formData, "order_id");
  if (!UUID_RE.test(orderId)) return { error: "Missing order." };

  const collectedRaw = str(formData, "collected_amount");
  const collected = Number(collectedRaw === "" ? "0" : collectedRaw);
  if (!Number.isFinite(collected) || collected < 0) {
    return { error: "Enter a valid amount collected from the recipient." };
  }
  const receivedBy = str(formData, "received_by") || null;
  const files = formData
    .getAll("proof")
    .filter((value): value is File => value instanceof File && value.size > 0);
  if (files.length === 0) {
    return { error: "Attach at least one photo of the delivered order." };
  }
  if (files.length > 4) {
    return { error: "Attach at most 4 delivery photos." };
  }

  const orderResult = await query<{
    order_no: string;
    branch_id: string;
    order_status: string;
    balance: string;
    delivery_id: string | null;
    rider_id: string | null;
  }>(
    `select o.order_no, o.branch_id, o.status as order_status, o.balance,
            d.id as delivery_id, d.rider_id
       from orders o left join deliveries d on d.order_id = o.id
      where o.id = $1`,
    [orderId],
  );
  const order = orderResult.rows[0];
  if (!order) return { error: "Order not found." };
  if (!order.delivery_id) return { error: "This order has no delivery record yet." };
  if (order.rider_id !== rider.riderId) {
    return { error: "This delivery is not assigned to you." };
  }
  if (order.order_status === "completed") {
    return { error: "This order has already been delivered." };
  }
  if (order.order_status !== "out_for_delivery") {
    return { error: "Start the delivery (pick up) before marking it delivered." };
  }
  if (roundMoney(collected) > roundMoney(Number(order.balance))) {
    return {
      error: `Collected amount cannot be more than the remaining balance (₱${roundMoney(
        Number(order.balance),
      ).toFixed(2)}).`,
    };
  }

  const savedPaths: string[] = [];
  for (const file of files) {
    try {
      savedPaths.push(
        await saveUploadedImage(file, `rider/${rider.riderId}/delivery-proofs`),
      );
    } catch (error) {
      return {
        error:
          error instanceof Error ? error.message : "Could not upload a delivery photo.",
      };
    }
  }

  try {
    await withTransaction(async (client) => {
      await setAuditContext(client, {
        actorKind: "rider",
        actorRiderId: rider.riderId,
        branchId: order.branch_id,
      });
      for (const path of savedPaths) {
        await client.query(
          `insert into attachments (
             owner_type, owner_id, path, kind, uploaded_by_rider_id
           ) values ('delivery', $1, $2, 'delivery_proof', $3)`,
          [order.delivery_id, path, rider.riderId],
        );
      }
      await client.query(
        `select 1 from public.rider_mark_delivered($1, $2, $3, $4)`,
        [orderId, rider.riderId, roundMoney(collected), receivedBy],
      );
    });
  } catch (error) {
    return { error: dbErrorMessage(error, "Could not mark the order delivered.") };
  }

  await logRiderScan({
    code: order.order_no,
    context: "rider_delivery",
    result: `delivered:${order.order_no}`,
    riderId: rider.riderId,
    branchId: order.branch_id,
  });

  revalidatePath(`/rider/deliveries/${orderId}`);
  revalidatePath("/rider/home");
  revalidatePath("/rider/deliveries");
  revalidatePath("/rider/history");
  redirect(
    withParam(
      `/rider/deliveries/${orderId}`,
      "notice",
      collected > 0
        ? `Delivered — remit ₱${roundMoney(collected).toFixed(2)} to the shop.`
        : "Delivered — no cash collected.",
    ),
  );
}

// ---------------------------------------------------------------------------
// Remittance submission
// ---------------------------------------------------------------------------

export async function riderSubmitRemittanceAction(
  _prev: RiderRemittanceState | null,
  formData: FormData,
): Promise<RiderRemittanceState> {
  const rider = await requireRider();
  const rawIds = formData
    .getAll("delivery_ids")
    .map((value) => String(value).trim())
    .filter(Boolean);
  const deliveryIds = [...new Set(rawIds)];
  const methodId = str(formData, "method_id");
  const recipientStaffId = str(formData, "recipient_staff_id");
  const referenceNo = str(formData, "reference_no");
  const notes = str(formData, "notes");
  const proofFile = formData.get("proof");

  if (deliveryIds.length === 0) {
    return { error: "Select at least one delivered order to remit." };
  }
  if (deliveryIds.some((id) => !UUID_RE.test(id))) {
    return { error: "Invalid delivery selection." };
  }
  if (!UUID_RE.test(methodId)) return { error: "Choose how you are remitting." };

  const methodResult = await query<{ id: string; code: string; name: string }>(
    `select id, code, name from payment_methods where id = $1 and is_active`,
    [methodId],
  );
  const method = methodResult.rows[0];
  if (!method) return { error: "That remittance method is not available." };
  const isCash = method.code === "cash";

  if (isCash && !UUID_RE.test(recipientStaffId)) {
    return { error: "Choose the staff member who received the cash." };
  }
  if (!isCash && !referenceNo) {
    return { error: "Enter the transfer reference number." };
  }
  if (!isCash && !(proofFile instanceof File && proofFile.size > 0)) {
    return { error: "Attach a screenshot of the transfer for verification." };
  }

  let proofPath: string | null = null;
  if (proofFile instanceof File && proofFile.size > 0) {
    try {
      proofPath = await saveUploadedImage(
        proofFile,
        `rider/${rider.riderId}/remittance-proofs`,
      );
    } catch (error) {
      return {
        error:
          error instanceof Error ? error.message : "Could not upload the remittance proof.",
      };
    }
  }

  let remittanceId = "";
  let remittanceNo = "";
  try {
    const result = await withTransaction(async (client) => {
      await setAuditContext(client, { actorKind: "rider", actorRiderId: rider.riderId });
      const created = await client.query<{ id: string; remittance_no: string }>(
        `select id, remittance_no from public.submit_rider_remittance($1, $2::uuid[], $3, $4::uuid, $5, $6)`,
        [
          rider.riderId,
          deliveryIds,
          methodId,
          isCash ? recipientStaffId : null,
          isCash ? null : referenceNo,
          notes || null,
        ],
      );
      const row = created.rows[0];
      if (!row) throw new Error("Could not submit the remittance.");
      if (proofPath) {
        await client.query(
          `insert into attachments (
             owner_type, owner_id, path, kind, uploaded_by_rider_id
           ) values ('rider_remittance', $1, $2, 'rider_remittance_proof', $3)`,
          [row.id, proofPath, rider.riderId],
        );
      }
      return row;
    });
    remittanceId = result.id;
    remittanceNo = result.remittance_no;
  } catch (error) {
    return { error: dbErrorMessage(error, "Could not submit the remittance.") };
  }

  revalidatePath("/rider/remit");
  revalidatePath("/rider/history");
  revalidatePath("/rider/home");
  revalidatePath("/staff/payments");
  void remittanceId;
  redirect(
    withParam(
      "/rider/remit",
      "notice",
      `Remittance ${remittanceNo} submitted — waiting for staff verification.`,
    ),
  );
}

