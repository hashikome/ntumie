import { expect } from "bun:test";
import type { Prisma } from "../../src/generated/prisma/client";

/** The person's successful sign-ins, in order: `password`, `passkey`, `totp`, or `up` for a new account. */
export async function expectSignIns(
  db: Pick<Prisma.TransactionClient, "auditLog">,
  userId: string,
  methods: string[],
) {
  const events = await db.auditLog.findMany({
    where: {
      category: "authentication",
      outcome: "success",
      AND: [
        { OR: [{ actorUserId: userId }, { targetUserId: userId }] },
        { OR: [{ action: { startsWith: "security.sign_in." } }, { action: "security.sign_up" }] },
      ],
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { action: true, actorKind: true, actorUserId: true, targetUserId: true },
  });
  expect(events).toEqual(
    methods.map((method) => ({
      action: method === "up" ? "security.sign_up" : `security.sign_in.${method}`,
      actorKind: "user",
      actorUserId: userId,
      targetUserId: userId,
    })),
  );
}
