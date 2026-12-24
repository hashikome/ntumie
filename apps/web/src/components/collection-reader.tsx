import { webServerConfig } from "@ntumie/config/web-server";
import type {
  Collection,
  CollectionOutline,
  CommentThreads,
  Resource,
  SessionView,
} from "@ntumie/types";
import { Suspense } from "react";
import { readCommentDraft } from "../lib/comment-draft";
import { type ApiPath, collectionPath, queryValue, withCursor } from "../lib/http";
import { readOnlyLine } from "../lib/read-settings";
import { isLink, readerHref, readerView } from "../lib/reader-view";
import { readShared, serverRead } from "../lib/server-api";
import { readSession } from "../lib/session";
import { CollectionEdit } from "./collection-edit";
import { CollectionFeedback } from "./collection-feedback";
import { Comments } from "./comments";
import { DeleteCollection } from "./delete-collection";
import type { ComposerRef } from "./discussion-composer";
import { ExportCollection } from "./export-collection";
import { FakeDoor } from "./fake-door";
import { FocusOnOpen } from "./focus-on-open";
import { FormNotice } from "./form-notice";
import { Icon } from "./icon";
import { ManageAccess } from "./manage-access";
import { ReaderDocument } from "./reader-document";
import { ReaderSideList } from "./reader-side-list";
import { ReaderToolbar } from "./reader-toolbar";
import { SectionSpy } from "./section-spy";
import { TitleRefresh } from "./title-refresh";
import { Toast } from "./toast";

export type CollectionReads = ReturnType<typeof startCollectionReads>;

// The collection's reads, started from the route ID and share token alone so they run beside the
// collection's own read. Each stays authorized by the API; results are discarded unless the
// collection itself loaded. The bar reads the same outline (readShared), once per request.
export function startCollectionReads(
  id: string,
  query: Record<string, string | string[] | undefined>,
) {
  const path = collectionPath(id);
  const token = queryValue(query.k, 64);
  const replyTo = queryValue(query.rt),
    replyCursor = queryValue(query.rc);
  const replyQuery =
    replyTo && replyCursor ? `&${new URLSearchParams({ replyTo, replyCursor })}` : "";
  return {
    items: readWhole(`${path}/resources`, token),
    discussion: serverRead<CommentThreads>(
      `${withCursor(`${path}/comments`, queryValue(query.cc))}${replyQuery}${
        queryValue(query.answered) === "1" ? "&answered=true" : ""
      }`,
      token,
    ),
    outline: readShared<CollectionOutline>(`${path}/outline`, token),
  };
}

// The reader reads the whole collection, so its sections read straight through and its tags and
// Find narrow all of it, not one page. Pages of 100, at most 50 of them; a longer one says so.
const maxReaderPages = 50;
async function readWhole(path: ApiPath, token?: string) {
  const items: Resource[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < maxReaderPages; page++) {
    const result = await serverRead<Resource[]>(
      `${path}?${new URLSearchParams({ limit: "100", ...(cursor ? { cursor } : {}) })}` as ApiPath,
      token,
    );
    if (!result.ok) return result;
    items.push(...result.data);
    cursor = result.meta?.nextCursor ?? undefined;
    if (!cursor) break;
  }
  return { ok: true as const, data: items, partial: Boolean(cursor) };
}

