import "server-only";

import { query } from "@/lib/db/server";
import {
  forecastShortfall,
  purchaseUnitsForShortfall,
} from "@/lib/domain/inventory";

export interface MaterialOption {
  id: string;
  name: string;
  stock_unit: string;
  purchase_unit: string;
  units_per_purchase: string;
  unit_cost: string;
  reorder_level: string;
  supplier_id: string | null;
  supplier_name: string | null;
  on_hand: string;
}

export interface SupplierOption {
  id: string;
  name: string;
  contact: string | null;
}

export interface MoneyAccountOption {
  id: string;
  name: string;
  kind: string;
  branch_id: string | null;
}

export interface PurchaseLineView {
  id: string;
  materialId: string;
  materialName: string;
  stockUnit: string;
  purchaseUnit: string;
  qtyPurchaseUnit: string;
  lineCost: string;
  qtyStock: string;
}

export interface PurchaseView {
  id: string;
  purchased_at: Date | string;
  total: string;
  receipt_path: string | null;
  notes: string | null;
  cash_session_id: string | null;
  supplier_name: string | null;
  account_name: string;
  account_kind: string;
  created_by_name: string | null;
  lines: PurchaseLineView[];
}

export interface PurchasesPageData {
  materials: MaterialOption[];
  suppliers: SupplierOption[];
  accounts: MoneyAccountOption[];
  openSessionId: string | null;
  purchases: PurchaseView[];
}

export interface ForecastRow {
  materialId: string;
  materialName: string;
  categoryName: string;
  stockUnit: string;
  purchaseUnit: string;
  unitsPerPurchase: number;
  unitCost: number;
  reorderLevel: number;
  required: number;
  onHand: number;
  shortfall: number;
  purchaseUnitsToBuy: number;
  orderCount: number;
}

/** FR-INV-04: restock form options + recent purchases for one branch. */
export async function loadPurchasesPageData(branchId: string): Promise<PurchasesPageData> {
  const [materialsResult, suppliersResult, accountsResult, openResult, purchasesResult] =
    await Promise.all([
      query<MaterialOption>(
        `select m.id, m.name, m.stock_unit, m.purchase_unit, m.units_per_purchase,
                m.unit_cost, m.reorder_level, m.supplier_id, s.name as supplier_name,
                coalesce((
                  select sum(mm.qty)
                  from material_movements mm
                  where mm.material_id = m.id and mm.branch_id = $1
                ), 0)::text as on_hand
         from materials m
         left join suppliers s on s.id = m.supplier_id
         where m.is_active
         order by m.name`,
        [branchId],
      ),
      query<SupplierOption>(
        `select id, name, contact from suppliers order by name`,
      ),
      query<MoneyAccountOption>(
        `select id, name, kind, branch_id
         from money_accounts
         where is_active
           and (kind <> 'cash_drawer' or branch_id = $1)
         order by sort_order, name`,
        [branchId],
      ),
      query<{ id: string }>(
        `select id from cash_sessions
         where branch_id = $1 and status = 'open'
         limit 1`,
        [branchId],
      ),
      query<PurchaseView>(
        `select p.id, p.purchased_at, p.total, p.receipt_path, p.notes, p.cash_session_id,
                s.name as supplier_name, ma.name as account_name, ma.kind as account_kind,
                sp.full_name as created_by_name,
                coalesce(
                  json_agg(json_build_object(
                    'id', pl.id,
                    'materialId', pl.material_id,
                    'materialName', m.name,
                    'stockUnit', m.stock_unit,
                    'purchaseUnit', m.purchase_unit,
                    'qtyPurchaseUnit', pl.qty_purchase_unit::text,
                    'lineCost', pl.line_cost::text,
                    'qtyStock', round(pl.qty_purchase_unit * m.units_per_purchase, 3)::text
                  ) order by m.name) filter (where pl.id is not null),
                  '[]'
                ) as lines
         from purchases p
         left join suppliers s on s.id = p.supplier_id
         join money_accounts ma on ma.id = p.paid_from_account
         left join staff_profiles sp on sp.user_id = p.created_by
         left join purchase_lines pl on pl.purchase_id = p.id
         left join materials m on m.id = pl.material_id
         where p.branch_id = $1
         group by p.id, s.name, ma.name, ma.kind, sp.full_name
         order by p.purchased_at desc, p.created_at desc
         limit 30`,
        [branchId],
      ),
    ]);

  return {
    materials: materialsResult.rows,
    suppliers: suppliersResult.rows,
    accounts: accountsResult.rows,
    openSessionId: openResult.rows[0]?.id ?? null,
    purchases: purchasesResult.rows.map((purchase) => ({
      ...purchase,
      lines: Array.isArray(purchase.lines) ? purchase.lines : [],
    })),
  };
}

