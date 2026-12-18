import { type AuditKind, type AuditLogEntry, auditKindKeys, type TeamRole } from "@ntumie/types";
import type { Metadata } from "next";
import { AuditEvents } from "../../../components/audit-events";
import { AuditFilters } from "../../../components/audit-filters";
import { NotInRole } from "../../../components/manage-refusals";
import { OperatorFailure } from "../../../components/operator-failure";
import { auditContinuation, auditQuery } from "../../../lib/audit-query";
import { type AuditRange, auditRanges } from "../../../lib/audit-ranges";
import { type ApiPath, queryValue } from "../../../lib/http";
import { manageAccess } from "../../../lib/manage-access";
import { operatorRead } from "../../../lib/operator-read";
export const metadata: Metadata = { title: "Audit log · Manage" };
export const dynamic = "force-dynamic";

const hubKinds: AuditKind[] = ["access", "collections", "hub", "import"];
// The team's kinds each role reads (team-audit.ts); a hub's runner reads the team's holds and hub
// actions on it, and anyone the team's actions on their account.
const teamKinds: Record<TeamRole, AuditKind[]> = {
  admin: ["account", "hubs", "hold", "reports", "staff"],
  manager: ["account", "hubs", "hold", "reports", "staff"],
  moderator: ["hubs", "hold", "reports"],
};

// The Audit log (prototype manage.js auditLog; ADR-0024: one log for everyone). The API decides what
// each reader sees: the current hub's events (everyone's for those who run it, an editor's own),
// their own sign-ins and security events (the admin also the team's), the team's events by role, and
// what the team did to what's theirs, as the Ntumie team's.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { allowed, hub, role, session } = await manageAccess("audit", "/manage/audit");
  const runs = hub !== null && role !== "editor";
  if (!allowed) return <NotInRole />;
  const query = await searchParams;
  const { filters } = auditQuery(query);
  const result = await operatorRead<AuditLogEntry[]>(
    `/api/v1/manage/audit?${filters}` as ApiPath,
    "/manage/audit",
  );
  if (!result.ok) return <OperatorFailure error={result} />;
  const next = auditContinuation(result.meta);
  const range = queryValue(query.range);
  const when: AuditRange =
    auditRanges.find(([value]) => value === range)?.[0] ??
    (queryValue(query.from) || queryValue(query.to) ? "custom" : "all");
  if (when !== "all") next.set("range", when);
  const kinds = auditKindKeys.filter(
    (key) =>
      key === "signin" ||
      key === "security" ||
      (hub && hubKinds.includes(key)) ||
      (session.teamRole ? teamKinds[session.teamRole].includes(key) : key === "account") ||
      (runs && (key === "hold" || key === "hubs")),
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
        q={queryValue(query.q) ?? queryValue(query.actor) ?? queryValue(query.targetId) ?? ""}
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
      />
    </div>
  );
}
