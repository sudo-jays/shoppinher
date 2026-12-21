import "server-only";

import { query } from "@/lib/db/server";
import { getManilaToday } from "@/lib/db/manila";
import { marginPercent, roundMoney } from "@/lib/domain/costing";
import { computeProfitMetrics, averageOrderValue } from "@/lib/domain/reports";

export interface ReportFilters {
  from: string;
  to: string;
  branchIds: string[];
}

export interface DailySalesRow {
  day: string;
  orderCount: number;
  discounts: number;
  riderFees: number;
  grossSales: number;
  refunds: number;
  netSales: number;
  cogs: number;
  grossProfit: number;
  grossMarginPct: number | null;
}

export interface SourceSalesRow {
  source: string;
  orderCount: number;
  grossSales: number;
}

export interface CategorySalesRow {
  categoryName: string;
  unitsSold: number;
  itemSales: number;
  cogs: number;
  grossProfit: number;
  grossMarginPct: number | null;
}

export interface PaymentMethodSalesRow {
  methodName: string;
  txnCount: number;
  collected: number;
  refunded: number;
  netCollected: number;
}

export interface ProductProfitRow {
  key: string;
  sku: string;
  productName: string;
  variantName: string;
  unitsSold: number;
  itemSales: number;
  cogs: number;
  grossProfit: number;
  grossMarginPct: number | null;
}

export interface OverrideRow {
  orderNo: string;
  completedDate: string;
  productName: string;
  variantName: string;
  sku: string;
  catalogPrice: number;
  unitPrice: number;
  qty: number;
  overrideReason: string | null;
  overrideNote: string | null;
  difference: number;
}

export interface ReportSummary {
  orderCount: number;
  unitsSold: number;
  grossSales: number;
  refunds: number;
  netSales: number;
  cogs: number;
  grossProfit: number;
  grossMarginPct: number | null;
  discounts: number;
  itemSales: number;
  deliveryFees: number;
  riderFees: number;
  averageOrderValue: number;
}

export interface ReportData {
  summary: ReportSummary;
  daily: DailySalesRow[];
  bySource: SourceSalesRow[];
  byCategory: CategorySalesRow[];
  byPaymentMethod: PaymentMethodSalesRow[];
  topProducts: ProductProfitRow[];
  overrides: OverrideRow[];
}

export interface ReportOrderRow {
  orderNo: string;
  completedAt: string;
  branchCode: string;
  source: string;
  fulfillmentType: string;
  paymentStatus: string;
  subtotal: number;
  discount: number;
  deliveryFee: number;
  otherCharges: number;
  total: number;
  cogs: number;
  grossProfit: number;
  grossMarginPct: number | null;
  amountPaid: number;
  balance: number;
  riderFees: number;
}

export { getManilaToday };

const COMPLETED_ORDER_SCOPE = `o.status = 'completed'
  and o.completed_at >= ($1::date::timestamp at time zone 'Asia/Manila')
  and o.completed_at < (($2::date + 1)::timestamp at time zone 'Asia/Manila')
  and o.branch_id = any($3::uuid[])`;

const VERIFIED_PAYMENT_SCOPE = `p.status = 'verified'
  and p.paid_at >= ($1::date::timestamp at time zone 'Asia/Manila')
  and p.paid_at < (($2::date + 1)::timestamp at time zone 'Asia/Manila')
  and p.branch_id = any($3::uuid[])`;

function emptyReportSummary(): ReportSummary {
  const metrics = computeProfitMetrics({ grossSales: 0, refunds: 0, cogs: 0 });
  return {
    orderCount: 0,
    unitsSold: 0,
    grossSales: metrics.grossSales,
    refunds: metrics.refunds,
    netSales: metrics.netSales,
    cogs: metrics.cogs,
    grossProfit: metrics.grossProfit,
    grossMarginPct: metrics.grossMarginPct,
    discounts: 0,
    itemSales: 0,
    deliveryFees: 0,
    riderFees: 0,
    averageOrderValue: 0,
  };
}

function emptyReportData(): ReportData {
  return {
    summary: emptyReportSummary(),
    daily: [],
    bySource: [],
    byCategory: [],
    byPaymentMethod: [],
    topProducts: [],
    overrides: [],
  };
}

