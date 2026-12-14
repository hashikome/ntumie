import { webServerConfig } from "@ntumie/config/web-server";
import type { HubProfile } from "@ntumie/types";
import type { Metadata } from "next";
import { FormNotice } from "../../../components/form-notice";
import { HubProfileEditor } from "../../../components/hub-profile-editor";
import { HubStanding } from "../../../components/hub-standing";
import { NotInRole } from "../../../components/manage-refusals";
import { OperatorFailure } from "../../../components/operator-failure";
import { type ApiPath, queryValue } from "../../../lib/http";
import { manageAccess } from "../../../lib/manage-access";
import { operatorRead } from "../../../lib/operator-read";
export const metadata: Metadata = { title: "Profile · Manage" };
export const dynamic = "force-dynamic";

// Manage › Hub › Profile (prototype settings.js hubSection): the hub's public identity, edited in one
// place by those who run it, then the owner's Hide and Delete.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { allowed, hub } = await manageAccess("profile", "/manage/hub");
  if (!allowed || !hub) return <NotInRole />;
  const result = await operatorRead<HubProfile>(
    `/api/v1/hubs/${hub.id}/profile` as ApiPath,
    "/manage/hub",
  );
  if (!result.ok) return <OperatorFailure error={result} returnTo="/manage/hub" />;
  return (
    <div className="mg-page">
      <h1 id="mg-h">Profile</h1>
      <FormNotice code={queryValue((await searchParams).notice, 64)} />
      <HubProfileEditor
        key={`${result.data.id}:${result.data.handle}`}
        hub={result.data}
        host={new URL(webServerConfig().publicOrigin).host}
      />
      {result.data.role === "owner" && <HubStanding hub={result.data} />}
    </div>
  );
}
