import { type AuditLogEntry, auditKindKeys } from "@ntumie/types";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AuditEvents } from "../../../../components/audit-events";
import { AuditFilters } from "../../../../components/audit-filters";
import { NotInRole } from "../../../../components/manage-refusals";
import { OperatorFailure } from "../../../../components/operator-failure";
import { auditContinuation, auditQuery } from "../../../../lib/audit-query";
import { type AuditRange, auditRanges } from "../../../../lib/audit-ranges";
import { type ApiPath, queryValue } from "../../../../lib/http";
import { manageAccess } from "../../../../lib/manage-access";
import { operatorRead } from "../../../../lib/operator-read";
import { isUuid } from "../../../../lib/validation";
export const metadata: Metadata = { title: "Audit log · Manage" };
export const dynamic = "force-dynamic";

// The Audit log (prototype manage.js auditLog; ADR-0024: one log for everyone). The API decides what
// each reader sees: the current hub's events (everyone's for those who run it, an editor's own),
// their own sign-ins and security events (the admin also the team's), the team's events by role, and
// what the team did to what's theirs, as the Ntumie team's. An event's own address
// (/manage/audit/<id>) opens it in place: in the first page when it is there, else on the page that
// starts at it; one the reader can't see is not found.
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id: path } = await params;
  const open = path?.[0];
  if (path && (path.length > 1 || !open || !isUuid(open))) notFound();
  const { allowed, hub, role, session } = await manageAccess(
    "audit",
    open ? `/manage/audit/${open}` : "/manage/audit",
  );
  const runs = hub !== null && role !== "editor";
  if (!allowed) return <NotInRole />;
  const query = await searchParams;
  const { filters } = auditQuery(query);
  const here = open ? `/manage/audit/${open}` : "/manage/audit";
  let result = await operatorRead<AuditLogEntry[]>(
    `/api/v1/manage/audit?${filters}` as ApiPath,
    here,
  );
  if (result.ok && open && !result.data.some((event) => event.id === open)) {
    filters.set("at", open);
    result = await operatorRead<AuditLogEntry[]>(
      `/api/v1/manage/audit?${filters}` as ApiPath,
      here,
    );
    if (result.ok && result.data[0]?.id !== open) notFound();
  }
  if (!result.ok) return <OperatorFailure error={result} />;
  const next = auditContinuation(result.meta);
  const range = queryValue(query.range);
  const when: AuditRange =
    auditRanges.find(([value]) => value === range)?.[0] ??
    (queryValue(query.from) || queryValue(query.to) ? "custom" : "all");
  if (when !== "all") next.set("range", when);
  // Opened for one person (an account's "What the team did"), the search box shows their username,
  // as a search for it would (the id when no event names them): the address keeps the id.
  const actorId = queryValue(query.actor);
  const targetId = queryValue(query.targetId);
  const person = actorId
    ? result.data.find((event) => event.actorUserId === actorId)?.actorUsername
    : targetId
      ? result.data.find((event) => event.targetUserId === targetId)?.targetUsername
      : undefined;
  // The Kind filter offers the kinds this reader's log holds (and the one chosen).
  const chosen = queryValue(query.kind);
  const kinds = auditKindKeys.filter(
    (key) => result.meta?.auditKinds?.includes(key) || key === chosen,
  );
  // What this reader's log holds, as the prototype's line says it.
  const holds = [
    hub
      ? role === "editor"
        ? "your changes to your hub's collections"
        : "changes to your hub and collections"
      : "",
    "your sign-ins",
    session.teamRole === "admin"
      ? "everything the team does or is refused"
      : session.teamRole === "manager"
        ? "the team's account, hub, hold, report and staff actions"
        : session.teamRole
          ? "the team's hub holds, holds and reports, and your own"
          : runs
            ? "anything the Ntumie team does to your hub"
            : "",
  ].filter(Boolean);
  const line = `${holds.length > 1 ? `${holds.slice(0, -1).join(", ")} and ${holds.at(-1)}` : holds[0]}`;
  return (
    <div className="mg-page">
      <h1 id="mg-h">Audit log</h1>
      <p className="set-hint mg-sub">
        {line.charAt(0).toUpperCase() + line.slice(1)}. Never edited; sign-ins are kept for 90 days
        and the team's events for two years.
      </p>
      <AuditFilters
        q={queryValue(query.q) ?? person ?? actorId ?? targetId ?? ""}
        kind={queryValue(query.kind) ?? ""}
        kinds={kinds}
        range={when}
        from={queryValue(query.from)}
        to={queryValue(query.to)}
        failed={queryValue(query.notice) === "filters-unavailable"}
      />
      <AuditEvents
        initial={result.data}
        nextCursor={result.meta?.nextCursor}
        filters={next.toString()}
        hub={hub ? { id: hub.id, name: hub.name } : null}
        operator={session.teamRole !== null}
        open={open}
      />
    </div>
  );
}
