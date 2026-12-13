import { appError } from "../../common/errors/app-exception";
import type { Prisma } from "../../generated/prisma/client";

// A private collection is free for up to 3 people, the owner included (Paul, 13 December 2026; the
// prototype's FREE_PRIVATE); more is a paid plan. Public and link-only collections have no cap.
const FREE_PRIVATE_PEOPLE = 3;

type Db = Pick<Prisma.TransactionClient, "collectionShare" | "collectionInvitation" | "$queryRaw">;

// Call inside the transaction that adds people to a collection (`adding`) or makes it private
// (`adding` 0). Open invitations count as people (prototype). The collection row lock serialises concurrent adds and setting changes.
export async function requirePrivateRoom(tx: Db, collectionId: string, adding = 0) {
  const [row] = await tx.$queryRaw<{ visibility: string }[]>`
    SELECT visibility FROM collections WHERE id = ${collectionId}::uuid FOR UPDATE`;
  if (adding > 0 && row?.visibility !== "private") return;
  const [shares, invitations] = await Promise.all([
    tx.collectionShare.count({ where: { collectionId } }),
    tx.collectionInvitation.count({ where: { collectionId, expiresAt: { gt: new Date() } } }),
  ]);
  const people = shares + invitations;
  if (people + adding + 1 > FREE_PRIVATE_PEOPLE) throw appError("private_people_limit");
}
