import type { HubPage } from "@ntumie/types";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Feedback } from "../../components/feedback";
import { NotAvailable } from "../../components/not-available";
import { PublicHub } from "../../components/public-hub";
import { hubPath, queryValue, routeHandle, routeSegment } from "../../lib/http";
import { hubListPath, hubListQuery } from "../../lib/hub-page";
import { readShared } from "../../lib/server-api";
import { readSession } from "../../lib/session";

export const dynamic = "force-dynamic";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ handle: string }>;
}): Promise<Metadata> {
  const handle = routeHandle(routeSegment((await params).handle));
  const result = handle
    ? await readShared<HubPage>(hubListPath(`/api/v1/hubs/by-handle/${encodeURIComponent(handle)}`))
    : null;
  return { title: result?.ok ? result.data.hub.name : "Hub" };
}
// A hub at its handle (/@handle): the same page as /h/<id>.
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ handle: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const segment = routeSegment((await params).handle);
  // Only hubs live at the root (/@handle); there are no person profile pages.
  if (!segment.startsWith("@")) notFound();
  const handle = routeHandle(segment);
  if (!handle)
    return (
      <NotAvailable
        kind="hub"
        signInHref={
          (await readSession())
            ? undefined
            : `/sign-in?returnTo=${encodeURIComponent(`/${segment}`)}`
        }
      />
    );
  const query = await searchParams;
  const list = hubListQuery(query);
  const [result, session] = await Promise.all([
    readShared<HubPage>(
      hubListPath(
        `/api/v1/hubs/by-handle/${encodeURIComponent(handle)}`,
        list,
        queryValue(query.cursor),
      ),
    ),
    readSession(),
  ]);
  if (!result.ok)
    return (
      <Feedback
        hub
        error={result}
        resetPath={hubPath(handle)}
        signInHref={
          session ? undefined : `/sign-in?returnTo=${encodeURIComponent(hubPath(handle))}`
        }
      />
    );
  const id = result.data.hub.id;
  return (
    <PublicHub
      data={result.data}
      nextCursor={result.meta?.nextCursor}
      view={session?.hubs.some((hub) => hub.id === id) ? "member" : "visitor"}
      path={hubPath(handle)}
      list={list}
      notice={queryValue(query.notice)}
    />
  );
}
