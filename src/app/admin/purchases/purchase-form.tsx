"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";

import { recordPurchaseAction } from "@/lib/inventory/actions";
import { formatPeso } from "@/lib/domain/costing";

const FIELD =
  "min-h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30";

export interface PurchaseFormMaterial {
  id: string;
  name: string;
  stockUnit: string;
  purchaseUnit: string;
  unitsPerPurchase: number;
  unitCost: number;
  onHand: number;
}

export interface PurchaseFormSupplier {
  id: string;
  name: string;
}

export interface PurchaseFormAccount {
  id: string;
  name: string;
  kind: string;
  branchId: string | null;
}

interface PurchaseLine {
  key: string;
  materialId: string;
  qty: string;
  lineCost: string;
}

function newLine(materialId = ""): PurchaseLine {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    materialId,
    qty: "1",
    lineCost: "",
  };
}

export function PurchaseForm({
  branchId,
  branchCode,
  today,
  materials,
  suppliers,
  accounts,
  openSessionId,
}: {
  branchId: string;
  branchCode: string;
  today: string;
  materials: PurchaseFormMaterial[];
  suppliers: PurchaseFormSupplier[];
  accounts: PurchaseFormAccount[];
  openSessionId: string | null;
}) {
  const materialMap = useMemo(
    () => new Map(materials.map((material) => [material.id, material])),
    [materials],
  );
  const cashDrawerAccount = accounts.find(
    (account) => account.kind === "cash_drawer" && account.branchId === branchId,
  );
  const nonDrawerAccount = accounts.find((account) => account.kind !== "cash_drawer");
  const defaultAccountId =
    (openSessionId && cashDrawerAccount
      ? cashDrawerAccount.id
      : (nonDrawerAccount?.id ?? accounts[0]?.id ?? ""));

  const [lines, setLines] = useState<PurchaseLine[]>(() => [
    newLine(materials[0]?.id ?? ""),
  ]);
  const [accountId, setAccountId] = useState(defaultAccountId);

  const total = lines.reduce((sum, line) => {
    const cost = Number(line.lineCost);
    return Number.isFinite(cost) && cost > 0 ? sum + cost : sum;
  }, 0);

  function updateLine(key: string, patch: Partial<PurchaseLine>) {
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    );
  }

  return (
    <form
      action={recordPurchaseAction}
      encType="multipart/form-data"
      className="flex min-w-0 flex-col gap-4"
    >
      <input type="hidden" name="branch_id" value={branchId} />

      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
          Purchase date
          <input
            name="purchased_on"
            type="date"
            required
            defaultValue={today}
            className={FIELD}
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
          Supplier (optional)
          <select name="supplier_id" defaultValue="" className={FIELD}>
            <option value="">No supplier / walk-in</option>
            {suppliers.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex min-w-0 flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Materials received · {branchCode}
          </p>
          <span className="text-xs text-muted-foreground">
            {lines.length} line{lines.length === 1 ? "" : "s"}
          </span>
        </div>
        {materials.length === 0 ? (
          <p className="rounded-xl border border-border bg-background p-3 text-sm text-muted-foreground">
            No active materials yet. Add materials first.
          </p>
        ) : (
          <ul className="flex min-w-0 flex-col gap-2.5">
            {lines.map((line, index) => {
              const material = materialMap.get(line.materialId);
              return (
                <li
                  key={line.key}
                  className="flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-background p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-muted-foreground">
                      Line {index + 1}
                    </span>
                    {lines.length > 1 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setLines((current) =>
                            current.filter((item) => item.key !== line.key),
                          )
                        }
                        className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-destructive hover:bg-destructive/10"
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        Remove
                      </button>
                    ) : null}
                  </div>
                  <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
                    Material
                    <select
                      name="material_id"
                      required
                      value={line.materialId}
                      onChange={(event) =>
                        updateLine(line.key, { materialId: event.target.value })
                      }
                      className={FIELD}
                    >
                      <option value="">Choose material…</option>
                      {materials.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.name} ({option.stockUnit})
                        </option>
                      ))}
                    </select>
                    {material ? (
                      <span className="text-[11px] font-normal text-muted-foreground">
                        1 {material.purchaseUnit} = {material.unitsPerPurchase}{" "}
                        {material.stockUnit} · on hand {material.onHand} {material.stockUnit} ·
                        avg {formatPeso(material.unitCost)}/{material.stockUnit}
                      </span>
                    ) : null}
                  </label>
                  <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                    <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
                      Qty ({material?.purchaseUnit ?? "purchase unit"})
                      <input
                        name="qty_purchase_unit"
                        type="number"
                        inputMode="decimal"
                        min="0.001"
                        step="0.001"
                        required
                        value={line.qty}
                        onChange={(event) =>
                          updateLine(line.key, { qty: event.target.value })
                        }
                        className={FIELD}
                      />
                    </label>
                    <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
                      Line cost ₱ (total for this line)
                      <input
                        name="line_cost"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        required
                        placeholder="0.00"
                        value={line.lineCost}
                        onChange={(event) =>
                          updateLine(line.key, { lineCost: event.target.value })
                        }
                        className={FIELD}
                      />
                    </label>
                  </div>
                  {material && Number(line.qty) > 0 && line.lineCost !== "" ? (
                    <p className="text-xs text-muted-foreground">
                      Adds {Math.round(Number(line.qty) * material.unitsPerPurchase * 1000) / 1000}{" "}
                      {material.stockUnit} at{" "}
                      {formatPeso(
                        Number(line.lineCost) /
                          (Number(line.qty) * material.unitsPerPurchase || 1),
                      )}
                      /{material.stockUnit}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {materials.length > 0 ? (
          <button
            type="button"
            onClick={() => setLines((current) => [...current, newLine(materials[0]?.id ?? "")])}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-3 text-sm font-semibold hover:bg-secondary"
          >
            <Plus className="size-4" aria-hidden="true" />
            Add material line
          </button>
        ) : null}
      </div>

      <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
        Paid from
        <select
          name="paid_from_account"
          required
          value={accountId}
          onChange={(event) => setAccountId(event.target.value)}
          className={FIELD}
        >
          {accounts.map((account) => {
            const isDrawer = account.kind === "cash_drawer";
            return (
              <option
                key={account.id}
                value={account.id}
                disabled={isDrawer && !openSessionId}
              >
                {account.name}
                {isDrawer && !openSessionId ? " (open cash drawer first)" : ""}
              </option>
            );
          })}
        </select>
        {!openSessionId && cashDrawerAccount ? (
          <span className="text-[11px] font-normal text-muted-foreground">
            Cash-drawer purchases need an open drawer — choose GCash/Maribank/BDO/owner&apos;s
            pocket or{" "}
            <Link
              href="/staff/cash/drawer"
              className="font-semibold text-brand-plum underline-offset-4 hover:underline"
            >
              open the cash drawer
            </Link>
            .
          </span>
        ) : (
          <span className="text-[11px] font-normal text-muted-foreground">
            Cash drawer posts a cash-out to the open session; other accounts do not touch the
            drawer. Purchases update the global moving-average material cost.
          </span>
        )}
      </label>

      <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
        Notes
        <input
          name="notes"
          placeholder="Invoice no., delivery note, etc."
          className={FIELD}
        />
      </label>

      <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
        Receipt photo (optional)
        <input
          name="receipt"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="min-h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground file:mr-3 file:rounded-lg file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-foreground"
        />
        <span className="text-[11px] font-normal text-muted-foreground">
          JPG, PNG or WebP up to 5 MB.
        </span>
      </label>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-3">
        <div>
          <p className="text-xs font-medium text-brand-plum-strong">Purchase total</p>
          <p className="font-heading text-xl font-semibold">{formatPeso(total)}</p>
        </div>
        <button
          type="submit"
          disabled={materials.length === 0 || accounts.length === 0}
          className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary-hover disabled:opacity-50"
        >
          Record purchase
        </button>
      </div>
    </form>
  );
}
