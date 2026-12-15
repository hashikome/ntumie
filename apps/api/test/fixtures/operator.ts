import { randomUUID } from "node:crypto";
import type { OperationAction } from "@ntumie/types";
import request from "supertest";
import type { App } from "supertest/types";
import type { PrismaService } from "../../src/database/prisma.service";
import { signInWithCode } from "./sign-in";

// Test-only fixture. Production role grants require accepted invitations.
export async function changeOperatorGrant(
  prisma: PrismaService,
  input: { userId: string; grant: true; authority: string; version: number },
) {
  await prisma.operatorGrant.create({ data: { userId: input.userId, authority: input.authority } });
  await prisma.user.update({
    where: { id: input.userId },
    data: { operationsVersion: { increment: 1 } },
  });
}

/** A service admin whose commands take the real path (sessions, invitations and proofs revoked). */
export async function serviceAdmin(server: App, prisma: PrismaService) {
  const email = `admin-${randomUUID()}@example.com`;
  const signedIn = await signInWithCode(server, { email, name: "admin" });
  const cookie = (signedIn.headers["set-cookie"] as unknown as string[])
    .map((value) => value.split(";")[0])
    .join("; ");
  await prisma.adminGrant.create({
    data: { userId: signedIn.body.user.id, invitationId: randomUUID() },
  });
  return async (action: OperationAction, targetId: string) => {
    const version = action.startsWith("collection.")
      ? ((await prisma.collectionHold.findUnique({ where: { collectionId: targetId } }))?.version ??
        0)
      : (await prisma.user.findUniqueOrThrow({ where: { id: targetId } })).operationsVersion;
    await request(server)
      .post("/api/v1/operations/commands")
      .set("Cookie", cookie)
      .set("Origin", process.env.BETTER_AUTH_URL ?? "http://localhost:4004")
      .send({
        action,
        targetId,
        version,
        reason: "owner_request",
        operationId: randomUUID(),
      })
      .expect(201);
  };
}
