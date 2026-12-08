import { webServerConfig } from "@ntumie/config/web-server";
import type { HubPage } from "@ntumie/types";
import { readSession } from "../lib/session";
import { FakeDoor } from "./fake-door";
import { FormNotice } from "./form-notice";
import { HubMark } from "./hub-mark";
import { Icon } from "./icon";
import { PaginatedList } from "./paginated-list";
import { SharePopup } from "./share-popup";

// A hub's page as visitors see it (prototype visitorView): its banner (picture, name, @handle,
// description, saves and collections, Subscribe and Share), then its public collections. Find searches
// the hub. Subscribe records interest until subscriptions arrive (slice 6).
export async function PublicHub({
  data,
  nextCursor,
  preview = false,
  returnTo,
  notice,
}: {
  data: HubPage;
  nextCursor?: string | null;
  preview?: boolean;
  returnTo?: string;
  notice?: string;
}) {
  const { hub, collections } = data;
  const here = withTab(returnTo ?? `/h/${hub.id}${preview ? "?view=public" : ""}`);
  const count = hub.publishedCollectionCount;
  return (
    <div className="hub-visit">
      <FormNotice code={notice} />
      <section className="banner card" aria-labelledby="hub-title">
        <div className="banner-id">
          <HubMark hubId={hub.id} size={60} />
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
          <FakeDoor feature="subscriptions" returnTo={here} className="btn primary">
            Subscribe
          </FakeDoor>
          <SharePopup
            title={hub.name}
            url={`${webServerConfig().publicOrigin}/@${hub.handle}`}
            text={`${hub.name}, a hub on Ntumie`}
            target={(await readSession()) ? { kind: "hub", id: hub.id } : undefined}
            className="btn"
          />
        </div>
      </section>
      <h2 className="home-list-h">Collections</h2>
      {count === 0 ? (
        <div className="home-empty-card card">
          <p>No public collections yet.</p>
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
            </form>
          </search>
          <PaginatedList
            kind="collections"
            layout="hub"
            path={`/api/v1/hubs/${encodeURIComponent(hub.id)}`}
            initial={collections}
            nextCursor={nextCursor}
            publicHub={{ handle: hub.handle, preview }}
          />
        </>
      )}
    </div>
  );
}

// The same address with (or without) a tab, keeping its other parameters.
export function withTab(path: string, tab?: string) {
  const url = new URL(path, "http://local.invalid");
  // A list position, a shown notice or a share visit doesn't carry over.
  for (const key of ["cursor", "notice", "via"]) url.searchParams.delete(key);
  if (tab) url.searchParams.set("tab", tab);
  else url.searchParams.delete("tab");
  return url.pathname + url.search;
}

// A tab whose feature is on the way: what it will hold, in its place.
export function ComingSoon({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="coming-soon" aria-labelledby="coming-soon-title">
      <h2 id="coming-soon-title">{title}</h2>
      <p>{children}</p>
    </section>
  );
}

// The hub's band: mark, name, "@handle by Owner", description and actions.
export function HubBand({
  hub,
  actions,
  stats,
}: {
  hub: {
    id: string;
    name: string;
    handle: string | null;
    description: string | null;
    owner: { username: string } | null;
    ownerName: string | null;
  };
  actions: React.ReactNode;
  /** Saves across its published collections, when there are any. */
  stats?: number;
}) {
  const ownerName = hub.ownerName?.trim();
  return (
    <section className="brand-band page-band hub-band" aria-labelledby="hub-title">
      <div className="band-identity">
        <HubMark hubId={hub.id} size={64} />
        <div>
          <h1 id="hub-title">{hub.name}</h1>
          {/* The handle is the hub's; "by Name" only when the owner shows it. */}
          <p className="band-handle">
            {hub.handle && <span className="person-handle">@{hub.handle}</span>}
            {ownerName && hub.owner && (
              <>
                {" by "}
                <span className="person-name">{ownerName}</span>
              </>
            )}
          </p>
        </div>
      </div>
      {hub.description && <p className="band-lead">{hub.description}</p>}
      {stats !== undefined && (
        <p className="band-stats">
          <b>{stats.toLocaleString("en")}</b> collection {stats === 1 ? "save" : "saves"}
        </p>
      )}
      <div className="band-actions">{actions}</div>
    </section>
  );
}
