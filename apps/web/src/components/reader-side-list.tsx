import type { CollectionOutline } from "@ntumie/types";
import { permalink } from "../lib/http";
import { readSettings } from "../lib/read-settings";
import { HubSearch } from "./hub-search";
import { Icon } from "./icon";

// The collection's side list (prototype collMenuItems): the hub's name, Search this hub, then
// "Collections", the open one checked with its sections beside a line that marks the one being
// read (SectionSpy). On desktop it is the rail; on tablets and phones the drawer from the bar.
export function ReaderSideList({
  outline,
  token,
  headingId,
}: {
  outline: CollectionOutline;
  token?: string;
  headingId: string;
}) {
  return (
    <>
      <div className="side-head">
        <h2 id={headingId}>
          {outline.hub ? (
            <a className="hub-link" href={`/h/${encodeURIComponent(outline.hub.id)}`}>
              {outline.hub.name}
            </a>
          ) : (
            "This collection"
          )}
        </h2>
      </div>
      <div className="side-list">
        {outline.hub && <HubSearch hubId={outline.hub.id} hubName={outline.hub.name} />}
        <p className="side-label">Collections</p>
        <ul>
          {outline.collections.map((collection) => (
            <li key={collection.id}>
              <a
                className="side-row"
                href={
                  collection.current ? permalink(collection.id, token) : permalink(collection.id)
                }
                aria-current={collection.current ? "page" : undefined}
              >
                <span>
                  {collection.title}
                  {collection.visibility !== "public" && (
                    <>
                      {" "}
                      <span
                        className="side-vis"
                        role="img"
                        aria-label={readSettings[collection.visibility].label}
                        title={readSettings[collection.visibility].label}
                      >
                        <Icon name={readSettings[collection.visibility].icon} />
                      </span>
                    </>
                  )}
                </span>
                {collection.current && <Icon name="check" />}
              </a>
              {collection.current && outline.sections.length > 0 && (
                <ul className="side-secs" aria-label="Sections">
                  {outline.sections.map((section) => (
                    <li key={section.id}>
                      <a
                        className="side-sec"
                        href={`#section-${section.id}`}
                        data-section-link={section.id}
                      >
                        {section.title}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
