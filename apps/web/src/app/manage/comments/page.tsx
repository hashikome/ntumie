import type { HubCommentState, HubComments } from "@ntumie/types";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppForm } from "../../../components/app-form";
import { Avatar } from "../../../components/avatar";
import { FormNotice } from "../../../components/form-notice";
import { Updated } from "../../../components/local-time";
import { NotInRole } from "../../../components/manage-refusals";
import { OperatorFailure } from "../../../components/operator-failure";
import { SentFilterBar } from "../../../components/people-list";
import { type ApiPath, queryValue } from "../../../lib/http";
import { manageAccess } from "../../../lib/manage-access";
import { operatorRead } from "../../../lib/operator-read";
import { isUuid } from "../../../lib/validation";
export const metadata: Metadata = { title: "Comments · Manage" };
export const dynamic = "force-dynamic";

const states = ["all", "waiting", "answered", "hidden"] as const;
const stateLabel: Record<HubCommentState, string> = {
  waiting: "Waiting",
  answered: "Answered",
  hidden: "Hidden",
  comment: "Comment",
};
const discussions = (n: number) => `${n} ${n === 1 ? "discussion" : "discussions"}`;

// Manage › Comments (prototype manage.js comments), for those who run the current hub: every
// discussion on its collections, newest first, under the filter row (Search, Collection, Status, in
// the address) and the count. Each opens its discussion to reply or mark the answer; Hide and Show
// are the discussion's own moderation, as plain forms.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const collection = queryValue(query.collection);
  const state = states.find((s) => s === queryValue(query.status)) ?? "all";
  const q = (queryValue(query.q, 200) ?? "").trim();
  const cursor = queryValue(query.cursor, 4096);
  const filters = new URLSearchParams();
  if (q) filters.set("q", q);
  if (collection && isUuid(collection)) filters.set("collection", collection);
  if (state !== "all") filters.set("status", state);
  const here = `/manage/comments${filters.size ? `?${filters}` : ""}`;
  const { allowed, hub } = await manageAccess("comments", here);
  if (!allowed || !hub) return <NotInRole />;
  const api = new URLSearchParams({ state });
  if (q) api.set("q", q);
  if (filters.has("collection")) api.set("collectionId", filters.get("collection") ?? "");
  if (cursor) api.set("cursor", cursor);
  const result = await operatorRead<HubComments>(
    `/api/v1/hubs/${hub.id}/manage/comments?${api}` as ApiPath,
    here,
  );
  if (!result.ok && result.status === 404) notFound();
  if (!result.ok) return <OperatorFailure error={result} returnTo="/manage/comments" />;
  const { collections, counts, matching, comments } = result.data;
  const next = result.meta?.nextCursor;
  const filtered = filters.size > 0;
  return (
    <div className="mg-page">
      <h1 id="mg-h">Comments</h1>
      {counts.all > 0 && (
        <p className="set-hint mg-sub">
          {filtered && matching !== counts.all ? `${matching} of ` : ""}
          {discussions(counts.all)}
        </p>
      )}
      <FormNotice code={queryValue(query.notice, 64)} />
      {counts.all > 0 && (
        <SentFilterBar
          action="/manage/comments"
          method="get"
          placeholder="Comment or name"
          q={q}
          values={{
            collection: filters.get("collection") ?? "",
            status: filters.get("status") ?? "",
          }}
          clearHref="/manage/comments"
          selects={[
            {
              name: "collection",
              label: "Collection",
              options: [
                ["", "All collections"],
                ...collections.map((c): [string, string] => [c.id, c.title]),
              ],
            },
            {
              name: "status",
              label: "Status",
              options: [
                ["", "All comments"],
                ["waiting", "Waiting"],
                ["answered", "Answered"],
                ["hidden", "Hidden"],
              ],
            },
          ]}
        />
      )}
      <section className="mg-card" aria-label="Discussions">
        {comments.length ? (
          <ul className="mg-rows">
            {comments.map((c) => (
              <li key={c.id} className={`mg-row mg-cm${c.state === "hidden" ? " is-hidden" : ""}`}>
                {c.author ? <Avatar userId={c.author.id} /> : <span className="avatar guest" />}
                <a className="mg-cm-t" href={`/c/${c.collectionId}#comment-${c.id}`}>
                  <span className="mg-cm-q">{c.body}</span>
                  <small>
                    {c.author?.username ?? "Deleted account"} · {c.collectionTitle} ·{" "}
                    <Updated at={c.createdAt} /> ·{" "}
                    {c.replies === 1 ? "1 reply" : `${c.replies} replies`}
                  </small>
                </a>
                <span className={`mg-pill ${c.state}`}>{stateLabel[c.state]}</span>
                <div className="mg-acts">
                  <AppForm
                    action={`/forms/${c.state === "hidden" ? "comment-show" : "comment-hide"}`}
                    method="post"
                  >
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="returnTo" value={here} />
                    <button className="btn sm quiet" type="submit">
                      {c.state === "hidden" ? "Show" : "Hide"}
                    </button>
                  </AppForm>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="set-hint pf-none">
            {counts.all ? (
              <>Nothing matches these filters.</>
            ) : (
              "No discussions on your collections yet."
            )}
          </p>
        )}
      </section>
      {next && (
        <p>
          <a
            className="btn"
            href={`/manage/comments?${new URLSearchParams([...filters, ["cursor", next]])}`}
          >
            More comments
          </a>
        </p>
      )}
      <p className="set-hint">
        Open a discussion to reply or mark the answer. Hidden comments are seen only by those who
        run the hub and the collection's contributors.
      </p>
    </div>
  );
}
