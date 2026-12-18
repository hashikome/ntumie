import { webServerConfig } from "@ntumie/config/web-server";
import type { HubPage, HubSort } from "@ntumie/types";
import { readSession } from "../lib/session";
import { longDate } from "../lib/time";
import { FormNotice } from "./form-notice";
import { HubMark } from "./hub-mark";
import { Icon } from "./icon";
import { PaginatedList } from "./paginated-list";
import { ReportPopup } from "./report-popup";
import { SharePopup } from "./share-popup";
import { SlashFocus } from "./slash-key";
import { SortSelect } from "./sort-select";
import { SubscribeButton } from "./subscribe-button";

/**
 * Who is looking: a visitor; someone in the hub, on its page (`member`: it shows as visitors see it,
 * with the way back); or the person on Your home, where the hub's page is theirs (`home`: Share only).
 */
export type HubView = "visitor" | "member" | "home";

// A hub's page as visitors see it (prototype visitorView): its banner (picture, name, @handle,
// description, subscribers, saves and collections, then its actions), then its public collections, the same for
// everyone. Find searches the hub; Sort orders the list. Its people also see a hidden or deleted hub's state, the owner
// with Show it again or Restore it.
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
  const { hub, collections, state } = data;
  const count = hub.publicCollectionCount;
  const inHub = view !== "visitor";
  const session = await readSession();
  const owner = session?.hubs.some((row) => row.id === hub.id && row.role === "owner") ?? false;
  // The owner's Restore and Show, from the hub's page: plain forms back to this page.
  const stateForm = (op: "restore" | "show", label: string) => (
    <form action="/forms/hub-state" method="post" className="inline-form">
      <input type="hidden" name="hubId" value={hub.id} />
      <input type="hidden" name="op" value={op} />
      <input type="hidden" name="returnTo" value={view === "home" ? "home" : "hub"} />
      <button className="linkish" type="submit">
        {label}
      </button>
    </form>
  );
  const share = (
    <SharePopup
      title={hub.name}
      // The hub's permanent address: a renamed handle never breaks a shared link.
      url={`${webServerConfig().publicOrigin}/h/${hub.id}`}
      text={`${hub.name}, a hub on Ntumie`}
      target={session ? { kind: "hub", id: hub.id } : undefined}
      className="btn pill"
    />
  );
  return (
    <div className="hub-visit">
      <FormNotice code={notice} />
      {state?.held && (
        <p className="held-note" role="status">
          <Icon name="lock" />
          <span>
            <b>Held by the Ntumie team.</b> {state.held.reason} This hub and its public collections
            are hidden from everyone else until it's released.{" "}
            <a href="/support">Contact support</a>
          </span>
        </p>
      )}
      {/* A div, not a paragraph: it holds the owner's form. */}
      {state?.deleteAfter ? (
        <div className="held-note" role="status">
          <Icon name="trash" />
          <span>
            <b>Deleted on {longDate(state.deleteAfter)}.</b> Nobody else can open it or its
            collections. {owner && stateForm("restore", "Restore it")}
          </span>
        </div>
      ) : (
        state?.hidden && (
          <div className="held-note" role="status">
            <Icon name="eye" />
            <span>
              <b>Hidden.</b> Only its people can open it and its collections.{" "}
              {owner && stateForm("show", "Show it again")}
            </span>
          </div>
        )
      )}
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
            <b>{hub.subscriberCount.toLocaleString("en")}</b>{" "}
            {hub.subscriberCount === 1 ? "subscriber" : "subscribers"}
          </span>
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
              <SubscribeButton
                hubId={hub.id}
                hubName={hub.name}
                subscribed={data.subscribed ?? false}
                returnTo={path}
              />
              {share}
              {data.reportable && (
                <ReportPopup
                  kind="hub"
                  targetId={hub.id}
                  returnTo={path}
                  signedIn={Boolean(session)}
                  openerClass="btn pill quiet icon"
                />
              )}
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
