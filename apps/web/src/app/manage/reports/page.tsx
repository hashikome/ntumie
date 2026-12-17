import type { Metadata } from "next";
import { ReportsPage } from "./reports-page";

export const metadata: Metadata = { title: "Reports · Manage" };
export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <ReportsPage query={await searchParams} />;
}
