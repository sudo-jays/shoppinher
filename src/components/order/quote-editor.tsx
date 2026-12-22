"use client";

import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";

import { formatPeso } from "@/lib/domain/costing";
import { MAX_QUOTE_MESSAGE, MAX_QUOTE_EXPIRY_HOURS } from "@/lib/domain/quotes";
import { saveQuoteDraftAction, sendQuoteAction } from "@/lib/quotes/actions";

export interface QuoteEditorMaterialOption {
  id: string;
  name: string;
  stock_unit: string;
}

export interface QuoteEditorItem {
  id: string;
  productName: string;
  variantName: string;
  sku: string;
  qty: number;
  unitPrice: number;
  customizationNotes: string | null;
  materials: { materialId: string; name: string; unit: string; qty: number }[];
}

interface EditorMaterial {
  materialId: string;
  qty: string;
}

interface EditorItem {
  id: string;
  productName: string;
  variantName: string;
  sku: string;
  qty: string;
  unitPrice: string;
  customizationNotes: string;
  materials: EditorMaterial[];
}

export function QuoteEditor({
  orderId,
  fulfillmentType,
  initialDeliveryFee,
  initialExpiryHours,
  defaultExpiryHours,
  initialMessage,
  items,
  materialOptions,
}: {
  orderId: string;
  fulfillmentType: "pickup" | "delivery";
  initialDeliveryFee: number;
  initialExpiryHours: number;
  defaultExpiryHours: number;
  initialMessage: string;
  items: QuoteEditorItem[];
  materialOptions: QuoteEditorMaterialOption[];
}) {
  const [editorItems, setEditorItems] = useState<EditorItem[]>(() =>
    items.map((item) => ({
      id: item.id,
      productName: item.productName,
      variantName: item.variantName,
      sku: item.sku,
      qty: String(item.qty),
      unitPrice: item.unitPrice > 0 ? String(item.unitPrice) : "",
      customizationNotes: item.customizationNotes ?? "",
      materials: item.materials.map((material) => ({
        materialId: material.materialId,
        qty: String(material.qty),
      })),
    })),
  );
  const [materialNames] = useState<Record<string, { name: string; unit: string }>>(
    () => {
      const map: Record<string, { name: string; unit: string }> = {};
      for (const material of materialOptions) {
        map[material.id] = { name: material.name, unit: material.stock_unit };
      }
      for (const item of items) {
        for (const material of item.materials) {
          map[material.materialId] = { name: material.name, unit: material.unit };
        }
      }
      return map;
    },
  );
  const [materialPick, setMaterialPick] = useState<Record<string, string>>({});
  const [deliveryFee, setDeliveryFee] = useState(
    fulfillmentType === "delivery" ? String(initialDeliveryFee ?? "") : "",
  );
  const [expiryHours, setExpiryHours] = useState(
    String(initialExpiryHours > 0 ? initialExpiryHours : defaultExpiryHours),
  );
  const [message, setMessage] = useState(initialMessage);

  const payloadJson = useMemo(
    () =>
      JSON.stringify({
        items: editorItems.map((item) => ({
          item_id: item.id,
          unit_price: item.unitPrice.trim() === "" ? 0 : Number(item.unitPrice),
          qty: item.qty.trim() === "" ? 0 : Number(item.qty),
          customization_notes: item.customizationNotes.trim() || null,
          materials: item.materials
            .filter((material) => material.materialId)
            .map((material) => ({
              material_id: material.materialId,
              qty: material.qty.trim() === "" ? 0 : Number(material.qty),
            })),
        })),
      }),
    [editorItems],
  );

  const itemsTotal = editorItems.reduce((sum, item) => {
    const qty = Number(item.qty);
    const price = Number(item.unitPrice);
    if (!Number.isFinite(qty) || !Number.isFinite(price)) return sum;
    return sum + qty * price;
  }, 0);
  const feeNumber = fulfillmentType === "delivery" ? Number(deliveryFee || "0") : 0;
  const previewTotal = itemsTotal + (Number.isFinite(feeNumber) ? feeNumber : 0);

  function updateItem(id: string, patch: Partial<EditorItem>) {
    setEditorItems((current) =>
      current.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  }

  function addMaterial(itemId: string) {
    const materialId = materialPick[itemId];
    if (!materialId) return;
    setEditorItems((current) =>
      current.map((item) => {
        if (item.id !== itemId) return item;
        if (item.materials.some((material) => material.materialId === materialId)) return item;
        return {
          ...item,
          materials: [...item.materials, { materialId, qty: "1" }],
        };
      }),
    );
    setMaterialPick((current) => ({ ...current, [itemId]: "" }));
  }

  function removeMaterial(itemId: string, materialId: string) {
    setEditorItems((current) =>
      current.map((item) =>
        item.id === itemId
          ? {
              ...item,
              materials: item.materials.filter((material) => material.materialId !== materialId),
            }
          : item,
      ),
    );
  }

  function updateMaterialQty(itemId: string, materialId: string, qty: string) {
    setEditorItems((current) =>
      current.map((item) =>
        item.id === itemId
          ? {
              ...item,
              materials: item.materials.map((material) =>
                material.materialId === materialId ? { ...material, qty } : material,
              ),
            }
          : item,
      ),
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-xl border border-info/40 bg-info/10 px-3 py-2 text-xs text-info">
        Custom quote request: prices are hidden from the customer until you send the quote. Set the
        final lines, recipe materials, delivery fee and message below. Accepted quotes lock these
        lines permanently.
      </div>

      <div className="flex flex-col gap-3">
        {editorItems.length === 0 ? (
          <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
            No active items. Add at least one item in the Items section below before sending.
          </p>
        ) : null}
        {editorItems.map((item, itemIndex) => (
          <div key={item.id} className="rounded-xl border border-border bg-background p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold">
                  {item.productName} — {item.variantName}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground">
                  {item.sku} · line {itemIndex + 1}
                </p>
              </div>
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
                Quantity
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={item.qty}
                  onChange={(event) => updateItem(item.id, { qty: event.target.value })}
                  className="min-h-11 rounded-lg border border-input bg-background px-3 text-base font-normal text-foreground sm:text-sm"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
                Unit price ₱
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={item.unitPrice}
                  onChange={(event) => updateItem(item.id, { unitPrice: event.target.value })}
                  placeholder="0.00"
                  className="min-h-11 rounded-lg border border-input bg-background px-3 text-right text-base font-normal text-foreground sm:text-sm"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
                Line total (preview)
                <span className="flex min-h-11 items-center justify-end rounded-lg border border-border bg-muted/40 px-3 text-sm font-semibold">
                  {formatPeso(
                    Math.max(0, (Number(item.qty) || 0) * (Number(item.unitPrice) || 0)),
                  )}
                </span>
              </label>
            </div>
            <label className="mt-2 flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
              Customization notes shown to customer &amp; florist
              <textarea
                value={item.customizationNotes}
                onChange={(event) =>
                  updateItem(item.id, { customizationNotes: event.target.value })
                }
                rows={2}
                maxLength={1000}
                className="rounded-lg border border-input bg-background px-3 py-2 text-base font-normal text-foreground sm:text-sm"
              />
            </label>

            <div className="mt-3 border-t border-border pt-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Recipe materials ({item.materials.length})
              </p>
              {item.materials.length === 0 ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  No recipe materials yet — add the materials the florist will use.
                </p>
              ) : (
                <ul className="mt-2 flex flex-col gap-2">
                  {item.materials.map((material) => {
                    const info = materialNames[material.materialId];
                    return (
                      <li key={material.materialId} className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-sm">
                          {info?.name ?? material.materialId}
                          {info?.unit ? (
                            <span className="text-xs text-muted-foreground"> ({info.unit})</span>
                          ) : null}
                        </span>
                        <input
                          type="number"
                          min={0}
                          step="0.001"
                          value={material.qty}
                          onChange={(event) =>
                            updateMaterialQty(item.id, material.materialId, event.target.value)
                          }
                          aria-label={`Quantity for ${info?.name ?? "material"}`}
                          className="h-10 w-24 rounded-lg border border-input bg-background px-2 text-right text-base font-normal sm:text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => removeMaterial(item.id, material.materialId)}
                          aria-label={`Remove ${info?.name ?? "material"}`}
                          className="inline-flex size-10 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-secondary hover:text-destructive"
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <select
                  value={materialPick[item.id] ?? ""}
                  onChange={(event) =>
                    setMaterialPick((current) => ({ ...current, [item.id]: event.target.value }))
                  }
                  aria-label="Choose material to add"
                  className="min-h-10 min-w-0 flex-1 rounded-lg border border-input bg-background px-2 text-sm"
                >
                  <option value="">Add material…</option>
                  {materialOptions
                    .filter(
                      (option) =>
                        !item.materials.some((material) => material.materialId === option.id),
                    )
                    .map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name} ({option.stock_unit})
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  onClick={() => addMaterial(item.id)}
                  disabled={!materialPick[item.id]}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold hover:bg-secondary disabled:opacity-50"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  Add
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="grid gap-3 rounded-xl border border-border bg-muted/30 p-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
          Quote message to customer
          <textarea
            name="message"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            rows={4}
            maxLength={MAX_QUOTE_MESSAGE}
            placeholder="Describe the design we will make and any notes about the quote…"
            className="rounded-lg border border-input bg-background px-3 py-2 text-base font-normal text-foreground sm:text-sm"
          />
        </label>
        <div className="flex flex-col gap-3">
          {fulfillmentType === "delivery" ? (
            <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
              Customer delivery fee ₱ (required; enter 0 for free delivery)
              <input
                name="delivery_fee"
                type="number"
                min={0}
                step="0.01"
                value={deliveryFee}
                onChange={(event) => setDeliveryFee(event.target.value)}
                placeholder="0.00"
                className="min-h-11 rounded-lg border border-input bg-background px-3 text-right text-base font-normal text-foreground sm:text-sm"
              />
            </label>
          ) : null}
          <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
            Quote validity (hours, max {MAX_QUOTE_EXPIRY_HOURS})
            <input
              name="expiry_hours"
              type="number"
              min={1}
              max={MAX_QUOTE_EXPIRY_HOURS}
              step={1}
              value={expiryHours}
              onChange={(event) => setExpiryHours(event.target.value)}
              className="min-h-11 rounded-lg border border-input bg-background px-3 text-base font-normal text-foreground sm:text-sm"
            />
          </label>
          <div className="rounded-lg border border-border bg-background px-3 py-2 text-sm">
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Items total</span>
              <span>{formatPeso(Math.max(0, itemsTotal))}</span>
            </div>
            {fulfillmentType === "delivery" ? (
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Delivery fee</span>
                <span>{formatPeso(Math.max(0, Number.isFinite(feeNumber) ? feeNumber : 0))}</span>
              </div>
            ) : null}
            <div className="mt-1 flex justify-between gap-2 border-t border-border pt-1 font-semibold">
              <span>Quote total (preview)</span>
              <span>{formatPeso(Math.max(0, previewTotal))}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <form action={sendQuoteAction}>
          <input type="hidden" name="order_id" value={orderId} />
          <input type="hidden" name="payload" value={payloadJson} />
          <input type="hidden" name="message" value={message} />
          <input type="hidden" name="expiry_hours" value={expiryHours} />
          {fulfillmentType === "delivery" ? (
            <input type="hidden" name="delivery_fee" value={deliveryFee} />
          ) : null}
          <button
            type="submit"
            className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary-hover sm:w-auto"
          >
            Send quote to customer
          </button>
        </form>
        <form action={saveQuoteDraftAction}>
          <input type="hidden" name="order_id" value={orderId} />
          <input type="hidden" name="payload" value={payloadJson} />
          <button
            type="submit"
            className="inline-flex min-h-12 w-full items-center justify-center rounded-xl border border-border bg-background px-5 text-sm font-semibold hover:bg-secondary sm:w-auto"
          >
            Save draft
          </button>
        </form>
      </div>
      <p className="text-xs text-muted-foreground">
        Sending the quote locks a versioned snapshot (v1, v2…), sets the delivery fee, calculates
        the minimum downpayment, emails the customer (if email exists) and opens Accept / Request
        changes / Decline on their tracking page. Add or remove whole items in the Items section
        below before sending.
      </p>
    </div>
  );
}
