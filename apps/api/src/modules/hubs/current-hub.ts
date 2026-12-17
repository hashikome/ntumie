import type { HubRole } from "@ntumie/types";
import { appError } from "../../common/errors/app-exception";
import { wireToken } from "../../common/utils/wire-token";
import { type Hub, Prisma } from "../../generated/prisma/client";

type Db = Pick<Prisma.TransactionClient, "hub" | "hubMember" | "user" | "$queryRaw">;

/**
 * The person's role in the hub, or null when they have none (or the hub doesn't exist). The one
 * home for hub roles: the owner is the hub's `owner_user_id`; managers and editors are its members.
 * While the hub is deleted (its 30 days before the purge) only its owner has a role in it, and no
 * one while the team's admin has it closed.
 */
export async function hubRole(db: Db, userId: string, hubId: string): Promise<HubRole | null> {
  return (await hubRoles(db, userId, [hubId])).get(hubId) ?? null;
}

/**
 * The hub and the person's role in it, under the hub's row lock: the role is read after the lock, in
 * the write's transaction, so a role changed or a hub transferred meanwhile is seen. Refused without
 * a role, or with one `may` turns down.
 */
export async function lockHubAs(
  tx: Db,
  hubId: string,
  userId: string,
  may: (role: HubRole) => boolean = () => true,
): Promise<{ hub: Hub; role: HubRole }> {
  await tx.$queryRaw`SELECT 1 FROM hubs WHERE id = ${hubId}::uuid FOR UPDATE`;
  const role = await hubRole(tx, userId, hubId);
  if (!role || !may(role)) throw appError("forbidden");
  return { hub: await tx.hub.findUniqueOrThrow({ where: { id: hubId } }), role };
}

/**
 * The SQL form of a person's role in the hub aliased `h` (null without one), for queries that read
 * it alongside other columns in one statement.
 */
export const hubRoleSql = (userId: string) => Prisma.sql`CASE WHEN h.closed_by_team THEN NULL
  WHEN h.owner_user_id = ${userId}::uuid THEN 'owner' WHEN h.deleted_at IS NOT NULL THEN NULL ELSE (SELECT m.role FROM hub_members m
    WHERE m.hub_id = h.id AND m.user_id = ${userId}::uuid) END`;

/** The person's role in each of these hubs that they have one in, in one read. */
async function hubRoles(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  userId: string,
  hubIds: string[],
): Promise<Map<string, HubRole>> {
  if (!hubIds.length) return new Map();
  const rows = await db.$queryRaw<{ id: string; role: string | null }[]>`
    SELECT h.id, ${hubRoleSql(userId)} AS role FROM hubs h WHERE h.id = ANY(${hubIds}::uuid[])`;
  return new Map(rows.flatMap((row) => (row.role ? [[row.id, asRole(row.role)] as const] : [])));
}

/** Each of these people's role in the hub, for those who have one, in one read. */
export async function rolesInHub(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  hubId: string,
  userIds: string[],
): Promise<Map<string, HubRole>> {
  if (!userIds.length) return new Map();
  const rows = await db.$queryRaw<{ id: string; role: string | null }[]>`
    SELECT u.id, CASE WHEN h.closed_by_team THEN NULL WHEN h.owner_user_id = u.id THEN 'owner'
      WHEN h.deleted_at IS NOT NULL THEN NULL ELSE m.role END AS role
    FROM users u JOIN hubs h ON h.id = ${hubId}::uuid
    LEFT JOIN hub_members m ON m.hub_id = h.id AND m.user_id = u.id
    WHERE u.id = ANY(${userIds}::uuid[])`;
  return new Map(rows.flatMap((row) => (row.role ? [[row.id, asRole(row.role)] as const] : [])));
}

const asRole = (role: string) => wireToken(role, ["owner", "manager", "editor"]);
/** A member's stored role (the owner is never a member). */
export const memberRole = (role: string) => wireToken(role, ["manager", "editor"]);

/** The hubs this person has a role in, as a filter on hubs (for queries that can't call hubRole). */
export const inHubOf = (userId: string): Prisma.HubWhereInput => ({
  OR: [
    { ownerUserId: userId, closedByTeam: false },
    { deletedAt: null, members: { some: { userId } } },
  ],
});

/**
 * Whether the role runs the hub: the owner and its managers keep its people, profile and every
 * collection (Manage access, settings, delete). Editors only make and edit its collections.
 */
export const runsHub = (role: HubRole | null | undefined) => role === "owner" || role === "manager";
export const ownsHub = (role: HubRole | null | undefined) => role === "owner";

/**
 * Every hub the person has a role in: those they own first, then the rest, each oldest first. One
 * they deleted stays listed until it is purged, so they can open it and restore it.
 */
export async function hubsOf(db: Db, userId: string): Promise<(Hub & { role: HubRole })[]> {
  const [owned, members] = await Promise.all([
    db.hub.findMany({
      where: { ownerUserId: userId, closedByTeam: false },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    db.hubMember.findMany({
      where: { userId, hub: { ownerUserId: { not: userId }, deletedAt: null } },
      include: { hub: true },
      orderBy: [{ hub: { createdAt: "asc" } }, { hubId: "asc" }],
    }),
  ]);
  return [
    ...owned.map((hub) => ({ ...hub, role: "owner" as const })),
    ...members.map(({ hub, role }) => ({ ...hub, role: memberRole(role) })),
  ];
}

const firstLive = (hubs: Hub[]) => hubs.find((hub) => !hub.deletedAt) ?? null;

/**
 * The hub this person is in: the one they last chose while they still have a role in it, else the
 * first of their live hubs (hubsOf's order), else one they deleted (its page is where they restore
 * it), else null. The stored choice is a preference, never a permission. New work goes to
 * hubForNewWork, never here.
 */
export async function currentHub(db: Db, userId: string): Promise<Hub | null> {
  const person = await db.user.findUnique({
    where: { id: userId },
    select: { currentHub: true },
  });
  if (person?.currentHub && (await hubRole(db, userId, person.currentHub.id)))
    return person.currentHub;
  const hubs = await hubsOf(db, userId);
  return firstLive(hubs) ?? hubs[0] ?? null;
}

/**
 * Where the person's new collections, links and imports go: their current hub, else the first of
 * their live hubs, else null, when the first collection makes a hub. A hub in its 30 days of
 * deletion takes none, even while its owner has it open to restore it.
 */
export async function hubForNewWork(db: Db, userId: string): Promise<Hub | null> {
  const hub = await currentHub(db, userId);
  return hub?.deletedAt ? firstLive(await hubsOf(db, userId)) : hub;
}
