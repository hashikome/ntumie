import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type {
  AuditLogEntry,
  HubBlockedView,
  HubOverview,
  HubPage,
  HubSubscribers,
  SubscriptionsView,
} from "@ntumie/types";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { signIn } from "./fixtures/sign-in";

// Subscriptions: anyone signed in follows a hub open to everyone, except its own people; muting
// keeps the subscription; the hub's owner and managers see who subscribes and may remove them.
describe("Subscriptions (HTTP)", () => {
  let app: INestApplication, prisma: PrismaService;
  type Actor = { id: string; cookie: string };
  let owner: Actor, reader: Actor, other: Actor;
  let hubId: string, collectionId: string;
  const origin = process.env.API_PUBLIC_ORIGIN ?? "http://localhost:4004";
  const server = () => app.getHttpServer();
  async function login(name: string): Promise<Actor> {
    const r = await signIn(
      server(),
      { email: `subs-${name}-${randomUUID()}@example.com`, name },
      { proved: true },
    );
    return { id: r.id, cookie: `session=${r.token}` };
  }
  const as = (method: "get" | "post" | "put" | "patch" | "delete", path: string, actor?: Actor) => {
    const r = request(server())[method](path).set("Origin", origin);
    return actor ? r.set("Cookie", actor.cookie) : r;
  };
  const page = async (actor?: Actor) =>
    (await as("get", `/api/v1/hubs/${hubId}`, actor).expect(200)).body.data as HubPage;
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    [owner, reader, other] = await Promise.all(["owner", "reader", "other"].map(login));
    const made = await as("post", "/api/v1/collections", owner)
      .send({ title: "Seed swaps", visibility: "public" })
      .expect(201);
    collectionId = made.body.data.id;
    hubId = (await prisma.collection.findUniqueOrThrow({ where: { id: collectionId } })).hubId;
  });
  beforeEach(async () => {
    await prisma.requestBudget.deleteMany();
  });
  afterAll(async () => {
    await app?.close();
  });

  it("subscribes, counts once, mutes and unsubscribes", async () => {
    expect((await page()).subscribed).toBeNull();
    expect((await page(reader)).subscribed).toBe(false);
    await as("put", `/api/v1/hubs/${hubId}/subscription`).expect(401);
    const first = await as("put", `/api/v1/hubs/${hubId}/subscription`, reader).expect(200);
    expect(first.body.data).toMatchObject({ subscribed: true, subscriberCount: 1 });
    // Subscribing again changes nothing.
    await as("put", `/api/v1/hubs/${hubId}/subscription`, reader).expect(200);
    const seen = await page(reader);
    expect(seen.subscribed).toBe(true);
    expect(seen.hub.subscriberCount).toBe(1);
    // Your home › Subscriptions lists it with its latest collection; the bell mutes it.
    await as("patch", `/api/v1/hubs/${hubId}/subscription`, reader)
      .send({ muted: true })
      .expect(200);
    const mine = (await as("get", "/api/v1/me/subscriptions", reader).expect(200)).body
      .data as SubscriptionsView;
    expect(mine.hubs).toMatchObject([{ hub: { id: hubId, subscriberCount: 1 }, muted: true }]);
    expect(mine.latest.map((c) => c.title)).toEqual(["Seed swaps"]);
    await as("patch", `/api/v1/hubs/${hubId}/subscription`, other)
      .send({ muted: true })
      .expect(404);
    const gone = await as("delete", `/api/v1/hubs/${hubId}/subscription`, reader).expect(200);
    expect(gone.body.data).toMatchObject({ subscribed: false, subscriberCount: 0 });
    // The day's counts keep both: one gained, one lost.
    const [day] = await prisma.hubDailySubscribers.findMany({ where: { hubId } });
    expect(day).toMatchObject({ gained: 1, lost: 1 });
  });

  it("refuses the hub's own people, and a hub out of sight", async () => {
    expect((await page(owner)).subscribed).toBeNull();
    await as("put", `/api/v1/hubs/${hubId}/subscription`, owner).expect(403);
    await prisma.hub.update({ where: { id: hubId }, data: { hiddenAt: new Date() } });
    await as("put", `/api/v1/hubs/${hubId}/subscription`, other).expect(404);
    await prisma.hub.update({ where: { id: hubId }, data: { hiddenAt: null } });
  });

  it("ends a subscription when its subscriber joins the hub", async () => {
    await as("put", `/api/v1/hubs/${hubId}/subscription`, other).expect(200);
    await prisma.hubMember.create({ data: { hubId, userId: other.id, role: "editor" } });
    expect(await prisma.hubSubscription.count({ where: { hubId, userId: other.id } })).toBe(0);
    expect((await prisma.hub.findUniqueOrThrow({ where: { id: hubId } })).subscriberCount).toBe(0);
    await prisma.hubMember.delete({ where: { hubId_userId: { hubId, userId: other.id } } });
  });

  it("shows the hub's owner who subscribes, and lets them remove someone", async () => {
    await as("put", `/api/v1/hubs/${hubId}/subscription`, reader).expect(200);
    await as("get", `/api/v1/hubs/${hubId}/manage/subscribers`, reader).expect(403);
    const list = (await as("get", `/api/v1/hubs/${hubId}/manage/subscribers`, owner).expect(200))
      .body.data as HubSubscribers;
    expect(list).toMatchObject({ count: 1, recent: [{ userId: reader.id }] });
    const overview = (await as("get", `/api/v1/hubs/${hubId}/manage/overview`, owner).expect(200))
      .body.data as HubOverview;
    expect(overview.subscribers).toBe(1);
    await as("delete", `/api/v1/hubs/${hubId}/subscribers/${reader.id}`, reader).expect(403);
    await as("delete", `/api/v1/hubs/${hubId}/subscribers/${reader.id}`, owner).expect(200);
    expect((await page(reader)).subscribed).toBe(false);
  });

  it("never lets a block remove an invitation its blocker couldn't revoke", async () => {
    const invitee = await login("invitee");
    const { email } = await prisma.user.findUniqueOrThrow({ where: { id: invitee.id } });
    await prisma.hubMember.create({ data: { hubId, userId: other.id, role: "manager" } });
    await as("post", `/api/v1/hubs/${hubId}/invitations`, owner)
      .send({ email, role: "manager" })
      .expect(201);
    const revoked = () =>
      prisma.auditLog.count({ where: { hubId, action: "hub.member_invitation_revoked" } });
    const before = await revoked();
    // A manager's block leaves the owner's manager invitation in place, and the blocked person
    // can't accept it.
    await as("put", `/api/v1/hubs/${hubId}/blocks/${invitee.id}`, other).expect(200);
    expect(await prisma.hubInvitation.count({ where: { hubId, email } })).toBe(1);
    expect(await revoked()).toBe(before);
    await as("delete", `/api/v1/hubs/${hubId}/blocks/${invitee.id}`, owner).expect(200);
    // The owner's block withdraws it, as a revoke does: kept as revoked, audited.
    await as("put", `/api/v1/hubs/${hubId}/blocks/${invitee.id}`, owner).expect(200);
    expect(await prisma.hubInvitation.count({ where: { hubId, email, revokedAt: null } })).toBe(0);
    expect(await prisma.hubInvitation.count({ where: { hubId, email } })).toBe(1);
    expect(await revoked()).toBe(before + 1);
    await as("delete", `/api/v1/hubs/${hubId}/blocks/${invitee.id}`, owner).expect(200);
    await prisma.hubMember.delete({ where: { hubId_userId: { hubId, userId: other.id } } });
  });

  it("blocks a subscriber hub-wide, neutrally, and unblocks without subscribing them again", async () => {
    const { email } = await prisma.user.findUniqueOrThrow({ where: { id: reader.id } });
    await as("put", `/api/v1/hubs/${hubId}/subscription`, reader).expect(200);
    const earlier = (
      await as("post", `/api/v1/collections/${collectionId}/comments`, reader)
        .send({ body: "Before the block" })
        .expect(201)
    ).body.data as { id: string; version: number };
    await as("post", `/api/v1/collections/${collectionId}/shares`, owner)
      .send({ emails: [email], role: "contributor" })
      .expect(201);
    await as("put", `/api/v1/hubs/${hubId}/blocks/${reader.id}`, other).expect(403);
    await as("put", `/api/v1/hubs/${hubId}/blocks/${owner.id}`, owner).expect(403);
    await as("put", `/api/v1/hubs/${hubId}/blocks/${reader.id}`, owner).expect(200);
    // Blocking again changes nothing.
    await as("put", `/api/v1/hubs/${hubId}/blocks/${reader.id}`, owner).expect(200);

    // It ended the subscription and the direct share, and is audited once.
    expect((await page(reader)).subscribed).toBe(false);
    expect(await prisma.collectionShare.count({ where: { collectionId, userId: reader.id } })).toBe(
      0,
    );
    const audits = await prisma.auditLog.findMany({
      where: { hubId, action: "hub.block", targetUserId: reader.id },
    });
    expect(audits).toMatchObject([{ beforeState: "subscribed", afterState: "blocked" }]);
    // The Audit log files it under Access, as drawn.
    const log = (await as("get", "/api/v1/manage/audit?limit=100&kind=access", owner).expect(200))
      .body.data as AuditLogEntry[];
    expect(log.find((entry) => entry.action === "hub.block")).toMatchObject({ kind: "access" });
    const blocked = (await as("get", `/api/v1/hubs/${hubId}/manage/blocked`, owner).expect(200))
      .body.data as HubBlockedView[];
    expect(blocked.map((row) => row.userId)).toEqual([reader.id]);
    await as("get", `/api/v1/hubs/${hubId}/manage/blocked`, reader).expect(403);

    // The person is refused neutrally; the hub's public collection stays readable.
    await as("put", `/api/v1/hubs/${hubId}/subscription`, reader).expect(403);
    const comment = await as("post", `/api/v1/collections/${collectionId}/comments`, reader)
      .send({ body: "Any tips?" })
      .expect(403);
    expect(comment.body.error.code).toBe("forbidden");
    await as("patch", `/api/v1/comments/${earlier.id}`, reader)
      .send({ body: "Edited after", version: earlier.version })
      .expect(403);
    await as("get", `/api/v1/collections/${collectionId}`, reader).expect(200);
    // The hub's people are told why they can't give access or invite.
    const share = await as("post", `/api/v1/collections/${collectionId}/shares`, owner)
      .send({ emails: [email], role: "viewer" })
      .expect(409);
    expect(share.body.error.code).toBe("person_blocked");
    const invite = await as("post", `/api/v1/hubs/${hubId}/invitations`, owner)
      .send({ email, role: "editor" })
      .expect(409);
    expect(invite.body.error.code).toBe("person_blocked");
    // An invitation the block revoked offers no Resend, and Resend is refused.
    const revoked = await prisma.hubInvitation.create({
      data: {
        hubId,
        email: email.toLowerCase(),
        role: "editor",
        tokenHash: randomUUID().replaceAll("-", ""),
        expiresAt: new Date(Date.now() + 86_400_000),
        revokedAt: new Date(),
      },
    });
    const people = (await as("get", `/api/v1/hubs/${hubId}/people`, owner).expect(200)).body
      .data as { invitations: { id: string; actions: string[] }[] };
    expect(people.invitations.find((i) => i.id === revoked.id)?.actions).toEqual([]);
    const resent = await as(
      "post",
      `/api/v1/hubs/${hubId}/invitations/${revoked.id}/resend`,
      owner,
    ).expect(409);
    expect(resent.body.error.code).toBe("person_blocked");
    await prisma.hubInvitation.delete({ where: { id: revoked.id } });

    // Unblock: audited, and the person isn't subscribed again but may subscribe.
    await as("delete", `/api/v1/hubs/${hubId}/blocks/${reader.id}`, owner).expect(200);
    await as("delete", `/api/v1/hubs/${hubId}/blocks/${reader.id}`, owner).expect(404);
    expect(
      await prisma.auditLog.count({
        where: { hubId, action: "hub.unblock", targetUserId: reader.id },
      }),
    ).toBe(1);
    expect((await page(reader)).subscribed).toBe(false);
    await as("put", `/api/v1/hubs/${hubId}/subscription`, reader).expect(200);
    await as("delete", `/api/v1/hubs/${hubId}/subscription`, reader).expect(200);
  });
});
