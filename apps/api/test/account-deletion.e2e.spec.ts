import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { IdentityCheckResult, OperatorAccountDetail } from "@ntumie/types";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { RequestBudgetMaintenance } from "../src/common/request-budget-maintenance";
import { PrismaService } from "../src/database/prisma.service";
import { joinTeam } from "./fixtures/operator";
import { signIn, signInHubOwner, withSession } from "./fixtures/sign-in";

// The 30-day deletion (the person's data here, then their account at auth, retried until auth
// answers) and Verify identity (three answers, a count only, three checks a day).
describe("account deletion and Verify identity (HTTP)", () => {
  let app: INestApplication, prisma: PrismaService;
  const origin = process.env.API_PUBLIC_ORIGIN ?? "http://localhost:4004";
  const server = () => app.getHttpServer();
  const address = (name: string) => `${name}-${randomUUID()}@example.com`;
  const password = "a fixture password, long enough";
  const mailTo = async (to: string) =>
    (await (
      await fetch(`${process.env.SIGNIN_URL}/_fake/mail?to=${encodeURIComponent(to)}`)
    ).json()) as { kind: string; value: string }[];
  // Signing in with a password, to the step where Ntumie answers.
  const passwordSignIn = async (email: string) => {
    const started = await request(server())
      .post("/api/v1/auth/sign-in")
      .send({ email })
      .expect(200);
    const flow = ((started.headers["set-cookie"] ?? []) as unknown as string[])
      .find((c) => c.startsWith("signin="))
      ?.split(";")[0];
    return request(server())
      .post("/api/v1/auth/password")
      .set("Cookie", flow ?? "")
      .send({ password });
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });
  beforeEach(async () => {
    await prisma.requestBudget.deleteMany();
  });
  afterAll(async () => {
    await app?.close();
  });

  it("deletes an account after its 30 days, and removes it at auth once auth answers", async () => {
    const leaving = await signIn(server(), { email: address("leaving"), name: "Asha Mrema" });
    const { authSubject } = await prisma.user.findUniqueOrThrow({ where: { id: leaving.id } });
    const sent = await prisma.serviceInvitation.create({
      data: {
        role: "moderator",
        email: address("sent"),
        invitedById: leaving.id,
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const waiting = await signIn(server(), { email: address("waiting"), name: "Baraka" });
    // Their comments in someone else's collection: a question others answered, a lone comment, and a
    // reply under another's question.
    const host = await signInHubOwner(server(), { email: address("host"), name: "Zawadi" });
    const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: host.id } });
    const shared = await prisma.collection.create({
      data: { hubId: hub.id, title: "Seed swaps", visibility: "public", creatorUserId: host.id },
    });
    const comment = (authorUserId: string, body: string, parentId?: string) =>
      prisma.collectionComment.create({
        data: { collectionId: shared.id, authorUserId, body, parentId },
      });
    const answered = await comment(leaving.id, "Does anyone have climbing beans?");
    const answer = await comment(host.id, "Yes, at the next swap.", answered.id);
    const lone = await comment(leaving.id, "My number is 0712 000 000.");
    const hostQuestion = await comment(host.id, "Who brings tomatoes?");
    const reply = await comment(leaving.id, "I will.", hostQuestion.id);
    // One the team hid, answered since: its placeholder is no longer hidden.
    const hidden = await comment(leaving.id, "Cheap loans here");
    const warned = await comment(host.id, "Please don't.", hidden.id);
    await prisma.collectionComment.update({
      where: { id: hidden.id },
      data: { state: "hidden", hiddenByTeam: true },
    });
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000);
    // One whose 30 days are over, and one with a day still to go.
    await prisma.user.update({
      where: { id: leaving.id },
      data: { accountState: "inactive", selfDeactivated: true, deletionScheduledFor: day(-1) },
    });
    await prisma.user.update({
      where: { id: waiting.id },
      data: { accountState: "inactive", selfDeactivated: true, deletionScheduledFor: day(1) },
    });
    // Auth refuses the first removal.
    await fetch(`${process.env.SIGNIN_URL}/_fake/refuse`, {
      method: "POST",
      body: JSON.stringify({ path: "people/remove", error: "too-many" }),
    });
    await app.get(RequestBudgetMaintenance).prune();

    expect(await prisma.user.findUnique({ where: { id: leaving.id } })).toBeNull();
    expect(await prisma.user.findUnique({ where: { id: waiting.id } })).not.toBeNull();
    expect(
      (await prisma.serviceInvitation.findUniqueOrThrow({ where: { id: sent.id } })).state,
    ).toBe("cancelled");
    // Their words went; a question others answered stays only as a placeholder for the answers.
    const left = await prisma.collectionComment.findMany({
      where: { collectionId: shared.id },
      select: { id: true, body: true, state: true, authorUserId: true },
    });
    expect(left.map((c) => c.id).sort()).toEqual(
      [answered.id, answer.id, hostQuestion.id, hidden.id, warned.id].sort(),
    );
    expect(left.find((c) => c.id === hidden.id)).toMatchObject({
      body: "[deleted]",
      state: "deleted",
    });
    expect(left.find((c) => c.id === answered.id)).toMatchObject({
      body: "[deleted]",
      state: "deleted",
      authorUserId: null,
    });
    expect(JSON.stringify(left)).not.toContain("climbing beans");
    expect([lone.id, reply.id].some((id) => left.some((c) => c.id === id))).toBe(false);
    expect(
      await prisma.auditLog.findFirst({
        where: { action: "account.deleted", targetUserId: leaving.id },
        select: { actorKind: true, beforeState: true, afterState: true },
      }),
    ).toEqual({ actorKind: "deployment", beforeState: "leaving", afterState: "deleted" });
    const pending = await prisma.pendingRemoval.findUniqueOrThrow({
      where: { authSubject: authSubject as string },
    });
    expect(pending.attempts).toBe(1);
    expect(pending.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());

    // Until auth removes it, signing in with it starts no new, empty person.
    const refused = await passwordSignIn(leaving.email);
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe("sign_in_deleted");
    expect(await prisma.user.count({ where: { authSubject } })).toBe(0);

    // The next try, when it's due, removes it at auth.
    await prisma.pendingRemoval.update({
      where: { authSubject: authSubject as string },
      data: { nextAttemptAt: new Date(Date.now() - 1000) },
    });
    await app.get(RequestBudgetMaintenance).prune();
    expect(
      await prisma.pendingRemoval.count({ where: { authSubject: authSubject as string } }),
    ).toBe(0);
    expect(await mailTo(leaving.email)).toContainEqual(
      expect.objectContaining({ kind: "changed", value: "removed" }),
    );
  });

  it("checks a person's three answers, the admin only, telling only how many matched, 3 a day and 5 a week", async () => {
    const support = await signIn(
      server(),
      { email: address("support"), name: "Halima" },
      { authenticator: true },
    );
    await joinTeam(prisma, support.id, "admin");
    const manager = await signIn(
      server(),
      { email: address("manager"), name: "Omari" },
      { authenticator: true },
    );
    await joinTeam(prisma, manager.id, "manager");
    const person = await signInHubOwner(
      server(),
      { email: address("person"), name: "Neema Ally" },
      { plan: "premium" },
    );
    const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: person.id } });
    const ledger = await prisma.collection.create({
      data: {
        hubId: hub.id,
        title: "Seed bank ledger",
        visibility: "private",
        creatorUserId: person.id,
      },
    });
    await prisma.resource.create({
      data: {
        collectionId: ledger.id,
        kind: "external_link",
        url: "https://www.seedsavers.example/heirloom-beans",
        position: 1,
        addedByUserId: person.id,
      },
    });
    // A link saved long ago doesn't count, nor one in a public collection.
    await prisma.resource.create({
      data: {
        collectionId: ledger.id,
        kind: "external_link",
        url: "https://old.example/notes",
        position: 2,
        addedByUserId: person.id,
        createdAt: new Date(Date.now() - 40 * 86_400_000),
      },
    });
    // A collection someone else can read counts for nothing: that reader knows its title, its links
    // and their own address.
    const club = await prisma.collection.create({
      data: {
        hubId: hub.id,
        title: "Garden club notes",
        visibility: "private",
        creatorUserId: person.id,
      },
    });
    await prisma.resource.create({
      data: {
        collectionId: club.id,
        kind: "external_link",
        url: "https://club.example/meetings",
        position: 1,
        addedByUserId: person.id,
      },
    });
    const friend = address("friend");
    await prisma.collectionInvitation.create({
      data: {
        collectionId: club.id,
        email: friend.toLowerCase(),
        role: "viewer",
        invitedById: person.id,
        tokenHash: randomUUID().replaceAll("-", ""),
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const check = (who: { token: string }, body: object) =>
      request(server())
        .post(`/api/v1/operations/accounts/${person.id}/identity`)
        .set(withSession(who.token))
        .set("Origin", origin)
        .send({ reason: "Lost their authenticator; wrote from the account's address", ...body });

    // A manager can't (the admin only); at least one answer is needed.
    await check(manager, { privateCollection: "Seed bank ledger" }).expect(403);
    await check(support, {}).expect(400);
    // The manager isn't offered it either.
    const seen = (
      await request(server())
        .get(`/api/v1/operations/accounts/${person.id}`)
        .set(withSession(manager.token))
        .expect(200)
    ).body.data as OperatorAccountDetail;
    expect(seen.identity).toBeNull();

    const first = (
      await check(support, {
        privateCollection: "seed bank ledger",
        sharedWith: ` ${friend.toUpperCase()} `,
        link: "seedsavers.example",
      }).expect(201)
    ).body.data as IdentityCheckResult;
    expect(first).toEqual({ matched: 3, needed: 2, left: 2 });
    const wrong = (
      await check(support, {
        privateCollection: "Recipes",
        sharedWith: "nobody@example.com",
        link: "old.example",
      }).expect(201)
    ).body.data as IdentityCheckResult;
    expect(wrong).toEqual({ matched: 0, needed: 2, left: 1 });
    // The answer never comes back, nor the records.
    expect(JSON.stringify(wrong)).not.toContain("Seed bank");

    const detail = (
      await request(server())
        .get(`/api/v1/operations/accounts/${person.id}`)
        .set(withSession(support.token))
        .expect(200)
    ).body.data as OperatorAccountDetail;
    expect(detail.identity).toMatchObject({ last: { matched: 0 }, left: 1, weekly: false });

    // Only whole answers match: a part of the title or the address never does, nor anything
    // public (a link in a public collection).
    const open = await prisma.collection.create({
      data: { hubId: hub.id, title: "Open list", visibility: "public", creatorUserId: person.id },
    });
    await prisma.resource.create({
      data: {
        collectionId: open.id,
        kind: "external_link",
        url: "https://public.example/beans",
        position: 1,
        addedByUserId: person.id,
      },
    });
    const partial = (
      await check(support, {
        privateCollection: "ledger",
        sharedWith: friend.split("@")[1],
        link: "public.example",
      }).expect(201)
    ).body.data as IdentityCheckResult;
    expect(partial.matched).toBe(0);
    await check(support, { privateCollection: "Seed bank ledger" }).expect(429);
    const audited = await prisma.auditLog.findMany({
      where: { action: "account.verify_identity", targetUserId: person.id },
      select: { afterState: true, reason: true, actorUserId: true },
    });
    expect(audited.map((a) => a.afterState).sort()).toEqual(["0", "0", "3"]);
    expect(audited.every((a) => a.actorUserId === support.id && a.reason)).toBe(true);
    expect(JSON.stringify(audited)).not.toContain("seedsavers");

    // The week's limit: those three checks two days back leave two of the week's five.
    await prisma.auditLog.updateMany({
      where: { action: "account.verify_identity", targetUserId: person.id },
      data: { createdAt: new Date(Date.now() - 2 * 86_400_000) },
    });
    const week = (
      await request(server())
        .get(`/api/v1/operations/accounts/${person.id}`)
        .set(withSession(support.token))
        .expect(200)
    ).body.data as OperatorAccountDetail;
    expect(week.identity).toMatchObject({ left: 2, weekly: true });
    // Everything the invited friend knows (the shared collection's title, its link, their own
    // address) is one match, not enough.
    const collaborator = (
      await check(support, {
        privateCollection: "Garden club notes",
        sharedWith: friend,
        link: "club.example",
      }).expect(201)
    ).body.data as IdentityCheckResult;
    expect(collaborator.matched).toBe(1);
    // An address and a site without the title count once: both are guessable by someone who knows
    // the person; the title is the answer no one else holds.
    const guessable = (
      await check(support, { sharedWith: friend, link: "https://seedsavers.example/" }).expect(201)
    ).body.data as IdentityCheckResult;
    expect(guessable.matched).toBe(1);
    await check(support, { link: "seedsavers.example" }).expect(429);
  });

  it("counts no collection anyone else has read, even once", async () => {
    const support = await signIn(
      server(),
      { email: address("support2"), name: "Halima" },
      { authenticator: true },
    );
    await joinTeam(prisma, support.id, "admin");
    const person = await signInHubOwner(
      server(),
      { email: address("owner2"), name: "Asha Mrema" },
      { plan: "premium" },
    );
    const reader = await signIn(server(), { email: address("reader2"), name: "Zuberi" });
    const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: person.id } });
    const collect = async (title: string, url: string) => {
      const c = await prisma.collection.create({
        data: { hubId: hub.id, title, visibility: "private", creatorUserId: person.id },
      });
      await prisma.resource.create({
        data: {
          collectionId: c.id,
          kind: "external_link",
          url,
          position: 1,
          addedByUserId: person.id,
        },
      });
      return c;
    };
    // Shared once and taken back: its reader still knows the title and the link.
    const diary = await collect("Rain diary", "https://rain.example/log");
    await prisma.collectionShare.create({
      data: { collectionId: diary.id, userId: reader.id, role: "viewer" },
    });
    await prisma.collectionShare.deleteMany({ where: { collectionId: diary.id } });
    expect(
      (await prisma.collection.findUniqueOrThrow({ where: { id: diary.id } })).sharedAt,
    ).not.toBeNull();
    // Never read by anyone else.
    const notebook = await collect("Seed notebook", "https://notebook.example/2026");
    expect(
      (await prisma.collection.findUniqueOrThrow({ where: { id: notebook.id } })).sharedAt,
    ).toBeNull();
    const check = (body: object) =>
      request(server())
        .post(`/api/v1/operations/accounts/${person.id}/identity`)
        .set(withSession(support.token))
        .set("Origin", origin)
        .send({ reason: "Lost their authenticator; wrote from the account's address", ...body });
    const past = (
      await check({ privateCollection: "Rain diary", link: "rain.example" }).expect(201)
    ).body.data as IdentityCheckResult;
    expect(past.matched).toBe(0);
    const own = (
      await check({ privateCollection: "Seed notebook", link: "notebook.example" }).expect(201)
    ).body.data as IdentityCheckResult;
    expect(own.matched).toBe(2);
    // A title Ntumie gave (a collection made by saving a link) is anyone's guess: it never counts.
    const given = await collect("Saved links, 26 Dec", "https://given.example/");
    const guessed = (
      await check({ privateCollection: given.title, link: "given.example" }).expect(201)
    ).body.data as IdentityCheckResult;
    expect(guessed.matched).toBe(1);
    // Someone added to the hub reads all of it: from then on nothing in it counts.
    const editor = await signIn(server(), { email: address("editor2"), name: "Imani" });
    await prisma.hubMember.create({ data: { hubId: hub.id, userId: editor.id, role: "editor" } });
    expect(
      (await prisma.collection.findUniqueOrThrow({ where: { id: notebook.id } })).sharedAt,
    ).not.toBeNull();
  });
});