/** Lightweight summary-only query (same formulas as FR-RPT-02) for dashboard KPIs. */
export async function loadReportSummary(filters: ReportFilters): Promise<ReportSummary> {
  if (filters.branchIds.length === 0) return emptyReportSummary();
  const params = [filters.from, filters.to, filters.branchIds];
  const [orderSummaryResult, itemSummaryResult, riderSummaryResult, refundSummaryResult] =
    await Promise.all([
      query<{
        order_count: number;
        gross_sales: string;
        item_sales: string;
        discounts: string;
        delivery_fees: string;
      }>(
        `select count(*)::int as order_count,
                coalesce(sum(o.total), 0)::text as gross_sales,
                coalesce(sum(o.subtotal), 0)::text as item_sales,
                coalesce(sum(o.discount_total), 0)::text as discounts,
                coalesce(sum(case when o.delivery_fee_status = 'set' then o.delivery_fee else 0 end), 0)::text as delivery_fees
         from orders o
         where ${COMPLETED_ORDER_SCOPE}`,
        params,
      ),
      query<{ units_sold: string; cogs: string }>(
        `select coalesce(sum(oi.qty), 0)::text as units_sold,
                coalesce(sum(oi.unit_cost_snap * oi.qty), 0)::text as cogs
         from order_items oi
         join orders o on o.id = oi.order_id
         where ${COMPLETED_ORDER_SCOPE} and oi.voided_at is null`,
        params,
      ),
      query<{ rider_fees: string }>(
        `select coalesce(sum(d.rider_fee), 0)::text as rider_fees
         from deliveries d
         join orders o on o.id = d.order_id
         where ${COMPLETED_ORDER_SCOPE}`,
        params,
      ),
      query<{ refunds: string }>(
        `select coalesce(sum(p.amount), 0)::text as refunds
         from payments p
         where p.kind = 'refund' and ${VERIFIED_PAYMENT_SCOPE}`,
        params,
      ),
    ]);
  const orderSummary = orderSummaryResult.rows[0];
  const itemSummary = itemSummaryResult.rows[0];
  const orderCount = Number(orderSummary?.order_count ?? 0);
  const metrics = computeProfitMetrics({
    grossSales: Number(orderSummary?.gross_sales ?? 0),
    refunds: Number(refundSummaryResult.rows[0]?.refunds ?? 0),
    cogs: Number(itemSummary?.cogs ?? 0),
  });
  return {
    orderCount,
    unitsSold: Number(itemSummary?.units_sold ?? 0),
    grossSales: metrics.grossSales,
    refunds: metrics.refunds,
    netSales: metrics.netSales,
    cogs: metrics.cogs,
    grossProfit: metrics.grossProfit,
    grossMarginPct: metrics.grossMarginPct,
    discounts: Number(orderSummary?.discounts ?? 0),
    itemSales: Number(orderSummary?.item_sales ?? 0),
    deliveryFees: Number(orderSummary?.delivery_fees ?? 0),
    riderFees: Number(riderSummaryResult.rows[0]?.rider_fees ?? 0),
    averageOrderValue: averageOrderValue(metrics.netSales, orderCount),
  };
}

