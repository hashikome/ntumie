import type { Hub, PrismaClient } from "../../generated/prisma/client";
import { nameFromHandle } from "../users/account-onboarding";
import { currentHub } from "./current-hub";
import { isReservedHandle } from "./handle";

// A first hub is named "<First>'s collections" (prototype save.js), editable at once (ADR-0079).
export function hubName(displayName: string, username: string) {
  const suffix = "'s collections";
  const first = (displayName.trim() || nameFromHandle(username)).split(/\s+/)[0];
  // A hub name holds 255 characters; a long one-word name is cut to fit (by code point).
  return `${[...first].slice(0, 255 - suffix.length).join("")}${suffix}`;
}

/**
 * The hub a new collection goes into: the person's current hub, or a first hub made now when they
 * have none (it becomes their current hub). The person's row is locked first, so two first saves
 * at once make one hub.
 */
export function ensurePersonalHub(
  db: Pick<PrismaClient, "$transaction">,
  userId: string,
  name?: string,
): Promise<Hub> {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
    const current = await currentHub(tx, userId);
    if (current) return current;
    const person = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    for (let attempt = 0; attempt < 100; attempt++) {
      const handle = attempt
        ? `${person.username.slice(0, 55).replace(/-+$/, "")}-${attempt + 1}`
        : person.username;
      if (
        isReservedHandle(handle) ||
        (await tx.hubHandleReservation.findUnique({ where: { handle } }))
      )
        continue;
      const hub = await tx.hub.create({
        data: {
          ownerUserId: userId,
          handle,
          name: name ?? hubName(person.name, person.username),
        },
      });
      await tx.user.update({ where: { id: userId }, data: { currentHubId: hub.id } });
      return hub;
    }
    throw new Error("Could not derive a unique hub handle");
  });
}
