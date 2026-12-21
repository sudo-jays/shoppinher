import type {
  CheckoutItemInput,
  CheckoutTotals,
  PricedCheckoutItem,
} from "@/lib/domain/checkout";

export type { CheckoutItemInput, CheckoutTotals, PricedCheckoutItem };

export interface CartQuote {
  ok: boolean;
  error?: string;
  lines?: PricedCheckoutItem[];
  totals?: CheckoutTotals;
  maxLeadTimeHours?: number;
  earliestDate?: string;
}

export interface PlaceOrderState {
  ok?: boolean;
  error?: string;
  url?: string;
  orderNo?: string;
  token?: string;
}
