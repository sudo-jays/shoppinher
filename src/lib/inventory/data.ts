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
