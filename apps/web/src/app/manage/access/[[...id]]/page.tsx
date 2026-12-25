import { webServerConfig } from "@ntumie/config/web-server";
import type {
  HubAccess,
  HubBlockedView,
  HubSubscribers as HubSubscribersData,
} from "@ntumie/types";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { FormNotice } from "../../../../components/form-notice";
import { HubAccessView } from "../../../../components/hub-access";
import { NotInRole } from "../../../../components/manage-refusals";
import { OperatorFailure } from "../../../../components/operator-failure";
import { type ApiPath, queryValue } from "../../../../lib/http";
import { manageAccess } from "../../../../lib/manage-access";
import { operatorRead } from "../../../../lib/operator-read";
import { isUuid } from "../../../../lib/validation";
export const metadata: Metadata = { title: "Access · Manage" };
export const dynamic = "force-dynamic";

// Manage › Hub › Access (`/manage/access`, or `/manage/access/<collection>` filtered to one), for
// those who run the current hub; the API checks their role in it on every read.
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id: path = [] }, query] = await Promise.all([params, searchParams]);
  const id = path[0];
  if (path.length > 1 || (id !== undefined && !isUuid(id))) notFound();
  // The filter row sent without a script: Collection comes back as its address, Search kept.
  const q = queryValue(query.q, 254) ?? "";
  const chosen = queryValue(query.collection);
  if (chosen !== undefined) {
    const keep = q ? `?${new URLSearchParams({ q })}` : "";
    redirect(isUuid(chosen) ? `/manage/access/${chosen}${keep}` : `/manage/access${keep}`);
  }
  const here = id ? `/manage/access/${id}` : "/manage/access";
  const { allowed, hub } = await manageAccess("access", here);
  if (!allowed || !hub) return <NotInRole />;
  const [result, subscribers, blocked] = await Promise.all([
    operatorRead<HubAccess>(
      `/api/v1/hubs/${hub.id}/manage/access${id ? `?collectionId=${id}` : ""}` as ApiPath,
      here,
    ),
    // Subscribers and Blocked are the hub's, so they show only for the whole hub.
    id ? null : operatorRead<HubSubscribersData>(`/api/v1/hubs/${hub.id}/manage/subscribers`, here),
    id ? null : operatorRead<HubBlockedView[]>(`/api/v1/hubs/${hub.id}/manage/blocked`, here),
  ]);
  if (!result.ok && result.status === 404) notFound();
  if (!result.ok) return <OperatorFailure error={result} returnTo={here} />;
  return (
    <div className="mg-page">
      <FormNotice code={queryValue(query.notice, 64)} />
      <HubAccessView
        key={here}
        access={result.data}
        initialQuery={q}
        origin={webServerConfig().publicOrigin}
        returnTo={here}
        subscribers={
          subscribers?.ok && blocked?.ok
            ? {
                hubId: hub.id,
                count: subscribers.data.count,
                subscribers: subscribers.data.recent,
                blocked: blocked.data,
              }
            : undefined
        }
      />
    </div>
  );
}
