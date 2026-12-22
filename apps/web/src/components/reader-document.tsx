import type { Collection, CollectionOutline, Resource } from "@ntumie/types";
import { Fragment } from "react";
import { permalink } from "../lib/http";
import {
  groupBySection,
  isLink,
  matcher,
  type ReaderView,
  readerHref,
  siteOf,
  tagCounts,
} from "../lib/reader-view";
import { plural } from "../lib/words";
import { Icon } from "./icon";
import { Updated } from "./local-time";
import { ResourceLink } from "./resource-navigation";

// The collection as a document (prototype dDoc, the chosen "plain list, structured"): its title,
// description and byline, Find, the tags that filter it, then the links straight through, each
// with its site and tags, the page's description in Detailed, and the curator's note.
export function ReaderDocument({
  collection,
  outline,
  items,
  view,
}: {
  collection: Collection;
  outline: CollectionOutline;
  items: Resource[];
  view: ReaderView;
}) {
  const { id } = collection;
  const links = items.filter(isLink);
  // A section is seen once it holds a link; an empty one waits in Editing.
  const groups = groupBySection(items).filter((group) => !group.section || group.items.length);
  const sectionCount = groups.filter((group) => group.section).length;
  const filtering = view.tags.length > 0 || Boolean(view.q);
  const match = matcher(view.tags, view.q);
  const shown = links.filter(match).length;
  const counts = tagCounts(links);
  // A tag that would leave nothing is greyed out, so a choice never ends at "No links match".
  const left = (tag: string) => links.filter(matcher([...view.tags, tag], view.q)).length;
  const toggle = (tag: string) =>
    readerHref(id, view, {
      tags: view.tags.includes(tag) ? view.tags.filter((t) => t !== tag) : [...view.tags, tag],
    });
  const tagLink = (tag: string, title?: string) => {
    const on = view.tags.includes(tag);
    if (!on && !left(tag))
      return (
        <span className="tag" aria-disabled="true" title="No links left with this tag" key={tag}>
          {tag}
        </span>
      );
    return (
      <a
        className="tag"
        href={toggle(tag)}
        aria-current={on ? "true" : undefined}
        title={title}
        key={tag}
        aria-label={on ? `Stop showing only links tagged ${tag}` : `Show links tagged ${tag}`}
      >
        {tag}
      </a>
    );
  };
  const headTags = view.allTags ? counts : counts.slice(0, 3);
  return (
    <>
      <h1 id="collection-title">{collection.title}</h1>
      {collection.description && <p className="lead">{collection.description}</p>}
      <div className="byline-row">
        <p className="byline">
          {outline.hub && (
            <>
              <a className="hub-link" href={`/h/${encodeURIComponent(outline.hub.id)}`}>
                {outline.hub.name}
              </a>
              {" · "}
            </>
          )}
          Updated <Updated at={collection.updatedAt} /> · {plural(links.length, "link")}
          {sectionCount > 0 && ` · ${plural(sectionCount, "section")}`}
        </p>
        <a
          className="btn quiet icon"
          href={readerHref(id, view, { find: !view.find, q: view.find ? "" : view.q })}
          aria-expanded={view.find}
          aria-label="Find in this collection"
          title="Find in this collection"
        >
          <Icon name="search" />
        </a>
      </div>
      {view.find && (
        <search>
          <form className="find-row" action={`/c/${id}`} method="get">
            {view.token && <input type="hidden" name="k" value={view.token} />}
            {view.compact && <input type="hidden" name="view" value="compact" />}
            {view.tags.map((tag) => (
              <input type="hidden" name="tag" value={tag} key={tag} />
            ))}
            {view.focus && <input type="hidden" name="focus" value="1" />}
            {view.allTags && <input type="hidden" name="tags" value="all" />}
            <input type="hidden" name="find" value="1" />
            <div className="finder-q">
              <Icon name="search" />
              <label className="sr-only" htmlFor="reader-find">
                Find in this collection
              </label>
              <input
                id="reader-find"
                name="q"
                type="search"
                placeholder="Find in this collection"
                defaultValue={view.q}
                maxLength={200}
                autoComplete="off"
              />
            </div>
            <button className="btn" type="submit">
              Find
            </button>
          </form>
        </search>
      )}
      {counts.length > 0 && (
        <div className="meta-row">
          <div className="tags">
            {headTags.map(([tag, count]) => tagLink(tag, plural(count, "link")))}
            {!view.allTags && counts.length > 3 && (
              <a className="tag-more" href={readerHref(id, view, { allTags: true })}>
                +{plural(counts.length - 3, "tag")}
              </a>
            )}
          </div>
        </div>
      )}
      {filtering && (
        <p className="filter-n" role="status">
          {shown ? (
            <>
              Showing {plural(shown, "link")}
              {view.tags.length > 0 && (
                <>
                  {" tagged "}
                  {view.tags.map((tag, i) => (
                    <Fragment key={tag}>
                      {i === 0 ? "" : i === view.tags.length - 1 ? " and " : ", "}
                      <b>{tag}</b>
                    </Fragment>
                  ))}
                </>
              )}
              {view.q && ` matching “${view.q}”`}
            </>
          ) : (
            "No links match."
          )}{" "}
          <a className="linkish" href={readerHref(id, view, { tags: [], q: "", find: false })}>
            Clear
          </a>
        </p>
      )}
      <div className="body struct">
        {!links.length && <p className="empty">No links in this collection yet.</p>}
        {groups.map((group) => {
          const shownItems = group.items.filter(match);
          if (!group.section)
            return shownItems.length ? (
              <ul className="res-list res-lead" key="lead">
                {shownItems.map((item) => (
                  <ReaderItem key={item.id} item={item} view={view} toggle={toggle} />
                ))}
              </ul>
            ) : null;
          if (filtering && !shownItems.length) return null;
          const section = group.section;
          return (
            <section
              className="sec"
              key={section.id}
              id={`section-${section.id}`}
              data-reader-section={section.id}
              aria-labelledby={`section-title-${section.id}`}
            >
              <h2 id={`section-title-${section.id}`}>{section.title}</h2>
              {section.description && <p className="sec-about">{section.description}</p>}
              <ul className="res-list">
                {shownItems.map((item) => (
                  <ReaderItem key={item.id} item={item} view={view} toggle={toggle} />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}

function ReaderItem({
  item,
  view,
  toggle,
}: {
  item: Resource;
  view: ReaderView;
  toggle: (tag: string) => string;
}) {
  const tags = item.tags.length > 0 && (
    <span className="res-tags">
      {item.tags.map((tag) => (
        <a
          className="tag"
          href={toggle(tag)}
          aria-current={view.tags.includes(tag) ? "true" : undefined}
          key={tag}
        >
          {tag}
        </a>
      ))}
    </span>
  );
  if (item.kind === "collection_link") {
    const target = item.linkedCollection;
    return (
      <li className="res res-ref" id={`item-${item.id}`}>
        {target ? (
          <a className="res-a ref-a" href={permalink(target.id)}>
            <Icon name="stack" />
            <span>{target.title}</span>
          </a>
        ) : (
          <span className="res-unavail">
            <Icon name="stack" />A collection you can't open
          </span>
        )}
        {target && (
          <span className="res-meta">
            <span className="res-site">Collection</span>
            {tags}
          </span>
        )}
        {item.note && <p className="res-note">{item.note}</p>}
      </li>
    );
  }
  let href: string | undefined;
  try {
    const url = new URL(item.url ?? "");
    if (url.protocol === "http:" || url.protocol === "https:") href = url.href;
  } catch {}
  const title = item.title || item.url || "Link unavailable";
  return (
    <li className="res" id={`item-${item.id}`}>
      {href ? (
        <ResourceLink className="res-a" href={href} resourceId={item.id} token={view.token}>
          {title}
        </ResourceLink>
      ) : (
        <span className="res-unavail">{title}</span>
      )}
      <span className="res-meta">
        <span className="res-site">{siteOf(item)}</span>
        {tags}
      </span>
      {!view.compact && item.description && <span className="res-desc">{item.description}</span>}
      {item.note && <p className="res-note">{item.note}</p>}
    </li>
  );
}
