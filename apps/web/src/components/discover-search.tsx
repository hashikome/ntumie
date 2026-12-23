import type { DiscoverSearchResult, PopularTag } from "@ntumie/types";
import Link from "next/link";
import { type ApiPath, queryValue } from "../lib/http";
import { serverRead } from "../lib/server-api";
import { plural } from "../lib/words";
import { HubCards, Section } from "./discover-parts";
import { Feedback } from "./feedback";
import { FormNotice } from "./form-notice";
import { SearchResults } from "./search-results";

// Discover's search results (prototype discover.js): the hubs that match (3, and See all hubs, which
// shows the rest in place), then
// every collection that matches, best first, matched words marked; when nothing matches, a card with
// a few tags to try. The words stay in the address's query, never its path (ADR-0074).
export async function DiscoverSearch({
  q,
  query,
}: {
  q: string;
  query: Record<string, string | string[] | undefined>;
}) {
  const cursor = queryValue(query.cursor);
  // See all hubs opens every matching hub in place, the collections still below (prototype).
  const allHubs = queryValue(query.hubs) === "all";
  const path = `/api/v1/discover/search?${new URLSearchParams({ q })}` as ApiPath;
  const here = `/discover?${new URLSearchParams({ q, ...(allHubs ? { hubs: "all" } : {}) })}`;
  const [read, every] = await Promise.all([
    serverRead<DiscoverSearchResult>(
      (cursor ? `${path}&cursor=${encodeURIComponent(cursor)}` : path) as ApiPath,
    ),
    allHubs
      ? serverRead<DiscoverSearchResult>(
          `/api/v1/discover/search?${new URLSearchParams({ q, scope: "hubs", limit: "100" })}` as ApiPath,
        )
      : null,
  ]);
  // Text with no words in it ("!!!") simply finds nothing.
  if (!read.ok && read.status !== 400) return <Feedback error={read} resetPath={here} />;
  const found: DiscoverSearchResult = read.ok
    ? read.data
    : { query: q, hubs: [], hubTotal: 0, collections: [], collectionTotal: 0 };
  const hubs = every?.ok ? every.data.hubs : found.hubs;
  const nextCursor = read.ok ? (read.meta?.nextCursor ?? null) : null;
  const nextHref = nextCursor ? `${here}&cursor=${encodeURIComponent(nextCursor)}` : null;
  const what = `“${found.query || q}”`;
  const nothing = !found.hubTotal && !found.collectionTotal;
  const tags = nothing ? await serverRead<PopularTag[]>("/api/v1/discover/tags?limit=6") : null;
  return (
    <div className="discover">
      <FormNotice code={queryValue(query.notice)} />
      <h1 className="sr-only">Discover: results for {what}</h1>
      {found.hubTotal > 0 && (
        <Section
          id="hubs-r"
          title={`${plural(found.hubTotal, "hub")} for ${what}`}
          more={
            found.hubTotal > hubs.length ? (
              <Link href={`/discover?${new URLSearchParams({ q, hubs: "all" })}`} scroll={false}>
                See all hubs
              </Link>
            ) : undefined
          }
        >
          <HubCards hubs={hubs} returnTo={here} />
        </Section>
      )}
      {found.collectionTotal > 0 && (
        <Section id="cols-r" title={`${plural(found.collectionTotal, "collection")} for ${what}`}>
          <SearchResults
            path={path}
            returnTo={here}
            initial={found.collections}
            nextCursor={nextCursor}
            nextHref={nextHref}
          />
        </Section>
      )}
      {nothing && (
        <section className="card mg-card d-empty">
          <h2>Nothing on Discover matches {what}</h2>
          <p className="set-hint">Check the spelling, try a broader word, or one of these tags.</p>
          {tags?.ok && tags.data.length > 0 && (
            <p className="dc-tags">
              {tags.data.map(({ name }) => (
                <a
                  className="tag"
                  key={name}
                  href={`/discover?${new URLSearchParams({ tag: name })}`}
                >
                  {name}
                </a>
              ))}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
