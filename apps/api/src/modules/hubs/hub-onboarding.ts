import type { Hub, PrismaClient } from "../../generated/prisma/client";
import { nameFromHandle } from "../users/account-onboarding";
import { hubForNewWork } from "./current-hub";
import { freeHandle } from "./handle";

// A first hub is named "<First>'s collections" (prototype save.js), editable at once (ADR-0079).
export function hubName(displayName: string, username: string) {
  const suffix = "'s collections";
  const first = (displayName.trim() || nameFromHandle(username)).split(/\s+/)[0];
  // A hub name holds 255 characters; a long one-word name is cut to fit (by code point).
  return `${[...first].slice(0, 255 - suffix.length).join("")}${suffix}`;
}

/**
 * The hub a new collection goes into (hubForNewWork), or one made now when the person has no live
 * hub (it becomes their current hub). The person's row is locked first, so two first saves
 * at once make one hub.
 */
export function ensurePersonalHub(
  db: Pick<PrismaClient, "$transaction">,
  userId: string,
  name?: string,
): Promise<Hub> {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
    const existing = await hubForNewWork(tx, userId);
    if (existing) return existing;
    const person = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    const hub = await tx.hub.create({
      data: {
        ownerUserId: userId,
        handle: await freeHandle(tx, person.username, userId),
        name: name ?? hubName(person.name, person.username),
      },
    });
    await tx.user.update({ where: { id: userId }, data: { currentHubId: hub.id } });
    return hub;
  });
}