/** FR-INV-11: recipe needs of confirmed made-to-order items not yet Ready. */
export async function loadForecastData(
  branchId: string,
  from: string,
  to: string,
): Promise<ForecastRow[]> {
  const result = await query<{
    material_id: string;
    material_name: string;
    category_name: string;
    stock_unit: string;
    purchase_unit: string;
    units_per_purchase: string;
    unit_cost: string;
    reorder_level: string;
    required: string;
    on_hand: string;
    order_count: number;
  }>(
    `select m.id as material_id, m.name as material_name,
            mc.name as category_name,
            m.stock_unit, m.purchase_unit, m.units_per_purchase,
            m.unit_cost, m.reorder_level,
            req.required::text as required,
            coalesce(onh.on_hand, 0)::text as on_hand,
            req.order_count
     from (
       select oim.material_id,
              sum(oim.qty) as required,
              count(distinct oi.id)::int as order_count
       from order_items oi
       join orders o on o.id = oi.order_id
       join order_item_materials oim on oim.order_item_id = oi.id
       where o.branch_id = $1
         and o.fulfillment_date between $2::date and $3::date
         and o.status in ('confirmed', 'in_production')
         and oi.voided_at is null
         and oi.fulfillment_mode = 'made_to_order'
         and oi.item_status <> 'ready'
       group by oim.material_id
     ) req
     join materials m on m.id = req.material_id
     join material_categories mc on mc.id = m.category_id
     left join (
       select material_id, sum(qty) as on_hand
       from material_movements
       where branch_id = $1
       group by material_id
     ) onh on onh.material_id = m.id
     order by (req.required - coalesce(onh.on_hand, 0)) desc, m.name`,
    [branchId, from, to],
  );

  return result.rows.map((row) => {
    const required = Number(row.required);
    const onHand = Number(row.on_hand);
    const unitsPerPurchase = Number(row.units_per_purchase);
    const shortfall = forecastShortfall(required, onHand);
    return {
      materialId: row.material_id,
      materialName: row.material_name,
      categoryName: row.category_name,
      stockUnit: row.stock_unit,
      purchaseUnit: row.purchase_unit,
      unitsPerPurchase,
      unitCost: Number(row.unit_cost),
      reorderLevel: Number(row.reorder_level),
      required,
      onHand,
      shortfall,
      purchaseUnitsToBuy: purchaseUnitsForShortfall(shortfall, unitsPerPurchase),
      orderCount: Number(row.order_count ?? 0),
    };
  });
}

export interface ProductionVariantStock {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string;
  sku: string;
  categoryCode: string;
  isAddon: boolean;
  price: number;
  unitCost: number;
  inStockUnits: number;
  inTransitUnits: number;
  producedToday: number;
  producedTotal: number;
  soldUnits: number;
  wastedUnits: number;
  countedOnHand: number;
}

export interface RecentProductionUnit {
  id: string;
  unitCode: string;
  labelCode: string | null;
  variantId: string;
  productName: string;
  variantName: string;
  sku: string;
  status: string;
  unitCost: string;
  producedAt: Date | string;
  producedByName: string | null;
}

export interface AvailableStockUnit {
  id: string;
  unitCode: string;
  labelCode: string | null;
  variantId: string;
  productName: string;
  variantName: string;
  sku: string;
  unitCost: string;
  producedAt: Date | string;
}

export interface ProductionInventoryData {
  variants: ProductionVariantStock[];
  recentUnits: RecentProductionUnit[];
  availableUnits: AvailableStockUnit[];
  unassignedLabelCount: number;
  totals: {
    inStockUnits: number;
    producedToday: number;
    countedOnHand: number;
  };
}

