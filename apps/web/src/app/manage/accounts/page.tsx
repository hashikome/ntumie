import type { Metadata } from "next";
import { AccountsPage } from "./accounts-page";
export const metadata: Metadata = { title: "Accounts · Manage" };
export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <AccountsPage query={await searchParams} />;
}
