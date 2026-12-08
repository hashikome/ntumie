import { type Collection, searchMarkEnd, searchMarkStart } from "@ntumie/types";
import { permalink } from "../lib/http";
import { Avatar } from "./avatar";
import { HubMark } from "./hub-mark";
import { Updated } from "./local-time";

const plural = (count: number, one: string) => `${count} ${count === 1 ? one : `${one}s`}`;

// "4 sections · 8 resources · 24 saves", leaving out what a listing did not count
// and saves while there are none.
function CollectionCounts({ item }: { item: Collection }) {
  const parts = [
    // Like the reader, a count of none is left out.
    Boolean(item.sectionCount) && plural(item.sectionCount ?? 0, "section"),
    item.resourceCount !== undefined && plural(item.resourceCount, "resource"),
    item.saveCount ? plural(item.saveCount, "save") : false,
  ].filter(Boolean);
  return parts.length ? <span>{parts.join(" · ")}</span> : null;
}

// Text from the API with its matched words marked (search only).
export function Marked({ text }: { text: string }) {
  return text.split(searchMarkStart).map((part, index) => {
    const [matched, rest] = part.split(searchMarkEnd);
    // biome-ignore lint/suspicious/noArrayIndexKey: A fixed split of one string.
    if (rest === undefined) return <span key={index}>{matched}</span>;
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: A fixed split of one string.
      <span key={index}>
        <mark>{matched}</mark>
        {rest}
      </span>
    );
  });
}

// Discover and a hub's page to visitors: one card per collection. The title is
// the link and its target covers the card, so the link's name stays the title.
export function CollectionCard({
  item,
  showHub = true,
  highlight,
  searchQuery,
}: {
  item: Collection;
  showHub?: boolean;
  /** On search results a tag narrows this search instead of leaving it. */
  searchQuery?: string;
  /** A search's matched words, marked by the API. */
  highlight?: { title: string | null; description: string | null };
}) {
  return (
    <li className="collection-card collection-item">
      <h3 className="collection-card-title">
        <a href={permalink(item.id)}>
          {highlight?.title ? <Marked text={highlight.title} /> : item.title}
        </a>
      </h3>
      {item.description && (
        <p>{highlight?.description ? <Marked text={highlight.description} /> : item.description}</p>
      )}
      {item.tags.length > 0 && (
        <span className="card-tags">
          {item.tags.slice(0, 3).map((tag) => (
            <a
              className="tag"
              key={tag}
              href={`/discover?${new URLSearchParams({
                ...(searchQuery ? { q: searchQuery } : {}),
                tag,
              })}`}
            >
              {tag}
            </a>
          ))}
        </span>
      )}
      {showHub && item.hub && (
        <span className="card-meta card-hub">
          <HubMark hubId={item.hub.id} />
          <span>{item.hub.name}</span>
        </span>
      )}
      <span className="card-meta">
        <CollectionCounts item={item} />
      </span>
    </li>
  );
}

export function OwnedCollectionRow({ item }: { item: Collection }) {
  const others = item.contributors?.people ?? [];
  return (
    <li className="owned-row collection-item">
      <div>
        <a className="owned-row-title" href={permalink(item.id)}>
          {item.title}
        </a>
        {item.description && <span className="owned-row-description">{item.description}</span>}
        <span className="owned-row-meta">
          <span className={`visibility-pill${item.published ? " is-published" : ""}`}>
            {item.published ? "Published" : item.linkSharingEnabled ? "Link sharing on" : "Private"}
          </span>
          <span>
            Updated <Updated at={item.updatedAt} />
            {item.resourceCount !== undefined && ` · ${plural(item.resourceCount, "resource")}`}
            {item.saveCount ? ` · ${plural(item.saveCount, "save")}` : ""}
          </span>
        </span>
      </div>
      {others.length > 0 && (
        <span
          className="avatar-stack"
          role="img"
          aria-label={`Also shaped by ${others.map((person) => person.username).join(", ")}${
            (item.contributors?.total ?? 0) > others.length
              ? ` and ${(item.contributors?.total ?? 0) - others.length} more`
              : ""
          }`}
        >
          {others.slice(0, 3).map((person) => (
            <Avatar key={person.userId} userId={person.userId} />
          ))}
        </span>
      )}
    </li>
  );
}

// A hub's page to visitors (prototype visitorView): one row per public collection, its title (the
// link) and description, then its links, saves and when it was updated.
export function HubCollectionRow({ item }: { item: Collection }) {
  return (
    <li className="hrow collection-item">
      <div className="hrow-main">
        <a className="hrow-t" href={permalink(item.id)}>
          {item.title}
        </a>
        {item.description && <p className="hrow-d">{item.description}</p>}
      </div>
      <div className="hrow-cols">
        <span className="hcell">{plural(item.resourceCount ?? 0, "link")}</span>
        <span className="hcell">{plural(item.saveCount ?? 0, "save")}</span>
        <span className="hcell muted">
          <Updated at={item.updatedAt} />
        </span>
      </div>
    </li>
  );
}
