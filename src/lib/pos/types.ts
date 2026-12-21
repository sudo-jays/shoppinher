export interface SaleVariantOption {
  id: string;
  sku: string;
  name: string;
  productName: string;
  categoryCode: string;
  price: number;
  isAddon: boolean;
  /** In-stock serialized units, or counted on-hand for add-ons, at the working branch. */
  availableCount: number;
}

export interface SaleStockUnitOption {
  unitId: string;
  unitCode: string;
  labelCode: string | null;
  variantId: string;
  sku: string;
  productName: string;
  variantName: string;
  price: number;
}

export interface SaleSlotOption {
  id: string;
  letter: string;
  label: string;
}

export interface SalePaymentMethodOption {
  id: string;
  code: string;
  name: string;
}

export type SaleLookupResult =
  | {
      ok: true;
      item: {
        kind: "variant" | "unit";
        variantId: string;
        unitId: string | null;
        unitCode: string | null;
        labelCode?: string | null;
        sku: string;
        productName: string;
        variantName: string;
        price: number;
        isAddon: boolean;
      };
    }
  | { ok: false; error: string };

export interface SaleCheckoutItemInput {
  kind: "variant" | "unit";
  variantId: string;
  unitId?: string | null;
  qty: number;
  unitPrice: number;
  overrideReason?: string | null;
  overrideNote?: string | null;
}

export interface SaleCheckoutInput {
  branchId: string;
  items: SaleCheckoutItemInput[];
  customerName?: string;
  customerMobile?: string;
  fulfillment: "takeaway" | "pickup" | "delivery";
  fulfillmentDate?: string;
  slotId?: string;
  recipientName?: string;
  recipientMobile?: string;
  addressLine?: string;
  barangay?: string;
  municipality?: string;
  landmark?: string;
  deliveryFee?: number | string;
  discountTotal?: number;
  payment: {
    methodId?: string;
    amount: number;
    referenceNo?: string;
  };
}

export type SaleCheckoutResult =
  | {
      ok: true;
      orderId: string;
      orderNo: string;
      total: number;
      change: number;
      amountPaid: number;
      balance: number;
      fulfillment: "takeaway" | "pickup" | "delivery";
      paymentStatus: string;
    }
  | { ok: false; error: string };
