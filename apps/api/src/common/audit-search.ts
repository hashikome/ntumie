import {
  type AuditKind,
  auditActionLabels,
  auditKindKeys,
  auditKinds,
  auditOutcomeLabels,
  auditReadActions,
  auditStateLabels,
} from "@ntumie/types";
import { Prisma } from "../generated/prisma/client";
import type { auditPage, resolveAuditFilters } from "./audit-query";

// Shared labels keep search aligned with what the reader displays. User input
// stays in bound parameters, including literal '%' and '_' characters.
function label(column: Prisma.Sql, labels: Record<string, string>) {
  return Prisma.sql`COALESCE(${JSON.stringify(labels)}::jsonb ->> ${column}, ${column})`;
}

// An action pattern as SQL: `family.*` is every action of the family (LIKE's own wildcards escaped).
const actionIs = (patterns: readonly string[]) =>
  Prisma.join(
    patterns.map((pattern) =>
      pattern.endsWith(".*")
        ? Prisma.sql`a.action LIKE ${`${pattern.slice(0, -1).replaceAll("_", "\\_")}%`}`
        : Prisma.sql`a.action = ${pattern}`,
    ),
    " OR ",
  );

/** The Kind filter (auditKinds): its category and actions, or every other action of its category. */
export function kindSql(key: AuditKind) {
  const kind = auditKinds[key];
  if (kind.actions)
    return Prisma.sql`(a.category = ${kind.category} AND (${actionIs(kind.actions)}))`;
  const named = auditKindKeys.flatMap((other) => {
    const actions = auditKinds[other].actions;
    return auditKinds[other].category === kind.category && actions ? actions : [];
  });
  return Prisma.sql`(a.category = ${kind.category} AND NOT (${actionIs(named)}))`;
}

/**
 * The matching events' IDs, newest first. `titles` is the reader's current hub: its own events
 * about a collection still in it, but for `except` (those held from them), are searched by the
 * collection's title too (they may open it);
 * no other event's title is ever read, so search can't reveal a title the reader can't see.
 */
