import type { HubPerson } from "@ntumie/types";
import type { Metadata } from "next";
import { NotInRole } from "../../../components/manage-refusals";
import { peopleRows } from "../../../components/manage-rows";
import { ManageTable } from "../../../components/manage-table";
import { OperatorFailure } from "../../../components/operator-failure";
import { queryValue, withCursor } from "../../../lib/http";
import { manageAccess } from "../../../lib/manage-access";
import { operatorRead } from "../../../lib/operator-read";
import { loadManageRows } from "../load-rows";
export const metadata: Metadata = { title: "Access · Manage" };
export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!(await manageAccess("access", "/manage/access")).allowed) return <NotInRole />;
  const result = await operatorRead<HubPerson[]>(
    withCursor("/api/v1/me/people", queryValue((await searchParams).cursor)),
    "/manage/access",
  );
  if (!result.ok) return <OperatorFailure error={result} />;
  return (
    <section className="reader ops-page ops-list-page">
      <h1>Access</h1>
      <p className="meta">
        People with access to collections in your hub. Manage their access from each collection.
      </p>
      <ManageTable
        label="People with collection access"
        headers={
          <tr>
            <th scope="col">Username</th>
            <th scope="col">Collections</th>
          </tr>
        }
        initial={peopleRows(result.data)}
        nextCursor={result.meta?.nextCursor}
        href="/manage/access"
        empty={<p className="empty">Nobody has been granted access to your collections yet.</p>}
        loadMore={loadManageRows.bind(null, "people", "")}
      />
    </section>
  );
}
