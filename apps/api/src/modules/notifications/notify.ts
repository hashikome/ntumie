import type { NotificationKind } from "@ntumie/types";
import type { Prisma } from "../../generated/prisma/client";
import { openHubJoin } from "../hubs/availability";

type Tx = Pick<
  Prisma.TransactionClient,
  | "notification"
  | "hub"
  | "hubMember"
  | "collectionShare"
  | "collectionComment"
  | "$executeRaw"
  | "$queryRaw"
>;

/** What one notice points at: ids and a small detail, never text. */
export interface NoticeFacts {
  kind: NotificationKind;
  actorUserId?: string | null;
  hubId?: string | null;
  collectionId?: string | null;
  commentId?: string | null;
  reportId?: string | null;
  auditLogId?: string | null;
  detail?: Record<string, string | number | null>;
  /** One notice per recipient for this fact, however often it happens. */
  dedupeKey?: string;
}

/**
 * Record a notice for each recipient, in the event's own transaction, so the event and its notices
 * commit together. The actor is never told of their own act; recipients are fixed now, so a later
 * change of role doesn't rewrite who was told.
 */
export async function notify(tx: Tx, recipients: Iterable<string>, facts: NoticeFacts) {
  const to = [...new Set(recipients)].filter((id) => id !== facts.actorUserId);
  if (!to.length) return;
  await tx.notification.createMany({
    data: to.map((recipientUserId) => ({
      recipientUserId,
      kind: facts.kind,
      actorUserId: facts.actorUserId ?? null,
      hubId: facts.hubId ?? null,
      collectionId: facts.collectionId ?? null,
      commentId: facts.commentId ?? null,
      reportId: facts.reportId ?? null,
      auditLogId: facts.auditLogId ?? null,
      detail: facts.detail ?? {},
      dedupeKey: facts.dedupeKey ?? null,
    })),
    skipDuplicates: true,
  });
}

/** Who runs a hub: its owner and managers. */
export async function hubRunners(tx: Tx, hubId: string): Promise<string[]> {
  const [hub, managers] = await Promise.all([
    tx.hub.findUnique({ where: { id: hubId }, select: { ownerUserId: true } }),
    tx.hubMember.findMany({ where: { hubId, role: "manager" }, select: { userId: true } }),
  ]);
  return [...(hub ? [hub.ownerUserId] : []), ...managers.map((row) => row.userId)];
}

/** A hub's people: its owner, managers and editors. */
export async function hubPeople(tx: Tx, hubId: string): Promise<string[]> {
  const [hub, members] = await Promise.all([
    tx.hub.findUnique({ where: { id: hubId }, select: { ownerUserId: true } }),
    tx.hubMember.findMany({ where: { hubId }, select: { userId: true } }),
  ]);
  return [...(hub ? [hub.ownerUserId] : []), ...members.map((row) => row.userId)];
}

/**
 * A new comment, in one statement. A thread is a question to whoever keeps the collection (its hub's
 * owner and managers, and its contributors); a reply tells everyone who wrote in the thread before
 * it, the thread's author as "your question".
 */
export async function notifyComment(
  tx: Tx,
  comment: { id: string; parentId: string | null; authorUserId: string },
  collection: { id: string; hubId: string },
) {
  if (!comment.parentId) {
    await tx.$executeRaw`
      INSERT INTO notifications (recipient_user_id, kind, actor_user_id, hub_id, collection_id, comment_id)
      SELECT DISTINCT keeper, 'question', ${comment.authorUserId}::uuid, ${collection.hubId}::uuid,
        ${collection.id}::uuid, ${comment.id}::uuid
      FROM (
        SELECT owner_user_id AS keeper FROM hubs WHERE id = ${collection.hubId}::uuid
        UNION SELECT user_id FROM hub_members WHERE hub_id = ${collection.hubId}::uuid AND role = 'manager'
        UNION SELECT user_id FROM collection_shares
          WHERE collection_id = ${collection.id}::uuid AND role = 'contributor'
      ) keepers
      WHERE keeper <> ${comment.authorUserId}::uuid`;
    return;
  }
  await tx.$executeRaw`
    INSERT INTO notifications (recipient_user_id, kind, actor_user_id, hub_id, collection_id, comment_id, detail)
    SELECT author_user_id, 'reply', ${comment.authorUserId}::uuid, ${collection.hubId}::uuid,
      ${collection.id}::uuid, ${comment.parentId}::uuid,
      jsonb_build_object('to', CASE WHEN bool_or(id = ${comment.parentId}::uuid)
        THEN 'your_question' ELSE 'a_discussion' END)
    FROM collection_comments
    WHERE (id = ${comment.parentId}::uuid OR parent_id = ${comment.parentId}::uuid)
      AND state <> 'deleted' AND author_user_id IS NOT NULL
      AND author_user_id <> ${comment.authorUserId}::uuid
    GROUP BY author_user_id`;
}

