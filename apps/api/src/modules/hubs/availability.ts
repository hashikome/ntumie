import { Prisma } from "../../generated/prisma/client";
import { inHubOf } from "./current-hub";

// What is out of sight, in one place for the policy, the hub's page, Discover, search and name
// links (ADR-0079). A hub is open to everyone while its owner's account is active and it is neither
// hidden nor deleted. Otherwise only its people see it: its owner, managers and editors while it is
// hidden or its owner is stopped, its owner alone while it is deleted (inHubOf leaves out the members
// of a deleted hub). A hold keeps a collection out of sight for everyone outside its hub.

/** Hubs open to everyone. */
export const openHub: Prisma.HubWhereInput = {
  owner: { accountState: "active" },
  hiddenAt: null,
  deletedAt: null,
};

/**
 * The SQL form of openHub, joining the hub `h` to its owner `u`, for the raw public listings
 * (Discover, search): `FROM hubs h ${openHubJoin}`.
 */
export const openHubJoin = Prisma.sql`JOIN users u ON u.id = h.owner_user_id
  AND u.account_state = 'active' AND h.hidden_at IS NULL AND h.deleted_at IS NULL`;

/** Hubs this viewer may see: open ones, and the ones they are in. */
export function hubInSight(viewerId?: string): Prisma.HubWhereInput {
  return viewerId ? { OR: [openHub, inHubOf(viewerId)] } : openHub;
}

/** Collections not held by the service (a released hold no longer counts). */
export const notHeld: Prisma.CollectionWhereInput = {
  OR: [{ hold: { is: null } }, { hold: { is: { active: false } } }],
};

// Restrict the destination itself before pagination; references do not inherit holds. The hub's own
// people keep working in it past holds, a stopped owner and Hide.
export function availableCollections(viewerId?: string): Prisma.CollectionWhereInput {
  const open: Prisma.CollectionWhereInput = { hub: openHub, ...notHeld };
  return viewerId ? { OR: [{ hub: inHubOf(viewerId) }, open] } : open;
}
