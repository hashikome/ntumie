import type { HubOverview } from "@ntumie/types";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Avatar } from "../../components/avatar";
import { HubCollectionLine } from "../../components/hub-collection-row";
import { Updated } from "../../components/local-time";
import { NotInRole } from "../../components/manage-refusals";
import { OperatorFailure } from "../../components/operator-failure";
import { type ApiPath, queryValue } from "../../lib/http";
import { manageAccess } from "../../lib/manage-access";
import { operatorRead } from "../../lib/operator-read";
import { plural, readerNumber } from "../../lib/words";
export const metadata: Metadata = { title: "Overview · Manage" };
export const dynamic = "force-dynamic";

// Manage › Overview, where Manage opens (prototype manage.js overview, YouTube Studio's dashboard):
// the hub at a glance (subscribers, views, saves), what needs someone, the latest collections with
// their views and Analytics, and the latest comments.
// The service's staff without a hub open on Accounts, and an editor on Collections.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { allowed, hub, session, role } = await manageAccess("overview", "/manage");
  // An editor's Manage opens on Collections (prototype manage.js render).
  if (hub && role === "editor") redirect("/manage/content");
  // The team without a hub opens on its first page: Hubs, or a moderator's Holds.
  if (!hub && session.teamRole) {
    const notice = queryValue((await searchParams).notice, 64);
    const first = session.teamRole === "moderator" ? "/manage/holds" : "/manage/hubs";
    redirect(`${first}${notice ? `?${new URLSearchParams({ notice })}` : ""}`);
  }
  if (!allowed || !hub) return <NotInRole />;
  const result = await operatorRead<HubOverview>(
    `/api/v1/hubs/${hub.id}/manage/overview` as ApiPath,
    "/manage",
  );
  if (!result.ok) return <OperatorFailure error={result} />;
  const o = result.data;
  const todo: [string, string][] = [];
  if (o.questionsWaiting)
    todo.push([
      o.questionsWaiting === 1
        ? "1 question is waiting for an answer"
        : `${o.questionsWaiting} questions are waiting for an answer`,
      "/manage/comments?state=waiting",
    ]);
  if (o.importsWaiting)
    todo.push([
      o.importsWaiting === 1
        ? "An import is waiting for your review"
        : `${o.importsWaiting} imports are waiting for your review`,
      "/manage/import-export?tab=review",
    ]);
  if (o.invitationsWaiting)
    todo.push([
      o.invitationsWaiting === 1
        ? "1 invitation hasn't been accepted yet"
        : `${o.invitationsWaiting} invitations haven't been accepted yet`,
      "/manage/people",
    ]);
  if (o.transferTo)
    todo.push([
      `Your transfer to ${o.transferTo.name} is waiting for them to accept`,
      "/manage/people",
    ]);
  return (
    <div className="mg-page">
      <h1 id="mg-h">Overview</h1>
      <p className="set-hint mg-sub">{hub.name} · the last 28 days</p>
      <section className="mg-card" aria-label="At a glance">
        <dl className="mg-glance">
          <div>
            <dt>Subscribers</dt>
            <dd>{o.subscribers.toLocaleString("en")}</dd>
            <small>
              {o.subscribersNet28 >= 0 ? "+" : ""}
              {o.subscribersNet28.toLocaleString("en")} in 28 days
            </small>
          </div>
          <div>
            <dt>Views</dt>
            <dd>{readerNumber(o.views28)}</dd>
            <small>Across {plural(o.collections, "collection")}</small>
          </div>
          <div>
            <dt>Saves</dt>
            <dd>{readerNumber(o.saves)}</dd>
            <small>Of its collections, all time</small>
          </div>
        </dl>
        <p>
          <a className="linkish" href="/manage/analytics">
            Analytics
          </a>
        </p>
      </section>
      <section className="mg-card" aria-labelledby="ov-todo">
        <h2 id="ov-todo">Needs your attention</h2>
        {todo.length ? (
          <ul className="mg-rows">
            {todo.map(([text, href]) => (
              <li key={text} className="mg-row">
                <a href={href}>{text}</a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="set-hint">Nothing needs you right now.</p>
        )}
      </section>
      <section className="mg-card" aria-labelledby="ov-latest">
        <h2 id="ov-latest">Latest collections</h2>
        {o.latestCollections.length ? (
          <ul className="mg-rows">
            {o.latestCollections.map((row) => (
              <HubCollectionLine key={row.id} row={row} analytics />
            ))}
          </ul>
        ) : (
          <p className="set-hint">No collections yet. The hub's first one makes it public.</p>
        )}
      </section>
      <section className="mg-card" aria-labelledby="ov-cm">
        <h2 id="ov-cm">Latest comments</h2>
        {o.latestComments.length ? (
          <ul className="mg-rows">
            {o.latestComments.map((c) => (
              <li key={c.id} className={`mg-row mg-cm${c.state === "hidden" ? " is-hidden" : ""}`}>
                {c.author && <Avatar userId={c.author.id} />}
                <a className="mg-cm-t" href={`/c/${c.collectionId}#comment-${c.id}`}>
                  <span className="mg-cm-q">{c.body}</span>
                  <small>
                    {c.author?.username ?? "Deleted account"} · {c.collectionTitle} ·{" "}
                    <Updated at={c.createdAt} />
                  </small>
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="set-hint">No comments yet.</p>
        )}
        {o.latestComments.length > 0 && (
          <p>
            <a className="linkish" href="/manage/comments">
              All comments
            </a>
          </p>
        )}
      </section>
    </div>
  );
}