export async function auditSearchIds(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  filters: Awaited<ReturnType<typeof resolveAuditFilters>>,
  page: ReturnType<typeof auditPage>,
  access: Prisma.Sql,
  titles: { hubId: string; except: string[] } | null,
  /** Rows shown as the Ntumie team's: never found by who on the team acted. */
  masked: Prisma.Sql = Prisma.sql`FALSE`,
): Promise<string[]> {
  if (!access) throw new Error("Audit search requires authorization");
  const target = Prisma.sql`CASE
    WHEN a.action LIKE 'invitation.%' OR a.action LIKE 'admin.%' THEN a.invitation_id
    WHEN a.action LIKE 'item.%' THEN a.resource_id
    WHEN a.action LIKE 'hub.%' THEN a.hub_id
    WHEN a.action ~ '^(collection[.]|items[.]|share[.]|link[.])' THEN a.collection_id
    WHEN a.action ~ '^(account[.]|accounts.lookup|sessions[.]|operator[.])' OR a.category = 'authentication' THEN a.target_user_id
    ELSE NULL::uuid END`;
  const read = Prisma.sql`a.action IN (${Prisma.join([...auditReadActions])})`;
  const actorFallback = Prisma.sql`COALESCE(a.authority, a.actor_kind)`;
  const actorText = Prisma.sql`CASE WHEN ${masked} THEN 'The Ntumie team'
    ELSE COALESCE(a.actor_user_id::text, ${actorFallback}) END`;
  const state = Prisma.sql`concat_ws(' → ',
    ${label(Prisma.sql`a.before_state`, auditStateLabels)},
    ${label(Prisma.sql`a.after_state`, auditStateLabels)})`;
  const text = Prisma.sql`lower(concat_ws(' ',
    u.username, c.title, ${actorText},
    ${label(Prisma.sql`a.action`, auditActionLabels)},
    COALESCE((${target})::text, CASE WHEN ${read} THEN 'No individual target' ELSE 'Not recorded' END),
    COALESCE(${label(Prisma.sql`a.outcome`, auditOutcomeLabels)}, ${auditOutcomeLabels.success}),
    CASE WHEN a.action = 'sessions.revoke' THEN 'Session count not recorded'
      WHEN a.action LIKE 'collection.transferred_%' THEN concat('Hub ', ${state})
      WHEN a.before_state IS NULL AND a.after_state IS NOT NULL THEN concat('Resulting state: ', ${state})
      ELSE ${state} END,
    CASE WHEN ${read} THEN 'Read only'
      WHEN a.before_state IS NULL AND a.after_state IS NULL AND a.action <> 'sessions.revoke' THEN 'Not recorded' END,
    CASE WHEN a.action LIKE 'share.%' THEN concat('Access for ', a.target_user_id::text) END,
    CASE WHEN a.action = 'link.rotated' AND a.outcome = 'success' THEN
      CASE WHEN a.before_state = 'enabled' THEN 'Previous share link invalidated' ELSE 'New share link issued' END END,
    CASE WHEN a.reason IS NOT NULL THEN concat('Reason: ', replace(a.reason, '_', ' ')) END,
    CASE WHEN a.outcome IS NULL AND a.role = 'viewer' THEN 'Recorded access: Viewer' WHEN a.outcome IS NULL AND a.role = 'contributor' THEN 'Recorded access: Contributor' END
  ))`;
  const conditions: Prisma.Sql[] = [access, Prisma.sql`a.created_at <= ${new Date(page.cutoff)}`];
  if (filters.hub) conditions.push(Prisma.sql`a.hub_id = ${filters.hub}::uuid`);
  if (filters.actor)
    conditions.push(Prisma.sql`(a.actor_user_id = ${filters.actor}::uuid AND NOT (${masked}))`);
  if (filters.targetId)
    conditions.push(
      Prisma.sql`${filters.targetId}::uuid IN (a.target_user_id, a.collection_id, a.invitation_id, a.resource_id, a.hub_id)`,
    );
  if (filters.kind) conditions.push(kindSql(filters.kind));
  if (filters.action) conditions.push(Prisma.sql`a.action = ${filters.action}`);
  else if (filters.include !== "reads")
    conditions.push(Prisma.sql`NOT (${read} AND (a.outcome IS NULL OR a.outcome = 'success'))`);
  if (filters.from) conditions.push(Prisma.sql`a.created_at >= ${new Date(filters.from)}`);
  if (filters.to) conditions.push(Prisma.sql`a.created_at <= ${new Date(filters.to)}`);
  if (page.cursor)
    conditions.push(
      Prisma.sql`(a.created_at, a.id) < (${page.cursor.at}::timestamptz, ${page.cursor.id}::uuid)`,
    );
  else if (page.at)
    conditions.push(
      Prisma.sql`(a.created_at, a.id) <= (SELECT s.created_at, s.id FROM audit_logs s WHERE s.id = ${page.at}::uuid)`,
    );
  for (const term of filters.q?.split(/\s+/) ?? [])
    conditions.push(Prisma.sql`strpos(${text}, ${term}) > 0`);
  const rows = await db.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT a.id FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id AND NOT (${masked})
    LEFT JOIN collections c ON c.id = a.collection_id AND a.category = 'content'
      AND a.hub_id = ${titles?.hubId ?? null}::uuid AND c.hub_id = ${titles?.hubId ?? null}::uuid
      AND c.id <> ALL(${titles?.except ?? []}::uuid[])
    WHERE ${Prisma.join(conditions, " AND ")}
    ORDER BY a.created_at DESC, a.id DESC LIMIT ${page.limit + 1}
  `);
  return rows.map((row) => row.id);
}

/**
 * The kinds this reader's log holds (routine reads aside), which its Kind filter offers: one
 * statement, an EXISTS a kind, under the same authorization as the list.
 */
export async function auditKindsPresent(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  access: Prisma.Sql,
  cutoff: string,
): Promise<AuditKind[]> {
  if (!access) throw new Error("Audit kinds require authorization");
  const read = Prisma.sql`a.action IN (${Prisma.join([...auditReadActions])})`;
  const exists = auditKindKeys.map(
    (key) => Prisma.sql`EXISTS (SELECT 1 FROM audit_logs a WHERE ${access}
      AND a.created_at <= ${new Date(cutoff)} AND ${kindSql(key)}
      AND NOT (${read} AND (a.outcome IS NULL OR a.outcome = 'success'))) AS ${Prisma.raw(`"${key}"`)}`,
  );
  const [row] = await db.$queryRaw<Record<AuditKind, boolean>[]>(
    Prisma.sql`SELECT ${Prisma.join(exists, ", ")}`,
  );
  return auditKindKeys.filter((key) => row?.[key]);
}
