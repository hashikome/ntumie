import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { createHmac, randomUUID } from "node:crypto";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { AuditLogEntry } from "@ntumie/types";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { joinTeam } from "./fixtures/operator";
import { signIn, signInHubOwner } from "./fixtures/sign-in";

// The Audit log's team events: each role reads its own part of the team's log; the team's sign-ins
// are the admin's alone; an owner reads what the team did to their hub and collections, and anyone
// what it did to their account, as the Ntumie team's; a team action keeps a rough country only.
describe("The team's events in the Audit log (HTTP)", () => {
  let app: INestApplication, prisma: PrismaService;
  type Actor = { id: string; cookie: string; username: string };
  let admin: Actor, manager: Actor, moderator: Actor, owner: Actor, person: Actor;
  let collectionId: string, hubId: string;
  const origin = process.env.API_PUBLIC_ORIGIN ?? "http://localhost:4004";
  const previous = process.env.WEB_SOURCE_SECRET;
  const secret = "synthetic-team-audit-secret-with-32-characters";
  // The web's server's signed source: only a request that came through it may carry a country.
  const throughWeb = () => {
    const payload = Buffer.from(JSON.stringify([1, "192.0.2.7", Date.now()])).toString("base64url");
    return `${payload}.${createHmac("sha256", secret).update(`web-form-source:${payload}`).digest("base64url")}`;
  };
  const server = () => app.getHttpServer();
  async function login(name: string, hub = false): Promise<Actor> {
    const r = await (hub ? signInHubOwner : signIn)(
      server(),
      { email: `team-audit-${name}-${randomUUID()}@example.com`, name },
      { plan: "premium", authenticator: true },
    );
    const { username } = await prisma.user.findUniqueOrThrow({ where: { id: r.id } });
    return { id: r.id, cookie: `session=${r.token}`, username };
  }
  const as = (method: "get" | "post", path: string, actor: Actor) =>
    request(server())[method](path).set("Cookie", actor.cookie).set("Origin", origin);
  const log = async (actor: Actor, query = "") =>
    (await as("get", `/api/v1/manage/audit?limit=100${query}`, actor).expect(200)).body
      .data as AuditLogEntry[];

  beforeAll(async () => {
    process.env.WEB_SOURCE_SECRET = secret;
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    [admin, manager, moderator, person] = await Promise.all(
      ["admin", "manager", "moderator", "person"].map((n) => login(n)),
    );
    owner = await login("owner", true);
    await joinTeam(prisma, admin.id, "admin");
    await joinTeam(prisma, manager.id, "manager");
    await joinTeam(prisma, moderator.id, "moderator");
    const made = await as("post", "/api/v1/collections", owner)
      .send({ title: "Seed swaps", visibility: "public" })
      .expect(201);
    collectionId = made.body.data.id;
    hubId = (await prisma.collection.findUniqueOrThrow({ where: { id: collectionId } })).hubId;
    // The moderator holds the owner's collection, from Tanzania as Cloudflare reports it.
    await as("post", "/api/v1/operations/commands", moderator)
      .set("x-visitor-country", "TZ")
      .set("x-web-form-source", throughWeb())
      .send({
        action: "collection.hold",
        targetId: collectionId,
        version: 0,
        reason: "Selling fake seeds",
        operationId: randomUUID(),
      })
      .expect(201);
    // A manager suspended the person (recorded directly: a suspension would end their session).
    await prisma.auditLog.create({
      data: {
        category: "operation",
        action: "account.suspend",
        actorUserId: manager.id,
        targetUserId: person.id,
        reason: "Spam",
        outcome: "success",
        beforeState: "active",
        afterState: "suspended",
        country: "KE",
      },
    });
  });
  beforeEach(async () => {
    await prisma.requestBudget.deleteMany();
  });
  afterAll(async () => {
    await app?.close();
    if (previous === undefined) delete process.env.WEB_SOURCE_SECRET;
    else process.env.WEB_SOURCE_SECRET = previous;
  });

  it("keeps a team action's country, never an address", async () => {
    const row = await prisma.auditLog.findFirstOrThrow({
      where: { action: "collection.hold", collectionId },
    });
    expect(row.country).toBe("TZ");
    const asManager = (await log(manager, `&targetId=${collectionId}`)).find(
      (e) => e.action === "collection.hold",
    );
    expect(asManager).toMatchObject({ actorUsername: moderator.username, country: "TZ" });
    // Straight to the API, a country the caller set is dropped.
    const other = await as("post", "/api/v1/collections", owner)
      .send({ title: "Seed bank", visibility: "public" })
      .expect(201);
    await as("post", "/api/v1/operations/commands", moderator)
      .set("x-visitor-country", "FR")
      .send({
        action: "collection.hold",
        targetId: other.body.data.id,
        version: 0,
        reason: "Selling fake seeds",
        operationId: randomUUID(),
      })
      .expect(201);
    const direct = await prisma.auditLog.findFirstOrThrow({
      where: { action: "collection.hold", collectionId: other.body.data.id },
    });
    expect(direct.country).toBeNull();
  });

  it("reads each role's part of the team's log", async () => {
    const hold = (e: AuditLogEntry) =>
      e.action === "collection.hold" && e.collectionId === collectionId;
    const suspend = (e: AuditLogEntry) =>
      e.action === "account.suspend" && e.targetUserId === person.id;
    // A moderator: holds, with who did them; never the accounts.
    const forModerator = await log(moderator);
    expect(forModerator.find(hold)).toMatchObject({ byTeam: false, actorUserId: moderator.id });
    expect(forModerator.some(suspend)).toBe(false);
    // A manager and the admin read both, with who did them.
    for (const reader of [manager, admin]) {
      const events = await log(reader);
      expect(events.find(hold)?.actorUserId).toBe(moderator.id);
      expect(events.find(suspend)?.actorUserId).toBe(manager.id);
    }
  });

  it("names the hub a team event acted on, never a collection's title", async () => {
    const hub = await prisma.hub.findUniqueOrThrow({ where: { id: hubId } });
    const held = await prisma.auditLog.create({
      data: {
        category: "operation",
        action: "hub.hold",
        actorUserId: admin.id,
        hubId,
        reason: "Spam",
        outcome: "success",
      },
    });
    const events = await log(admin);
    // The audit log is never edited; this test's row goes only so later counts stay theirs.
    await prisma.$executeRaw`DELETE FROM audit_logs WHERE id = ${held.id}::uuid`;
    expect(events.find((e) => e.action === "hub.hold" && e.hubId === hubId)?.hubName).toBe(
      hub.name,
    );
    // A collection's title stays out of the team's log, public or not (ADR-0024).
    expect(
      events.find((e) => e.action === "collection.hold" && e.collectionId === collectionId)
        ?.collectionTitle,
    ).toBeNull();
  });

  it("shows the team's actions on what's yours as the Ntumie team's", async () => {
    const forOwner = await log(owner);
    const held = forOwner.find(
      (e) => e.action === "collection.hold" && e.collectionId === collectionId,
    );
    expect(held).toMatchObject({
      byTeam: true,
      actorUserId: null,
      actorUsername: null,
      country: null,
      reason: "Selling fake seeds",
      collectionTitle: "Seed swaps",
      hubId,
    });
    expect(forOwner.some((e) => e.action === "account.suspend")).toBe(false);
    expect(JSON.stringify(forOwner)).not.toContain(moderator.id);
    // Who on the team acted can't be found by searching for them either.
    expect(await log(owner, `&q=${moderator.username}`)).toEqual([]);
    expect(await log(owner, `&actor=${moderator.id}`)).toEqual([]);
    expect((await log(owner, "&q=ntumie team")).map((e) => e.id)).toContain(String(held?.id));
    // The suspended person reads their suspension, by the team.
    const forPerson = await log(person);
    expect(forPerson.find((e) => e.action === "account.suspend")).toMatchObject({
      byTeam: true,
      actorUserId: null,
      reason: "Spam",
    });
    expect(forPerson.some((e) => e.action === "collection.hold")).toBe(false);
  });

  it("keeps the team's sign-ins for the admin, and each person's own", async () => {
    const signIns = (events: AuditLogEntry[]) =>
      new Set(events.filter((e) => e.kind === "signin").map((e) => e.actorUserId));
    const forAdmin = signIns(await log(admin, "&kind=signin"));
    expect(forAdmin.has(moderator.id)).toBe(true);
    expect(forAdmin.has(owner.id)).toBe(false);
    const forModerator = signIns(await log(moderator, "&kind=signin"));
    expect([...forModerator]).toEqual([moderator.id]);
    const forManager = signIns(await log(manager, "&kind=signin"));
    expect([...forManager]).toEqual([manager.id]);
  });

  it("tells a hub's owner and managers of a hold on it, never its editors or a refused try", async () => {
    const [hubManager, editor] = await Promise.all([login("hub-manager"), login("editor")]);
    await prisma.hubMember.createMany({
      data: [
        { hubId, userId: hubManager.id, role: "manager" },
        { hubId, userId: editor.id, role: "editor" },
      ],
    });
    await prisma.user.updateMany({
      where: { id: { in: [hubManager.id, editor.id] } },
      data: { currentHubId: hubId },
    });
    // A refused try on the hub stays in the team's log.
    await prisma.auditLog.create({
      data: {
        category: "operation",
        action: "hub.hold",
        actorUserId: moderator.id,
        hubId,
        outcome: "denied",
      },
    });
    const version = (await prisma.hubHold.findUnique({ where: { hubId } }))?.version ?? 0;
    await as("post", "/api/v1/operations/commands", admin)
      .send({
        action: "hub.hold",
        targetId: hubId,
        version,
        reason: "Selling fake seeds",
        operationId: randomUUID(),
      })
      .expect(201);
    const holds = (events: AuditLogEntry[]) =>
      events.filter((e) => e.action === "hub.hold" && e.hubId === hubId);
    for (const reader of [owner, hubManager]) {
      const seen = holds(await log(reader));
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({ byTeam: true, actorUserId: null, outcome: "success" });
    }
    expect(holds(await log(editor))).toEqual([]);
  });

  it("tells an owner of the team's actions on every hub they run, a closed one too", async () => {
    const closedOwner = await login("closed-owner", true);
    const closed = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: closedOwner.id } });
    await prisma.auditLog.create({
      data: {
        category: "operation",
        action: "hub.close",
        actorUserId: admin.id,
        hubId: closed.id,
        reason: "Selling fake seeds",
        outcome: "success",
      },
    });
    // Closed, so never their current hub again.
    await prisma.hub.update({
      where: { id: closed.id },
      data: { deletedAt: new Date(), deleteAfter: new Date(Date.now() + 30 * 86_400_000) },
    });
    await prisma.user.update({ where: { id: closedOwner.id }, data: { currentHubId: null } });
    const seen = (await log(closedOwner)).filter(
      (e) => e.action === "hub.close" && e.hubId === closed.id,
    );
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ byTeam: true, actorUserId: null });
  });
});
