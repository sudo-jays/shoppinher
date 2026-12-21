import { redirect } from "next/navigation";

export const instant = false;

/** Old make-display URL now opens the Production stock page. */
export default function LegacyDisplayPage() {
  redirect("/staff/production/stock");
}
