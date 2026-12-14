import { webServerConfig } from "@ntumie/config/web-server";
import type { HubPage, HubSort } from "@ntumie/types";
import { readSession } from "../lib/session";
import { FakeDoor } from "./fake-door";
import { FormNotice } from "./form-notice";
import { HubMark } from "./hub-mark";
import { Icon } from "./icon";
import { PaginatedList } from "./paginated-list";
import { SharePopup } from "./share-popup";
import { SlashFocus } from "./slash-key";
import { SortSelect } from "./sort-select";

/**
 * Who is looking: a visitor; someone in the hub, on its page (`member`: it shows as visitors see it,
 * with the way back); or the person on Your home, where the hub's page is theirs (`home`: Share only).
 */
export type HubView = "visitor" | "member" | "home";

// A hub's page as visitors see it (prototype visitorView): its banner (picture, name, @handle,
// description, saves and collections, then its actions), then its public collections, the same for
// everyone. Find searches the hub; Sort orders the list. Subscribe records interest until
// subscriptions arrive (slice 6).
export async function PublicHub({
  data,
  nextCursor,
  view,
  path,
  sort,
  notice,
}: {
  data: HubPage;
  nextCursor?: string | null;
  view: HubView;
  /** The page's own address (no query), for Sort and the fake door's way back. */
  path: string;
  sort: HubSort;
  notice?: string;
}) {
  const { hub, collections } = data;
  const count = hub.publicCollectionCount;
  const inHub = view !== "visitor";
  const share = (
    <SharePopup
      title={hub.name}
      // The hub's permanent address: a renamed handle never breaks a shared link.
      url={`${webServerConfig().publicOrigin}/h/${hub.id}`}
      text={`${hub.name}, a hub on Ntumie`}
      target={(await readSession()) ? { kind: "hub", id: hub.id } : undefined}
      className="btn pill"
    />
  );
  return (
    <div className="hub-visit">
      <FormNotice code={notice} />
      {view === "member" && (
        <p className="visit-note">
          <Icon name="eye" />
          You're seeing your hub as visitors do.
        </p>
      )}
      <section className="banner card" aria-labelledby="hub-title">
        <div className="banner-id">
          <HubMark hubId={hub.id} seed={hub.pictureSeed} size={60} />
          <div>
            <h1 id="hub-title">{hub.name}</h1>
            {hub.handle && <p className="banner-by">@{hub.handle}</p>}
          </div>
        </div>
        {hub.description && <p className="banner-about">{hub.description}</p>}
        <p className="banner-stats">
          <span>
            <b>{hub.collectionSaves.toLocaleString("en")}</b> collection{" "}
            {hub.collectionSaves === 1 ? "save" : "saves"}
          </span>
          <span>
            <b>{count}</b> {count === 1 ? "collection" : "collections"}
          </span>
        </p>
        <div className="banner-acts">
          {view === "home" ? (
            share
          ) : view === "member" ? (
            <a className="btn pill" href="/home">
              <Icon name="back" />
              Back to your hub
            </a>
          ) : (
            <>
              <FakeDoor feature="subscriptions" returnTo={path} className="btn pill primary">
                Subscribe
              </FakeDoor>
              {share}
            </>
          )}
        </div>
      </section>
      <h2 className="home-list-h">Collections</h2>
      {count === 0 ? (
        <div className="home-empty-card card">
          <p>
            {inHub
              ? "Nothing here yet. The hub's first public collection shows here."
              : "No public collections yet."}
          </p>
          {inHub && (
            <p>
              <a className="btn primary pill" href="/capture?new=1">
                <Icon name="plus" />
                Start a collection
              </a>
            </p>
          )}
        </div>
      ) : (
        <>
          <search className="home-tools">
            <form action={`/h/${hub.id}/search`} method="get" className="home-q">
              <Icon name="search" />
              <label className="sr-only" htmlFor="hub-find">
                Find in {hub.name}
              </label>
              <input
                id="hub-find"
                name="q"
                type="search"
                placeholder={`Find in ${hub.name}`}
                autoComplete="off"
              />
              <kbd>/</kbd>
            </form>
            <SlashFocus target="#hub-find" />
            <SortSelect path={path} value={sort} />
          </search>
          <PaginatedList
            layout="hub"
            path={`/api/v1/hubs/${encodeURIComponent(hub.id)}${sort === "name" ? "?sort=name" : ""}`}
            pageParams={sort === "name" ? { sort } : undefined}
            initial={collections}
            nextCursor={nextCursor}
            hubPage
          />
        </>
      )}
    </div>
  );
}
