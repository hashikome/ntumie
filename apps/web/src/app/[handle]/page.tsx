import type { HubPage } from "@ntumie/types";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Feedback } from "../../components/feedback";
import { OwnedHub } from "../../components/owned-hub";
import { PublicHub } from "../../components/public-hub";
import {
  failure,
  hubPath,
  queryValue,
  routeHandle,
  routeSegment,
  withCursor,
} from "../../lib/http";
import { readShared } from "../../lib/server-api";
import { readOwnProfile } from "../../lib/session";
import { sourcePath } from "../../lib/sharing";

export const dynamic = "force-dynamic";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ handle: string }>;
}): Promise<Metadata> {
  const segment = routeSegment((await params).handle);
  const handle = routeHandle(segment);
  const result = handle
    ? await readShared<HubPage>(withCursor(`/api/v1/hubs/by-handle/${encodeURIComponent(handle)}`))
    : null;
  return { title: result?.ok ? result.data.hub.name : "Hub" };
}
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
  if (!handle) return <Feedback hub error={failure("not_found", 404)} />;
  const query = await searchParams;
  const path = `/api/v1/hubs/by-handle/${encodeURIComponent(handle)}` as const;
  // Shared with metadata and started before the owner check resolves.
  const firstPage = readShared<HubPage>(withCursor(path));
  const profile = queryValue(query.view) === "public" ? null : await readOwnProfile();
  const cursor = queryValue(query.cursor);
  // Resolve the immutable identity before applying an owner's list cursor.
  let result = await (profile || !cursor
    ? firstPage
    : readShared<HubPage>(withCursor(path, cursor)));
  if (!result.ok) return <Feedback hub error={result} resetPath={hubPath(handle)} />;
  if (profile?.hubId === result.data.hub.id)
    return (
      <OwnedHub
        profile={profile}
        tab={queryValue(query.tab)}
        notice={queryValue(query.notice)}
        cursor={queryValue(query.cursor)}
        returnTo={sourcePath(hubPath(handle), query)}
      />
    );
  if (profile && cursor) result = await readShared<HubPage>(withCursor(path, cursor));
  if (!result.ok) return <Feedback hub error={result} resetPath={hubPath(handle)} />;
  return (
    <PublicHub
      returnTo={sourcePath(hubPath(handle), query)}
      data={result.data}
      nextCursor={result.meta?.nextCursor}
      preview={queryValue(query.view) === "public"}
      notice={queryValue(query.notice)}
    />
  );
}
