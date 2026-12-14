import { appError } from "../../common/errors/app-exception";
import type { Prisma } from "../../generated/prisma/client";

// Only people with access (private) is a premium feature, with no free allowance; public and
// link-only are free (Paul, 14 December 2026). No plans are sold yet: premium is set in the database.

// A private collection whose owner is on the free plan stays private and is read-only: nobody
// changes its content or adds people until its owner makes it public or link-only.
export const readOnlyCollection = (visibility: string, ownerPlan: string | undefined) =>
  visibility === "private" && ownerPlan !== "premium";

// Collections content can still be written into (the query form of readOnlyCollection).
export const unlockedCollections: Prisma.CollectionWhereInput = {
  NOT: { visibility: "private", hub: { owner: { plan: { not: "premium" } } } },
};

// The read setting a new collection starts with: the last one chosen, unless it was private and the
// account is now free; else Public.
export const rememberedVisibility = (
  remembered: string | null | undefined,
  plan: string | undefined,
) => (!remembered || (remembered === "private" && plan !== "premium") ? "public" : remembered);

type Users = { user: Pick<Prisma.TransactionClient["user"], "findUnique"> };
type Hubs = { hub: Pick<Prisma.TransactionClient["hub"], "findUnique"> };

// Choosing private needs premium on the plan of the account that will own the collection's hub (the
// operator's restriction is not a choice). Used where the hub doesn't exist yet (Start a hub).
export async function requireOwnerPlan(db: Users, ownerId: string, visibility: string | undefined) {
  if (visibility !== "private") return;
  const row = await db.user.findUnique({ where: { id: ownerId }, select: { plan: true } });
  if (row?.plan !== "premium") throw appError("premium_required");
}

// A hub's collections are private only on its owner's premium plan, whoever chooses it: a manager's
// or editor's own plan never stands in for the owner's (ADR-0078).
export async function requireHubPlan(db: Hubs, hubId: string, visibility: string | undefined) {
  if (visibility !== "private") return;
  if ((await hubOwnerPlan(db, hubId)) !== "premium") throw appError("premium_required");
}

/** The plan of the hub's owner ("free" when the hub is gone). */
export async function hubOwnerPlan(db: Hubs, hubId: string) {
  const hub = await db.hub.findUnique({
    where: { id: hubId },
    select: { owner: { select: { plan: true } } },
  });
  return hub?.owner.plan ?? "free";
}

// Inside a transaction that adds people: the collection as it stands now must not be read-only.
export async function requireUnlocked(tx: Pick<Prisma.TransactionClient, "$queryRaw">, id: string) {
  const [row] = await tx.$queryRaw<{ visibility: string; plan: string }[]>`
    SELECT c.visibility, u.plan FROM collections c
    JOIN hubs h ON h.id = c.hub_id JOIN users u ON u.id = h.owner_user_id
    WHERE c.id = ${id}::uuid`;
  if (row && readOnlyCollection(row.visibility, row.plan)) throw appError("collection_read_only");
}
