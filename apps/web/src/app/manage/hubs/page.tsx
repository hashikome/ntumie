import type { Metadata } from "next";
import { HubsPage } from "./hubs-page";
export const metadata: Metadata = { title: "Hubs · Manage" };
export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <HubsPage query={await searchParams} />;
}
