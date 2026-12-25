import type { HubCollectionRows } from "@ntumie/types";
import type { Metadata } from "next";
import { FormNotice } from "../../../components/form-notice";
import { HubCollectionTable } from "../../../components/hub-collection-table";
import { Icon } from "../../../components/icon";
import { NotInRole } from "../../../components/manage-refusals";
import { OperatorFailure } from "../../../components/operator-failure";
import { SentFilterBar } from "../../../components/people-list";
import { type ApiPath, queryValue } from "../../../lib/http";
import { manageAccess } from "../../../lib/manage-access";
import { operatorRead } from "../../../lib/operator-read";
import { readSettings } from "../../../lib/read-settings";
import { plural } from "../../../lib/words";
export const metadata: Metadata = { title: "Collections · Manage" };
export const dynamic = "force-dynamic";

// Manage › Collections (prototype manage.js content, YouTube Studio's Content): every collection of
// the hub you're in, whoever can see it; its page shows visitors only the public ones. A search of
// titles (the filter row with no selects) narrows it.
// Show (which visibility), the one filter beside the search (an owner is searched for by name).
const visibilityOptions: [string, string][] = [
  ["", "All collections"],
  ...(["public", "link", "private"] as const).map((v): [string, string] => [
    v,
    readSettings[v].label,
  ]),
];

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { allowed, hub } = await manageAccess("content", "/manage/content");
  if (!allowed || !hub) return <NotInRole />;
  const query = await searchParams;
  const cursor = queryValue(query.cursor);
  const q = (queryValue(query.q, 200) ?? "").trim();
  const asked = queryValue(query.visibility, 16) ?? "";
  const visibility = visibilityOptions.some(([value]) => value && value === asked) ? asked : "";
  const kept = new URLSearchParams({ ...(q ? { q } : {}), ...(visibility ? { visibility } : {}) });
  const here = `/manage/content${kept.size ? `?${kept}` : ""}`;
  const api = new URLSearchParams(kept);
  if (cursor) api.set("cursor", cursor);
  const result = await operatorRead<HubCollectionRows>(
    `/api/v1/hubs/${hub.id}/manage/collections${api.size ? `?${api}` : ""}` as ApiPath,
    here,
  );
  if (!result.ok) return <OperatorFailure error={result} returnTo="/manage/content" />;
  const { total, matching, collections } = result.data;
  const next = result.meta?.nextCursor;
  return (
    <div className="mg-page">
      <div className="op-head">
        <div>
          <h1 id="mg-h">Collections</h1>
          <p className="set-hint">
            {matching !== total ? `${matching} of ` : ""}
            {plural(total, "collection")} in {hub.name}, whoever can see them. Its page shows
            visitors only the public ones.
          </p>
        </div>
        <a className="btn primary" href="/capture?new=1">
          <Icon name="plus" />
          Start a collection
        </a>
      </div>
      <FormNotice code={queryValue(query.notice, 64)} />
      {total > 0 && (
        <SentFilterBar
          action="/manage/content"
          method="get"
          placeholder="Title or owner"
          q={q}
          values={{ visibility }}
          clearHref="/manage/content"
          selects={[{ name: "visibility", label: "Show", options: visibilityOptions }]}
        />
      )}
      {collections.length ? (
        <HubCollectionTable rows={collections} />
      ) : (
        <section className="card mg-card" aria-label="Collections">
          <p className="set-hint pf-none">
            {total ? (
              <>Nothing matches these filters.</>
            ) : (
              "No collections yet. The first one makes the hub public."
            )}
          </p>
        </section>
      )}
      {next && (
        <p>
          <a
            className="btn"
            href={`/manage/content?${new URLSearchParams({ ...Object.fromEntries(kept), cursor: next })}`}
          >
            More collections
          </a>
        </p>
      )}
    </div>
  );
}
