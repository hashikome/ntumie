import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { OperationAction, OperatorHub } from "@ntumie/types";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { officialIds } from "../src/operations/official-guides";
import { ensureOfficialHub } from "../src/operations/official-hub";
import { joinTeam } from "./fixtures/operator";
import { signIn } from "./fixtures/sign-in";

// Manage › Hubs: find a hub, hold and release it (managers and the admin). A held hub is out of
// sight for everyone outside it and takes no one new. A held hub the admin hands to one of its
// people, or closes (out of sight for its people too, deleted after 30 days) and reopens.
describe("Manage › Hubs (HTTP)", () => {
  let app: INestApplication, prisma: PrismaService;
  type Actor = { id: string; cookie: string };
  let admin: Actor, manager: Actor, moderator: Actor, owner: Actor, reader: Actor;
  const origin = process.env.API_PUBLIC_ORIGIN ?? "http://localhost:4004";
  const server = () => app.getHttpServer();
  async function login(name: string): Promise<Actor> {
    const r = await signIn(
      server(),
      { email: `hubops-${name}-${randomUUID()}@example.com`, name },
      { plan: "premium", authenticator: true },
    );
    return { id: r.id, cookie: `session=${r.token}` };
  }
  const as = (method: "get" | "post" | "patch", path: string, actor: Actor) =>
    request(server())[method](path).set("Cookie", actor.cookie).set("Origin", origin);
  const command = (
    action: OperationAction,
    targetId: string,
    version: number,
    actor = admin,
    toUserId?: string,
  ) =>
    as("post", "/api/v1/operations/commands", actor).send({
      action,
      targetId,
      version,
      reason: "Impersonating a seed company",
      operationId: randomUUID(),
      ...(toUserId ? { toUserId } : {}),
    });
  const hubOf = async (id: string, actor = admin) =>
    (await as("get", `/api/v1/operations/hubs/${id}`, actor).expect(200)).body.data as OperatorHub;
  async function startHub(actor: Actor) {
    const made = await as("post", "/api/v1/collections", actor)
      .send({ title: "Seed swaps", visibility: "public" })
      .expect(201);
    const c = await prisma.collection.findUniqueOrThrow({ where: { id: made.body.data.id } });
    return { hubId: c.hubId, collectionId: c.id };
  }
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    [admin, manager, moderator, owner, reader] = await Promise.all(
      ["admin", "manager", "moderator", "owner", "reader"].map(login),
    );
    await joinTeam(prisma, admin.id, "admin");
    await joinTeam(prisma, manager.id, "manager");
    await joinTeam(prisma, moderator.id, "moderator");
  });
  beforeEach(async () => {
    await prisma.requestBudget.deleteMany();
  });
  afterAll(async () => {
    await app?.close();
  });

  it("finds a hub by ID, handle or owner, for managers and the admin only", async () => {
    const { hubId } = await startHub(owner);
    const hub = await prisma.hub.findUniqueOrThrow({ where: { id: hubId } });
    for (const q of [hubId, `hub-${hubId}`, `@${hub.handle}`, "owner"]) {
      const found = (
        await as("get", `/api/v1/operations/hubs?${new URLSearchParams({ q })}`, manager).expect(
          200,
        )
      ).body.data as OperatorHub[];
      expect(found.map((h) => h.id)).toContain(hubId);
    }
    // Status: public now, so Public lists it and Held doesn't; meta counts every hub and the matches.
    const inState = async (state: string) =>
      await as(
        "get",
        `/api/v1/operations/hubs?${new URLSearchParams({ q: hubId, state })}`,
        manager,
      ).expect(200);
    const listed = await inState("public");
    expect(listed.body.data.map((h: OperatorHub) => h.id)).toEqual([hubId]);
    expect(listed.body.meta).toMatchObject({ matching: 1 });
    expect(listed.body.meta.total).toBeGreaterThanOrEqual(1);
    expect((await inState("held")).body.data).toEqual([]);
    expect((await inState("closed")).body.data).toEqual([]);
    await as("get", "/api/v1/operations/hubs?state=gone", manager).expect(400);
    const one = await hubOf(hubId, manager);
    expect(one).toMatchObject({
      name: hub.name,
      handle: hub.handle,
      publicCollections: 1,
      hold: null,
      availableActions: ["hub.hold"],
      version: 0,
    });
    expect((await hubOf(hubId)).availableActions).toEqual(["hub.hold"]);
    // A moderator has no hub commands, even one that would change nothing.
    await command("hub.release", hubId, 0, moderator).expect(403);
    await as("get", "/api/v1/operations/hubs", moderator).expect(403);
    await as("get", `/api/v1/operations/hubs/${hubId}`, reader).expect(403);
  });

  it("offers nothing on the ntumie. hub, which moves only with the admin's account", async () => {
    expect(["created", "present"]).toContain(await ensureOfficialHub(prisma, origin));
    const official = await hubOf(officialIds.hub);
    expect(official.availableActions).toEqual([]);
    await command("hub.hold", official.id, official.version).expect(403);
  });

  it("holds a hub out of sight for everyone outside it, then releases it", async () => {
    const owner = await login("held-owner");
    const { hubId, collectionId } = await startHub(owner);
    const held = await command("hub.hold", hubId, 0, manager).expect(201);
    expect(held.body.data).toMatchObject({ state: "held", version: 1 });
    // A reader, and the public, find neither the hub nor its collections.
    await as("get", `/api/v1/hubs/${hubId}`, reader).expect(404);
    await request(server()).get(`/api/v1/collections/${collectionId}`).expect(404);
    // Its people see it, with the reason, and can't open it wider.
    const page = await as("get", `/api/v1/hubs/${hubId}`, owner).expect(200);
    expect(page.body.data.state.held).toEqual({ reason: "Impersonating a seed company" });
    const mine = await as("get", `/api/v1/collections/${collectionId}`, owner).expect(200);
    expect(mine.body.data.restriction.reason).toBe("Impersonating a seed company");
    await as("patch", `/api/v1/collections/${collectionId}`, owner)
      .send({ visibility: "link", version: mine.body.data.version })
      .expect(403);
    await as("post", `/api/v1/hubs/${hubId}/invitations`, owner)
      .send({ email: `new-${randomUUID()}@example.com`, role: "editor" })
      .expect(403);
    expect((await hubOf(hubId)).hold).toMatchObject({ reason: "Impersonating a seed company" });
    // A stale version is refused; the current one releases it.
    await command("hub.release", hubId, 0, manager).expect(409);
    await command("hub.release", hubId, 1, manager).expect(201);
    await as("get", `/api/v1/hubs/${hubId}`, reader).expect(200);
    const audit = await prisma.auditLog.findMany({
      where: { hubId, action: { in: ["hub.hold", "hub.release"] } },
      orderBy: { createdAt: "asc" },
    });
    expect(audit.map((a) => [a.action, a.category, a.actorUserId])).toEqual([
      ["hub.hold", "operation", manager.id],
      ["hub.release", "operation", manager.id],
    ]);
  });

  it("hands a held hub to one of its people; the old owner leaves it", async () => {
    const owner = await login("handed-owner");
    const editor = await login("handed-editor");
    const { hubId } = await startHub(owner);
    await command("hub.hold", hubId, 0, manager).expect(201);
    expect((await hubOf(hubId, manager)).availableActions).toEqual(["hub.release"]);
    expect((await hubOf(hubId)).availableActions).toEqual([
      "hub.release",
      "hub.hand_over",
      "hub.close",
    ]);
    // Only the admin hands over, and only to someone in the hub.
    await command("hub.hand_over", hubId, 1, manager, editor.id).expect(403);
    await command("hub.hand_over", hubId, 1, admin, reader.id).expect(400);
    await prisma.hubMember.create({ data: { hubId, userId: editor.id, role: "editor" } });
    const hub = await hubOf(hubId);
    expect(hub.members).toMatchObject([{ id: editor.id, role: "editor" }]);
    const handed = await command("hub.hand_over", hubId, 1, admin, editor.id).expect(201);
    expect(handed.body.data).toMatchObject({ state: editor.id, version: 2 });
    const after = await hubOf(hubId);
    expect(after.owner.id).toBe(editor.id);
    expect(after.members).toEqual([]);
    expect(after.hold).not.toBeNull();
    // The new owner has it, still held; the old one has no way in.
    expect(
      (await as("get", `/api/v1/hubs/${hubId}`, editor).expect(200)).body.data.state.held,
    ).toEqual({ reason: "Impersonating a seed company" });
    await as("get", `/api/v1/hubs/${hubId}`, owner).expect(404);
    const row = await prisma.auditLog.findFirstOrThrow({
      where: { hubId, action: "hub.hand_over" },
    });
    expect([row.beforeState, row.afterState, row.targetUserId]).toEqual([
      owner.id,
      editor.id,
      editor.id,
    ]);
  });

  it("closes a held hub out of sight for everyone, its owner included, and reopens it", async () => {
    const owner = await login("closed-owner");
    const { hubId, collectionId } = await startHub(owner);
    await command("hub.hold", hubId, 0, manager).expect(201);
    // Closing is the admin's alone: a manager is refused, and the refusal is audited.
    await command("hub.close", hubId, 1, manager).expect(403);
    const closed = await command("hub.close", hubId, 1).expect(201);
    expect(closed.body.data).toMatchObject({ state: "closed", version: 2 });
    const hub = await hubOf(hubId);
    expect(hub.closed).toEqual({ by: expect.any(String), reason: "Impersonating a seed company" });
    expect(hub.availableActions).toEqual(["hub.reopen"]);
    expect(new Date(hub.deleteAfter ?? 0).getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    expect((await hubOf(hubId, manager)).availableActions).toEqual([]);
    // Its owner can't open it, its collection or restore it.
    await as("get", `/api/v1/hubs/${hubId}`, owner).expect(404);
    await as("get", `/api/v1/collections/${collectionId}`, owner).expect(404);
    const session = (await as("get", "/api/v1/session", owner).expect(200)).body.data;
    expect(session.hubs.map((h: { id: string }) => h.id)).not.toContain(hubId);
    expect(session.currentHubId).not.toBe(hubId);
    // A stale version is refused; reopened, it's back for its owner and still held.
    await command("hub.reopen", hubId, 1).expect(409);
    await command("hub.reopen", hubId, 2).expect(201);
    const back = await as("get", `/api/v1/hubs/${hubId}`, owner).expect(200);
    expect(back.body.data.state.held).toEqual({ reason: "Impersonating a seed company" });
    await as("get", `/api/v1/hubs/${hubId}`, reader).expect(404);
    expect((await hubOf(hubId)).availableActions).toContain("hub.close");
  });

  it("reopens a closed hub only while its owner's account is active", async () => {
    const owner = await login("leaving-owner");
    const { hubId } = await startHub(owner);
    await command("hub.hold", hubId, 0, manager).expect(201);
    await command("hub.close", hubId, 1).expect(201);
    // Closed, it no longer stops its owner leaving; reopened then, the deletion would take it.
    await prisma.user.update({
      where: { id: owner.id },
      data: {
        accountState: "inactive",
        selfDeactivated: true,
        deletionScheduledFor: new Date(Date.now() + 30 * 86_400_000),
      },
    });
    await command("hub.reopen", hubId, 2, manager).expect(403);
    await command("hub.reopen", hubId, 2).expect(409);
    expect((await hubOf(hubId)).closed).not.toBeNull();
    await prisma.user.update({
      where: { id: owner.id },
      data: { accountState: "active", selfDeactivated: false, deletionScheduledFor: null },
    });
    await command("hub.reopen", hubId, 2).expect(201);
  });
});
