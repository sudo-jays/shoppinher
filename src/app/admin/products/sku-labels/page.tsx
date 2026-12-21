import { redirect } from "next/navigation";

export const instant = false;

/** Generic labels now live in the staff Production module. */
export default function LegacySkuLabelsPage() {
  redirect("/staff/production/labels");
}
