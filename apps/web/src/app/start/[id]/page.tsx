import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthCard } from "../../../components/auth-card";
import { StartCollection } from "../../../components/start-collection";
import { readDraft } from "../../../lib/capture-server";
import { readSession } from "../../../lib/session";

export const metadata: Metadata = { title: "Start a collection" };
export const dynamic = "force-dynamic";
// A waiting collection, reopened from its summary's Edit or after a problem.
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [session, draft] = await Promise.all([readSession(), readDraft((await params).id)]);
  // Signed in, a new collection starts in Save a link; a waiting one (its save failed after
  // signing in) stays here, so its Continue saves it.
  if (session && !draft) redirect("/capture?new=1");
  if (!draft)
    return (
      <AuthCard kind="start" back="/">
        <h1 id="au-h">This collection wasn't saved</h1>
        <p className="au-lead">
          A collection waits 30 minutes for you to sign in or create your account. Start it again to
          continue.
        </p>
        <a className="btn primary au-wide" href="/start">
          Start a collection
        </a>
      </AuthCard>
    );
  return <StartCollection draft={draft} query={await searchParams} />;
}
