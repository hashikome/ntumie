// Called only inside the ownership mutation's authority transaction.
import type { Prisma } from "../../generated/prisma/client";
import { nameFromHandle } from "../users/account-onboarding";
import { isReservedHandle } from "./handle";

// A first hub is named "<First>'s collections" (prototype save.js), editable at once (ADR-0069).
export function hubName(displayName: string, username: string) {
  const suffix = "'s collections";
  const first = (displayName.trim() || nameFromHandle(username)).split(/\s+/)[0];
  // A hub name holds 255 characters; a long one-word name is cut to fit (by code point).
  return `${[...first].slice(0, 255 - suffix.length).join("")}${suffix}`;
}

export async function ensurePersonalHub(
  db: Pick<Prisma.TransactionClient, "hub" | "user" | "hubHandleReservation">,
  userId: string,
  name?: string,
) {
  const existing = await db.hub.findUnique({ where: { ownerUserId: userId } });
  if (existing) return existing;
  const person = await db.user.findUniqueOrThrow({ where: { id: userId } });
  for (let attempt = 0; attempt < 100; attempt++) {
    const handle = attempt
      ? `${person.username.slice(0, 55).replace(/-+$/, "")}-${attempt + 1}`
      : person.username;
    if (
      isReservedHandle(handle) ||
      (await db.hubHandleReservation.findUnique({ where: { handle } }))
    )
      continue;
    return db.hub.create({
      data: {
        ownerUserId: userId,
        handle,
        name: name ?? hubName(person.name, person.username),
      },
    });
  }
  throw new Error("Could not derive a unique hub handle");
}