export async function loadReportData(filters: ReportFilters): Promise<ReportData> {
  if (filters.branchIds.length === 0) return emptyReportData();
  const params = [filters.from, filters.to, filters.branchIds];

  const [
    orderSummaryResult,
    itemSummaryResult,
    riderSummaryResult,
    refundSummaryResult,
    dailyOrdersResult,
    dailyRefundsResult,
    bySourceResult,
    byCategoryResult,
    byMethodResult,
    topProductsResult,
    overridesResult,
  ] = await Promise.all([
    query<{
      order_count: number;
      gross_sales: string;
      item_sales: string;
      discounts: string;
      delivery_fees: string;
    }>(
      `select count(*)::int as order_count,
              coalesce(sum(o.total), 0)::text as gross_sales,
              coalesce(sum(o.subtotal), 0)::text as item_sales,
              coalesce(sum(o.discount_total), 0)::text as discounts,
              coalesce(sum(case when o.delivery_fee_status = 'set' then o.delivery_fee else 0 end), 0)::text as delivery_fees
       from orders o
       where ${COMPLETED_ORDER_SCOPE}`,
      params,
    ),
    query<{ units_sold: string; cogs: string }>(
      `select coalesce(sum(oi.qty), 0)::text as units_sold,
              coalesce(sum(oi.unit_cost_snap * oi.qty), 0)::text as cogs
       from order_items oi
       join orders o on o.id = oi.order_id
       where ${COMPLETED_ORDER_SCOPE} and oi.voided_at is null`,
      params,
    ),
    query<{ rider_fees: string }>(
      `select coalesce(sum(d.rider_fee), 0)::text as rider_fees
       from deliveries d
       join orders o on o.id = d.order_id
       where ${COMPLETED_ORDER_SCOPE}`,
      params,
    ),
    query<{ refunds: string }>(
      `select coalesce(sum(p.amount), 0)::text as refunds
       from payments p
       where p.kind = 'refund' and ${VERIFIED_PAYMENT_SCOPE}`,
      params,
    ),
    query<{
      day: string;
      order_count: number;
      gross_sales: string;
      discounts: string;
      cogs: string;
      rider_fees: string;
    }>(
      `select to_char(o.completed_at at time zone 'Asia/Manila', 'YYYY-MM-DD') as day,
              count(*)::int as order_count,
              coalesce(sum(o.total), 0)::text as gross_sales,
              coalesce(sum(o.discount_total), 0)::text as discounts,
              coalesce(sum((
                select coalesce(sum(oi.unit_cost_snap * oi.qty), 0)
                from order_items oi
                where oi.order_id = o.id and oi.voided_at is null
              )), 0)::text as cogs,
              coalesce(sum((
                select coalesce(sum(d.rider_fee), 0)
                from deliveries d
                where d.order_id = o.id
              )), 0)::text as rider_fees
       from orders o
       where ${COMPLETED_ORDER_SCOPE}
       group by 1
       order by 1`,
      params,
    ),
    query<{ day: string; refunds: string }>(
      `select to_char(p.paid_at at time zone 'Asia/Manila', 'YYYY-MM-DD') as day,
              coalesce(sum(p.amount), 0)::text as refunds
       from payments p
       where p.kind = 'refund' and ${VERIFIED_PAYMENT_SCOPE}
       group by 1
       order by 1`,
      params,
    ),
    query<{ source: string; order_count: number; gross_sales: string }>(
      `select o.source, count(*)::int as order_count,
              coalesce(sum(o.total), 0)::text as gross_sales
       from orders o
       where ${COMPLETED_ORDER_SCOPE}
       group by o.source
       order by sum(o.total) desc, o.source`,
      params,
    ),
    query<{
      category_name: string;
      units_sold: string;
      item_sales: string;
      cogs: string;
    }>(
      `select coalesce(c.name, 'Uncategorized') as category_name,
              coalesce(sum(oi.qty), 0)::text as units_sold,
              coalesce(sum(oi.line_total), 0)::text as item_sales,
              coalesce(sum(oi.unit_cost_snap * oi.qty), 0)::text as cogs
       from order_items oi
       join orders o on o.id = oi.order_id
       left join product_variants v on v.id = oi.variant_id
       left join products p on p.id = v.product_id
       left join categories c on c.id = p.category_id
       where ${COMPLETED_ORDER_SCOPE} and oi.voided_at is null
       group by coalesce(c.name, 'Uncategorized')
       order by sum(oi.line_total) desc, category_name`,
      params,
    ),
    query<{
      method_name: string;
      txn_count: number;
      collected: string;
      refunded: string;
    }>(
      `select pm.name as method_name, count(*)::int as txn_count,
              coalesce(sum(case when p.kind = 'payment' then p.amount else 0 end), 0)::text as collected,
              coalesce(sum(case when p.kind = 'refund' then p.amount else 0 end), 0)::text as refunded
       from payments p
       join payment_methods pm on pm.id = p.method_id
       where ${VERIFIED_PAYMENT_SCOPE}
       group by pm.id, pm.name, pm.sort_order
       order by pm.sort_order, pm.name`,
      params,
    ),
    query<{
      variant_key: string;
      sku: string;
      product_name: string;
      variant_name: string;
      units_sold: string;
      item_sales: string;
      cogs: string;
    }>(
      `select s.variant_key,
              max(s.sku_snap) as sku,
              max(s.product_name_snap) as product_name,
              max(s.variant_name_snap) as variant_name,
              coalesce(sum(s.qty), 0)::text as units_sold,
              coalesce(sum(s.line_total), 0)::text as item_sales,
              coalesce(sum(s.unit_cost_snap * s.qty), 0)::text as cogs
       from (
         select coalesce(oi.variant_id::text, 'sku:' || oi.sku_snap) as variant_key,
                oi.sku_snap, oi.product_name_snap, oi.variant_name_snap,
                oi.qty, oi.line_total, oi.unit_cost_snap
         from order_items oi
         join orders o on o.id = oi.order_id
         where ${COMPLETED_ORDER_SCOPE} and oi.voided_at is null
       ) s
       group by s.variant_key
       order by sum(s.line_total) desc, max(s.product_name_snap), max(s.variant_name_snap)
       limit 50`,
      params,
    ),
    query<{
      order_no: string;
      completed_date: string;
      product_name_snap: string;
      variant_name_snap: string;
      sku_snap: string;
      catalog_price: string;
      unit_price: string;
      qty: string;
      override_reason: string | null;
      override_note: string | null;
    }>(
      `select o.order_no,
              to_char(o.completed_at at time zone 'Asia/Manila', 'YYYY-MM-DD') as completed_date,
              oi.product_name_snap, oi.variant_name_snap, oi.sku_snap,
              oi.catalog_price, oi.unit_price, oi.qty,
              oi.override_reason, oi.override_note
       from order_items oi
       join orders o on o.id = oi.order_id
       where ${COMPLETED_ORDER_SCOPE} and oi.override_reason is not null and oi.voided_at is null
       order by o.completed_at desc, o.order_no, oi.created_at
       limit 50`,
      params,
    ),
  ]);

  const orderSummary = orderSummaryResult.rows[0];
  const itemSummary = itemSummaryResult.rows[0];
  const metrics = computeProfitMetrics({
    grossSales: Number(orderSummary?.gross_sales ?? 0),
    refunds: Number(refundSummaryResult.rows[0]?.refunds ?? 0),
    cogs: Number(itemSummary?.cogs ?? 0),
  });
  const orderCount = Number(orderSummary?.order_count ?? 0);

  const dailyMap = new Map<
    string,
    {
      day: string;
      orderCount: number;
      discounts: number;
      riderFees: number;
      grossSales: number;
      refunds: number;
      cogs: number;
    }
  >();
  for (const row of dailyOrdersResult.rows) {
    dailyMap.set(row.day, {
      day: row.day,
      orderCount: Number(row.order_count),
      discounts: Number(row.discounts),
      riderFees: Number(row.rider_fees),
      grossSales: Number(row.gross_sales),
      refunds: 0,
      cogs: Number(row.cogs),
    });
  }
  for (const row of dailyRefundsResult.rows) {
    const existing = dailyMap.get(row.day);
    if (existing) {
      existing.refunds = Number(row.refunds);
    } else {
      dailyMap.set(row.day, {
        day: row.day,
        orderCount: 0,
        discounts: 0,
        riderFees: 0,
        grossSales: 0,
        refunds: Number(row.refunds),
        cogs: 0,
      });
    }
  }
  const daily: DailySalesRow[] = [...dailyMap.values()]
    .sort((a, b) => a.day.localeCompare(b.day))
    .map((row) => {
      const dayMetrics = computeProfitMetrics({
        grossSales: row.grossSales,
        refunds: row.refunds,
        cogs: row.cogs,
      });
      return {
        day: row.day,
        orderCount: row.orderCount,
        discounts: row.discounts,
        riderFees: row.riderFees,
        ...dayMetrics,
      };
    });

  const bySource: SourceSalesRow[] = bySourceResult.rows.map((row) => ({
    source: row.source,
    orderCount: Number(row.order_count),
    grossSales: Number(row.gross_sales),
  }));

  const byCategory: CategorySalesRow[] = byCategoryResult.rows.map((row) => {
    const itemSales = Number(row.item_sales);
    const cogs = Number(row.cogs);
    return {
      categoryName: row.category_name,
      unitsSold: Number(row.units_sold),
      itemSales,
      cogs,
      grossProfit: roundMoney(itemSales - cogs),
      grossMarginPct: marginPercent(itemSales, cogs),
    };
  });

  const byPaymentMethod: PaymentMethodSalesRow[] = byMethodResult.rows.map((row) => {
    const collected = Number(row.collected);
    const refunded = Number(row.refunded);
    return {
      methodName: row.method_name,
      txnCount: Number(row.txn_count),
      collected,
      refunded,
      netCollected: roundMoney(collected - refunded),
    };
  });

  const topProducts: ProductProfitRow[] = topProductsResult.rows.map((row) => {
    const itemSales = Number(row.item_sales);
    const cogs = Number(row.cogs);
    return {
      key: row.variant_key,
      sku: row.sku,
      productName: row.product_name,
      variantName: row.variant_name,
      unitsSold: Number(row.units_sold),
      itemSales,
      cogs,
      grossProfit: roundMoney(itemSales - cogs),
      grossMarginPct: marginPercent(itemSales, cogs),
    };
  });

  const overrides: OverrideRow[] = overridesResult.rows.map((row) => {
    const catalogPrice = Number(row.catalog_price);
    const unitPrice = Number(row.unit_price);
    const qty = Number(row.qty);
    return {
      orderNo: row.order_no,
      completedDate: row.completed_date,
      productName: row.product_name_snap,
      variantName: row.variant_name_snap,
      sku: row.sku_snap,
      catalogPrice,
      unitPrice,
      qty,
      overrideReason: row.override_reason,
      overrideNote: row.override_note,
      difference: roundMoney((catalogPrice - unitPrice) * qty),
    };
  });

  return {
    summary: {
      orderCount,
      unitsSold: Number(itemSummary?.units_sold ?? 0),
      grossSales: metrics.grossSales,
      refunds: metrics.refunds,
      netSales: metrics.netSales,
      cogs: metrics.cogs,
      grossProfit: metrics.grossProfit,
      grossMarginPct: metrics.grossMarginPct,
      discounts: Number(orderSummary?.discounts ?? 0),
      itemSales: Number(orderSummary?.item_sales ?? 0),
      deliveryFees: Number(orderSummary?.delivery_fees ?? 0),
      riderFees: Number(riderSummaryResult.rows[0]?.rider_fees ?? 0),
      averageOrderValue: averageOrderValue(metrics.netSales, orderCount),
    },
    daily,
    bySource,
    byCategory,
    byPaymentMethod,
    topProducts,
    overrides,
  };
}

