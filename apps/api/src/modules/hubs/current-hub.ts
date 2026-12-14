import type { HubRole } from "@ntumie/types";
import type { Hub, Prisma } from "../../generated/prisma/client";

type Db = Pick<Prisma.TransactionClient, "hub" | "user">;

/**
 * The person's role in the hub, or null when they have none (or the hub doesn't exist). The one
 * home for hub roles: only owners exist so far.
 */
export async function hubRole(db: Db, userId: string, hubId: string): Promise<HubRole | null> {
  const hub = await db.hub.findUnique({ where: { id: hubId }, select: { ownerUserId: true } });
  return hub?.ownerUserId === userId ? "owner" : null;
}

/** Whether the role runs the hub (its people, profile and every collection): the owner. */
export const runsHub = (role: HubRole | null) => role === "owner";

/** Every hub the person has a role in, oldest first. */
export async function hubsOf(db: Db, userId: string): Promise<(Hub & { role: HubRole })[]> {
  const owned = await db.hub.findMany({
    where: { ownerUserId: userId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return owned.map((hub) => ({ ...hub, role: "owner" }));
}

/**
 * The hub this person is in: the one they last chose while they still have a role in it, else the
 * oldest hub they own, else null. The stored choice is a preference, never a permission.
 */
export async function currentHub(db: Db, userId: string): Promise<Hub | null> {
  const person = await db.user.findUnique({
    where: { id: userId },
    select: { currentHub: true },
  });
  if (person?.currentHub && (await hubRole(db, userId, person.currentHub.id)))
    return person.currentHub;
  return db.hub.findFirst({
    where: { ownerUserId: userId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
}
