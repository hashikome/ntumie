import type { Metadata } from "next";
import { ReportsPage } from "../../reports-page";

export const metadata: Metadata = { title: "Reports · Manage" };
export const dynamic = "force-dynamic";

/** Reports with one reported thing open in place. */
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ kind: string; id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <ReportsPage query={await searchParams} open={await params} />;
}
