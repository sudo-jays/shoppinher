"use server";

import { query } from "@/lib/db/server";
import { normalizeCheckoutEmail } from "@/lib/domain/checkout";
import { formatManilaDate } from "@/lib/domain/format";
import { ORDER_STATUS_LABELS, type OrderStatus } from "@/lib/domain/statusGates";
import { normalizeMobile } from "@/lib/domain/pricing";
import { parseTrackerInput } from "@/lib/domain/tracking";
import { serverEnv } from "@/lib/env";
import { requestEmailOtp, verifyEmailOtp } from "@/lib/security/otp";
import { clientIp, rateLimit, userAgent, verifyTurnstile } from "@/lib/security/rate";

export interface LookupOrderLink {
  orderNo: string;
  trackingCode: string;
  createdAt: string;
  statusLabel: string;
  url: string;
}

export interface LookupState {
  ok?: boolean;
  error?: string;
  url?: string;
  orders?: LookupOrderLink[];
  message?: string;
  email?: string;
}

async function toLinks(
  rows: { order_no: string; tracking_token: string; created_at: Date | string; status: string }[],
): Promise<LookupOrderLink[]> {
  return rows.map((row) => ({
    orderNo: row.order_no,
    trackingCode: row.tracking_token.toUpperCase(),
    createdAt: formatManilaDate(new Date(row.created_at)),
    statusLabel: ORDER_STATUS_LABELS[row.status as OrderStatus] ?? row.status.replaceAll("_", " "),
    url: serverEnv.trackerUrlForToken(row.tracking_token),
  }));
}

export async function lookupTrackingCodeAction(formData: FormData): Promise<LookupState> {
  const ip = await clientIp();
  if (!(await rateLimit(`lookup:code:ip:${ip}`, 30, 600))) {
    return { error: "Too many lookups. Please wait a few minutes and try again." };
  }
  const parsed = parseTrackerInput(String(formData.get("code") ?? ""));
  if (!parsed) {
    return {
      error: "Enter a valid tracking code or open your tracking QR link again.",
    };
  }
  return { ok: true, url: serverEnv.trackerUrlForToken(parsed.token) };
}

export async function lookupByOrderNumberAction(formData: FormData): Promise<LookupState> {
  const ip = await clientIp();
  if (!(await rateLimit(`lookup:order:ip:${ip}`, 15, 600))) {
    return { error: "Too many lookups. Please wait a few minutes and try again." };
  }
  const orderNo = String(formData.get("order_no") ?? "").trim().toUpperCase();
  const mobile = normalizeMobile(String(formData.get("mobile") ?? ""));
  if (!/^SH-\d{6}-\d+$/.test(orderNo)) {
    return { error: "Enter a valid order number (for example SH-261223-001)." };
  }
  if (!mobile) return { error: "Enter the mobile number used for the order." };
  if (!(await rateLimit(`lookup:order:target:${mobile}`, 10, 600))) {
    return { error: "Too many lookups. Please wait a few minutes and try again." };
  }
  const result = await query<{
    order_no: string;
    tracking_token: string;
    created_at: Date | string;
    status: string;
  }>(
    `select o.order_no, o.tracking_token, o.created_at, o.status
       from orders o join customers c on c.id = o.customer_id
      where upper(o.order_no) = $1 and c.mobile = $2
        and o.created_at >= now() - interval '12 months'
      order by o.created_at desc limit 5`,
    [orderNo, mobile],
  );
  if (result.rows.length === 0) {
    return { error: "No matching order was found for that order number and mobile number." };
  }
  return { ok: true, orders: await toLinks(result.rows) };
}

export async function lookupByNameMobileAction(formData: FormData): Promise<LookupState> {
  const ip = await clientIp();
  if (!(await rateLimit(`lookup:name:ip:${ip}`, 15, 600))) {
    return { error: "Too many lookups. Please wait a few minutes and try again." };
  }
  const name = String(formData.get("name") ?? "").trim();
  const mobile = normalizeMobile(String(formData.get("mobile") ?? ""));
  if (name.length < 2) return { error: "Enter the full name used for the order." };
  if (!mobile) return { error: "Enter the mobile number used for the order." };
  if (!(await rateLimit(`lookup:name:target:${mobile}`, 10, 600))) {
    return { error: "Too many lookups. Please wait a few minutes and try again." };
  }
  const result = await query<{
    order_no: string;
    tracking_token: string;
    created_at: Date | string;
    status: string;
  }>(
    `select o.order_no, o.tracking_token, o.created_at, o.status
       from orders o join customers c on c.id = o.customer_id
      where lower(c.full_name) = lower($1) and c.mobile = $2
        and o.created_at >= now() - interval '12 months'
      order by o.created_at desc limit 20`,
    [name, mobile],
  );
  if (result.rows.length === 0) {
    return { error: "No matching orders were found for that name and mobile number." };
  }
  return { ok: true, orders: await toLinks(result.rows) };
}

export async function requestFindOrdersOtpAction(
  _prev: LookupState | null,
  formData: FormData,
): Promise<LookupState> {
  const email = normalizeCheckoutEmail(String(formData.get("email") ?? ""));
  if (!email) return { error: "Enter a valid email address." };
  const ip = await clientIp();
  if (!(await rateLimit(`lookup:otp:ip:${ip}`, 10, 600))) {
    return { error: "Too many requests. Please wait a few minutes and try again." };
  }
  const turnstile = await verifyTurnstile(String(formData.get("turnstile_token") ?? ""), ip);
  if (!turnstile.ok) return { error: turnstile.error ?? "Human verification failed." };
  const result = await requestEmailOtp({
    email,
    purpose: "find_orders",
    ip,
    userAgent: await userAgent(),
  });
  if (!result.ok) return { error: result.error };
  return { ok: true, email, message: `We sent a 6-digit code to ${email}.` };
}

export async function verifyFindOrdersOtpAction(
  _prev: LookupState | null,
  formData: FormData,
): Promise<LookupState> {
  const email = normalizeCheckoutEmail(String(formData.get("email") ?? ""));
  const code = String(formData.get("code") ?? "").trim();
  if (!email) return { error: "Enter a valid email address." };
  const ip = await clientIp();
  if (!(await rateLimit(`lookup:verify:ip:${ip}`, 20, 600))) {
    return { error: "Too many attempts. Please wait a few minutes and try again." };
  }
  const verified = await verifyEmailOtp({ email, code, purpose: "find_orders", ip });
  if (!verified.ok) return { error: verified.error };
  const result = await query<{
    order_no: string;
    tracking_token: string;
    created_at: Date | string;
    status: string;
  }>(
    `select o.order_no, o.tracking_token, o.created_at, o.status
       from orders o join customers c on c.id = o.customer_id
      where lower(c.email) = $1
        and o.created_at >= now() - interval '12 months'
      order by o.created_at desc limit 20`,
    [email],
  );
  const orders = await toLinks(result.rows);
  return {
    ok: true,
    email,
    orders,
    message:
      orders.length === 0
        ? `No orders found for ${email} in the last 12 months.`
        : undefined,
  };
}
