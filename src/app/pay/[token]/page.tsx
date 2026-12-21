import { redirect } from "next/navigation";

export const instant = false;

/** Payment page alias: the tracker already contains the payment form (#pay). */
export default async function PayPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{16,}$/.test(token)) redirect("/");
  redirect(`/t/${encodeURIComponent(token)}#pay`);
}
