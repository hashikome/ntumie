import {
  type Collection,
  type DiscoverOverview,
  type HubCard as HubCardData,
  maxSearchLength,
  type PopularTag,
} from "@ntumie/types";
import type { Metadata } from "next";
import { CollectionCard } from "../../components/collection-card";
import { HubCards, Section } from "../../components/discover-parts";
import { DiscoverSearch } from "../../components/discover-search";
import { Feedback } from "../../components/feedback";
import { FormNotice } from "../../components/form-notice";
import { OrderSelect } from "../../components/order-select";
import { PaginatedList } from "../../components/paginated-list";
import { ScrollRow } from "../../components/scroll-row";
import { type ApiPath, queryValue, withCursor } from "../../lib/http";
import { serverRead } from "../../lib/server-api";
import { plural } from "../../lib/words";

export const metadata: Metadata = { title: "Discover" };
export const dynamic = "force-dynamic";

type Tab = "everything" | "popular" | "newest" | "hubs";
type Order = "popular" | "newest";
const address = (params: Record<string, string | undefined>) => {
  const query = new URLSearchParams(
    Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1])),
  );
  return query.size ? `/discover?${query}` : "/discover";
};

// Discover (prototype discover.js, YouTube's layout): the search is in the bar; the page opens on a
// row of topics (All, Hubs, the most used tags) with an Order where a list has one, then For you,
// Popular this month, Hubs worth subscribing to and Newest collections, each with See all.
export default async function DiscoverPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const q = queryValue(query.q, maxSearchLength)?.trim();
  if (q) return <DiscoverSearch q={q} query={query} />;
  const tag = queryValue(query.tag, 80)?.trim().toLowerCase() || undefined;
  const requested = queryValue(query.tab);
  const tab: Tab =
    requested === "popular" || requested === "newest" || requested === "hubs"
      ? requested
      : "everything";
  const order: Order = queryValue(query.order) === "newest" ? "newest" : "popular";
  const hubOrder = queryValue(query.order) === "newest" ? "newest" : "subscribers";
  const cursor = queryValue(query.cursor);
  const here = tag
    ? address({ tag, order: order === "newest" ? "newest" : undefined })
    : address({
        tab: tab === "everything" ? undefined : tab,
        order: tab === "hubs" && hubOrder === "newest" ? "newest" : undefined,
      });
  const listPath = (by: Order, extra = "") => `/api/v1/discover?order=${by}${extra}` as ApiPath;
  // One read for the view and one for its topic row; a failed view read shows the page-level error.
  const [read, tags] = await Promise.all([
    tag
      ? serverRead<Collection[]>(
          withCursor(listPath(order, `&tag=${encodeURIComponent(tag)}`), cursor),
        )
      : tab === "popular" || tab === "newest"
        ? serverRead<Collection[]>(withCursor(listPath(tab), cursor))
        : tab === "hubs"
          ? serverRead<HubCardData[]>(`/api/v1/discover/hubs?limit=24&order=${hubOrder}`)
          : serverRead<DiscoverOverview>("/api/v1/discover/overview"),
    serverRead<PopularTag[]>("/api/v1/discover/tags?limit=12"),
  ]);
  if (!read.ok) return <Feedback error={read} resetPath={here} />;
  const topTags = tags.ok ? tags.data.map((row) => row.name) : [];
  // A chosen tag outside the most used goes first.
  if (tag && !topTags.includes(tag)) topTags.unshift(tag);
  const orderControl = tag ? (
    <OrderSelect
      name="order"
      value={order}
      options={[
        ["popular", "Popular this month"],
        ["newest", "Newest"],
      ]}
      keep={{ tag }}
    />
  ) : tab === "hubs" ? (
    <OrderSelect
      name="order"
      value={hubOrder}
      options={[
        ["subscribers", "Most subscribed"],
        ["newest", "Newest"],
      ]}
      keep={{ tab: "hubs" }}
    />
  ) : tab === "popular" || tab === "newest" ? (
    <OrderSelect
      name="tab"
      value={tab}
      options={[
        ["popular", "Popular this month"],
        ["newest", "Newest"],
      ]}
    />
  ) : null;
  const chip = (key: string, label: string, href: string, on: boolean) => (
    <a key={key} href={href} aria-current={on ? "page" : undefined}>
      {label}
    </a>
  );
  return (
    <div className="discover">
      <FormNotice code={queryValue(query.notice)} />
      <h1 className="sr-only">Discover</h1>
      <div className="d-row">
        <ScrollRow className="d-chipwrap">
          <nav className="d-chips" aria-label="Topics" data-row>
            {chip("all", "All", "/discover", !tag && tab !== "hubs")}
            {chip("hubs", "Hubs", "/discover?tab=hubs", !tag && tab === "hubs")}
            {topTags.map((name) => chip(name, name, address({ tag: name }), tag === name))}
          </nav>
        </ScrollRow>
        {orderControl}
      </div>
      {tag ? (
        <Section id="tag" title={`${plural(read.meta?.total ?? 0, "collection")} tagged “${tag}”`}>
          <PaginatedList
            layout="cards"
            path={listPath(order, `&tag=${encodeURIComponent(tag)}`)}
            initial={read.data as Collection[]}
            nextCursor={read.meta?.nextCursor}
            pageParams={{ tag, ...(order === "newest" ? { order } : {}) }}
            returnTo={here}
          />
        </Section>
      ) : tab === "popular" || tab === "newest" ? (
        <Section id={tab} title={tab === "popular" ? "Popular this month" : "Newest collections"}>
          <PaginatedList
            layout="cards"
            path={listPath(tab)}
            initial={read.data as Collection[]}
            nextCursor={read.meta?.nextCursor}
            pageParams={{ tab }}
            returnTo={here}
          />
        </Section>
      ) : tab === "hubs" ? (
        <Section id="hubs" title="Hubs">
          <HubCards hubs={read.data as HubCardData[]} returnTo={here} />
        </Section>
      ) : (
        <Everything overview={read.data as DiscoverOverview} />
      )}
    </div>
  );
}

function Everything({ overview }: { overview: DiscoverOverview }) {
  const { forYou, popular, hubs, newest } = overview;
  const cards = (items: Collection[]) => (
    <ul className="picks d-cols">
      {items.map((item) => (
        <CollectionCard key={item.id} item={item} returnTo="/discover" />
      ))}
    </ul>
  );
  return (
    <>
      {forYou.length > 0 && (
        <Section id="foryou" title="For you">
          <ul className="picks d-cols">
            {forYou.map(({ collection, because }) => (
              <CollectionCard
                key={collection.id}
                item={collection}
                why={`Because you saved ${because.title}`}
                returnTo="/discover"
              />
            ))}
          </ul>
        </Section>
      )}
      {popular.length > 0 && (
        <Section
          id="popular"
          title="Popular this month"
          more={<a href="/discover?tab=popular">See all popular</a>}
        >
          {cards(popular)}
        </Section>
      )}
      {hubs.length > 0 && (
        <Section
          id="hubs"
          title="Hubs worth subscribing to"
          more={<a href="/discover?tab=hubs">See all hubs</a>}
        >
          <HubCards hubs={hubs} returnTo="/discover" />
        </Section>
      )}
      <Section
        id="newest"
        title="Newest collections"
        more={<a href="/discover?tab=newest">See all newest</a>}
      >
        {newest.length ? cards(newest) : <p className="empty">No public collections yet.</p>}
      </Section>
    </>
  );
}