// The reader (prototype render, the chosen D contents): the side list at the left, the sheet with
// its toolbar and the document, the discussion at the right. Focus leaves the sheet alone.
export async function CollectionReader({
  collection,
  query,
  reads,
}: {
  collection: Collection;
  query: Record<string, string | string[] | undefined>;
  reads: CollectionReads;
}) {
  const { id } = collection;
  const view = readerView(query, Boolean(collection.capabilities?.canEdit));
  const token = view.token;
  const commentCursor = queryValue(query.cc);
  const replyTo = queryValue(query.rt),
    replyCursor = queryValue(query.rc);
  const answeredOnly = queryValue(query.answered) === "1";
  const { discussion } = reads;
  const session = readSession();
  // A discussion ready within a moment renders in place, so readers without
  // JavaScript get it in the first response; only a slow one streams behind
  // its loading state (streamed content needs JavaScript to appear).
  let wait: ReturnType<typeof setTimeout> | undefined;
  const [items, outlineResult, signedIn, ready] = await Promise.all([
    reads.items,
    reads.outline,
    session,
    Promise.race([
      Promise.all([discussion, session]),
      new Promise<null>((resolve) => {
        wait = setTimeout(() => resolve(null), 400);
      }),
    ]),
  ]);
  clearTimeout(wait);
  // Discussion actions come back to the same view: its tags, Find, Compact and Focus kept.
  const returnTo = readerHref(id, view);
  if (!items.ok) return <CollectionFeedback error={items} returnTo={returnTo} />;
  const outline: CollectionOutline = outlineResult.ok
    ? outlineResult.data
    : {
        hub: null,
        collections: [
          { id, title: collection.title, current: true, visibility: collection.visibility },
        ],
        sections: [],
        saved: false,
      };
  const notice = queryValue(query.notice);
  // Back from Save a link: "Saved to <section> in <collection>" (save.js), the link marked by its anchor.
  const savedAt = items.data.findIndex((item) => item.id === queryValue(query.saved));
  const savedSection =
    savedAt >= 0
      ? items.data.slice(0, savedAt).findLast((item) => item.kind === "heading")
      : undefined;
  const savedTo =
    savedAt >= 0
      ? `Saved to ${savedSection ? `${savedSection.title || "Untitled section"} in ` : ""}${collection.title}`
      : null;
  const discussionNotice = notice?.startsWith("comment");
  // What "#" can point to: the sections, then the links, in the collection's order.
  const refs: ComposerRef[] = [
    ...outline.sections.map((section) => ({
      value: `section:${section.id}`,
      title: section.title,
    })),
    ...items.data.flatMap((item) =>
      item.kind === "heading"
        ? []
        : [
            {
              value: `item:${item.id}`,
              title: item.linkedCollection?.title ?? item.title ?? item.url ?? "A link",
            },
          ],
    ),
  ];
  const canEdit = Boolean(collection.capabilities?.canEdit);
  // A private collection on its owner's free plan: those who keep it read it, change nothing.
  const readOnly = Boolean(collection.capabilities?.readOnly);
  // Editing is for those who can edit (their default); anyone else asking for it reads the collection.
  const editing = view.editing && Boolean(signedIn);
  const owner = Boolean(collection.capabilities?.canManage && signedIn);
  const discussionProps: DiscussionProps = {
    collectionId: id,
    returnTo,
    notice: discussionNotice ? notice : undefined,
    commentCursor,
    composerOpen: queryValue(query.compose) === "comment",
    refs,
    answeredOnly,
    editing: queryValue(query.edit),
    replyTo,
    ownerName: collection.hub?.owner?.username,
    reportable: Boolean(collection.reportable),
    linkOnly: collection.visibility === "link",
    // Back from signing in to post: what they wrote, in the box again.
    draft: signedIn ? ((await readCommentDraft(id)) ?? undefined) : undefined,
  };
  return (
    <div className={`doc-reader${view.focus ? " is-focus" : ""}`} data-reader>
      <SectionSpy />
      <TitleRefresh
        // The editor looks titles up itself, so a refresh never lands on a line being typed.
        untitled={
          !editing &&
          items.data.some(
            (item) =>
              item.kind === "external_link" &&
              !item.title &&
              Date.now() - Date.parse(item.createdAt) < 60_000,
          )
        }
      />
      {!view.focus && (
        <nav className="rail side-menu card" aria-labelledby="rail-h">
          <ReaderSideList outline={outline} token={token} headingId="rail-h" />
        </nav>
      )}
      <div className="sheet-col">
        {!discussionNotice && <FormNotice code={notice} />}
        {savedTo && <Toast message={savedTo} />}
        {/* Start a hub lands here; the name is the hub's own, never the address's. */}
        {notice === "hub-started" && outline.hub && (
          <Toast message={`${outline.hub.name} started, with its first collection.`} />
        )}
        {collection.restriction && (
          <p className="held-note" role="status">
            <Icon name="lock" />
            <span>
              <b>Held by the Ntumie team.</b> {collection.restriction.reason} It's hidden from
              everyone else, and it can't be shared until it's released.{" "}
              <a href={collection.restriction.supportUrl}>Contact support</a>
            </span>
          </p>
        )}
        {readOnly && owner && (
          <div className="held-note read-only-note" role="status">
            <Icon name="lock" />
            {/* Upgrade sits in the sentence, a link-like button (prototype read-only-note). */}
            <span>
              {readOnlyLine}{" "}
              <FakeDoor feature="private_collections" returnTo={returnTo} className="linkish">
                Upgrade
              </FakeDoor>
            </span>
          </div>
        )}
        {items.partial && (
          <p className="held-note" role="status">
            <Icon name="list" />
            <span>
              This collection is long: the first {(maxReaderPages * 100).toLocaleString("en")} links
              are shown here.
            </span>
          </p>
        )}
        <div className="sheet-top">
          <ReaderToolbar
            id={id}
            title={collection.title}
            view={view}
            canEdit={canEdit}
            editing={editing}
            // Manage's Analytics is the current hub's: a collection of another hub has no way there.
            analytics={owner && signedIn?.currentHubId === collection.hubId}
            exportAction={
              (canEdit || readOnly) && signedIn ? (
                <ExportCollection id={id} title={collection.title} returnTo={returnTo} />
              ) : undefined
            }
            ownerActions={
              signedIn && (owner || collection.capabilities?.canDelete) ? (
                <>
                  {owner && (
                    <ManageAccess
                      collection={collection}
                      viewerId={signedIn.userId}
                      free={!collection.capabilities?.premiumHub}
                      returnTo={returnTo}
                    />
                  )}
                  {/* Those who run the hub, and an editor for a collection they made. */}
                  {collection.capabilities?.canDelete && (
                    <DeleteCollection
                      id={id}
                      title={collection.title}
                      links={items.data.filter(isLink).length}
                      signInHref={`/sign-in?${new URLSearchParams({ returnTo })}`}
                    />
                  )}
                </>
              ) : undefined
            }
            saved={outline.saved}
            savable={outlineResult.ok}
            reportable={Boolean(collection.reportable)}
            reportedAt={collection.reportedAt ?? null}
            signedIn={Boolean(signedIn)}
          />
        </div>
        <article
          className={`sheet${editing ? " editing" : view.compact ? " dens-links" : ""}`}
          aria-labelledby="collection-title"
        >
          <div className="doc">
            {editing ? (
              <>
                <noscript>
                  <p className="held-note">
                    <Icon name="pencil" />
                    <span>
                      Editing needs JavaScript. Turn it on to change this collection, or read it in{" "}
                      <a href={readerHref(id, { ...view, editing: false })}>Detailed</a>.
                    </span>
                  </p>
                </noscript>
                <CollectionEdit
                  collection={collection}
                  outline={outline}
                  items={items.data}
                  view={view}
                  origin={webServerConfig().publicOrigin}
                  naming={notice === "collection-started"}
                />
              </>
            ) : (
              <ReaderDocument
                collection={collection}
                outline={outline}
                items={items.data}
                view={view}
              />
            )}
          </div>
        </article>
      </div>
      {!view.focus && (
        // Beside the sheet on desktop; below 75rem a sheet of its own, opened from the bar.
        <aside id="discussion" className="pane card" aria-label="Discussion" popover="auto">
          <FocusOnOpen popover="discussion" target=".disc-close" />
          {ready ? (
            <DiscussionView comments={ready[0]} signedIn={Boolean(ready[1])} {...discussionProps} />
          ) : (
            <Suspense
              key={`${id}:${token ?? ""}:${commentCursor ?? ""}:${replyTo ?? ""}:${replyCursor ?? ""}:${answeredOnly}`}
              fallback={
                <section
                  className="comments"
                  id="comments"
                  aria-label="Discussion"
                  aria-busy="true"
                >
                  <header className="comments-heading">
                    <h2>Discussion</h2>
                  </header>
                  <p className="comments-state" role="status">
                    Loading discussion…
                  </p>
                </section>
              }
            >
              <CollectionDiscussion
                discussion={discussion}
                session={session}
                {...discussionProps}
              />
            </Suspense>
          )}
        </aside>
      )}
    </div>
  );
}

