import { redirect } from "next/navigation";

export const instant = false;

/** D-65: generic SKU labels now live in Catalog & labels. */
export default function LegacySkuLabelsPage() {
  redirect("/admin/products#labels");
}
