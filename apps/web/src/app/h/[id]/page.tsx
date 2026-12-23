import type { HubPage } from "@ntumie/types";
import type { Metadata } from "next";
import { Feedback } from "../../../components/feedback";
import { NotAvailable } from "../../../components/not-available";
import { PublicHub } from "../../../components/public-hub";
import { ShareOpen } from "../../../components/share-open";
import { queryValue } from "../../../lib/http";
import { hubListPath, hubListQuery } from "../../../lib/hub-page";
import { readShared } from "../../../lib/server-api";
import { readSession } from "../../../lib/session";
import { isUuid } from "../../../lib/validation";

export const dynamic = "force-dynamic";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const result = isUuid(id) ? await readShared<HubPage>(hubListPath(`/api/v1/hubs/${id}`)) : null;
  return { title: result?.ok ? result.data.hub.name : "Hub" };
}
// A hub's page is the same for everyone (prototype visitorView); someone in the hub also finds the
// way back to Your home.
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  if (!isUuid(id))
    return (
      <NotAvailable
        kind="hub"
        signInHref={
          (await readSession()) ? undefined : `/sign-in?returnTo=${encodeURIComponent(`/h/${id}`)}`
        }
      />
    );
  const query = await searchParams;
  const list = hubListQuery(query);
  const cursor = queryValue(query.cursor);
  const [result, session] = await Promise.all([
    readShared<HubPage>(hubListPath(`/api/v1/hubs/${id}`, list, cursor)),
    readSession(),
  ]);
  if (!result.ok)
    return (
      <Feedback
        hub
        error={result}
        resetPath={`/h/${id}`}
        signInHref={session ? undefined : `/sign-in?returnTo=${encodeURIComponent(`/h/${id}`)}`}
      />
    );
  return (
    <>
      <ShareOpen shareId={queryValue(query.via)} kind="hub" resourceId={id} />
      <PublicHub
        data={result.data}
        nextCursor={result.meta?.nextCursor}
        view={session?.hubs.some((hub) => hub.id === id) ? "member" : "visitor"}
        path={`/h/${id}`}
        list={list}
        notice={queryValue(query.notice)}
      />
    </>
  );
}
