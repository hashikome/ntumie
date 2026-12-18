import { type AuditKind, auditKindOf, type TeamRole } from "@ntumie/types";
import { kindSql } from "../../common/audit-search";
import { Prisma } from "../../generated/prisma/client";

/**
 * What of the team's own log each role reads, besides its own actions: the admin everything; a
 * manager the account, hub, hold, report and team actions; a moderator the hub holds, holds and
 * reports.
 */
const teamKinds: Record<Exclude<TeamRole, "admin">, AuditKind[]> = {
  manager: ["account", "hubs", "hold", "reports", "staff"],
  moderator: ["hubs", "hold", "reports"],
};
/** The team's actions on a hub (and its collections) its owner and managers are told of. */
const hubActions = [
  "collection.hold",
  "collection.release",
  "hub.hold",
  "hub.release",
  "hub.hand_over",
  "hub.close",
  "hub.reopen",
];
/** The team's actions on someone's account they're told of. */
const accountActions = [
  "account.suspend",
  "account.unsuspend",
  "account.deactivate",
  "account.reactivate",
  "sessions.revoke",
];

export type AuditReader = { userId: string; role: TeamRole | null };

/** The team's events this team member reads as the team's own, with who did each. */
function teamSql(reader: AuditReader) {
  if (!reader.role) return Prisma.sql`FALSE`;
  if (reader.role === "admin") return Prisma.sql`a.category = 'operation'`;
  return Prisma.sql`(a.category = 'operation' AND (a.actor_user_id = ${reader.userId}::uuid
    OR ${Prisma.join(teamKinds[reader.role].map(kindSql), " OR ")}))`;
}

/**
 * The team's done actions on what's the reader's (every hub they own or manage, open or closed, its
 * collections, their account): read as the Ntumie team's, never who on it. A refused attempt or a
 * look stays in the team's log.
 */
function aboutReaderSql(reader: AuditReader) {
  return Prisma.sql`(a.category = 'operation' AND a.outcome = 'success' AND (
    (a.action IN (${Prisma.join(hubActions)}) AND a.hub_id IN (
      SELECT id FROM hubs WHERE owner_user_id = ${reader.userId}::uuid
      UNION SELECT hub_id FROM hub_members WHERE user_id = ${reader.userId}::uuid AND role = 'manager'))
    OR (a.target_user_id = ${reader.userId}::uuid AND a.action IN (${Prisma.join(accountActions)}))))`;
}

/** The team's events the reader sees: their role's, and those about what's theirs. */
export function operationAccessSql(reader: AuditReader) {
  return Prisma.sql`(${teamSql(reader)} OR ${aboutReaderSql(reader)})`;
}

/** Sign-ins and security: each person's own; the admin also the team's. */
export function authenticationAccessSql(reader: AuditReader) {
  return Prisma.sql`(a.category = 'authentication' AND (a.actor_user_id = ${reader.userId}::uuid
    OR (${reader.role === "admin"} AND a.actor_user_id IN (SELECT user_id FROM team_members))))`;
}

/** Rows the reader sees only as the Ntumie team's (SQL, for search). */
export function maskedSql(reader: AuditReader) {
  return Prisma.sql`(a.category = 'operation' AND NOT ${teamSql(reader)})`;
}

/** Whether the reader sees a team event only as the Ntumie team's, not who on it acted. */
export function maskedFor(
  reader: AuditReader,
  row: { category: string; action: string; actorUserId: string | null },
) {
  if (row.category !== "operation") return false;
  if (reader.role === "admin" || (reader.role && row.actorUserId === reader.userId)) return false;
  const kind = auditKindOf(row.category, row.action);
  return !(reader.role && kind && teamKinds[reader.role].includes(kind));
}
