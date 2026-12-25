import type { HubPeople } from "@ntumie/types";
import type { Metadata } from "next";
import { FormNotice } from "../../../components/form-notice";
import { HubPeopleList } from "../../../components/hub-people";
import { NotInRole } from "../../../components/manage-refusals";
import { OperatorFailure } from "../../../components/operator-failure";
import { type ApiPath, queryValue } from "../../../lib/http";
import { listFilters } from "../../../lib/list-filters";
import { manageAccess } from "../../../lib/manage-access";
import { operatorRead } from "../../../lib/operator-read";
export const metadata: Metadata = { title: "People · Manage" };
export const dynamic = "force-dynamic";

// Manage › Hub › People (prototype settings.js hubPeople): everyone in the hub reads it; what each
// may change follows their role, and the API checks it again.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { allowed, hub, session } = await manageAccess("people", "/manage/people");
  if (!allowed || !hub) return <NotInRole />;
  const result = await operatorRead<HubPeople>(
    `/api/v1/hubs/${hub.id}/people` as ApiPath,
    "/manage/people",
  );
  if (!result.ok) return <OperatorFailure error={result} returnTo="/manage/people" />;
  const query = await searchParams;
  return (
    <div className="mg-page">
      <FormNotice code={queryValue(query.notice, 64)} />
      <HubPeopleList
        people={result.data}
        viewerId={session.userId}
        initial={listFilters(query, {
          role: ["owner", "manager", "editor"],
          status: ["active", "invited"],
        })}
      />
    </div>
  );
}
