import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { Collection, HubPage, SessionView, StartHubResult } from "@ntumie/types";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { signIn, signInHubOwner, withSession } from "./fixtures/sign-in";

// Start a hub (a hub with its first collection), the hub switcher, and a hub's page for everyone.
describe("start a hub, switch hubs, and a hub's page (e2e)", () => {
  let app: INestApplication, prisma: PrismaService;
  type Person = { id: string; token: string };
  const server = () => app.getHttpServer();
  const as = (r: request.Test, who: Person) => r.set(withSession(who.token));
  const person = async (
    name: string,
    { hub = false, plan = "free" }: { hub?: boolean; plan?: "free" | "premium" } = {},
  ): Promise<Person> => {
    const input = { email: `${name}-${randomUUID()}@example.com`, name };
    const r = await (hub ? signInHubOwner : signIn)(server(), input, { plan });
    return { id: r.id, token: r.token as string };
  };
  const link = () => `https://fixture-links.dev/${randomUUID()}`;
  const start = (who: Person, name: string, firstCollection: Record<string, unknown> = {}) =>
    as(request(server()).post("/api/v1/hubs"), who).send({
      name,
      firstCollection: { url: link(), ...firstCollection },
    });
  const started = async (who: Person, name: string, first: Record<string, unknown> = {}) =>
    (await start(who, name, first).expect(201)).body.data as StartHubResult;
  const session = async (who: Person) =>
    (await as(request(server()).get("/api/v1/session"), who).expect(200)).body.data as SessionView;
  const hubsOwned = (who: Person) => prisma.hub.count({ where: { ownerUserId: who.id } });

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

  it("makes the hub and its first collection together, current, audited", async () => {
    const amina = await person("amina", { hub: true });
    const url = link();
    const result = await started(amina, "  Seed swap  ", { url, title: "Swapping tomato seeds" });
    expect(result.name).toBe("Seed swap");
    const hub = await prisma.hub.findUniqueOrThrow({ where: { id: result.hubId } });
    expect(hub).toMatchObject({ ownerUserId: amina.id, name: "Seed swap", handle: result.handle });
    const collection = await prisma.collection.findUniqueOrThrow({
      where: { id: result.collectionId },
      include: { resources: true },
    });
    expect(collection).toMatchObject({
      hubId: hub.id,
      title: "Swapping tomato seeds",
      visibility: "public",
      creatorUserId: amina.id,
    });
    expect(collection.resources.map((row) => row.url)).toEqual([url]);
    const view = await session(amina);
    expect(view.currentHubId).toBe(hub.id);
    expect(view.hubs.map((row) => row.id)).toContain(hub.id);
    expect(
      await prisma.auditLog.count({
        where: { hubId: hub.id, actorUserId: amina.id, action: "hub.started" },
      }),
    ).toBe(1);
    // Left unnamed, the first collection gets the dated name; link-only keeps its setting.
    const dated = await started(amina, "Allotment", { visibility: "link" });
    const second = await prisma.collection.findUniqueOrThrow({
      where: { id: dated.collectionId },
    });
    expect(second.title).toMatch(/^Saved links, \d{1,2} [A-Z][a-z]{2}/);
    expect(second.visibility).toBe("link");
  });

  it("derives the handle from the name, avoiding hubs, reserved words and usernames", async () => {
    const tag = randomUUID().replaceAll("-", "").slice(0, 8);
    const one = await person("one");
    const two = await person("two");
    const first = await started(one, `Orchard ${tag}`);
    expect(first.handle).toBe(`orchard-${tag}`);
    expect((await started(two, `Orchard ${tag}`)).handle).toBe(`orchard-${tag}-2`);
    // Whole words, about 18 characters.
    expect((await started(one, `Kitchen garden notes ${tag}`)).handle).toMatch(
      /^kitchen-garden(-\d+)?$/,
    );
    expect((await started(two, "Discover")).handle).toMatch(/^discover-\d+$/);
    // Someone's username is theirs: a hub named like it takes the next handle.
    const username = `grove${tag}`;
    await prisma.user.update({ where: { id: one.id }, data: { username } });
    const grove = await started(two, username);
    expect(grove.handle).toBe(`${username}-2`);
  });

  it("refuses an empty name, a name the person already runs, and a name over 60", async () => {
    const neema = await person("neema");
    await started(neema, "Seed swap");
    const again = await start(neema, "seed SWAP").expect(409);
    expect(again.body.error.code).toBe("hub_name_taken");
    await start(neema, "   ").expect(400);
    await start(neema, "x".repeat(61)).expect(400);
    expect(await hubsOwned(neema)).toBe(1);
    // Another person may use the same name.
    await started(await person("other"), "Seed swap");
  });

  it("starts at most five hubs a day per person", async () => {
    const busy = await person("busy");
    for (let n = 1; n <= 5; n++) await started(busy, `Hub ${n}`);
    const refused = await start(busy, "Hub 6").expect(429);
    expect(refused.body.error.code).toBe("hub_limit");
    expect(await hubsOwned(busy)).toBe(5);
  });

  it("leaves nothing behind when the first collection is refused", async () => {
    const free = await person("free", { hub: true });
    const before = await session(free);
    const reservations = await prisma.hubHandleReservation.count();
    // Private is premium, and the creator owns the new hub, so their free plan decides.
    const premium = await start(free, "Private hub", { visibility: "private" }).expect(403);
    expect(premium.body.error.code).toBe("premium_required");
    // A link that isn't on the public web is refused after the hub was made: it is rolled back.
    const local = await start(free, "Local hub", { url: "http://127.0.0.1/notes" });
    expect(local.status).toBe(400);
    expect(await hubsOwned(free)).toBe(1);
    expect(await prisma.hubHandleReservation.count()).toBe(reservations);
    expect((await session(free)).currentHubId).toBe(before.currentHubId);
    // Neither refusal spent the day's allowance.
    for (let n = 1; n <= 5; n++) await started(free, `Kept ${n}`);
    // A premium person makes the hub with a private first collection.
    const paid = await person("paid", { plan: "premium" });
    const made = await started(paid, "Private hub", { visibility: "private" });
    expect(
      (await prisma.collection.findUniqueOrThrow({ where: { id: made.collectionId } })).visibility,
    ).toBe("private");
  });

  it("switches the current hub only to a hub the person has a role in", async () => {
    const halima = await person("halima", { hub: true });
    const stranger = await person("stranger", { hub: true });
    const first = (await session(halima)).currentHubId as string;
    const second = await started(halima, "Second");
    expect((await session(halima)).currentHubId).toBe(second.hubId);
    const choose = (hubId: string) =>
      as(request(server()).post("/api/v1/me/current-hub"), halima).send({ hubId });
    expect((await choose(first).expect(201)).body.data).toEqual({ currentHubId: first });
    expect((await session(halima)).currentHubId).toBe(first);
    const theirs = (await session(stranger)).currentHubId as string;
    expect((await choose(theirs).expect(403)).body.error.code).toBe("forbidden");
    await choose(randomUUID()).expect(403);
    await choose("not-a-hub").expect(400);
    expect((await session(halima)).currentHubId).toBe(first);
    await request(server()).post("/api/v1/me/current-hub").send({ hubId: first }).expect(401);
  });

  it("opens a hub with no public collections for everyone, with none listed", async () => {
    const david = await person("david", { plan: "premium" });
    const hub = await started(david, "Quiet hub", { visibility: "private" });
    for (const path of [`/api/v1/hubs/${hub.hubId}`, `/api/v1/hubs/by-handle/${hub.handle}`]) {
      const page = (await request(server()).get(path).expect(200)).body.data as HubPage;
      expect(page.hub).toMatchObject({
        id: hub.hubId,
        name: "Quiet hub",
        publicCollectionCount: 0,
      });
      expect(page.collections).toEqual([]);
    }
    // Its private collection stays private; its page names it nowhere.
    await request(server()).get(`/api/v1/collections/${hub.collectionId}`).expect(404);
  });

  it("sorts a hub's collections by last update or by name, a page at a time", async () => {
    const sorter = await person("sorter");
    const hub = await started(sorter, "Sorted", { title: "banana" });
    for (const title of ["Apple", "cherry", "Date"])
      await as(request(server()).post("/api/v1/collections"), sorter)
        .send({ title, visibility: "public" })
        .expect(201);
    const titles = async (path: string) => {
      const out: string[] = [];
      let cursor: string | null = null;
      do {
        const r = await request(server())
          .get(
            `${path}${path.includes("?") ? "&" : "?"}limit=2${cursor ? `&cursor=${cursor}` : ""}`,
          )
          .expect(200);
        out.push(...(r.body.data.collections ?? r.body.data).map((c: Collection) => c.title));
        cursor = r.body.meta.nextCursor;
      } while (cursor);
      return out;
    };
    expect(await titles(`/api/v1/hubs/${hub.hubId}?sort=name`)).toEqual([
      "Apple",
      "banana",
      "cherry",
      "Date",
    ]);
    expect(await titles(`/api/v1/hubs/${hub.hubId}/collections?sort=name`)).toEqual([
      "Apple",
      "banana",
      "cherry",
      "Date",
    ]);
    expect(await titles(`/api/v1/hubs/${hub.hubId}`)).toEqual([
      "Date",
      "cherry",
      "Apple",
      "banana",
    ]);
    // A cursor belongs to its own order.
    const updated = await request(server()).get(`/api/v1/hubs/${hub.hubId}?limit=1`).expect(200);
    await request(server())
      .get(`/api/v1/hubs/${hub.hubId}?sort=name&cursor=${updated.body.meta.nextCursor}`)
      .expect(400);
    await request(server()).get(`/api/v1/hubs/${hub.hubId}?sort=size`).expect(400);
    // Find narrows the list, any case, a page at a time; the hub's own count stays whole.
    expect(await titles(`/api/v1/hubs/${hub.hubId}?sort=name&q=A`)).toEqual([
      "Apple",
      "banana",
      "Date",
    ]);
    const found = await request(server()).get(`/api/v1/hubs/${hub.hubId}?q=nan`).expect(200);
    expect(found.body.data.collections.map((c: Collection) => c.title)).toEqual(["banana"]);
    expect(found.body.data.hub.publicCollectionCount).toBe(4);
  });
});
