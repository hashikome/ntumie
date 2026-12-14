import type { HubCollectionRows } from "@ntumie/types";
import type { Metadata } from "next";
import { FormNotice } from "../../../components/form-notice";
import { HubCollectionLine } from "../../../components/hub-collection-row";
import { Icon } from "../../../components/icon";
import { NotInRole } from "../../../components/manage-refusals";
import { OperatorFailure } from "../../../components/operator-failure";
import { type ApiPath, queryValue, withCursor } from "../../../lib/http";
import { manageAccess } from "../../../lib/manage-access";
import { runsHub } from "../../../lib/manage-sections";
import { operatorRead } from "../../../lib/operator-read";
import { plural } from "../../../lib/words";
export const metadata: Metadata = { title: "Collections · Manage" };
export const dynamic = "force-dynamic";

// Manage › Collections (prototype manage.js content, YouTube Studio's Content): every collection of
// the hub you're in, whoever can see it; its page shows visitors only the public ones.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { allowed, hub, role } = await manageAccess("content", "/manage/content");
  if (!allowed || !hub) return <NotInRole />;
  const query = await searchParams;
  const cursor = queryValue(query.cursor);
  const result = await operatorRead<HubCollectionRows>(
    withCursor(`/api/v1/hubs/${hub.id}/manage/collections` as ApiPath, cursor),
    "/manage/content",
  );
  if (!result.ok) return <OperatorFailure error={result} returnTo="/manage/content" />;
  const { total, collections } = result.data;
  const next = result.meta?.nextCursor;
  return (
    <div className="mg-page">
      <div className="op-head">
        <div>
          <h1 id="mg-h">Collections</h1>
          <p className="set-hint">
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
      <section className="mg-card" aria-label="Collections">
        {collections.length ? (
          <ul className="mg-rows">
            {collections.map((row) => (
              <HubCollectionLine key={row.id} row={row} full access={runsHub(role)} />
            ))}
          </ul>
        ) : (
          <p className="set-hint">No collections yet. The first one makes the hub public.</p>
        )}
      </section>
      {next && (
        <p>
          <a className="btn" href={`/manage/content?${new URLSearchParams({ cursor: next })}`}>
            More collections
          </a>
        </p>
      )}
    </div>
  );
}
