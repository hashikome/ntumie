import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type {
  CollectionImpact,
  HubPage,
  HubPeople,
  HubProfile,
  SavedCollection,
  SessionView,
} from "@ntumie/types";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { emailConfig } from "../src/email/config";
import { emailKey, unseal } from "../src/email/outbox";
import { purgeDeletedHubs } from "../src/modules/hubs/hub-lifecycle.service";
import { serviceAdmin } from "./fixtures/operator";
import { lapsed, provedAt, signIn, signInHubOwner, withSession } from "./fixtures/sign-in";

// A hub's life after it starts (ADR-0079), its owner's alone: Hide and Show, Delete hub (30 days,
// restorable, purged after) and Delete both from its last collection, and the transfer to a manager
// of at least 7 days. Out of sight is one rule for the hub's page, its collections, Discover, search,
// saves and name links.
describe("Hide, delete and transfer a hub (e2e)", () => {
  let app: INestApplication, prisma: PrismaService;
  type Person = { id: string; email: string; token: string };
  const server = () => app.getHttpServer();
  const address = (name: string) => `${name}-${randomUUID()}@example.com`;
  const word = () => `zq${randomUUID().replaceAll("-", "").slice(0, 10)}`;
  const person = async (
    name: string,
    { hub = true, plan = "premium" as "free" | "premium" } = {},
  ): Promise<Person> => {
    const email = address(name);
    const r = await (hub ? signInHubOwner : signIn)(
      server(),
      { email, name },
      { plan, proved: true },
    );
    return { id: r.id, email, token: r.token as string };
  };
  const as = (who: Person | null) => {
    const auth = <T extends request.Test>(r: T) => (who ? r.set(withSession(who.token)) : r);
    return {
      get: (path: string) => auth(request(server()).get(path)),
      post: (path: string, body: object = {}) => auth(request(server()).post(path)).send(body),
      patch: (path: string, body: object = {}) => auth(request(server()).patch(path)).send(body),
      delete: (path: string, body: object = {}) => auth(request(server()).delete(path)).send(body),
    };
  };
  const hubOf = (owner: Person) =>
    prisma.hub.findFirstOrThrow({ where: { ownerUserId: owner.id } });
  const create = async (who: Person, title: string, visibility = "public") =>
    (await as(who).post("/api/v1/collections", { title, visibility }).expect(201)).body.data as {
      id: string;
      hubId: string;
      version: number;
    };
  // Join the hub through an invitation's email, as people do; `since` moves back for the 7 days.
  const join = async (owner: Person, hubId: string, who: Person, role: "manager" | "editor") => {
    await as(owner)
      .post(`/api/v1/hubs/${hubId}/invitations`, { email: who.email, role })
      .expect(201);
    const invitation = await prisma.hubInvitation.findUniqueOrThrow({
      where: { hubId_email: { hubId, email: who.email.toLowerCase() } },
    });
    const token = (await mailTo(`hub-invitation:${invitation.id}`)).token;
    await as(who).post("/api/v1/hubs/invitations/accept", { token }).expect(201);
  };
  const serve = (hubId: string, userId: string, days: number) =>
    prisma.hubMember.update({
      where: { hubId_userId: { hubId, userId } },
      data: { since: new Date(Date.now() - days * 86_400_000) },
    });
  const mailTo = async (identifier: string) => {
    const [pending] = await prisma.emailOutbox.findMany({
      where: {
        challengeKey: emailKey(emailConfig().secret, "challenge", identifier),
        state: "pending",
      },
    });
    if (!pending) throw new Error(`No email waiting for ${identifier}`);
    const mail = unseal(pending.payload as string, emailConfig().secret);
    const token = mail.text.match(/\/invitations\/accept#token=([A-Za-z0-9_-]{43})/)?.[1];
    if (!token) throw new Error("Missing token in the email");
    return { token, mail };
  };
  const page = (who: Person | null, hubId: string) => as(who).get(`/api/v1/hubs/${hubId}`);
  const session = async (who: Person) =>
    (await as(who).get("/api/v1/session").expect(200)).body.data as SessionView;
  const audited = async (hubId: string, action: string) =>
    prisma.auditLog.count({ where: { hubId, action } });

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });
  beforeEach(async () => {
    await prisma.requestBudget.deleteMany();
  });
  afterAll(async () => {
    await app.close();
  });

  it("hides a hub from everyone outside it, while its people keep working, and shows it again", async () => {
    const amina = await person("amina");
    const hub = await hubOf(amina);
    const name = word();
    await prisma.hub.update({ where: { id: hub.id }, data: { name } });
    const topic = word();
    const open = await create(amina, `${topic} garden`);
    const editor = await person("editor", { hub: false });
    await join(amina, hub.id, editor, "editor");
    const reader = await person("reader", { hub: false });
    await as(amina)
      .post(`/api/v1/collections/${open.id}/shares`, { emails: [reader.email], role: "viewer" })
      .expect(201);
    const saver = await person("saver", { hub: false });
    await as(saver).post(`/api/v1/collections/${open.id}/save`).expect(201);
    // A name links to the oldest open hub its person owns: this one, until it is hidden.
    const second = await person("second", { hub: false });
    const elsewhere = (
      await as(amina)
        .post("/api/v1/hubs", {
          name: `Elsewhere ${word()}`,
          firstCollection: { url: "https://fixture-links.dev/elsewhere", visibility: "public" },
        })
        .expect(201)
    ).body.data as { hubId: string; collectionId: string };
    await as(amina)
      .post(`/api/v1/collections/${elsewhere.collectionId}/comments`, { body: "Hello there" })
      .expect(201);
    const authorHub = async () =>
      (await as(second).get(`/api/v1/collections/${elsewhere.collectionId}/comments`).expect(200))
        .body.data.comments[0].author.hubId as string | null;
    expect(await authorHub()).toBe(hub.id);
    const searched = async () =>
      (await request(server()).get(`/api/v1/discover/search?q=${name}`).expect(200)).body.data;
    expect((await searched()).hubs.map((h: { id: string }) => h.id)).toContain(hub.id);

    // Only the owner hides it.
    await as(editor).post(`/api/v1/hubs/${hub.id}/hide`).expect(403);
    expect((await as(amina).post(`/api/v1/hubs/${hub.id}/hide`).expect(200)).body.data).toEqual({
      hidden: true,
      held: null,
      deleteAfter: null,
    });
    expect(await audited(hub.id, "hub.hidden")).toBe(1);
    // Its editor is told; its owner, who hid it, is not.
    const told = (kind: string) =>
      prisma.notification.findMany({
        where: { hubId: hub.id, kind },
        select: { recipientUserId: true },
      });
    expect(await told("hub_hidden")).toEqual([{ recipientUserId: editor.id }]);

    // Out of sight: its page by id and handle, its collections (shared or not), Discover, search.
    await page(null, hub.id).expect(404);
    await page(reader, hub.id).expect(404);
    await request(server()).get(`/api/v1/hubs/by-handle/${hub.handle}`).expect(404);
    await as(null).get(`/api/v1/collections/${open.id}`).expect(404);
    await as(reader).get(`/api/v1/collections/${open.id}`).expect(404);
    await as(null).get(`/api/v1/hubs/${hub.id}/collections`).expect(404);
    const found = await searched();
    expect(found.hubs).toHaveLength(0);
    expect(
      (await request(server()).get(`/api/v1/discover/search?q=${topic}`).expect(200)).body.data
        .collections,
    ).toHaveLength(0);
    const newest = (
      await request(server()).get("/api/v1/discover/hubs?order=newest&limit=48").expect(200)
    ).body.data.map((h: { id: string }) => h.id);
    expect(newest).not.toContain(hub.id);
    expect(newest).toContain(elsewhere.hubId);
    // A save stays, unavailable; the name links to the next open hub.
    const saved = (await as(saver).get("/api/v1/me/saved").expect(200)).body
      .data as SavedCollection[];
    expect(saved.find((s) => s.id === open.id)).toMatchObject({ available: false });
    expect(await authorHub()).toBe(elsewhere.hubId);

    // Its people see it, with its state, and keep working.
    const seen = (await page(editor, hub.id).expect(200)).body.data as HubPage;
    expect(seen.state).toEqual({ hidden: true, held: null, deleteAfter: null });
    expect(seen.collections.map((c) => c.id)).toContain(open.id);
    await as(editor)
      .post(`/api/v1/collections/${open.id}/resources/external`, {
        url: "https://fixture-links.dev/while-hidden",
        position: 0,
      })
      .expect(201);

    // Show: back for everyone.
    await as(amina).post(`/api/v1/hubs/${hub.id}/show`).expect(200);
    expect(((await page(null, hub.id).expect(200)).body.data as HubPage).state).toBeNull();
    await as(reader).get(`/api/v1/collections/${open.id}`).expect(200);
    expect(
      ((await as(saver).get("/api/v1/me/saved").expect(200)).body.data as SavedCollection[]).find(
        (s) => s.id === open.id,
      ),
    ).toMatchObject({ available: true });
    expect(await authorHub()).toBe(hub.id);
    expect(await audited(hub.id, "hub.shown")).toBe(1);
  });

  it("deletes a hub for 30 days, out of sight for all but its owner, restores it, then purges it", async () => {
    const amina = await person("amina");
    const hub = await hubOf(amina);
    const first = await create(amina, "First");
    await create(amina, "Second", "private");
    const manager = await person("manager", { hub: false });
    await join(amina, hub.id, manager, "manager");

    // The handle typed exactly (with or without its @), by the owner only.
    await as(manager).delete(`/api/v1/hubs/${hub.id}`, { handle: hub.handle }).expect(403);
    const mismatch = await as(amina)
      .delete(`/api/v1/hubs/${hub.id}`, { handle: `${hub.handle}x` })
      .expect(400);
    expect(mismatch.body.error.code).toBe("hub_handle_mismatch");
    const deleted = (
      await as(amina)
        .delete(`/api/v1/hubs/${hub.id}`, { handle: `@${hub.handle}` })
        .expect(200)
    ).body.data as HubProfile["state"];
    expect(Date.parse(deleted.deleteAfter as string) - Date.now()).toBeGreaterThan(29 * 86_400_000);
    expect(await audited(hub.id, "hub.deleted")).toBe(1);
    // Its manager is told it is being deleted.
    expect(
      await prisma.notification.findMany({
        where: { hubId: hub.id, kind: "hub_deleting" },
        select: { recipientUserId: true },
      }),
    ).toEqual([{ recipientUserId: manager.id }]);

    // Only the owner sees it now: managers lose their role until it is restored.
    await page(null, hub.id).expect(404);
    await page(manager, hub.id).expect(404);
    await as(manager).get(`/api/v1/collections/${first.id}`).expect(404);
    expect((await session(manager)).hubs.map((h) => h.id)).not.toContain(hub.id);
    const own = (await page(amina, hub.id).expect(200)).body.data as HubPage;
    expect(own.state?.deleteAfter).toBe(deleted.deleteAfter);
    const profile = (await as(amina).get(`/api/v1/hubs/${hub.id}/profile`).expect(200)).body
      .data as HubProfile;
    expect(profile).toMatchObject({
      state: { deleteAfter: deleted.deleteAfter },
      collectionCount: 2,
    });
    // It takes no one new meanwhile.
    await as(amina)
      .post(`/api/v1/hubs/${hub.id}/invitations`, { email: address("late"), role: "editor" })
      .expect(403);

    await as(manager).post(`/api/v1/hubs/${hub.id}/restore`).expect(403);
    await as(amina).post(`/api/v1/hubs/${hub.id}/restore`).expect(200);
    await page(null, hub.id).expect(200);
    expect((await session(manager)).hubs.map((h) => h.id)).toContain(hub.id);
    expect(await audited(hub.id, "hub.restored")).toBe(1);

    // Deleted again, then its 30 days pass: the purge deletes it with its collections, once.
    await as(amina).delete(`/api/v1/hubs/${hub.id}`, { handle: hub.handle }).expect(200);
    // Another hub deleted later is still in its 30 days, and stays.
    const kept = await hubOf(await person("kept"));
    await prisma.hub.update({
      where: { id: kept.id },
      data: { deletedAt: new Date(), deleteAfter: new Date(Date.now() + 40 * 86_400_000) },
    });
    const due = new Date(Date.now() + 31 * 86_400_000);
    expect(await purgeDeletedHubs(prisma, due)).toBeGreaterThanOrEqual(1);
    expect(await purgeDeletedHubs(prisma, due)).toBe(0);
    expect(await prisma.hub.findUnique({ where: { id: hub.id } })).toBeNull();
    expect(await prisma.hub.findUnique({ where: { id: kept.id } })).not.toBeNull();
    expect(await prisma.collection.count({ where: { hubId: hub.id } })).toBe(0);
    expect(await prisma.hubMember.count({ where: { hubId: hub.id } })).toBe(0);
    // Its handle stays reserved for good, and the purge is on record.
    expect(
      await prisma.hubHandleReservation.findUnique({ where: { handle: hub.handle } }),
    ).toMatchObject({ hubId: hub.id });
    expect(
      await prisma.auditLog.count({
        where: { hubId: hub.id, action: "hub.purged", category: "operation" },
      }),
    ).toBe(1);
    // The owner's account and their other hubs are untouched.
    expect(await prisma.user.findUnique({ where: { id: amina.id } })).not.toBeNull();
  });

  it("keeps a hub from going empty: its last collection goes only with it, by its owner", async () => {
    const amina = await person("amina");
    const hub = await hubOf(amina);
    const only = await create(amina, "Only one");
    const editor = await person("editor", { hub: false });
    await join(amina, hub.id, editor, "editor");
    const mine = await create(editor, "The editor's");
    const impact = async (who: Person, id: string) =>
      (await as(who).get(`/api/v1/collections/${id}/impact`).expect(200)).body
        .data as CollectionImpact;

    // Two collections: deleting one is an ordinary delete.
    expect((await impact(editor, mine.id)).lastInHub).toBeNull();
    await as(editor).delete(`/api/v1/collections/${mine.id}`, { withHub: true }).expect(409);
    await as(editor).delete(`/api/v1/collections/${mine.id}`).expect(200);

    // The last one: refused alone, and Delete both is the owner's.
    expect((await impact(amina, only.id)).lastInHub).toEqual({
      hubId: hub.id,
      hubName: hub.name,
      ownerName: "amina",
      owner: true,
      subscriberCount: 0,
    });
    const alone = await as(amina).delete(`/api/v1/collections/${only.id}`).expect(409);
    expect(alone.body.error.code).toBe("hub_never_empty");
    const both = (
      await as(amina).delete(`/api/v1/collections/${only.id}`, { withHub: true }).expect(200)
    ).body.data;
    expect(both).toMatchObject({ id: only.id, deleted: false });
    expect(typeof both.hubDeleteAfter).toBe("string");
    // The hub starts its 30 days; the collection stays in it, restorable with it.
    expect(await prisma.collection.findUnique({ where: { id: only.id } })).not.toBeNull();
    expect(
      (await prisma.hub.findUniqueOrThrow({ where: { id: hub.id } })).deletedAt,
    ).not.toBeNull();
    await as(amina).post(`/api/v1/hubs/${hub.id}/restore`).expect(200);

    // An editor who made the last collection is told why it can't go.
    const lastByEditor = await create(editor, "Last by the editor");
    await as(amina).delete(`/api/v1/collections/${only.id}`).expect(200);
    expect((await impact(editor, lastByEditor.id)).lastInHub).toMatchObject({ owner: false });
    await as(editor).delete(`/api/v1/collections/${lastByEditor.id}`).expect(409);
    await as(editor)
      .delete(`/api/v1/collections/${lastByEditor.id}`, { withHub: true })
      .expect(403);
    expect(await prisma.collection.count({ where: { hubId: hub.id } })).toBe(1);
  });

  it("transfers a hub to a manager of 7 days, who accepts it by email; the old owner stays a manager", async () => {
    const amina = await person("amina", { plan: "premium" });
    const hub = await hubOf(amina);
    const secret = await create(amina, "Private notes", "private");
    const juma = await person("juma", { hub: false, plan: "free" });
    const newer = await person("newer", { hub: false });
    const editor = await person("editor", { hub: false });
    await join(amina, hub.id, juma, "manager");
    await join(amina, hub.id, newer, "manager");
    await join(amina, hub.id, editor, "editor");

    // Only to a manager of at least 7 days, and only by the owner.
    const early = await as(amina).post(`/api/v1/hubs/${hub.id}/transfer`, { toUserId: juma.id });
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe("transfer_unavailable");
    await serve(hub.id, juma.id, 8);
    await serve(hub.id, editor.id, 30);
    await as(amina).post(`/api/v1/hubs/${hub.id}/transfer`, { toUserId: editor.id }).expect(409);
    await as(juma).post(`/api/v1/hubs/${hub.id}/transfer`, { toUserId: juma.id }).expect(403);
    await as(amina).post(`/api/v1/hubs/${hub.id}/transfer`, { toUserId: juma.id }).expect(201);

    // The email, with the free-plan warning because the hub has a private collection.
    const { token, mail } = await mailTo(`hub-transfer:${hub.id}`);
    expect(mail.subject).toBe(`amina wants you to own ${hub.name}`);
    expect(mail.text).toContain("if you're on the free plan");
    expect(
      JSON.stringify(await prisma.hubTransfer.findUnique({ where: { hubId: hub.id } })),
    ).not.toContain(token);
    expect(
      (await request(server()).post("/api/v1/invitations/preview").send({ token }).expect(200)).body
        .data,
    ).toEqual({
      kind: "transfer",
      email: juma.email,
      role: "owner",
      invitedBy: "amina",
      hub: hub.name,
      account: true,
      // Juma is on the free plan and the hub has a private collection: the card says so.
      locksPrivate: true,
    });
    // The owner's People and Overview show it waiting; nobody else's do.
    const owners = (await as(amina).get(`/api/v1/hubs/${hub.id}/people`).expect(200)).body
      .data as HubPeople;
    expect(owners.ownership).toEqual({
      transferTo: { userId: juma.id, name: "juma" },
      hasPrivate: true,
    });
    expect(
      ((await as(newer).get(`/api/v1/hubs/${hub.id}/people`).expect(200)).body.data as HubPeople)
        .ownership,
    ).toBeNull();
    expect(
      (await as(amina).get(`/api/v1/hubs/${hub.id}/manage/overview`).expect(200)).body.data
        .transferTo,
    ).toEqual({ userId: juma.id, name: "juma" });

    // Only the manager it names accepts it.
    await as(newer).post("/api/v1/hubs/transfers/accept", { token }).expect(404);
    await as(juma).post("/api/v1/hubs/transfers/accept", { token }).expect(201);
    // Its link then says it was accepted.
    await request(server()).post("/api/v1/invitations/preview").send({ token }).expect(410);
    const after = await prisma.hub.findUniqueOrThrow({ where: { id: hub.id } });
    expect(after.ownerUserId).toBe(juma.id);
    expect(
      await prisma.hubMember.findUnique({
        where: { hubId_userId: { hubId: hub.id, userId: juma.id } },
      }),
    ).toBeNull();
    const was = await prisma.hubMember.findUniqueOrThrow({
      where: { hubId_userId: { hubId: hub.id, userId: amina.id } },
    });
    expect(was.role).toBe("manager");
    expect(Date.now() - was.since.getTime()).toBeLessThan(60_000);
    expect((await session(juma)).currentHubId).toBe(hub.id);
    expect(await prisma.hubTransfer.findUnique({ where: { hubId: hub.id } })).toBeNull();
    await as(juma).post("/api/v1/hubs/transfers/accept", { token }).expect(404);
    expect(await audited(hub.id, "hub.transfer_started")).toBe(1);
    expect(await audited(hub.id, "hub.transfer_accepted")).toBe(1);

    // The new owner is on the free plan: the hub's private collection is read-only now.
    const locked = await as(amina)
      .post(`/api/v1/collections/${secret.id}/resources/external`, {
        url: "https://fixture-links.dev/after-transfer",
        position: 0,
      })
      .expect(403);
    expect(locked.body.error.code).toBe("collection_read_only");
  });

  it("cancels a transfer, and lets it lapse when its manager stops being one", async () => {
    const amina = await person("amina");
    const hub = await hubOf(amina);
    await create(amina, "Public notes");
    const managers = await Promise.all(["a", "b", "c", "d"].map((n) => person(n, { hub: false })));
    for (const m of managers) {
      await join(amina, hub.id, m, "manager");
      await serve(hub.id, m.id, 10);
    }
    const start = async (to: Person) => {
      await as(amina).post(`/api/v1/hubs/${hub.id}/transfer`, { toUserId: to.id }).expect(201);
      return (await mailTo(`hub-transfer:${hub.id}`)).token;
    };
    const lapsed = async (to: Person, token: string) => {
      expect(await prisma.hubTransfer.findUnique({ where: { hubId: hub.id } })).toBeNull();
      await as(to).post("/api/v1/hubs/transfers/accept", { token }).expect(404);
      expect((await prisma.hub.findUniqueOrThrow({ where: { id: hub.id } })).ownerUserId).toBe(
        amina.id,
      );
    };

    // Cancel: the link stops working; its email (no private collection here) has no warning.
    const first = await start(managers[0]);
    expect((await mailTo(`hub-transfer:${hub.id}`)).mail.text).not.toContain("free plan");
    await as(managers[0]).delete(`/api/v1/hubs/${hub.id}/transfer`).expect(403);
    await as(amina).delete(`/api/v1/hubs/${hub.id}/transfer`).expect(200);
    await lapsed(managers[0], first);
    // Made an editor.
    const second = await start(managers[1]);
    await as(amina)
      .patch(`/api/v1/hubs/${hub.id}/people/${managers[1].id}`, { role: "editor" })
      .expect(200);
    await lapsed(managers[1], second);
    // Removed.
    const third = await start(managers[2]);
    await as(amina).delete(`/api/v1/hubs/${hub.id}/people/${managers[2].id}`).expect(200);
    await lapsed(managers[2], third);
    // Left.
    const fourth = await start(managers[3]);
    await as(managers[3]).post(`/api/v1/hubs/${hub.id}/leave`).expect(200);
    await lapsed(managers[3], fourth);
    expect(await audited(hub.id, "hub.transfer_cancelled")).toBe(4);
  });

  // Delete hub (its handle typed) and Delete both (its last collection) start the same 30 days.
  const startDeletion = async (who: Person, hubId: string, how: "hub" | "both", only: string) => {
    if (how === "hub") {
      const { handle } = await prisma.hub.findUniqueOrThrow({ where: { id: hubId } });
      await as(who).delete(`/api/v1/hubs/${hubId}`, { handle }).expect(200);
    } else await as(who).delete(`/api/v1/collections/${only}`, { withHub: true }).expect(200);
  };
  const save = (who: Person, destination: string) =>
    as(who).post("/api/v1/capture", {
      operationId: randomUUID(),
      destination,
      startedAt: Date.now(),
      link: { url: `https://fixture-links.dev/${randomUUID()}` },
    });
  // An import fills the hub it names, one its person runs.
  const upload = (who: Person, hubId: string, status = 201) =>
    request(server())
      .post("/api/v1/imports")
      .set(withSession(who.token))
      .field("hubId", hubId)
      .attach("file", Buffer.from(`url\nhttps://fixture-links.dev/${randomUUID()}\n`), "links.csv")
      .expect(status)
      .then((r) => r.body.data as { id: string; version: number });
  const hubOfCollection = async (id: string) =>
    (await prisma.collection.findUniqueOrThrow({ where: { id } })).hubId;

  for (const how of ["hub", "both"] as const)
    it(`puts new work in another live hub once this one is deleted (Delete ${how})`, async () => {
      const amina = await person("amina");
      const gone = await hubOf(amina);
      const only = await create(amina, "Only one");
      const before = await upload(amina, gone.id);
      const live = await prisma.hub.create({
        data: { ownerUserId: amina.id, handle: `live-${randomUUID().slice(0, 8)}`, name: "Live" },
      });
      const kept = await prisma.collection.create({
        data: { hubId: live.id, title: "Kept", visibility: "public" },
      });
      await startDeletion(amina, gone.id, how, only.id);

      // The current hub falls back to the live one; the switcher still lists the deleted one.
      const view = await session(amina);
      expect(view.currentHubId).toBe(live.id);
      expect(view.newCollectionHubId).toBe(live.id);
      expect(view.hubs.map((h) => h.id)).toEqual([gone.id, live.id]);

      const holds = async () => ({
        collections: await prisma.collection.count({ where: { hubId: gone.id } }),
        links: await prisma.resource.count({ where: { collection: { hubId: gone.id } } }),
        drafts: await prisma.importDraft.count({ where: { hubId: gone.id } }),
      });
      const untouched = await holds();
      const destinations = async () =>
        (
          (await as(amina).get("/api/v1/capture/destinations").expect(200)).body.data as {
            id: string;
          }[]
        ).map((d) => d.id);
      const works = async () => {
        expect((await create(amina, "Made after")).hubId).toBe(live.id);
        const saved = (await save(amina, "new").expect(201)).body.data as { collectionId: string };
        expect(await hubOfCollection(saved.collectionId)).toBe(live.id);
        const draft = await upload(amina, live.id);
        await prisma.importDraft.delete({ where: { id: draft.id } });
        // The deleted hub takes no import.
        await upload(amina, gone.id, 403);
      };
      await works();
      expect(await destinations()).toContain(kept.id);
      expect(await destinations()).not.toContain(only.id);
      // Nor by naming the deleted hub's own collection or its waiting draft.
      await save(amina, only.id).expect(403);
      await as(amina)
        .post(`/api/v1/collections/${only.id}/resources/external`, {
          url: "https://fixture-links.dev/into-deleted",
          position: 0,
        })
        .expect(403);
      await as(amina).get(`/api/v1/imports/${before.id}`).expect(404);

      // Chosen in the switcher, it opens to be restored, and still takes no new work.
      await as(amina).post("/api/v1/me/current-hub", { hubId: gone.id }).expect(201);
      const chosen = await session(amina);
      expect(chosen.currentHubId).toBe(gone.id);
      expect(chosen.newCollectionHubId).toBe(live.id);
      await as(amina).get(`/api/v1/hubs/${gone.id}/profile`).expect(200);
      await works();
      expect(await holds()).toEqual(untouched);

      await as(amina).post(`/api/v1/hubs/${gone.id}/restore`).expect(200);
      expect((await create(amina, "Back in it")).hubId).toBe(gone.id);
      await as(amina).get(`/api/v1/imports/${before.id}`).expect(200);
      expect(await destinations()).toContain(only.id);
    });

  for (const how of ["hub", "both"] as const)
    for (const work of ["save", "create"] as const)
      it(`makes a new hub for someone whose only hub is deleted (Delete ${how}, then ${work})`, async () => {
        const amina = await person("amina");
        const gone = await hubOf(amina);
        const only = await create(amina, "Only one");
        await startDeletion(amina, gone.id, how, only.id);
        expect((await as(amina).get("/api/v1/capture/destinations").expect(200)).body.data).toEqual(
          [],
        );
        expect((await session(amina)).newCollectionHubId).toBeNull();

        // An import fills a hub its person runs, so there is none to import into.
        await upload(amina, gone.id, 403);
        if (work === "create") await create(amina, "Starting again");
        else await save(amina, "first").expect(201);
        const hubs = await prisma.hub.findMany({
          where: { ownerUserId: amina.id },
          orderBy: { createdAt: "asc" },
        });
        expect(hubs).toHaveLength(2);
        const [deleted, made] = hubs;
        expect(deleted).toMatchObject({ id: gone.id, handle: gone.handle });
        expect(deleted.deletedAt).not.toBeNull();
        expect(made.handle).toBe(`${gone.handle}-2`);
        expect(await prisma.collection.count({ where: { hubId: gone.id } })).toBe(1);
        expect(await prisma.collection.count({ where: { hubId: made.id } })).toBe(1);
        expect((await session(amina)).currentHubId).toBe(made.id);
        // The deleted one is still theirs to restore, under its own handle.
        await as(amina).post(`/api/v1/hubs/${gone.id}/restore`).expect(200);
        await page(null, gone.id).expect(200);
      });

  // Suspension only: a hub owner can't be deactivated while they own it.
  it("holds a transfer while its owner is suspended, and takes it up once they are back", async () => {
    const operate = await serviceAdmin(server(), prisma);
    for (const [stop, back] of [["account.suspend", ["account.unsuspend"]]] as const) {
      await prisma.requestBudget.deleteMany();
      const amina = await person("amina");
      const hub = await hubOf(amina);
      await create(amina, "Public notes");
      const juma = await person("juma", { hub: false });
      await join(amina, hub.id, juma, "manager");
      await serve(hub.id, juma.id, 8);
      await as(amina).post(`/api/v1/hubs/${hub.id}/transfer`, { toUserId: juma.id }).expect(201);
      const { token } = await mailTo(`hub-transfer:${hub.id}`);
      await operate(stop, amina.id);
      await as(juma).post("/api/v1/hubs/transfers/accept", { token }).expect(404);
      expect((await prisma.hub.findUniqueOrThrow({ where: { id: hub.id } })).ownerUserId).toBe(
        amina.id,
      );
      await page(null, hub.id).expect(404);
      expect(await prisma.hubTransfer.findUnique({ where: { hubId: hub.id } })).not.toBeNull();
      for (const action of back) await operate(action, amina.id);
      await as(juma).post("/api/v1/hubs/transfers/accept", { token }).expect(201);
      expect((await prisma.hub.findUniqueOrThrow({ where: { id: hub.id } })).ownerUserId).toBe(
        juma.id,
      );
      await page(null, hub.id).expect(200);
    }
  });

  it("leaves a held collection open to the owner who hands the hub over", async () => {
    const operate = await serviceAdmin(server(), prisma);
    const amina = await person("amina");
    const hub = await hubOf(amina);
    const held = await create(amina, "Held notes");
    const juma = await person("juma", { hub: false });
    await join(amina, hub.id, juma, "manager");
    await serve(hub.id, juma.id, 8);
    await operate("collection.hold", held.id);
    await as(amina).post(`/api/v1/hubs/${hub.id}/transfer`, { toUserId: juma.id }).expect(201);
    const { token } = await mailTo(`hub-transfer:${hub.id}`);
    await as(juma).post("/api/v1/hubs/transfers/accept", { token }).expect(201);
    await as(amina).get(`/api/v1/collections/${held.id}`).expect(200);
    await as(juma).get(`/api/v1/collections/${held.id}`).expect(200);
    // Their time as a manager still starts at the handover.
    const member = await prisma.hubMember.findUniqueOrThrow({
      where: { hubId_userId: { hubId: hub.id, userId: amina.id } },
    });
    expect(member.since.getTime()).toBeGreaterThan(Date.now() - 60_000);
  });
  it("asks Confirm it's you before the actions that take something away or hand it over", async () => {
    const amina = await person("amina-proof"),
      baraka = await person("baraka-proof", { hub: false }),
      zawadi = await person("zawadi-proof", { hub: false }),
      neema = await person("neema-proof");
    const hub = await hubOf(amina);
    const c = await create(amina, "Proof list", "private");
    await join(amina, hub.id, baraka, "manager");
    const stranger = address("invitee-proof");
    await as(amina)
      .post(`/api/v1/collections/${c.id}/shares`, {
        emails: [zawadi.email, stranger],
        role: "viewer",
      })
      .expect(201);
    const invitation = await prisma.collectionInvitation.findFirstOrThrow({
      where: { collectionId: c.id, email: stranger.toLowerCase() },
    });
    const only = await create(neema, "Neema's only list");
    // Signed in more than 10 minutes ago with a password alone: each is refused, and nothing changes.
    for (const who of [amina, baraka, neema]) await provedAt(who.id, lapsed());
    const refused = async (sent: request.Test) =>
      expect((await sent.expect(403)).body.error.code).toBe("confirm_required");
    const hubs = `/api/v1/hubs/${hub.id}`;
    await refused(as(amina).post(`${hubs}/invitations`, { email: address("x"), role: "editor" }));
    await refused(as(amina).post(`${hubs}/hide`));
    await refused(as(amina).delete(hubs, { handle: hub.handle }));
    await refused(as(amina).post(`${hubs}/transfer`, { toUserId: baraka.id }));
    await refused(as(amina).delete(`${hubs}/people/${baraka.id}`));
    await refused(as(amina).patch(`${hubs}/people/${baraka.id}`, { role: "editor" }));
    await refused(as(baraka).post(`${hubs}/leave`));
    await refused(as(amina).delete(`/api/v1/collections/${c.id}/shares/${zawadi.id}`));
    await refused(as(amina).delete(`/api/v1/collections/${c.id}/invitations/${invitation.id}`));
    await refused(as(neema).delete(`/api/v1/collections/${only.id}`, { withHub: true }));
    expect(await prisma.hub.findUniqueOrThrow({ where: { id: hub.id } })).toMatchObject({
      hiddenAt: null,
      deletedAt: null,
    });
    expect(
      await prisma.hubMember.findFirstOrThrow({ where: { hubId: hub.id, userId: baraka.id } }),
    ).toMatchObject({ role: "manager" });
    expect(await prisma.collectionShare.count({ where: { collectionId: c.id } })).toBe(1);
    expect(
      (await prisma.hub.findUniqueOrThrow({ where: { id: only.hubId } })).deletedAt,
    ).toBeNull();
    // A plain delete of a collection that isn't the hub's last never asks.
    const spare = await create(amina, "Spare list");
    await as(amina).delete(`/api/v1/collections/${spare.id}`).expect(200);
    // Confirm it's you, and the same action goes through.
    await provedAt(amina.id);
    await as(amina).post(`${hubs}/hide`).expect(200);
  });
});