/**
 * A collection reaches its hub's subscribers once: the first time it is Public while it and its hub
 * are open to everyone. Call after any write that may make it so (a new collection, a change of read
 * setting); it marks the collection published and tells each subscriber who hasn't muted the hub,
 * in one statement however many there are.
 */
export async function publishOnce(tx: Tx, collectionId: string) {
  const [published] = await tx.$queryRaw<{ hub_id: string }[]>`
    UPDATE collections c SET published_at = now()
    FROM hubs h ${openHubJoin}
    WHERE c.id = ${collectionId}::uuid AND h.id = c.hub_id
      AND c.visibility = 'public' AND c.published_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM collection_holds ch WHERE ch.collection_id = c.id AND ch.active)
    RETURNING c.hub_id`;
  if (!published) return;
  await tx.$executeRaw`
    INSERT INTO notifications (recipient_user_id, kind, hub_id, collection_id, dedupe_key)
    SELECT s.user_id, 'publish', s.hub_id, ${collectionId}::uuid, ${`publish:${collectionId}`}
    FROM hub_subscriptions s
    WHERE s.hub_id = ${published.hub_id}::uuid AND NOT s.muted
    ON CONFLICT DO NOTHING`;
}

const teamNotices = {
  "collection.hold": "collection_held",
  "collection.release": "collection_released",
  "hub.hold": "hub_held",
  "hub.release": "hub_released",
  "hub.hand_over": "hub_handed",
  "hub.close": "hub_closed",
  "hub.reopen": "hub_reopened",
} as const satisfies Record<string, NotificationKind>;

/**
 * The Ntumie team acted on a hub, one of its collections or someone's account: those it is about
 * are told, as the team's act, never who on it did it; its reason is read from the audit row.
 */
export async function notifyTeamAction(
  tx: Tx & Pick<Prisma.TransactionClient, "hub">,
  event: {
    action: string;
    auditLogId: string;
    hubId: string | null;
    collectionId: string | null;
    targetUserId: string | null;
    /** Hand over: the hub's owner until now, who is told too. */
    previousOwnerId?: string;
  },
) {
  if (event.action === "account.unsuspend" || event.action === "account.reactivate") {
    if (!event.targetUserId) return;
    await notify(tx, [event.targetUserId], {
      kind: "account_restored",
      auditLogId: event.auditLogId,
      detail: {
        restored: event.action === "account.reactivate" ? "reactivated" : "suspension_lifted",
      },
    });
    return;
  }
  const kind = teamNotices[event.action as keyof typeof teamNotices];
  if (!kind || !event.hubId) return;
  const hub = await tx.hub.findUniqueOrThrow({
    where: { id: event.hubId },
    select: { deleteAfter: true },
  });
  await notify(
    tx,
    [
      ...(await hubRunners(tx, event.hubId)),
      ...(event.previousOwnerId ? [event.previousOwnerId] : []),
    ],
    {
      kind,
      hubId: event.hubId,
      collectionId: event.collectionId,
      auditLogId: event.auditLogId,
      detail: kind === "hub_closed" ? { until: hub.deleteAfter?.toISOString() ?? null } : {},
    },
  );
}
