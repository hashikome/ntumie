import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { NotificationView, OperationAction, WhatsNewItem } from "@ntumie/types";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { joinTeam } from "./fixtures/operator";
import { signIn } from "./fixtures/sign-in";

// Notifications are events, written with what caused them: each person reads their own, drawn
// when read, and loses a notice about something they can no longer read.
describe("Notifications (HTTP)", () => {
  let app: INestApplication, prisma: PrismaService;
  type Actor = { id: string; cookie: string; email: string };
  let owner: Actor, reader: Actor, other: Actor, admin: Actor;
  const origin = process.env.API_PUBLIC_ORIGIN ?? "http://localhost:4004";
  const server = () => app.getHttpServer();
  async function login(name: string): Promise<Actor> {
    const email = `notify-${name}-${randomUUID()}@example.com`;
    const r = await signIn(server(), { email, name }, { plan: "premium", authenticator: true });
    return { id: r.id, cookie: `session=${r.token}`, email };
  }
  const as = (method: "get" | "post" | "put" | "patch" | "delete", path: string, actor?: Actor) => {
    const r = request(server())[method](path).set("Origin", origin);
    return actor ? r.set("Cookie", actor.cookie) : r;
  };
  const list = async (actor: Actor) =>
    (await as("get", "/api/v1/notifications", actor).expect(200)).body.data as NotificationView[];
  const unread = async (actor: Actor) =>
    (await as("get", "/api/v1/session", actor).expect(200)).body.data.unreadNotifications as number;
  const kinds = async (actor: Actor) => (await list(actor)).map((n) => n.kind);
  const whatsNew = async (actor: Actor) =>
    (await as("get", "/api/v1/me/whats-new", actor).expect(200)).body.data as WhatsNewItem[];
  async function collection(actor: Actor, visibility = "public", title = "Seed swaps") {
    const made = await as("post", "/api/v1/collections", actor)
      .send({ title, visibility })
      .expect(201);
    return prisma.collection.findUniqueOrThrow({ where: { id: made.body.data.id } });
  }
  const setVisibility = async (id: string, visibility: string) => {
    const { version } = await prisma.collection.findUniqueOrThrow({ where: { id } });
    await as("patch", `/api/v1/collections/${id}`, owner)
      .send({ visibility, version: Number(version) })
      .expect(200);
  };
  const command = (action: OperationAction, targetId: string, version: number) =>
    as("post", "/api/v1/operations/commands", admin).send({
      action,
      targetId,
      version,
      reason: "Selling fake seeds",
      operationId: randomUUID(),
    });
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    [owner, reader, other, admin] = await Promise.all(
      ["owner", "reader", "other", "admin"].map(login),
    );
    await joinTeam(prisma, admin.id, "admin");
  });
  beforeEach(async () => {
    await prisma.requestBudget.deleteMany();
  });
  afterAll(async () => {
    await app?.close();
  });

  it("tells a hub's subscribers once, the first time a collection is public", async () => {
    const first = await collection(owner);
    await as("put", `/api/v1/hubs/${first.hubId}/subscription`, reader).expect(200);
    // The owner hears of the subscriber once, however often they come back.
    await as("patch", `/api/v1/hubs/${first.hubId}/subscription`, reader).send({ muted: false });
    expect(await kinds(owner)).toEqual(["subscriber"]);
    const draft = await collection(owner, "link", "Bean trials");
    expect(await kinds(reader)).toEqual([]);
    await setVisibility(draft.id, "public");
    await setVisibility(draft.id, "link");
    await setVisibility(draft.id, "public");
    const [published] = await list(reader);
    expect(await kinds(reader)).toEqual(["publish"]);
    expect(published).toMatchObject({
      hub: { id: first.hubId },
      collection: { id: draft.id, title: "Bean trials" },
      actor: null,
      unread: true,
    });
    // Out of sight again, the notice goes from the list and the badge alike.
    expect(await unread(reader)).toBe(1);
    await setVisibility(draft.id, "private");
    expect(await kinds(reader)).toEqual([]);
    expect(await unread(reader)).toBe(0);
    // A muted subscription hears nothing new.
    await as("patch", `/api/v1/hubs/${first.hubId}/subscription`, reader)
      .send({ muted: true })
      .expect(200);
    await collection(owner, "public", "Muted news");
    expect(await kinds(reader)).toEqual([]);
  });

  it("tells a collection's keepers of a question, and a thread of its replies", async () => {
    const c = await collection(owner, "public", "Garden questions");
    const asked = await as("post", `/api/v1/collections/${c.id}/comments`, reader)
      .send({ body: "Which beans climb?" })
      .expect(201);
    const threadId = asked.body.data.id as string;
    const [question] = await list(owner);
    expect(question).toMatchObject({
      kind: "question",
      collection: { id: c.id, title: "Garden questions" },
      threadId,
    });
    expect(question.actor?.userId).toBe(reader.id);
    // The owner answers: the asker hears of a reply to their question; the owner, who wrote, not.
    await as("post", `/api/v1/collections/${c.id}/comments`, owner)
      .send({ body: "Runner beans.", parentId: threadId })
      .expect(201);
    expect((await list(reader))[0]).toMatchObject({ kind: "reply", repliedTo: "your_question" });
    // Someone else joins in: the asker's question, and a discussion the owner is in.
    await as("post", `/api/v1/collections/${c.id}/comments`, other)
      .send({ body: "Peas too.", parentId: threadId })
      .expect(201);
    expect((await list(reader))[0]).toMatchObject({ kind: "reply", repliedTo: "your_question" });
    expect((await list(owner))[0]).toMatchObject({ kind: "reply", repliedTo: "a_discussion" });
    expect(await kinds(other)).not.toContain("reply");
  });

  it("tells keepers of a plain comment as a comment, and its author of a reply as their comment", async () => {
    const keeper = await login("comment-keeper");
    const c = await collection(keeper, "public", "Garden notes");
    const said = await as("post", `/api/v1/collections/${c.id}/comments`, reader)
      .send({ body: "Lovely list." })
      .expect(201);
    expect((await list(keeper))[0]).toMatchObject({ kind: "comment", threadId: said.body.data.id });
    await as("post", `/api/v1/collections/${c.id}/comments`, keeper)
      .send({ body: "Thank you.", parentId: said.body.data.id })
      .expect(201);
    expect((await list(reader))[0]).toMatchObject({ kind: "reply", repliedTo: "your_comment" });
    // A comment doesn't wait for an answer: What's new lists only questions.
    expect((await whatsNew(keeper)).map((item) => item.kind)).not.toContain("question");
  });

  it("tells someone a collection was shared with them, until they can't read it", async () => {
    const c = await collection(owner, "private", "Family recipes");
    await as("post", `/api/v1/collections/${c.id}/shares`, owner)
      .send({ emails: [other.email], role: "contributor" })
      .expect(201);
    const [shared] = await list(other);
    expect(shared).toMatchObject({
      kind: "share",
      role: "contributor",
      collection: { id: c.id, title: "Family recipes" },
    });
    expect(shared.actor?.userId).toBe(owner.id);
    await prisma.collectionShare.deleteMany({ where: { collectionId: c.id } });
    expect(await kinds(other)).not.toContain("share");
  });

  it("counts new notices until Notifications is opened", async () => {
    const fresh = await login("fresh");
    const c = await collection(fresh, "public", "Counted");
    await as("post", `/api/v1/collections/${c.id}/comments`, reader)
      .send({ body: "One?" })
      .expect(201);
    expect(await unread(fresh)).toBe(1);
    await as("post", "/api/v1/notifications/seen", fresh).expect(200);
    expect(await unread(fresh)).toBe(0);
    expect((await list(fresh)).map((n) => n.unread)).toEqual([false]);
  });

  it("tells a hub's runners what the team did, with its reason, and the reporter how it ended", async () => {
    const c = await collection(owner, "public", "Fake seeds");
    await as("post", "/api/v1/reports", reader)
      .send({ kind: "collection", targetId: c.id, reason: "spam" })
      .expect(201);
    await command("collection.hold", c.id, 0).expect(201);
    const [held] = await list(owner);
    expect(held).toMatchObject({
      kind: "collection_held",
      actor: null,
      reason: "Selling fake seeds",
      collection: { id: c.id, title: "Fake seeds" },
    });
    // The reporter reads how it ended, never who on the team ended it.
    const outcome = (await list(reader)).find((n) => n.kind === "report_closed");
    expect(outcome).toMatchObject({
      actor: null,
      report: { status: "held", kind: "collection", title: "Fake seeds", targetId: c.id },
    });
    // Gone private and renamed since: the reporter reads it as the public saw it when held.
    await prisma.collection.update({
      where: { id: c.id },
      data: { visibility: "private", title: "Renamed in private" },
    });
    expect((await list(reader)).find((n) => n.kind === "report_closed")?.report?.title).toBe(
      "Fake seeds",
    ); // Its owner, who reads it, sees it named as it is now.
    expect((await list(owner)).find((n) => n.kind === "collection_held")?.collection?.title).toBe(
      "Renamed in private",
    );
  });

  it("names a reported hub only while the reporter can see it", async () => {
    const held = await login("held-hub");
    const c = await collection(held, "public", "Seed fraud");
    await as("post", "/api/v1/reports", reader)
      .send({ kind: "hub", targetId: c.hubId, reason: "spam" })
      .expect(201);
    await command("hub.hold", c.hubId, 0).expect(201);
    const outcome = (await list(reader)).find(
      (n) => n.kind === "report_closed" && n.report?.kind === "hub",
    );
    expect(outcome?.report).toMatchObject({ status: "held", title: null });
    // Its owner is told what happened to their hub, by its name.
    expect((await list(held)).find((n) => n.kind === "hub_held")?.hub?.id).toBe(c.hubId);
  });

  it("hides a turned-off group from the list and the badge, and mutes a hub from Settings", async () => {
    const keeper = await login("keeper");
    const c = await collection(keeper, "public", "Switches");
    await as("put", `/api/v1/hubs/${c.hubId}/subscription`, reader).expect(200);
    await as("post", `/api/v1/collections/${c.id}/comments`, other)
      .send({ body: "Off?" })
      .expect(201);
    expect(await kinds(keeper)).toEqual(["question", "subscriber"]);
    const settings = (await as("get", "/api/v1/notifications/settings", keeper).expect(200)).body
      .data;
    expect(settings).toMatchObject({ off: [], runsHub: true, hubs: [] });
    await as("patch", "/api/v1/notifications/settings", keeper)
      .send({ off: ["comments", "subscribers"] })
      .expect(200);
    expect(await kinds(keeper)).toEqual([]);
    expect(await unread(keeper)).toBe(0);
    await as("patch", "/api/v1/notifications/settings", keeper)
      .send({ off: ["nonsense"] })
      .expect(400);
    await as("patch", "/api/v1/notifications/settings", keeper).send({ off: [] }).expect(200);
    expect(await kinds(keeper)).toEqual(["question", "subscriber"]);
    // A hub's switch is its subscription's mute; the subscription stays.
    const mine = await as("patch", "/api/v1/notifications/settings", reader)
      .send({ hubs: [{ hubId: c.hubId, muted: true }] })
      .expect(200);
    expect(mine.body.data.hubs).toContainEqual(
      expect.objectContaining({ id: c.hubId, name: expect.any(String), muted: true }),
    );
    expect(mine.body.data.runsHub).toBe(false);
  });

  it("shows What's new: waiting questions first, then the hub's week and subscriptions' news", async () => {
    const keeper = await login("news-keeper");
    const fan = await login("news-fan");
    const c = await collection(keeper, "public", "Seed library");
    expect(await whatsNew(keeper)).toEqual([]);
    const asked = await as("post", `/api/v1/collections/${c.id}/comments`, fan)
      .send({ body: "Do you swap by post?" })
      .expect(201);
    await as("put", `/api/v1/hubs/${c.hubId}/subscription`, fan).expect(200);
    await as("post", `/api/v1/collections/${c.id}/save`, fan).expect(201);
    // Subscribing again counts once; the hub's own save is not a reader's.
    await as("delete", `/api/v1/hubs/${c.hubId}/subscription`, fan).expect(200);
    await as("put", `/api/v1/hubs/${c.hubId}/subscription`, fan).expect(200);
    await as("post", `/api/v1/collections/${c.id}/save`, keeper).expect(201);
    const items = await whatsNew(keeper);
    expect(items[0]).toMatchObject({
      kind: "question",
      threadId: asked.body.data.id,
      body: "Do you swap by post?",
      collection: { id: c.id, title: "Seed library" },
      author: { userId: fan.id },
    });
    // One reader's save is not news: saves show from five, so no one is singled out.
    expect(items.slice(1).map((item) => item.kind)).toEqual(["subscribers"]);
    expect(items[1]).toMatchObject({ count: 1 });
    const savers = await Promise.all(["s1", "s2", "s3", "s4"].map((name) => login(`news-${name}`)));
    for (const saver of savers)
      await as("post", `/api/v1/collections/${c.id}/save`, saver).expect(201);
    // A contributor of the collection saving it is not a reader either.
    const helper = await login("news-contributor");
    await prisma.collectionShare.create({
      data: { collectionId: c.id, userId: helper.id, role: "contributor" },
    });
    await as("post", `/api/v1/collections/${c.id}/save`, helper).expect(201);
    expect((await whatsNew(keeper)).find((item) => item.kind === "saves")).toMatchObject({
      count: 5,
      collection: { id: c.id },
    });
    // Making a reader who saved a contributor later moves no count: whose save it is was decided
    // when it was made, so a count never tells whether someone saved.
    await prisma.collectionShare.create({
      data: { collectionId: c.id, userId: savers[0].id, role: "contributor" },
    });
    expect((await whatsNew(keeper)).find((item) => item.kind === "saves")).toMatchObject({
      count: 5,
    });
    // The asker sees nothing of their own question; the collections their subscription published
    // this week are news for them, newest first.
    expect(await whatsNew(fan)).toMatchObject([
      { kind: "published", collection: { id: c.id }, hub: { id: c.hubId } },
    ]);
    const fresh = await collection(keeper, "public", "Bean trials");
    const news = await whatsNew(fan);
    expect(news.map((item) => item.kind === "published" && item.collection.id)).toEqual([
      fresh.id,
      c.id,
    ]);
    // A held collection drops out, and a muted subscription brings nothing.
    await command("collection.hold", fresh.id, 0).expect(201);
    expect(
      (await whatsNew(fan)).map((item) => item.kind === "published" && item.collection.id),
    ).toEqual([c.id]);
    await as("patch", `/api/v1/hubs/${c.hubId}/subscription`, fan)
      .send({ muted: true })
      .expect(200);
    expect(await whatsNew(fan)).toEqual([]);
    // An accepted answer ends the wait.
    const answer = await as("post", `/api/v1/collections/${c.id}/comments`, keeper)
      .send({ body: "Yes.", parentId: asked.body.data.id })
      .expect(201);
    await as("post", `/api/v1/comments/${answer.body.data.id}/accept`, keeper).expect(200);
    expect((await whatsNew(keeper)).map((item) => item.kind)).not.toContain("question");
    await request(server()).get("/api/v1/me/whats-new").expect(401);
  });

  it("requires a session, and goes with a deleted account", async () => {
    await request(server()).get("/api/v1/notifications").expect(401);
    await request(server()).post("/api/v1/notifications/seen").expect(401);
    await as("get", "/api/v1/notifications?cursor=nonsense", owner).expect(400);
    const leaving = await login("leaving");
    const c = await collection(owner, "public", "Goodbye");
    await as("post", `/api/v1/collections/${c.id}/comments`, leaving)
      .send({ body: "Bye?" })
      .expect(201);
    expect(await prisma.notification.count({ where: { actorUserId: leaving.id } })).toBe(1);
    await prisma.user.delete({ where: { id: leaving.id } });
    expect(await prisma.notification.count({ where: { actorUserId: leaving.id } })).toBe(0);
  });
});
