import type { ManagedCollection } from "@ntumie/types";
import type { Metadata } from "next";
import { AppForm } from "../../../components/app-form";
import { FormNotice } from "../../../components/form-notice";
import { NotInRole } from "../../../components/manage-refusals";
import { managedCollectionsRows } from "../../../components/manage-rows";
import { ManageTable } from "../../../components/manage-table";
import { OperatorFailure } from "../../../components/operator-failure";
import { queryValue, withCursor } from "../../../lib/http";
import { manageAccess } from "../../../lib/manage-access";
import { operatorRead } from "../../../lib/operator-read";
import { loadManageRows } from "../load-rows";
export const metadata: Metadata = { title: "Collection review · Manage" };
export const dynamic = "force-dynamic";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!(await manageAccess("review", "/manage/collections")).allowed) return <NotInRole />;
  const query = await searchParams;
  const q = (queryValue(query.q) ?? queryValue(query.link) ?? "").trim().slice(0, 2048);
  const filters = new URLSearchParams(q ? { q } : {});
  const result = await operatorRead<ManagedCollection[]>(
    withCursor(`/api/v1/manage/collections?${filters}`, queryValue(query.cursor)),
    "/manage/collections",
  );
  if (!result.ok) return <OperatorFailure error={result} />;
  return (
    <section className="reader ops-page ops-list-page">
      <h1>Collection review</h1>
      <p className="meta">
        Find a public or held collection by its ID or link. Every action is recorded.
      </p>
      <FormNotice code={queryValue(query.notice)} />
      <AppForm method="get" action="/manage/collections" className="ops-filters">
        <label className="ops-search">
          <span className="sr-only">Collection ID or link</span>
          <input
            type="search"
            name="q"
            defaultValue={q}
            maxLength={2048}
            placeholder="Collection ID or link"
            autoComplete="off"
          />
        </label>
        <button className="button" type="submit">
          Search
        </button>
        {q && <a href="/manage/collections">Clear</a>}
      </AppForm>
      <ManageTable
        key={q}
        label="Collections"
        headers={
          <tr>
            <th scope="col">Collection</th>
            <th scope="col">Hub</th>
            <th scope="col">Visibility</th>
            <th scope="col">Status</th>
            <th scope="col">Updated</th>
          </tr>
        }
        initial={managedCollectionsRows(result.data)}
        nextCursor={result.meta?.nextCursor}
        href={`/manage/collections?${filters}`}
        empty={
          <p className="empty">
            {q ? "No accessible collection matches that ID or link." : "No collections available."}
          </p>
        }
        loadMore={loadManageRows.bind(null, "managed-collections", q)}
      />
    </section>
  );
}
