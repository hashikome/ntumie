import { maxSearchLength } from "@ntumie/types";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { HelpFramed, HelpRows, NeedMore, searchHelp } from "../../../components/help";
import { queryValue } from "../../../lib/http";

export const metadata: Metadata = { title: "Search Help" };

// Search Help: the questions whose words or answers match, those named by the words first.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const q = queryValue((await searchParams).q, maxSearchLength)?.trim() ?? "";
  // No words, no results page: Help's front page has the search box.
  if (!q) redirect("/help");
  const hits = searchHelp(q);
  return (
    <HelpFramed>
      <h1 className="sp-h1">
        {hits.length
          ? `${hits.length === 1 ? "1 answer" : `${hits.length} answers`} for “${q}”`
          : `Nothing in Help matches “${q}”`}
      </h1>
      {hits.length > 0 ? (
        <>
          <HelpRows ids={hits.map((topic) => topic.id)} />
          <NeedMore />
        </>
      ) : (
        <p className="sp-need">
          Try other words, or <a href="/help/contact">contact support</a>.
        </p>
      )}
    </HelpFramed>
  );
}
