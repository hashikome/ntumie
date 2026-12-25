import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { HubCollectionRows, HubOverview, HubProfile } from "@ntumie/types";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { signIn, signInHubOwner, withSession } from "./fixtures/sign-in";

// Manage's hub pages: the hub's profile (name, description, handle, Shuffle),
// Overview and Collections, each for the hub it names and the person's role in it.
describe("Manage › Hub: profile, overview and collections (e2e)", () => {
  let app: INestApplication, prisma: PrismaService;
  type Person = { id: string; token: string };
  const server = () => app.getHttpServer();
  const as = (r: request.Test, who: Person) => r.set(withSession(who.token));
  const person = async (name: string, hub = true): Promise<Person> => {
    const input = { email: `${name}-${randomUUID()}@example.com`, name };
    const r = await (hub ? signInHubOwner : signIn)(server(), input);
    return { id: r.id, token: r.token as string };
  };
  const hubOf = (who: Person) => prisma.hub.findFirstOrThrow({ where: { ownerUserId: who.id } });
  const patch = (who: Person, hubId: string, body: object) =>
    as(request(server()).patch(`/api/v1/hubs/${hubId}`), who).send(body);
  const collection = (hubId: string, title: string, visibility = "public") =>
    prisma.collection.create({ data: { hubId, title, visibility } });

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });
  afterAll(async () => {
    await app.close();
  });

  it("changes the name, description, picture and handle for the owner, audited", async () => {
    const amina = await person("amina");
    const hub = await hubOf(amina);
    const profile = (
      await as(request(server()).get(`/api/v1/hubs/${hub.id}/profile`), amina).expect(200)
    ).body.data as HubProfile;
    expect(profile).toEqual({
      id: hub.id,
      handle: hub.handle,
      name: hub.name,
      description: null,
      pictureSeed: 0,
      handleChangeAvailableAt: null,
      role: "owner",
      ownerName: null,
      state: { hidden: false, held: null, deleteAfter: null },
      collectionCount: 0,
      subscriberCount: 0,
    });
    const handle = `garden-${randomUUID().slice(0, 8)}`;
    const saved = (
      await patch(amina, hub.id, {
        name: "  Kitchen garden notes ",
        description: " A first-season gardener's shelf. ",
        handle,
      }).expect(200)
    ).body.data as HubProfile;
    expect(saved).toMatchObject({
      name: "Kitchen garden notes",
      description: "A first-season gardener's shelf.",
      handle,
      pictureSeed: 0,
    });
    expect(Date.parse(saved.handleChangeAvailableAt ?? "")).toBeGreaterThan(Date.now());
    // Shuffle draws the next picture each time.
    expect((await patch(amina, hub.id, { shuffle: true }).expect(200)).body.data.pictureSeed).toBe(
      1,
    );
    expect((await patch(amina, hub.id, { shuffle: true }).expect(200)).body.data.pictureSeed).toBe(
      2,
    );
    // The hub's page and the session carry the seed, so a picture's address changes with it.
    const page = await request(server()).get(`/api/v1/hubs/${hub.id}`).expect(200);
    expect(page.body.data.hub.pictureSeed).toBe(2);
    const session = await as(request(server()).get("/api/v1/session"), amina).expect(200);
    expect(session.body.data.hubs[0].pictureSeed).toBe(2);
    // Saving what is already there changes and records nothing.
    const before = await prisma.auditLog.count({ where: { hubId: hub.id } });
    await patch(amina, hub.id, { name: "Kitchen garden notes" }).expect(200);
    expect(await prisma.auditLog.count({ where: { hubId: hub.id } })).toBe(before);
    const actions = (
      await prisma.auditLog.findMany({ where: { hubId: hub.id }, select: { action: true } })
    ).map((row) => row.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        "hub.name_changed",
        "hub.description_changed",
        "hub.handle_changed",
        "hub.picture_changed",
      ]),
    );
    // An empty description clears it; a blank name is refused.
    expect(
      (await patch(amina, hub.id, { description: "  " }).expect(200)).body.data.description,
    ).toBe(null);
    await patch(amina, hub.id, { name: "   " }).expect(400);
    await patch(amina, hub.id, { name: "x".repeat(61) }).expect(400);
    await patch(amina, hub.id, { shuffle: false }).expect(400);
    await patch(amina, hub.id, { pictureSeed: 7 }).expect(400);
  });

  it("caps a description at 500 when it changes, and keeps a longer one until then", async () => {
    const baraka = await person("baraka");
    const hub = await hubOf(baraka);
    await patch(baraka, hub.id, { description: "x".repeat(501) }).expect(400);
    await patch(baraka, hub.id, { description: "x".repeat(500) }).expect(200);
    // A description written before the cap stays, and the profile still saves around it.
    const long = "An older, longer description. ".repeat(40).trim();
    await prisma.hub.update({ where: { id: hub.id }, data: { description: long } });
    await patch(baraka, hub.id, { name: "Baraka's shelf", description: long }).expect(200);
    const kept = await prisma.hub.findUniqueOrThrow({ where: { id: hub.id } });
    expect(kept).toMatchObject({ name: "Baraka's shelf", description: long });
    await patch(baraka, hub.id, { description: `${long} More.` }).expect(400);
  });

  it("refuses a hub the person has no role in, and anyone signed out", async () => {
    const owner = await person("owner");
    const stranger = await person("stranger");
    const hubless = await person("hubless", false);
    const hub = await hubOf(owner);
    for (const who of [stranger, hubless]) {
      for (const body of [{ name: "Not theirs" }, { shuffle: true }, { handle: "not-theirs" }])
        await patch(who, hub.id, body).expect(403);
      for (const path of ["profile", "manage/overview", "manage/collections"])
        await as(request(server()).get(`/api/v1/hubs/${hub.id}/${path}`), who).expect(403);
      await as(
        request(server()).get(`/api/v1/hubs/${hub.id}/handle-availability?handle=free-one`),
        who,
      ).expect(403);
    }
    await request(server()).patch(`/api/v1/hubs/${hub.id}`).send({ name: "x" }).expect(401);
    await request(server()).get(`/api/v1/hubs/${hub.id}/manage/overview`).expect(401);
    expect((await prisma.hub.findUniqueOrThrow({ where: { id: hub.id } })).name).toBe(hub.name);
    await patch(owner, randomUUID(), { name: "Nowhere" }).expect(403);
  });

  it("lists the current hub's collections only, after a switch too", async () => {
    const chiku = await person("chiku");
    const first = await hubOf(chiku);
    const second = await prisma.hub.create({
      data: { ownerUserId: chiku.id, handle: `second-${randomUUID().slice(0, 8)}`, name: "Second" },
    });
    const kept = await collection(first.id, "In the first", "private");
    await collection(second.id, "In the second");
    await prisma.collectionHold.create({
      data: {
        collectionId: kept.id,
        actorUserId: chiku.id,
        reason: "spam",
        title: "Held collection",
        hubHandle: "held-hub",
        links: 0,
      },
    });
    // A collection shared with them lives in another hub: Your home's Shared with me, not here.
    const other = await person("other");
    const shared = await collection((await hubOf(other)).id, "Shared with chiku");
    await prisma.collectionShare.create({
      data: { collectionId: shared.id, userId: chiku.id, role: "viewer" },
    });
    const rows = async (hubId: string) =>
      (
        await as(request(server()).get(`/api/v1/hubs/${hubId}/manage/collections`), chiku).expect(
          200,
        )
      ).body.data as HubCollectionRows;
    const listed = await rows(first.id);
    expect(listed.total).toBe(1);
    expect(listed.collections).toEqual([
      {
        id: kept.id,
        title: "In the first",
        visibility: "private",
        held: true,
        madeBy: null,
        links: 0,
        saves: 0,
        updatedAt: kept.updatedAt.toISOString(),
      },
    ]);
    await as(request(server()).post("/api/v1/me/current-hub"), chiku)
      .send({ hubId: second.id })
      .expect(201);
    const session = await as(request(server()).get("/api/v1/session"), chiku).expect(200);
    expect(session.body.data.currentHubId).toBe(second.id);
    const switched = await rows(session.body.data.currentHubId);
    expect(switched.collections.map((row) => row.title)).toEqual(["In the second"]);
    // The team's Holds are for the team only.
    await as(request(server()).get("/api/v1/operations/holds"), chiku).expect(403);
  });

  it("pages Manage › Collections, recently updated first", async () => {
    const dawa = await person("dawa");
    const hub = await hubOf(dawa);
    await prisma.collection.createMany({
      data: Array.from({ length: 52 }, (_, n) => ({
        hubId: hub.id,
        title: `Collection ${n}`,
        updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, n)),
      })),
    });
    const page = (cursor?: string) =>
      as(
        request(server()).get(
          `/api/v1/hubs/${hub.id}/manage/collections${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
        ),
        dawa,
      ).expect(200);
    const one = await page();
    expect(one.body.data.total).toBe(52);
    expect(one.body.data.collections).toHaveLength(50);
    expect(one.body.data.collections[0].title).toBe("Collection 51");
    const two = await page(one.body.meta.nextCursor);
    expect(two.body.data.collections.map((row: { title: string }) => row.title)).toEqual([
      "Collection 1",
      "Collection 0",
    ]);
    expect(two.body.meta.nextCursor).toBeNull();
    await as(
      request(server()).get(`/api/v1/hubs/${hub.id}/manage/collections?cursor=nonsense`),
      dawa,
    ).expect(400);
    // A search of titles: every word in the title, with how many match; its pages keep it.
    const found = await as(
      request(server()).get(`/api/v1/hubs/${hub.id}/manage/collections?q=collection%205`),
      dawa,
    ).expect(200);
    expect(found.body.data.total).toBe(52);
    expect(found.body.data.matching).toBe(found.body.data.collections.length);
    expect(found.body.data.collections.every((row: { title: string }) => /5/.test(row.title))).toBe(
      true,
    );
    expect(found.body.data.collections.map((row: { title: string }) => row.title)).toContain(
      "Collection 5",
    );
    // The search reads the owner's name too; Visibility narrows to one read setting.
    const mine = await prisma.collection.create({
      data: { hubId: hub.id, title: "Seed swap", visibility: "private", creatorUserId: dawa.id },
    });
    const list = async (query: string) =>
      (
        await as(
          request(server()).get(`/api/v1/hubs/${hub.id}/manage/collections?${query}`),
          dawa,
        ).expect(200)
      ).body.data;
    const { username } = await prisma.user.findUniqueOrThrow({ where: { id: dawa.id } });
    const byOwner = await list(`q=${encodeURIComponent(username)}`);
    expect(byOwner.matching).toBe(1);
    expect(byOwner.collections[0]).toMatchObject({
      id: mine.id,
      madeBy: { id: dawa.id, name: expect.any(String) },
    });
    expect((await list("visibility=private")).collections.map((c: { id: string }) => c.id)).toEqual(
      [mine.id],
    );
    expect((await list("visibility=link")).matching).toBe(0);
    await as(
      request(server()).get(`/api/v1/hubs/${hub.id}/manage/collections?visibility=published`),
      dawa,
    ).expect(400);
  });

  it("sums up the hub for Overview: saves, what waits, the latest collections and comments", async () => {
    const eshe = await person("eshe");
    const reader = await person("reader");
    const hub = await hubOf(eshe);
    await prisma.collection.create({
      data: { hubId: hub.id, title: "Older", updatedAt: new Date(Date.now() - 86400000) },
    });
    const latest = await collection(hub.id, "Latest");
    await prisma.collectionSave.create({ data: { collectionId: latest.id, userId: reader.id } });
    // One question answered, one waiting, one hidden; the hidden one doesn't wait for anyone.
    const ask = (body: string, state = "visible") =>
      prisma.collectionComment.create({
        data: { collectionId: latest.id, authorUserId: reader.id, body, state },
      });
    const answered = await ask("Which soil first?");
    await prisma.collectionComment.create({
      data: {
        collectionId: latest.id,
        authorUserId: eshe.id,
        parentId: answered.id,
        body: "Loam.",
        accepted: true,
      },
    });
    await ask("Is compost enough?");
    await ask("Spam", "hidden");
    // An invitation into the hub waits; a lapsed one doesn't count.
    for (const days of [1, -1])
      await prisma.hubInvitation.create({
        data: {
          hubId: hub.id,
          email: `invited-${randomUUID()}@example.com`,
          role: "editor",
          tokenHash: randomUUID().replaceAll("-", ""),
          expiresAt: new Date(Date.now() + days * 86400000),
        },
      });
    await prisma.importDraft.create({
      data: {
        userId: eshe.id,
        hubId: hub.id,
        sourceKind: "csv",
        fileName: "links.csv",
        expiresAt: new Date(Date.now() + 86400000),
      },
    });
    // Another hub's activity stays out.
    await collection((await hubOf(reader)).id, "Someone else's");
    const overview = (
      await as(request(server()).get(`/api/v1/hubs/${hub.id}/manage/overview`), eshe).expect(200)
    ).body.data as HubOverview;
    expect(overview).toMatchObject({
      saves: "few",
      questionsWaiting: 1,
      importsWaiting: 1,
      invitationsWaiting: 1,
    });
    expect(overview.latestCollections.map((row) => row.title)).toEqual(["Latest", "Older"]);
    expect(overview.latestCollections[0]).toMatchObject({ saves: "few", visibility: "public" });
    expect(overview.latestComments.map((row) => [row.body, row.state, row.replies])).toEqual([
      ["Spam", "hidden", 0],
      ["Is compost enough?", "waiting", 0],
      ["Which soil first?", "answered", 1],
    ]);
    expect(overview.latestComments[0]).toMatchObject({
      collectionId: latest.id,
      collectionTitle: "Latest",
      author: { id: reader.id },
    });
  });

  it("pages collections updated within one millisecond, and at one same instant, without a gap", async () => {
    const gita = await person("gita");
    const hub = await hubOf(gita);
    const row = async (title: string, at: string) => {
      const made = await collection(hub.id, title);
      // A plain update would have its trigger stamp the row with now().
      await prisma.$executeRaw`DELETE FROM collections WHERE id = ${made.id}::uuid`;
      await prisma.$executeRaw`INSERT INTO collections (id, hub_id, title, visibility, updated_at)
        VALUES (${made.id}::uuid, ${hub.id}::uuid, ${title}, 'public', ${at}::timestamptz)`;
      return made.id;
    };
    const tied: string[] = [];
    for (let n = 0; n < 60; n++) tied.push(await row(`Tied ${n}`, "2026-03-01T10:00:00.123456Z"));
    const close: string[] = [];
    for (const micros of ["789", "788", "001"])
      close.push(await row(`Close ${micros}`, `2026-03-01T10:00:00.124${micros}Z`));
    const older = await row("Older", "2026-03-01T10:00:00.123001Z");
    const expected = [...close, ...tied.sort().reverse(), older];
    const walk = async (
      path: string,
      who: Person | null,
      ids: (data: never) => { id: string }[],
    ) => {
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const to = `${path}${cursor ? `${path.includes("?") ? "&" : "?"}cursor=${encodeURIComponent(cursor)}` : ""}`;
        const req = request(server()).get(to);
        const page = await (who ? as(req, who) : req).expect(200);
        seen.push(...ids(page.body.data as never).map((c) => c.id));
        cursor = page.body.meta.nextCursor;
      } while (cursor && seen.length <= expected.length);
      return seen;
    };
    expect(
      await walk(
        `/api/v1/hubs/${hub.id}/manage/collections`,
        gita,
        (data: HubCollectionRows) => data.collections,
      ),
    ).toEqual(expected);
    for (const limit of [1, 7])
      expect(
        await walk(`/api/v1/hubs/${hub.id}/collections?limit=${limit}`, null, (data) => data),
      ).toEqual(expected);
    const cursorFor = (u: unknown) =>
      Buffer.from(JSON.stringify({ u, id: older })).toString("base64url");
    for (const bad of [
      "yesterday",
      "2026-02-31T10:00:00.000000Z",
      "0000-01-01T00:00:00.000000Z",
      7,
    ])
      for (const path of ["manage/collections", "collections"])
        await as(
          request(server()).get(`/api/v1/hubs/${hub.id}/${path}?cursor=${cursorFor(bad)}`),
          gita,
        ).expect(400);
  });

  it("records interest in uploading a hub picture (a fake door)", async () => {
    const fumo = await person("fumo");
    await as(request(server()).post("/api/v1/interest"), fumo)
      .send({ feature: "hub_picture" })
      .expect(201);
    expect(
      await prisma.featureInterest.count({ where: { feature: "hub_picture", userId: fumo.id } }),
    ).toBe(1);
  });
});
