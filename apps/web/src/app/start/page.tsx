import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { StartCollection } from "../../components/start-collection";
import { readSession } from "../../lib/session";

export const metadata: Metadata = { title: "Start a collection" };
export const dynamic = "force-dynamic";
// Signed in, Start a collection is Save a link with New collection chosen (prototype save.js).
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (await readSession()) redirect("/capture?new=1");
  return <StartCollection query={await searchParams} />;
}
