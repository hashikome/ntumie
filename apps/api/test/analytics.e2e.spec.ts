import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { HubAnalytics, HubOverview } from "@ntumie/types";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { utcDay } from "../src/modules/analytics/reading-counts";
import { signIn } from "./fixtures/sign-in";

// Reading counts: a reader's views and clicks counted once per beacon by day, never who; the hub's
// own people not counted; Analytics with the period before, and saves "few" below five.
describe("Analytics (HTTP)", () => {
  let app: INestApplication, prisma: PrismaService;
  type Actor = { id: string; cookie: string };
  let owner: Actor, reader: Actor, editor: Actor;
  const origin = process.env.API_PUBLIC_ORIGIN ?? "http://localhost:4004";
  const server = () => app.getHttpServer();
  async function login(name: string): Promise<Actor> {
    const email = `reading-${name}-${randomUUID()}@example.com`;
    const r = await signIn(server(), { email, name }, { plan: "premium", authenticator: true });
    return { id: r.id, cookie: `session=${r.token}` };
  }
  const as = (method: "get" | "post", path: string, actor?: Actor) => {
    const r = request(server())[method](path).set("Origin", origin);
    return actor ? r.set("Cookie", actor.cookie) : r;
  };
  async function collection(visibility: string, title: string) {
    const made = await as("post", "/api/v1/collections", owner)
      .send({ title, visibility })
      .expect(201);
    return prisma.collection.findUniqueOrThrow({ where: { id: made.body.data.id } });
  }
  const view = (id: string, actor?: Actor, source = "discover", eventId = randomUUID()) =>
    as("post", `/api/v1/collections/${id}/views`, actor).send({ eventId, source });
  const click = (id: string, actor?: Actor, eventId = randomUUID()) =>
    as("post", `/api/v1/resources/${id}/clicks`, actor).send({ eventId });
  const analytics = async (hubId: string, query = "") =>
    (await as("get", `/api/v1/hubs/${hubId}/analytics${query}`, owner).expect(200)).body
      .data as HubAnalytics;
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    [owner, reader, editor] = await Promise.all(["owner", "reader", "editor"].map(login));
  });
  beforeEach(async () => {
    await prisma.requestBudget.deleteMany();
  });
  afterAll(async () => {
    await app?.close();
  });

  it("counts a reader's views and clicks once each, never the hub's own people", async () => {
    const c = await collection("public", "Seed swaps");
    await prisma.hubMember.create({ data: { hubId: c.hubId, userId: editor.id, role: "editor" } });
    const link = await prisma.resource.create({
      data: {
        collectionId: c.id,
        kind: "external_link",
        url: "https://www.seeds.example/a",
        position: 1,
      },
    });
    const eventId = randomUUID();
    expect((await view(c.id, reader, "search", eventId).expect(200)).body.data).toEqual({
      counted: true,
    });
    // A retry counts once; the owner, an editor and a contributor never; a signed-out reader does.
    await view(c.id, reader, "search", eventId).expect(200);
    const contributor = await login("contributor");
    await prisma.collectionShare.create({
      data: { collectionId: c.id, userId: contributor.id, role: "contributor" },
    });
    for (const actor of [owner, editor, contributor])
      expect((await view(c.id, actor).expect(200)).body.data).toEqual({ counted: false });
    await view(c.id).expect(200);
    const rows = await prisma.collectionDailyViews.findMany({ where: { collectionId: c.id } });
    expect(rows.map((r) => [r.source, r.count]).sort()).toEqual([
      ["discover", 1],
      ["search", 1],
    ]);
    await click(link.id, reader).expect(200);
    await click(link.id, owner).expect(200);
    expect(
      await prisma.resourceDailyClicks.findMany({ where: { resourceId: link.id } }),
    ).toMatchObject([{ count: 1 }]);
    // Nothing that names a reader is kept.
    expect(await prisma.readingEvent.findUnique({ where: { eventId } })).not.toBeNull();
    // A bad source, a heading and an unknown collection are refused.
    await view(c.id, reader, "twitter").expect(400);
    const heading = await prisma.resource.create({
      data: { collectionId: c.id, kind: "heading", titleOverride: "Beans", position: 2 },
    });
    await click(heading.id, reader).expect(404);
    await view(randomUUID(), reader).expect(404);
  });

  it("counts a link-only collection's readers only with its key, which is never kept", async () => {
    const c = await collection("link", "Allotment plan");
    const key = (await as("get", `/api/v1/collections/${c.id}`, owner).expect(200)).body.data
      .linkKey as string;
    await view(c.id, reader).expect(404);
    await as("post", `/api/v1/collections/${c.id}/views?k=${key}`, reader)
      .send({ eventId: randomUUID(), source: "shared" })
      .expect(200);
    expect(await prisma.collectionDailyViews.findMany({ where: { collectionId: c.id } })).toEqual([
      expect.objectContaining({ source: "shared", count: 1 }),
    ]);
  });

  it("shows those who run the hub the period and the one before, few below five", async () => {
    const solo = await login("solo-owner");
    owner = solo;
    const a = await collection("public", "Kitchen garden");
    const b = await collection("public", "Composting");
    const link = await prisma.resource.create({
      data: {
        collectionId: a.id,
        kind: "external_link",
        url: "https://www.rhs.example/beds",
        position: 1,
      },
    });
    // 12 views of a over the last week, 6 the week before; 3 of b; 7 clicks; subscribers.
    await prisma.collectionDailyViews.createMany({
      data: [
        { collectionId: a.id, day: new Date(utcDay(0)), source: "discover", count: 9 },
        { collectionId: a.id, day: new Date(utcDay(2)), source: "shared", count: 3 },
        { collectionId: a.id, day: new Date(utcDay(8)), source: "discover", count: 6 },
        { collectionId: b.id, day: new Date(utcDay(1)), source: "search", count: 3 },
      ],
    });
    await prisma.resourceDailyClicks.create({
      data: { resourceId: link.id, day: new Date(utcDay(0)), count: 7 },
    });
    await as("post", `/api/v1/collections/${a.id}/save`, reader).expect(201);
    // The owner's own save is not a reader's: it counts nowhere.
    await as("post", `/api/v1/collections/${b.id}/save`, owner).expect(201);
    const week = await analytics(a.hubId, "?period=7");
    expect(week.days).toHaveLength(7);
    expect(week.days.at(-1)).toBe(utcDay(0));
    expect(week.tiles).toEqual({
      views: { now: 15, change: 150 },
      clicks: { now: 7, change: "new" },
      saves: { now: "few", change: null },
      subscribers: { now: 0, change: null },
    });
    expect(week.series.views).toEqual([0, 0, 0, 0, 3, 3, 9]);
    expect(week.series.saves).toEqual([0, 0, 0, 0, 0, 0, "few"]);
    expect(week.top.map((row) => [row.title, row.views, row.clicks, row.saves])).toEqual([
      ["Kitchen garden", 12, 7, "few"],
      ["Composting", 3, 0, 0],
    ]);
    expect(week.sources).toEqual([
      { source: "discover", percent: 60 },
      { source: "search", percent: 20 },
      { source: "shared", percent: 20 },
      { source: "hub", percent: 0 },
      { source: "other", percent: 0 },
    ]);
    expect(week.links).toEqual([
      {
        resourceId: link.id,
        title: "https://www.rhs.example/beds",
        site: "rhs.example",
        collection: { id: a.id, title: "Kitchen garden" },
        clicks: 7,
      },
    ]);
    expect(week.subscribers).toEqual({ now: 0, gained: 0, lost: 0 });
    // One collection: no subscribers, and only its own counts.
    const one = await analytics(a.hubId, `?period=28&collection=${b.id}`);
    expect(one.tiles.subscribers).toBeUndefined();
    expect(one.subscribers).toBeNull();
    expect(one.tiles.views).toEqual({ now: 3, change: "new" });
    expect(one.tiles.saves).toEqual({ now: 0, change: null });
    expect(one.sources?.[0]).toEqual({ source: "search", percent: 100 });
    expect(one.top.map((row) => row.title)).toEqual(["Composting"]);
    // Overview: views over 28 days, the hub's and each latest collection's.
    const overview = (await as("get", `/api/v1/hubs/${a.hubId}/manage/overview`, owner).expect(200))
      .body.data as HubOverview;
    expect(overview.views28).toBe(21);
    expect(overview.saves).toBe("few");
    expect(
      Object.fromEntries(overview.latestCollections.map((row) => [row.title, row.views28])),
    ).toEqual({ "Kitchen garden": 18, Composting: 3 });
    expect(overview.latestCollections.find((row) => row.title === "Composting")?.saves).toBe(0);
    // Not for an editor or a stranger; not another hub's collection; not a period it doesn't keep.
    await prisma.hubMember.create({ data: { hubId: a.hubId, userId: editor.id, role: "editor" } });
    await as("get", `/api/v1/hubs/${a.hubId}/analytics`, editor).expect(403);
    await as("get", `/api/v1/hubs/${a.hubId}/analytics`, reader).expect(403);
    await as("get", `/api/v1/hubs/${a.hubId}/analytics?collection=${randomUUID()}`, owner).expect(
      404,
    );
    await as("get", `/api/v1/hubs/${a.hubId}/analytics?period=30`, owner).expect(400);
  });
});
