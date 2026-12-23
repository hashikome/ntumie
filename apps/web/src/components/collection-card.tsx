import { type Collection, searchMarkEnd, searchMarkStart } from "@ntumie/types";
import { permalink } from "../lib/http";
import { plural } from "../lib/words";
import { HubMark } from "./hub-mark";
import { Updated } from "./local-time";
import { SaveCollectionButton } from "./save-collection-button";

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

// A collection on Discover (prototype discover.js): its title (the link, whose target covers the
// card), why it's shown, its description and up to 3 tags, "N links · N saves · Updated X", then its
// hub and Save, or "Yours" on a collection in a hub the viewer keeps.
export function CollectionCard({
  item,
  returnTo,
  why,
  highlight,
  markedTag,
}: {
  item: Collection;
  /** The page Save comes back to. */
  returnTo: string;
  /** Why it's shown ("Because you saved …"). */
  why?: string;
  /** A search's matched words, marked by the API. */
  highlight?: { title: string | null; description: string | null };
  /** The tag a search matched, marked. */
  markedTag?: string;
}) {
  return (
    <li className="pick dc collection-item">
      <a className="pick-t" href={permalink(item.id)}>
        {highlight?.title ? <Marked text={highlight.title} /> : item.title}
      </a>
      {why && <p className="dc-why">{why}</p>}
      {item.description && (
        <p className="pick-d">
          {highlight?.description ? <Marked text={highlight.description} /> : item.description}
        </p>
      )}
      {item.tags.length > 0 && (
        <p className="dc-tags">
          {item.tags.slice(0, 3).map((tag) => (
            <a className="tag" key={tag} href={`/discover?${new URLSearchParams({ tag })}`}>
              {tag === markedTag ? <mark>{tag}</mark> : tag}
            </a>
          ))}
        </p>
      )}
      <p className="pick-m">
        {plural(item.resourceCount ?? 0, "link")} · {plural(item.saveCount ?? 0, "save")} · Updated{" "}
        <Updated at={item.updatedAt} />
      </p>
      <div className="dc-foot">
        {item.hub && (
          <p className="dc-hub">
            <HubMark hubId={item.hub.id} size={20} />
            {item.hub.name}
          </p>
        )}
        {item.viewer?.yours ? (
          <span className="pick-m">Yours</span>
        ) : (
          <SaveCollectionButton
            id={item.id}
            title={item.title}
            saved={item.viewer?.saved ?? false}
            returnTo={returnTo}
          />
        )}
      </div>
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
