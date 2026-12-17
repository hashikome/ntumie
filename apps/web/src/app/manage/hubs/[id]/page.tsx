import type { Metadata } from "next";
import { HubsPage } from "../hubs-page";
export const metadata: Metadata = { title: "Hubs · Manage" };
export const dynamic = "force-dynamic";

// One hub open in place in Hubs: its own address, so the open row needs no script.
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <HubsPage query={await searchParams} openId={(await params).id} />;
}