type DiscussionProps = {
  collectionId: string;
  returnTo: string;
  notice?: string;
  commentCursor?: string;
  composerOpen: boolean;
  refs: ComposerRef[];
  answeredOnly: boolean;
  editing?: string;
  replyTo?: string;
  ownerName?: string;
  /** Its comments can be reported (anyone can read it). */
  reportable: boolean;
  /** Read through its link: only the people added to it comment. */
  linkOnly: boolean;
  draft?: { body: string; refs: string[] };
};

async function CollectionDiscussion({
  discussion,
  session,
  ...props
}: DiscussionProps & {
  discussion: ReturnType<typeof serverRead<CommentThreads>>;
  session: Promise<SessionView | null>;
}) {
  const [comments, signedIn] = await Promise.all([discussion, session]);
  return <DiscussionView comments={comments} signedIn={Boolean(signedIn)} {...props} />;
}

function DiscussionView({
  comments,
  signedIn,
  collectionId,
  returnTo,
  notice,
  commentCursor,
  composerOpen,
  refs,
  answeredOnly,
  editing,
  replyTo,
  ownerName,
  reportable,
  linkOnly,
  draft,
}: DiscussionProps & {
  comments: Awaited<ReturnType<typeof serverRead<CommentThreads>>>;
  signedIn: boolean;
}) {
  const older = comments.ok ? comments.meta?.nextCursor : null;
  const olderHref = older
    ? `${returnTo}${returnTo.includes("?") ? "&" : "?"}${new URLSearchParams({
        cc: older,
        ...(answeredOnly ? { answered: "1" } : {}),
      })}#comments`
    : undefined;
  return (
    <Comments
      collectionId={collectionId}
      threads={comments.ok ? comments.data : null}
      returnTo={returnTo}
      signedIn={signedIn}
      notice={notice}
      olderHref={olderHref}
      commentCursor={commentCursor}
      composerOpen={composerOpen}
      refs={refs}
      answeredOnly={answeredOnly}
      editing={editing}
      replyTo={replyTo}
      ownerName={ownerName}
      reportable={reportable}
      linkOnly={linkOnly}
      draft={draft}
    />
  );
}
