import type { Metadata } from "next";
import { AccountsPage } from "../accounts-page";
export const metadata: Metadata = { title: "Accounts · Manage" };
export const dynamic = "force-dynamic";

// One account open in place in Accounts: its own address, so the open row needs no script.
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <AccountsPage query={await searchParams} openId={(await params).id} />;
}
