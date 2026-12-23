import { webServerConfig } from "@ntumie/config/web-server";
import type { Collection, CollectionOutline } from "@ntumie/types";
import { Avatar } from "../../../../components/avatar";
import { DiscussionToggle } from "../../../../components/discussion-toggle";
import { HeldShare } from "../../../../components/held-share";
import { Icon } from "../../../../components/icon";
import { ReaderSideList } from "../../../../components/reader-side-list";
import { SharePopup } from "../../../../components/share-popup";
import { collectionPath, permalink, queryValue } from "../../../../lib/http";
import { hubRoleLabel } from "../../../../lib/hub-roles";
import { readShared } from "../../../../lib/server-api";
import { readSession } from "../../../../lib/session";
import { isUuid } from "../../../../lib/validation";

// A collection's part of the bar (prototype bar and docActions): its title, which opens the side
// list as a drawer on tablets and phones; Discussion; the people who can edit it, by role; and Share. The reads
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
  const token = queryValue((await searchParams).k, 64);
  const path = collectionPath(id);
  const [result, outlineResult, session] = await Promise.all([
    readShared<Collection>(path, token),
    readShared<CollectionOutline>(`${path}/outline`, token),
    readSession(),
  ]);
  if (!result.ok) return null;
  const collection = result.data;
  // Everyone who can edit it: the hub's owner, managers and editors, then its contributors.
  const people = collection.keepers ?? [];
  const names = people.map((person) => person.username).join(", ");
  // Share is for everyone, except on a private collection you don't own (prototype). A link-only
  // collection shares its link, which the API gives anyone who may read it.
  const shareable = collection.visibility !== "private" || collection.capabilities?.canManage;
  const linkKey = collection.visibility === "link" ? collection.linkKey : null;
  return (
    <div className="bar-page">
      {outlineResult.ok && (
        <>
          <button
            className="btn quiet title-btn"
            type="button"
            popoverTarget="reader-drawer"
            aria-haspopup="dialog"
          >
            <span>{collection.title}</span>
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
        <DiscussionToggle />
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
              {people.map((person) => (
                <Avatar key={person.userId} userId={person.userId} />
              ))}
            </button>
            <div id="reader-people" className="pop card people-menu" popover="auto">
              <p className="menu-label">Contributors</p>
              <ul>
                {people.map((person) => {
                  const who = (
                    <>
                      <Avatar userId={person.userId} />
                      <span>
                        {person.username}
                        <small>
                          {person.role === "contributor"
                            ? "Contributor"
                            : hubRoleLabel[person.role]}
                        </small>
                      </span>
                    </>
                  );
                  // A name links to the oldest hub its person owns; without one it's who they are.
                  return (
                    <li key={person.userId}>
                      {person.hubId ? <a href={`/h/${person.hubId}`}>{who}</a> : who}
                    </li>
                  );
                })}
              </ul>
            </div>
          </>
        )}
      </div>
      {shareable && collection.restriction && <HeldShare />}
      {shareable && !collection.restriction && (
        <SharePopup
          title={collection.title}
          url={`${webServerConfig().publicOrigin}${permalink(id, linkKey)}`}
          text={`${collection.title}, a collection on ntumie.`}
          target={session ? { kind: "collection", id } : undefined}
          token={linkKey ?? undefined}
          apps={collection.visibility !== "private"}
          note={
            collection.visibility === "private"
              ? "Only people with access can open this link."
              : collection.visibility === "link" && collection.capabilities?.canManage
                ? "Anyone with this link can read it."
                : undefined
          }
          resetLink={
            collection.visibility === "link" && collection.capabilities?.canManage
              ? { collectionId: id, returnTo: `/c/${id}` }
              : undefined
          }
        />
      )}
    </div>
  );
}
