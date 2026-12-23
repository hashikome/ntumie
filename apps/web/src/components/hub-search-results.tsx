import type { HubSearchResult } from "@ntumie/types";
import { Marked } from "./collection-card";

// What a search found inside a hub, grouped. The dialog and the page without
// JavaScript show the same list. Links open in their collection; when nothing
// matches, the same words can be tried on Discover.
export function HubSearchResults({
  result,
  hubName = "this hub",
}: {
  result: HubSearchResult;
  hubName?: string;
}) {
  const { collections, sections, links } = result;
  if (!collections.length && !sections.length && !links.length)
    return (
      <div className="hub-search-status" role="status">
        <p>
          Nothing in {hubName} matches “{result.query}”.
        </p>
        <a className="btn pill sm" href={`/discover?${new URLSearchParams({ q: result.query })}`}>
          Search Discover
        </a>
      </div>
    );
  return (
    <div className="hub-search-results">
      {collections.length > 0 && (
        <section>
          <h2>Collections</h2>
          <ul>
            {collections.map((collection) => (
              <li key={collection.id}>
                <a href={`/c/${collection.id}`}>
                  <Marked text={collection.title} />
                  {collection.description && (
                    <small>
                      <Marked text={collection.description} />
                    </small>
                  )}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {sections.length > 0 && (
        <section>
          <h2>Sections</h2>
          <ul>
            {sections.map((section) => (
              <li key={section.id}>
                <a href={`/c/${section.collectionId}#section-${section.id}`}>
                  <Marked text={section.title} />
                  <small>{section.collectionTitle}</small>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {links.length > 0 && (
        <section>
          <h2>Links</h2>
          <ul>
            {links.map((link) => (
              <li key={link.id}>
                <a href={`/c/${link.collectionId}#item-${link.id}`}>
                  <Marked text={link.title} />
                  <small>{link.collectionTitle}</small>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