/** D-65: production/stock inventory for one branch (serialized + counted). */
export async function loadProductionInventory(
  branchId: string,
): Promise<ProductionInventoryData> {
  const [variantsResult, recentResult, availableResult, labelResult] = await Promise.all([
    query<{
      variant_id: string;
      product_id: string;
      product_name: string;
      variant_name: string;
      sku: string;
      category_code: string;
      is_addon: boolean;
      price: string;
      unit_cost: string;
      in_stock_units: number;
      in_transit_units: number;
      produced_today: number;
      produced_total: number;
      sold_units: number;
      wasted_units: number;
      counted_on_hand: string;
    }>(
      `select v.id as variant_id, p.id as product_id, p.name as product_name,
              v.name as variant_name, v.sku, c.code as category_code, p.is_addon,
              v.price,
              round(case
                when p.is_addon then coalesce(v.manual_unit_cost, 0) + coalesce(v.misc_cost, 0)
                else coalesce((
                  select sum(ri.quantity * m.unit_cost)
                  from recipe_items ri join materials m on m.id = ri.material_id
                  where ri.variant_id = v.id
                ), 0) + coalesce(v.misc_cost, 0)
              end, 2)::text as unit_cost,
              coalesce(us.in_stock_units, 0)::int as in_stock_units,
              coalesce(us.in_transit_units, 0)::int as in_transit_units,
              coalesce(us.produced_today, 0)::int as produced_today,
              coalesce(us.produced_total, 0)::int as produced_total,
              coalesce(us.sold_units, 0)::int as sold_units,
              coalesce(us.wasted_units, 0)::int as wasted_units,
              coalesce(cs.on_hand, 0)::text as counted_on_hand
       from product_variants v
       join products p on p.id = v.product_id
       join categories c on c.id = p.category_id
       left join lateral (
         select count(*) filter (where pu.status = 'in_stock') as in_stock_units,
                count(*) filter (where pu.status = 'in_transit') as in_transit_units,
                count(*) filter (
                  where (pu.produced_at at time zone 'Asia/Manila')::date =
                        (now() at time zone 'Asia/Manila')::date
                ) as produced_today,
                count(*) as produced_total,
                count(*) filter (where pu.status = 'sold') as sold_units,
                count(*) filter (where pu.status = 'wasted') as wasted_units
         from product_units pu
         where pu.branch_id = $1 and pu.variant_id = v.id
       ) us on true
       left join lateral (
         select coalesce(sum(fm.qty), 0) as on_hand
         from finished_movements fm
         where fm.branch_id = $1
           and fm.variant_id = v.id
           and fm.product_unit_id is null
       ) cs on true
       where v.is_active and p.status = 'active'
       order by c.sort_order, p.name, v.sort_order, v.variant_no`,
      [branchId],
    ),
    query<{
      id: string;
      unit_code: string;
      label_code: string | null;
      variant_id: string;
      product_name: string;
      variant_name: string;
      sku: string;
      status: string;
      unit_cost: string;
      produced_at: Date | string;
      produced_by_name: string | null;
    }>(
      `select pu.id, pu.unit_code,
              sl.code as label_code,
              v.id as variant_id,
              p.name as product_name, v.name as variant_name, v.sku,
              pu.status, pu.unit_cost, pu.produced_at,
              sp.full_name as produced_by_name
       from product_units pu
       join product_variants v on v.id = pu.variant_id
       join products p on p.id = v.product_id
       left join sku_labels sl
         on sl.product_unit_id = pu.id and sl.status = 'assigned'
       left join staff_profiles sp on sp.user_id = pu.produced_by
       where pu.branch_id = $1
       order by pu.produced_at desc, pu.created_at desc
       limit 30`,
      [branchId],
    ),
    query<{
      id: string;
      unit_code: string;
      label_code: string | null;
      variant_id: string;
      product_name: string;
      variant_name: string;
      sku: string;
      unit_cost: string;
      produced_at: Date | string;
    }>(
      `select pu.id, pu.unit_code, sl.code as label_code, v.id as variant_id,
              p.name as product_name, v.name as variant_name, v.sku,
              pu.unit_cost, pu.produced_at
       from product_units pu
       join product_variants v on v.id = pu.variant_id
       join products p on p.id = v.product_id
       join categories c on c.id = p.category_id
       left join sku_labels sl
         on sl.product_unit_id = pu.id and sl.status = 'assigned'
       where pu.branch_id = $1 and pu.status = 'in_stock'
       order by c.sort_order, p.name, v.sort_order, v.variant_no, pu.unit_code`,
      [branchId],
    ),
    query<{ count: number }>(
      `select count(*)::int as count from sku_labels where status = 'unassigned'`,
    ),
  ]);

  const variants: ProductionVariantStock[] = variantsResult.rows.map((row) => ({
    variantId: row.variant_id,
    productId: row.product_id,
    productName: row.product_name,
    variantName: row.variant_name,
    sku: row.sku,
    categoryCode: row.category_code,
    isAddon: row.is_addon,
    price: Number(row.price),
    unitCost: Number(row.unit_cost),
    inStockUnits: row.in_stock_units,
    inTransitUnits: row.in_transit_units,
    producedToday: row.produced_today,
    producedTotal: row.produced_total,
    soldUnits: row.sold_units,
    wastedUnits: row.wasted_units,
    countedOnHand: Number(row.counted_on_hand),
  }));

  const recentUnits: RecentProductionUnit[] = recentResult.rows.map((row) => ({
    id: row.id,
    unitCode: row.unit_code,
    labelCode: row.label_code,
    variantId: row.variant_id,
    productName: row.product_name,
    variantName: row.variant_name,
    sku: row.sku,
    status: row.status,
    unitCost: row.unit_cost,
    producedAt: row.produced_at,
    producedByName: row.produced_by_name,
  }));

  const availableUnits: AvailableStockUnit[] = availableResult.rows.map((row) => ({
    id: row.id,
    unitCode: row.unit_code,
    labelCode: row.label_code,
    variantId: row.variant_id,
    productName: row.product_name,
    variantName: row.variant_name,
    sku: row.sku,
    unitCost: row.unit_cost,
    producedAt: row.produced_at,
  }));

  return {
    variants,
    recentUnits,
    availableUnits,
    unassignedLabelCount: labelResult.rows[0]?.count ?? 0,
    totals: {
      inStockUnits: variants
        .filter((variant) => !variant.isAddon)
        .reduce((sum, variant) => sum + variant.inStockUnits, 0),
      producedToday: variants
        .filter((variant) => !variant.isAddon)
        .reduce((sum, variant) => sum + variant.producedToday, 0),
      countedOnHand: variants
        .filter((variant) => variant.isAddon)
        .reduce((sum, variant) => sum + variant.countedOnHand, 0),
    },
  };
}
