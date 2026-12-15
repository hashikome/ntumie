import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { SessionView } from "@ntumie/types";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { currentHub, hubRole } from "../src/modules/hubs/current-hub";
import { ensurePersonalHub } from "../src/modules/hubs/hub-onboarding";
import { signInHubOwner, signInWithCode } from "./fixtures/sign-in";

// A person can own several hubs; the current hub is where new work goes and what Manage acts on.
describe("several hubs and the current hub (e2e)", () => {
  let app: INestApplication, prisma: PrismaService;
  type Person = { id: string; token: string };
  const server = () => app.getHttpServer();
  const as = (r: request.Test, who: Person) => r.set("Authorization", `Bearer ${who.token}`);
  const person = async (name: string, hub = true): Promise<Person> => {
    const input = { email: `${name}-${randomUUID()}@example.com`, name };
    const r = await (hub ? signInHubOwner : signInWithCode)(server(), input, { plan: "premium" });
    return { id: r.body.user.id, token: r.headers["set-auth-token"] as string };
  };
  // A second hub, inserted directly (Start a hub has its own spec).
  const secondHub = (owner: Person) =>
    prisma.hub.create({
      data: {
        ownerUserId: owner.id,
        handle: `second-${randomUUID().slice(0, 8)}`,
        name: "Second hub",
        createdAt: new Date(Date.now() + 1000),
      },
    });
  const session = async (who: Person) =>
    (await as(request(server()).get("/api/v1/session"), who).expect(200)).body.data as SessionView;
  const create = async (who: Person, title: string) =>
    (
      await as(request(server()).post("/api/v1/collections"), who)
        .send({ title, visibility: "private" })
        .expect(201)
    ).body.data as { id: string; hubId: string };
  const titles = async (who: Person, hubId: string) =>
    (
      (await as(request(server()).get(`/api/v1/hubs/${hubId}/collections`), who).expect(200)).body
        .data as { title: string }[]
    )
      .map((row) => row.title)
      .sort();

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

  it("makes a first hub the current hub, and the session lists the person's hubs", async () => {
    const amina = await person("amina");
    const first = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: amina.id } });
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: amina.id } });
    expect(stored.currentHubId).toBe(first.id);
    const second = await secondHub(amina);
    const view = await session(amina);
    expect(view.currentHubId).toBe(first.id);
    expect(view.hubs).toEqual([
      {
        id: first.id,
        name: first.name,
        handle: first.handle,
        role: "owner",
        pictureSeed: 0,
        premium: true,
      },
      {
        id: second.id,
        name: "Second hub",
        handle: second.handle,
        role: "owner",
        pictureSeed: 0,
        premium: true,
      },
    ]);
  });

  it("honours the chosen hub, falls back to the oldest owned, and never makes another's hub current", async () => {
    const baraka = await person("baraka");
    const stranger = await person("stranger");
    const first = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: baraka.id } });
    const second = await secondHub(baraka);
    const theirs = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: stranger.id } });
    const choose = (currentHubId: string | null) =>
      prisma.user.update({ where: { id: baraka.id }, data: { currentHubId } });

    await choose(second.id);
    expect((await currentHub(prisma, baraka.id))?.id).toBe(second.id);
    expect((await session(baraka)).currentHubId).toBe(second.id);

    await choose(null);
    expect((await currentHub(prisma, baraka.id))?.id).toBe(first.id);

    await choose(theirs.id);
    expect(await hubRole(prisma, baraka.id, theirs.id)).toBeNull();
    expect((await currentHub(prisma, baraka.id))?.id).toBe(first.id);
    const view = await session(baraka);
    expect(view.currentHubId).toBe(first.id);
    expect(view.hubs.map((hub) => hub.id)).not.toContain(theirs.id);
    // Nor can they change it.
    await as(request(server()).patch(`/api/v1/hubs/${theirs.id}`), baraka)
      .send({ name: "Not theirs" })
      .expect(403);
    expect((await prisma.hub.findUniqueOrThrow({ where: { id: theirs.id } })).name).not.toBe(
      "Not theirs",
    );

    // A person with no hub has no current hub.
    const hubless = await person("hubless", false);
    expect(await currentHub(prisma, hubless.id)).toBeNull();
    expect(await session(hubless)).toMatchObject({ currentHubId: null, hubs: [] });
  });

  it("makes one hub from two first saves at once", async () => {
    const direct = await person("direct", false);
    // Two transactions of their own (outside the request's authority lock): the row lock decides.
    const [one, two] = await Promise.all([
      ensurePersonalHub(prisma, direct.id),
      ensurePersonalHub(prisma, direct.id),
    ]);
    expect(one.id).toBe(two.id);
    expect(await prisma.hub.count({ where: { ownerUserId: direct.id } })).toBe(1);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: direct.id } })).currentHubId).toBe(
      one.id,
    );

    const viaApi = await person("via-api", false);
    const [a, b] = await Promise.all([create(viaApi, "One"), create(viaApi, "Two")]);
    expect(a.hubId).toBe(b.hubId);
    expect(await prisma.hub.count({ where: { ownerUserId: viaApi.id } })).toBe(1);
  });

  it("keeps a first hub's numbered handle off another person's username", async () => {
    const name = `neema${randomUUID().slice(0, 6)}`;
    const neema = await person("neema", false);
    const other = await person("other", false);
    const holder = await person("holder");
    await prisma.user.update({ where: { id: neema.id }, data: { username: name } });
    await prisma.user.update({ where: { id: other.id }, data: { username: `${name}-2` } });
    await prisma.hub.create({ data: { ownerUserId: holder.id, handle: name, name: "Taken" } });
    expect((await ensurePersonalHub(prisma, neema.id)).handle).toBe(`${name}-3`);
    // Their own username is theirs to take.
    expect((await ensurePersonalHub(prisma, other.id)).handle).toBe(`${name}-2`);
  });

  it("puts new collections, first saves and imports into the current hub, and scopes each hub", async () => {
    const chiku = await person("chiku");
    const first = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: chiku.id } });
    const second = await secondHub(chiku);
    expect((await create(chiku, "In the first")).hubId).toBe(first.id);

    await prisma.user.update({ where: { id: chiku.id }, data: { currentHubId: second.id } });
    expect((await create(chiku, "In the second")).hubId).toBe(second.id);
    const saved = (
      await as(request(server()).post("/api/v1/capture"), chiku)
        .send({
          operationId: randomUUID(),
          destination: "new",
          startedAt: Date.now(),
          link: { url: `https://fixture-links.dev/${randomUUID()}` },
        })
        .expect(201)
    ).body.data as { collectionId: string };
    expect(
      (await prisma.collection.findUniqueOrThrow({ where: { id: saved.collectionId } })).hubId,
    ).toBe(second.id);
    const draft = (
      await as(request(server()).post("/api/v1/imports"), chiku)
        .field("sourceKind", "text")
        .attach("file", Buffer.from(`https://fixture-links.dev/${randomUUID()}\n`), "links.txt")
        .expect(201)
    ).body.data as { id: string };
    expect((await prisma.importDraft.findUniqueOrThrow({ where: { id: draft.id } })).hubId).toBe(
      second.id,
    );

    // Each hub shows its own collections.
    expect(await titles(chiku, first.id)).toEqual(["In the first"]);
    expect((await titles(chiku, second.id)).includes("In the first")).toBe(false);
    expect(await titles(chiku, second.id)).toContain("In the second");
    // Save a link offers every collection in every hub the person is in.
    const destinations = (
      (await as(request(server()).get("/api/v1/capture/destinations"), chiku).expect(200)).body
        .data as { title: string }[]
    ).map((row) => row.title);
    expect(destinations).toEqual(expect.arrayContaining(["In the first", "In the second"]));
  });
});