export async function loadReportOrderRows(filters: ReportFilters): Promise<ReportOrderRow[]> {
  if (filters.branchIds.length === 0) return [];
  const result = await query<{
    order_no: string;
    completed_at: string;
    branch_code: string;
    source: string;
    fulfillment_type: string;
    payment_status: string;
    subtotal: string;
    discount_total: string;
    delivery_fee: string;
    other_charges: string;
    total: string;
    amount_paid: string;
    balance: string;
    cogs: string;
    rider_fees: string;
  }>(
    `select o.order_no,
            to_char(o.completed_at at time zone 'Asia/Manila', 'YYYY-MM-DD HH24:MI') as completed_at,
            b.code as branch_code, o.source, o.fulfillment_type, o.payment_status,
            o.subtotal, o.discount_total,
            case when o.delivery_fee_status = 'set' then o.delivery_fee else 0 end as delivery_fee,
            o.other_charges, o.total, o.amount_paid, o.balance,
            coalesce((
              select sum(oi.unit_cost_snap * oi.qty)
              from order_items oi where oi.order_id = o.id and oi.voided_at is null
            ), 0)::text as cogs,
            coalesce((
              select sum(d.rider_fee)
              from deliveries d where d.order_id = o.id
            ), 0)::text as rider_fees
     from orders o
     join branches b on b.id = o.branch_id
     where ${COMPLETED_ORDER_SCOPE}
     order by o.completed_at, o.order_no`,
    [filters.from, filters.to, filters.branchIds],
  );

  return result.rows.map((row) => {
    const total = Number(row.total);
    const cogs = Number(row.cogs);
    const metrics = computeProfitMetrics({ grossSales: total, refunds: 0, cogs });
    return {
      orderNo: row.order_no,
      completedAt: row.completed_at,
      branchCode: row.branch_code,
      source: row.source,
      fulfillmentType: row.fulfillment_type,
      paymentStatus: row.payment_status,
      subtotal: Number(row.subtotal),
      discount: Number(row.discount_total),
      deliveryFee: Number(row.delivery_fee),
      otherCharges: Number(row.other_charges),
      total,
      cogs,
      grossProfit: metrics.grossProfit,
      grossMarginPct: metrics.grossMarginPct,
      amountPaid: Number(row.amount_paid),
      balance: Number(row.balance),
      riderFees: Number(row.rider_fees),
    };
  });
}
