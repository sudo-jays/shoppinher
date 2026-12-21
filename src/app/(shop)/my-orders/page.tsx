import { connection } from "next/server";

import { FindOrdersClient } from "./find-orders-client";
import { serverEnv } from "@/lib/env";

export const instant = false;

export const metadata = {
  title: "Find my orders",
  robots: { index: false, follow: false },
};

export default async function FindOrdersPage() {
  await connection();
  return <FindOrdersClient turnstileSiteKey={serverEnv.turnstileSiteKey} />;
}
