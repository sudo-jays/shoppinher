import { getSession } from "@/lib/auth/session";
import { canViewAudit } from "@/lib/domain/access";
import { resolveReportRange, rowsToCsv } from "@/lib/domain/reports";
import { getManilaToday, loadReportOrderRows } from "@/lib/reports/data";

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  if (!canViewAudit(session.roles)) return new Response("Forbidden", { status: 403 });

  const url = new URL(request.url);
  const today = await getManilaToday();
  const range = resolveReportRange({
    preset: url.searchParams.get("preset"),
    from: url.searchParams.get("from"),
    to: url.searchParams.get("to"),
    today,
  });

  const allowedBranchIds = session.branches
    .filter((branch) => branch.isActive)
    .map((branch) => branch.id);
  const branchParam = (url.searchParams.get("branch") ?? "").trim();
  const selectedBranchId = allowedBranchIds.includes(branchParam) ? branchParam : null;
  const branchIds = selectedBranchId ? [selectedBranchId] : allowedBranchIds;

  const rows = await loadReportOrderRows({
    from: range.from,
    to: range.to,
    branchIds,
  });

  const header = [
    "Order No",
    "Completed (Asia/Manila)",
    "Branch",
    "Source",
    "Fulfillment",
    "Payment Status",
    "Subtotal",
    "Discount",
    "Delivery Fee",
    "Other Charges",
    "Total",
    "COGS",
    "Gross Profit",
    "Gross Margin %",
    "Amount Paid",
    "Balance",
    "Courier/Rider Fee",
  ];
  const csvRows = rows.map((row) => [
    row.orderNo,
    row.completedAt,
    row.branchCode,
    row.source,
    row.fulfillmentType,
    row.paymentStatus,
    row.subtotal.toFixed(2),
    row.discount.toFixed(2),
    row.deliveryFee.toFixed(2),
    row.otherCharges.toFixed(2),
    row.total.toFixed(2),
    row.cogs.toFixed(2),
    row.grossProfit.toFixed(2),
    row.grossMarginPct === null ? "" : row.grossMarginPct.toFixed(2),
    row.amountPaid.toFixed(2),
    row.balance.toFixed(2),
    row.riderFees.toFixed(2),
  ]);

  const csv = `\uFEFF${rowsToCsv([header, ...csvRows])}`;
  const filename = `shoppinher-sales-${range.from}_to_${range.to}.csv`;
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
}
