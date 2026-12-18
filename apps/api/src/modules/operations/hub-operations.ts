import type { HubOperationAction, OperatorHub, TeamRole } from "@ntumie/types";
import { isUUID } from "class-validator";
import type { Prisma } from "../../generated/prisma/client";
import { officialIds } from "../../operations/official-guides";
import { holds } from "../../operations/team-policy";

type Db = Pick<Prisma.TransactionClient, "auditLog" | "hub" | "hubHandleReservation" | "user">;

/**
 * A search in Manage › Hubs: a hub's ID (bare, or as `hub-<id>`), else every word in its name,
 * handle, or its owner's name or username.
 */
export function hubMatch(q: string): Prisma.HubWhereInput {
  const key = q.trim().toLowerCase().replace(/^@/, "");
  const id = key.replace(/^hub[-_]/, "");
  if (isUUID(id)) return { id };
  const words = key.split(/\s+/).filter(Boolean);
  return {
    AND: words.map((word) => ({
      OR: [
        { name: { contains: word, mode: "insensitive" as const } },
        { handle: { contains: word } },
        { owner: { name: { contains: word, mode: "insensitive" as const } } },
        { owner: { username: { contains: word } } },
      ],
    })),
  };
}

const hubSelect = {
  id: true,
  name: true,
  handle: true,
  pictureSeed: true,
  publicCollectionCount: true,
  subscriberCount: true,
  hiddenAt: true,
  deleteAfter: true,
  closedByTeam: true,
  createdAt: true,
  owner: {
    select: { id: true, name: true, username: true, accountState: true, selfDeactivated: true },
  },
  hold: true,
  members: {
    select: { role: true, user: { select: { id: true, name: true, username: true } } },
    orderBy: [{ role: "asc" }, { createdAt: "asc" }],
  },
  _count: {
    select: {
      collections: { where: { visibility: "public", hold: { is: { active: true } } } },
      reports: { where: { kind: "hub", closedAt: null } },
    },
  },
} satisfies Prisma.HubSelect;

/**
 * What the reader may do to a hub: hold or release it (managers and the admin); a held hub whose
 * owner is gone or abusive the admin hands over or closes, and a closed one the admin reopens.
 */
function availableHubActions(
  hub: { id: string; held: boolean; closed: boolean; deleted: boolean },
  role: TeamRole,
): HubOperationAction[] {
  // The ntumie. hub is the admin's own, moved only with the account at a terminal.
  if (!holds(role, "accounts") || hub.id === officialIds.hub) return [];
  const admin = holds(role, "admin");
  if (hub.closed) return admin ? ["hub.reopen"] : [];
  if (!hub.held) return ["hub.hold"];
  // One its owner deleted is already going: nothing to hand over or close.
  return admin && !hub.deleted ? ["hub.release", "hub.hand_over", "hub.close"] : ["hub.release"];
}

/** Hubs as Manage › Hubs lists them, newest first, with their facts and the reader's actions. */
export async function operatorHubs(
  db: Db,
  where: Prisma.HubWhereInput,
  take: number,
  role: TeamRole,
): Promise<(OperatorHub & { createdAt: string })[]> {
  const rows = await db.hub.findMany({
    where,
    select: hubSelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
  });
  const ids = rows.map((h) => h.id);
  const closedIds = rows.filter((h) => h.closedByTeam).map((h) => h.id);
  const [reservations, closings] = await Promise.all([
    db.hubHandleReservation.findMany({
      where: { hubId: { in: ids } },
      select: { hubId: true, handle: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }),
    // Why and by whom a closed hub was closed: its latest Close in the team's audit.
    closedIds.length
      ? db.auditLog.findMany({
          where: { hubId: { in: closedIds }, action: "hub.close", outcome: "success" },
          select: { hubId: true, actorUserId: true, reason: true },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        })
      : [],
  ]);
  const actors = await db.user.findMany({
    where: {
      id: {
        in: [
          ...rows.flatMap((h) => (h.hold ? [h.hold.actorUserId] : [])),
          ...closings.flatMap((c) => (c.actorUserId ? [c.actorUserId] : [])),
        ],
      },
    },
    select: { id: true, username: true },
  });
  const usernames = new Map(actors.map((u) => [u.id, u.username]));
  return rows.map((h) => {
    const held = h.hold?.active ?? false;
    const closing = h.closedByTeam ? closings.find((c) => c.hubId === h.id) : undefined;
    const o = h.owner;
    return {
      id: h.id,
      name: h.name,
      handle: h.handle,
      earlierHandles: reservations
        .filter((r) => r.hubId === h.id && r.handle !== h.handle)
        .map((r) => r.handle),
      pictureSeed: h.pictureSeed,
      owner: {
        id: o.id,
        name: o.name,
        username: o.username,
        state:
          o.accountState === "inactive"
            ? o.selfDeactivated
              ? "leaving"
              : "deactivated"
            : (o.accountState as "active" | "suspended"),
      },
      managers: h.members.filter((m) => m.role === "manager").length,
      editors: h.members.filter((m) => m.role === "editor").length,
      members: h.members.map((m) => ({ ...m.user, role: m.role as "manager" | "editor" })),
      publicCollections: h.publicCollectionCount,
      subscribers: h.subscriberCount,
      heldCollections: h._count.collections,
      openReports: h._count.reports,
      hidden: h.hiddenAt !== null,
      deleteAfter: h.deleteAfter?.toISOString() ?? null,
      closed: h.closedByTeam
        ? {
            by: usernames.get(closing?.actorUserId ?? "") ?? null,
            reason: closing?.reason ?? "",
          }
        : null,
      hold:
        held && h.hold
          ? {
              reason: h.hold.reason,
              heldBy: usernames.get(h.hold.actorUserId) ?? null,
              heldAt: h.hold.updatedAt.toISOString(),
            }
          : null,
      availableActions: availableHubActions(
        { id: h.id, held, closed: h.closedByTeam, deleted: h.deleteAfter !== null },
        role,
      ),
      version: h.hold?.version ?? 0,
      createdAt: h.createdAt.toISOString(),
    };
  });
}
