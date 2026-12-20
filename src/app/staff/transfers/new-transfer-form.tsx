"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { createTransferAction } from "@/lib/inventory/actions";

export function NewTransferForm({
  branches,
  defaultBranchId,
  materials,
  addonVariants,
}: {
  branches: { id: string; code: string; name: string }[];
  defaultBranchId: string;
  materials: { id: string; name: string; stockUnit: string }[];
  addonVariants: { id: string; label: string }[];
}) {
  const [lineType, setLineType] = useState<"material" | "unit" | "variant">("material");
  const destinations = branches.filter((branch) => branch.id !== defaultBranchId);

  return (
    <form
      action={createTransferAction}
      encType="multipart/form-data"
      className="flex flex-col gap-4"
    >
      <input type="hidden" name="from_branch_id" value={defaultBranchId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="transfer-from" className="text-xs font-medium text-muted-foreground">
            From branch
          </label>
          <p
            id="transfer-from"
            className="flex min-h-11 items-center rounded-xl border border-border bg-muted px-3 text-sm"
          >
            {branches.find((b) => b.id === defaultBranchId)?.code ?? "—"}
          </p>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="transfer-to" className="text-xs font-medium text-muted-foreground">
            To branch
          </label>
          <select
            id="transfer-to"
            name="to_branch_id"
            required
            className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm"
          >
            {destinations.length === 0 ? <option value="">No other branch assigned</option> : null}
            {destinations.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.code} · {branch.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <span className="text-xs font-medium text-muted-foreground">Item type</span>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ["material", "Material"],
              ["variant", "Counted add-on"],
              ["unit", "Display unit (scan)"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setLineType(value)}
              className={`min-h-11 rounded-xl border px-2 text-xs font-medium ${
                lineType === value
                  ? "border-primary bg-primary/5 text-brand-plum-strong"
                  : "border-border bg-background"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <input type="hidden" name="line_type" value={lineType} />
      </div>

      {lineType === "material" ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="flex flex-col gap-1 sm:col-span-2">
            <label htmlFor="transfer-material" className="text-xs font-medium text-muted-foreground">
              Material
            </label>
            <select
              id="transfer-material"
              name="material_id"
              required
              className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm"
            >
              {materials.map((material) => (
                <option key={material.id} value={material.id}>
                  {material.name} ({material.stockUnit})
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="transfer-material-qty" className="text-xs font-medium text-muted-foreground">
              Quantity
            </label>
            <input
              id="transfer-material-qty"
              name="qty"
              type="number"
              min="0.001"
              step="0.001"
              required
              className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm"
            />
          </div>
        </div>
      ) : null}

      {lineType === "variant" ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="flex flex-col gap-1 sm:col-span-2">
            <label htmlFor="transfer-variant" className="text-xs font-medium text-muted-foreground">
              Add-on variant
            </label>
            <select
              id="transfer-variant"
              name="variant_id"
              required
              className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm"
            >
              {addonVariants.map((variant) => (
                <option key={variant.id} value={variant.id}>
                  {variant.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="transfer-variant-qty" className="text-xs font-medium text-muted-foreground">
              Quantity
            </label>
            <input
              id="transfer-variant-qty"
              name="qty"
              type="number"
              min="0.001"
              step="0.001"
              required
              className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm"
            />
          </div>
        </div>
      ) : null}

      {lineType === "unit" ? (
        <div className="flex flex-col gap-1">
          <label htmlFor="transfer-unit" className="text-xs font-medium text-muted-foreground">
            Unit / assigned label code
          </label>
          <input
            id="transfer-unit"
            name="unit_code"
            required
            placeholder="PU-… or SL-…"
            className="min-h-11 rounded-xl border border-input bg-background px-3 font-mono text-sm"
          />
        </div>
      ) : null}

      <Button
        type="submit"
        className="min-h-12"
        disabled={destinations.length === 0 || (lineType === "material" && materials.length === 0)}
      >
        Create transfer
      </Button>
    </form>
  );
}
