import { randomUUID } from "node:crypto";
import type { OperationAction, TeamRole } from "@ntumie/types";
import request from "supertest";
import type { App } from "supertest/types";
import type { PrismaService } from "../../src/database/prisma.service";
import { signIn, withSession } from "./sign-in";

/**
 * Test-only: puts someone on the service's team (production roles come from accepted invitations).
 * There is one admin, so giving the admin's role takes it from whoever held it in an earlier test.
 */
export async function joinTeam(
  prisma: Pick<PrismaService, "teamMember" | "user">,
  userId: string,
  role: TeamRole,
) {
  if (role === "admin") await prisma.teamMember.deleteMany({ where: { role: "admin" } });
  await prisma.teamMember.upsert({
    where: { userId },
    create: { userId, role },
    update: { role },
  });
  await prisma.user.update({
    where: { id: userId },
    data: { operationsVersion: { increment: 1 } },
  });
}

/** A service admin whose commands take the real path (sessions, invitations and proofs revoked). */
export async function serviceAdmin(server: App, prisma: PrismaService) {
  const email = `admin-${randomUUID()}@example.com`;
  const signedIn = await signIn(server, { email, name: "admin" }, { authenticator: true });
  await joinTeam(prisma, signedIn.id, "admin");
  return async (action: OperationAction, targetId: string) => {
    const version = action.startsWith("collection.")
      ? ((await prisma.collectionHold.findUnique({ where: { collectionId: targetId } }))?.version ??
        0)
      : (await prisma.user.findUniqueOrThrow({ where: { id: targetId } })).operationsVersion;
    await request(server)
      .post("/api/v1/operations/commands")
      .set(withSession(signedIn.token))
      .send({
        action,
        targetId,
        version,
        reason: "Asked for by the test",
        operationId: randomUUID(),
      })
      .expect(201);
  };
}
