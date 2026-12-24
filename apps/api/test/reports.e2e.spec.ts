import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type {
  OperationAction,
  OperatorHub,
  OperatorReportGroup,
  ReportKind,
  ReportsView,
} from "@ntumie/types";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { officialIds } from "../src/operations/official-guides";
import { ensureOfficialHub } from "../src/operations/official-hub";
import { joinTeam } from "./fixtures/operator";
import { signIn } from "./fixtures/sign-in";

// Reports: readers report what anyone can read (a collection, a hub, a comment); the team works
// them in Manage › Reports, all reports on one thing at once, and a hold placed in Hubs or Holds
// closes the reports it answers.
describe("Reports (HTTP)", () => {
  let app: INestApplication, prisma: PrismaService;
  type Actor = { id: string; cookie: string };
  let admin: Actor, manager: Actor, moderator: Actor, owner: Actor, reader: Actor, other: Actor;
  const origin = process.env.API_PUBLIC_ORIGIN ?? "http://localhost:4004";
  const server = () => app.getHttpServer();
  async function login(name: string): Promise<Actor> {
    const r = await signIn(
      server(),
      { email: `reports-${name}-${randomUUID()}@example.com`, name },
      { plan: "premium", authenticator: true },
    );
    return { id: r.id, cookie: `session=${r.token}` };
  }
  const as = (method: "get" | "post", path: string, actor: Actor) =>
    request(server())[method](path).set("Cookie", actor.cookie).set("Origin", origin);
  const report = (actor: Actor, kind: ReportKind, targetId: string, reason = "spam") =>
    as("post", "/api/v1/reports", actor).send({ kind, targetId, reason, details: "Fake seeds" });
  const command = (action: OperationAction, targetId: string, version: number, actor = admin) =>
    as("post", "/api/v1/operations/commands", actor).send({
      action,
      targetId,
      version,
      reason: "Selling fake seeds",
      operationId: randomUUID(),
    });
  const reports = async (actor = admin) =>
    (await as("get", "/api/v1/operations/reports", actor).expect(200)).body.data as ReportsView;
  const groupOf = async (targetId: string, actor = admin) => {
    const view = await reports(actor);
    return [...view.open, ...view.done].find((g) => g.targetId === targetId) as OperatorReportGroup;
  };
  async function collection(actor: Actor, visibility = "public") {
    const made = await as("post", "/api/v1/collections", actor)
      .send({ title: "Seed swaps", visibility })
      .expect(201);
    return prisma.collection.findUniqueOrThrow({ where: { id: made.body.data.id } });
  }
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    [admin, manager, moderator, owner, reader, other] = await Promise.all(
      ["admin", "manager", "moderator", "owner", "reader", "other"].map(login),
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

  it("takes one waiting report per reader on what anyone can read, and nothing else", async () => {
    const c = await collection(owner);
    const sent = await report(reader, "collection", c.id).expect(201);
    expect(sent.body.data.status).toBe("sent");
    // Again, it says it's waiting, and adds nothing.
    const again = await report(reader, "collection", c.id, "harmful").expect(201);
    expect(again.body.data).toMatchObject({
      status: "waiting",
      reportedAt: sent.body.data.reportedAt,
    });
    expect(await prisma.report.count({ where: { collectionId: c.id } })).toBe(1);
    // Signed out, private, unknown, or the product's own hub: nothing to report.
    await request(server())
      .post("/api/v1/reports")
      .set("Origin", origin)
      .send({ kind: "collection", targetId: c.id, reason: "spam" })
      .expect(401);
    const hidden = await collection(owner, "private");
    await report(reader, "collection", hidden.id).expect(404);
    await report(reader, "hub", randomUUID()).expect(404);
    await report(reader, "collection", c.id, "rude").expect(400);
    expect(["created", "present"]).toContain(await ensureOfficialHub(prisma, origin));
    await report(reader, "hub", officialIds.hub).expect(403);
    // The reader view says who may report it: not those who keep it.
    const asReader = await as("get", `/api/v1/collections/${c.id}`, reader).expect(200);
    expect(asReader.body.data.reportable).toBe(true);
    const asOwner = await as("get", `/api/v1/collections/${c.id}`, owner).expect(200);
    expect(asOwner.body.data.reportable).toBe(false);
    // Nor can they report it, or their hub; nor a reader their own comment.
    await report(owner, "collection", c.id).expect(403);
    await report(owner, "hub", c.hubId).expect(403);
    const own = await prisma.collectionComment.create({
      data: { collectionId: c.id, authorUserId: reader.id, body: "Mine" },
    });
    await report(reader, "comment", own.id).expect(403);
    expect(await prisma.report.count({ where: { reporterUserId: owner.id } })).toBe(0);
  });

  it("tells a reader what they already reported, while it waits, and no one else", async () => {
    const c = await collection(owner);
    const said = await prisma.collectionComment.create({
      data: { collectionId: c.id, authorUserId: owner.id, body: "Buy my seeds" },
    });
    const sent = (await report(reader, "collection", c.id).expect(201)).body.data.reportedAt;
    await report(reader, "hub", c.hubId).expect(201);
    await report(reader, "comment", said.id).expect(201);
    const read = async (actor: Actor) => ({
      collection: (await as("get", `/api/v1/collections/${c.id}`, actor).expect(200)).body.data,
      hub: (await as("get", `/api/v1/hubs/${c.hubId}`, actor).expect(200)).body.data,
      comments: (await as("get", `/api/v1/collections/${c.id}/comments`, actor).expect(200)).body
        .data.comments as { id: string; reportedAt: string | null }[],
    });
    const mine = await read(reader);
    expect(mine.collection.reportedAt).toBe(sent);
    expect(mine.hub.reportedAt).toEqual(expect.any(String));
    expect(mine.comments.find((x) => x.id === said.id)?.reportedAt).toEqual(expect.any(String));
    const theirs = await read(other);
    expect(theirs.collection.reportedAt).toBeNull();
    expect(theirs.hub.reportedAt).toBeNull();
    expect(theirs.comments.find((x) => x.id === said.id)?.reportedAt).toBeNull();
    // Once the team closes the report, Report asks again.
    await prisma.report.updateMany({
      where: { reporterUserId: reader.id, collectionId: c.id, kind: "collection" },
      data: { closedAt: new Date(), status: "dismissed" },
    });
    expect((await read(reader)).collection.reportedAt).toBeNull();
  });

  it("groups a collection's reports, and holding it closes them all", async () => {
    const c = await collection(owner);
    await report(reader, "collection", c.id).expect(201);
    await report(other, "collection", c.id, "harmful").expect(201);
    const group = await groupOf(c.id, moderator);
    expect(group).toMatchObject({
      kind: "collection",
      title: "Seed swaps",
      status: "open",
      version: 2,
      holdVersion: 0,
      availableActions: ["collection.hold", "report.dismiss"],
    });
    expect(group.reports.map((r) => r.reason).sort()).toEqual(["harmful", "spam"]);
    await command("collection.hold", c.id, 0, moderator).expect(201);
    const done = await groupOf(c.id, moderator);
    expect(done).toMatchObject({ status: "held", availableActions: [] });
    expect(done.closedAt).not.toBeNull();
    // Gone private since, its title is no longer the team's to read.
    await prisma.collection.update({ where: { id: c.id }, data: { visibility: "private" } });
    expect((await groupOf(c.id, moderator)).title).toBe("A private collection");
    const audit = await prisma.auditLog.findFirst({
      where: { action: "reports.list", actorUserId: moderator.id },
    });
    expect(audit).not.toBeNull();
    // Recorded, but a routine read: the Audit log leaves it out unless reads are asked for.
    const shown = (await as("get", "/api/v1/manage/audit?limit=100", moderator).expect(200)).body
      .data as { action: string }[];
    expect(shown.map((e) => e.action)).not.toContain("reports.list");
  });

  it("passes a hub's reports from a moderator to a manager to the admin, who holds it", async () => {
    const c = await collection(await login("held-owner"));
    await report(reader, "hub", c.hubId, "impersonation").expect(201);
    const forModerator = await groupOf(c.hubId, moderator);
    expect(forModerator.availableActions).toEqual(["report.dismiss", "report.pass_manager"]);
    // A moderator never holds a hub, from Reports or anywhere.
    await command("hub.hold", c.hubId, 0, moderator).expect(403);
    await command("report.pass_admin", c.hubId, 1, moderator).expect(403);
    await command("report.pass_manager", c.hubId, 1, moderator).expect(201);
    const forManager = await groupOf(c.hubId, manager);
    expect(forManager).toMatchObject({
      status: "manager",
      availableActions: ["hub.hold", "report.dismiss", "report.pass_admin"],
    });
    expect(
      (await as("get", `/api/v1/operations/hubs/${c.hubId}`, manager)).body.data,
    ).toMatchObject({ openReports: 1 } satisfies Partial<OperatorHub>);
    await command("report.pass_admin", c.hubId, 1, manager).expect(201);
    expect((await groupOf(c.hubId)).status).toBe("admin");
    await command("hub.hold", c.hubId, 0).expect(201);
    expect((await groupOf(c.hubId)).status).toBe("held");
    const hold = await prisma.auditLog.findFirst({
      where: { action: "report.pass_admin", actorUserId: manager.id },
    });
    expect(hold?.hubId).toBe(c.hubId);
  });

  it("hides a reported comment for good, and dismisses what breaks no rule", async () => {
    const c = await collection(owner);
    const posted = await as("post", `/api/v1/collections/${c.id}/comments`, other)
      .send({ body: "Buy my seeds at a discount" })
      .expect(201);
    const commentId = posted.body.data.id as string;
    await report(reader, "comment", commentId, "spam").expect(201);
    const group = await groupOf(commentId, moderator);
    expect(group).toMatchObject({ kind: "comment", collectionId: c.id, hubId: c.hubId });
    expect(group.title).toContain("comment on Seed swaps");
    await command("comment.hide", commentId, 0, moderator).expect(409);
    await command("comment.hide", commentId, 1, moderator).expect(201);
    expect((await groupOf(commentId)).status).toBe("hidden");
    // Readers no longer see it; its owner sees it, marked, and can't show it again.
    await as("post", `/api/v1/comments/${commentId}/show`, owner).expect(403);
    const thread = await as("get", `/api/v1/collections/${c.id}/comments`, owner).expect(200);
    expect(thread.body.data.comments[0]).toMatchObject({ state: "hidden", hiddenByTeam: true });
    const forReader = await as("get", `/api/v1/collections/${c.id}/comments`, reader).expect(200);
    expect(forReader.body.data.comments.map((x: { id: string }) => x.id)).not.toContain(commentId);
    // Answered, its author can still delete it: a placeholder for the answer, no longer hidden.
    await prisma.collectionComment.create({
      data: { collectionId: c.id, authorUserId: owner.id, body: "Not here.", parentId: commentId },
    });
    await request(server())
      .delete(`/api/v1/comments/${commentId}`)
      .set("Cookie", other.cookie)
      .set("Origin", origin)
      .expect(200);
    expect(
      await prisma.collectionComment.findUniqueOrThrow({
        where: { id: commentId },
        select: { state: true, hiddenByTeam: true },
      }),
    ).toEqual({ state: "deleted", hiddenByTeam: false });
    // Another collection's reports are dismissed: nothing changes for it.
    const fine = await collection(owner);
    await report(reader, "collection", fine.id, "other").expect(201);
    await command("report.dismiss", fine.id, 1, moderator).expect(201);
    expect((await groupOf(fine.id)).status).toBe("dismissed");
    // A new report on it after it closed waits again.
    await report(reader, "collection", fine.id, "other").expect(201);
    expect((await reports()).open.map((g) => g.targetId)).toContain(fine.id);
  });

  it("never lets a team member work what is their own; another one does", async () => {
    // Reports on the moderator's own collection, and on a comment they wrote in another's.
    const mine = await collection(moderator);
    await report(reader, "collection", mine.id).expect(201);
    const theirs = await collection(owner);
    const posted = await as("post", `/api/v1/collections/${theirs.id}/comments`, moderator)
      .send({ body: "Join my seed swap" })
      .expect(201);
    const commentId = posted.body.data.id as string;
    await report(reader, "comment", commentId).expect(201);
    // Nothing is offered on them, and the API refuses them.
    expect((await groupOf(mine.id, moderator)).availableActions).toEqual([]);
    expect((await groupOf(commentId, moderator)).availableActions).toEqual([]);
    expect((await groupOf(mine.id, manager)).availableActions).toContain("report.dismiss");
    await command("report.dismiss", mine.id, 1, moderator).expect(403);
    await command("collection.hold", mine.id, 0, moderator).expect(403);
    await command("comment.hide", commentId, 1, moderator).expect(403);
    expect(
      await prisma.auditLog.count({
        where: { actorUserId: moderator.id, outcome: "denied", action: "action.denied" },
      }),
    ).toBeGreaterThan(0);
    // Someone else on the team works them.
    await command("report.dismiss", mine.id, 1, manager).expect(201);
    await command("comment.hide", commentId, 1, manager).expect(201);
  });

  it("is the team's only", async () => {
    await as("get", "/api/v1/operations/reports", reader).expect(403);
  });
});
