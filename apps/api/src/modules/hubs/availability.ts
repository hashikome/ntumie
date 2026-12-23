import { Prisma } from "../../generated/prisma/client";
import { inHubOf } from "./current-hub";

type Db = Pick<Prisma.TransactionClient, "$queryRaw">;

// What is out of sight, in one place for the policy, the hub's page, Discover, search and name
// links (ADR-0079). A hub is open to everyone while its owner's account is active and it is neither
// hidden, held by the service's team nor deleted. Otherwise only its people see it: its owner,
// managers and editors while it is hidden, held or its owner is stopped, its owner alone while it is
// deleted (inHubOf leaves out the members
// of a deleted hub). A hold keeps a collection out of sight for everyone outside its hub,
// and for a manager or editor who joined after it was placed: joining is no way around it.

/** Hubs open to everyone. */
export const openHub: Prisma.HubWhereInput = {
  owner: { accountState: "active" },
  hiddenAt: null,
  deletedAt: null,
  OR: [{ hold: { is: null } }, { hold: { is: { active: false } } }],
};

/**
 * The SQL form of openHub, joining the hub `h` to its owner `u`, for the raw public listings
 * (Discover, search): `FROM hubs h ${openHubJoin}`.
 */
export const openHubJoin = Prisma.sql`JOIN users u ON u.id = h.owner_user_id
  AND u.account_state = 'active' AND h.hidden_at IS NULL AND h.deleted_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM hub_holds hh WHERE hh.hub_id = h.id AND hh.active)`;

/**
 * Public collections everyone may read (an open hub, no active hold), as `c` with its hub `h`:
 * `SELECT … ${openPublicCollections} WHERE ${openPublic} …`.
 */
export const openPublicCollections = Prisma.sql`FROM collections c
  JOIN hubs h ON h.id = c.hub_id ${openHubJoin}
  LEFT JOIN collection_holds hold ON hold.collection_id = c.id AND hold.active`;
export const openPublic = Prisma.sql`c.visibility = 'public' AND hold.collection_id IS NULL`;

/** Hubs this viewer may see: open ones, and the ones they are in. */
export function hubInSight(viewerId?: string): Prisma.HubWhereInput {
  return viewerId ? { OR: [openHub, inHubOf(viewerId)] } : openHub;
}

/** Collections not held by the service (a released hold no longer counts). */
export const notHeld: Prisma.CollectionWhereInput = {
  OR: [{ hold: { is: null } }, { hold: { is: { active: false } } }],
};

/** Collections open to everyone their read setting allows. */
export const openCollections: Prisma.CollectionWhereInput = { hub: openHub, ...notHeld };

/**
 * The held collections this person's hub role doesn't open, because they joined the hub after the
 * hold was placed. An active hold's updated_at is when it was placed (only hold and release write
 * it); created_at, unlike `since`, survives a change of role.
 */
export async function heldFromMember(db: Db, userId: string): Promise<string[]> {
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT c.id FROM collection_holds hold
    JOIN collections c ON c.id = hold.collection_id
    JOIN hub_members m ON m.hub_id = c.hub_id AND m.user_id = ${userId}::uuid
    WHERE hold.active AND m.created_at > hold.updated_at`;
  return rows.map((row) => row.id);
}

/** A hub's collections as someone with a role in it works with them: all but those held from them. */
export const hubCollectionsFor = async (
  db: Db,
  hubId: string,
  userId: string,
): Promise<Prisma.CollectionWhereInput> => ({
  hubId,
  id: { notIn: await heldFromMember(db, userId) },
});

// Restrict the destination itself before pagination; references do not inherit holds. The hub's own
// people keep working in it past a stopped owner and Hide, and past a hold placed while they were in it.
export async function availableCollections(
  db: Db,
  viewerId?: string,
): Promise<Prisma.CollectionWhereInput> {
  if (!viewerId) return openCollections;
  const held = await heldFromMember(db, viewerId);
  return { OR: [{ hub: inHubOf(viewerId), id: { notIn: held } }, openCollections] };
}
