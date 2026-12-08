import type { Collection, CollectionOutline } from "@ntumie/types";
import { Avatar } from "../../../../components/avatar";
import { Icon } from "../../../../components/icon";
import { ReaderSideList } from "../../../../components/reader-side-list";
import { ShareAction } from "../../../../components/share-action";
import { collectionPath, permalink, queryValue } from "../../../../lib/http";
import { readShared } from "../../../../lib/server-api";
import { isUuid } from "../../../../lib/validation";

// A collection's part of the bar (prototype bar and docActions): its title, which opens the side
// list as a drawer on tablets and phones; Discussion; the people who keep it; and Share. The reads
// are the page's own (readShared), so the bar costs no extra request.
export default async function CollectionBar({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  if (!isUuid(id)) return null;
  const token = queryValue((await searchParams).s, 512);
  const path = collectionPath(id);
  const [result, outlineResult] = await Promise.all([
    readShared<Collection>(path, token),
    readShared<CollectionOutline>(`${path}/outline`, token),
  ]);
  if (!result.ok) return null;
  const collection = result.data;
  const people = collection.contributors?.people ?? [];
  const names = people.map((person) => person.username).join(", ");
  const shareable = collection.published || collection.capabilities?.canManage || Boolean(token);
  return (
    <div className="bar-page">
      {outlineResult.ok && (
        <>
          <button
            className="btn quiet icon title-btn"
            type="button"
            popoverTarget="reader-drawer"
            aria-label={`Collections in ${outlineResult.data.hub?.name ?? "this hub"}`}
            title="Collections"
          >
            <Icon name="down" />
          </button>
          <div
            id="reader-drawer"
            className="drawer card"
            popover="auto"
            role="dialog"
            aria-labelledby="drawer-h"
          >
            <button
              className="btn quiet icon drawer-x"
              type="button"
              popoverTarget="reader-drawer"
              popoverTargetAction="hide"
              aria-label="Close"
            >
              <Icon name="x" />
            </button>
            <ReaderSideList outline={outlineResult.data} token={token} headingId="drawer-h" />
          </div>
        </>
      )}
      <div className="doc-acts">
        {/* Desktop: the discussion is beside the sheet; below 75rem it opens as a sheet. */}
        <a
          className="btn quiet icon disc-btn disc-wide"
          href="#comments"
          aria-label="Discussion"
          title="Discussion"
        >
          <Icon name="comment" />
        </a>
        <button
          className="btn quiet icon disc-btn disc-narrow"
          type="button"
          popoverTarget="discussion"
          aria-label="Discussion"
          title="Discussion"
        >
          <Icon name="comment" />
        </button>
        {people.length > 0 && (
          <>
            <button
              className="people"
              type="button"
              popoverTarget="reader-people"
              aria-label={`Contributors: ${names}`}
              title={`Contributors: ${names}`}
            >
              {people.slice(0, 3).map((person) => (
                <Avatar key={person.userId} userId={person.userId} />
              ))}
            </button>
            <div id="reader-people" className="pop card people-menu" popover="auto">
              <p className="menu-label">Contributors</p>
              <ul>
                {people.map((person) => (
                  <li key={person.userId}>
                    <Avatar userId={person.userId} />
                    <span>{person.username}</span>
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
      </div>
      {shareable && (
        <ShareAction
          target={{ kind: "collection", id, ...(!collection.published && token ? { token } : {}) }}
          returnTo={permalink(id, token)}
          className="btn quiet share-btn"
          icon
        />
      )}
    </div>
  );
}
