import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import {
  type Collection,
  type CollectionSearchHit,
  type DiscoverOverview,
  type HubCard,
  searchMarkEnd,
  searchMarkStart,
} from "@ntumie/types";
import request from "supertest";
import { App } from "supertest/types";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { ResourceKind } from "../src/common/enums/resource-kind.enum";
import { PrismaService } from "../src/database/prisma.service";
import { signInHubOwner, withSession } from "./fixtures/sign-in";

// Discover's lists (slice 7): hubs by subscribers or age, the viewer's own hubs left out of the
// overview, For you from the viewer's saves, readers' saves only, and search that finds a
// collection by the titles of its links and says why each result matched.
describe("Discover (e2e)", () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const server = () => app.getHttpServer();
  // Made-up words, unique to this run, so other fixtures never match.
  const word = (stem: string) =>
    `${stem}${randomUUID()
      .replace(/[^a-f]/g, "")
      .slice(0, 6)}`;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication<INestApplication<App>>({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });
  afterAll(async () => {
    await app.close();
  });

  const person = async (name: string) => {
    const login = await signInHubOwner(
      server(),
      { email: `discover-${randomUUID()}@example.com`, name },
      { plan: "premium" },
    );
    const token = login.token as string;
    const id = login.id as string;
    const hubId = (
      await prisma.hub.findFirstOrThrow({ where: { ownerUserId: id }, select: { id: true } })
    ).id;
    const create = async (title: string, tags: string[] = [], description?: string) => {
      const collectionId = (
        await request(server())
          .post("/api/v1/collections")
          .set(withSession(token))
          .send({ title, description, visibility: "public" })
          .expect(201)
      ).body.data.id as string;
      for (const name of tags) {
        const tag = await prisma.tag.upsert({ where: { name }, update: {}, create: { name } });
        await prisma.collectionTag.create({ data: { collectionId, tagId: tag.id, itemCount: 1 } });
      }
      return collectionId;
    };
    const as = (method: "get" | "post", path: string) =>
      request(server())[method](path).set(withSession(token));
    return { token, id, hubId, create, as };
  };
  const save = (who: { as: (m: "post", p: string) => request.Test }, collectionId: string) =>
    who.as("post", `/api/v1/collections/${collectionId}/save`).expect(201);

  it("orders hubs by subscribers or age, and leaves the viewer's own out of the overview", async () => {
    const big = await person("Big hub keeper");
    const bigger = await person("Bigger hub keeper");
    await big.create("Big hub's guide");
    await big.create("Big hub's second guide");
    await bigger.create("Bigger hub's guide");
    await prisma.hub.update({ where: { id: big.hubId }, data: { subscriberCount: 900_000 } });
    await prisma.hub.update({ where: { id: bigger.hubId }, data: { subscriberCount: 900_001 } });
    const bySubscribers = (await request(server()).get("/api/v1/discover/hubs?limit=2").expect(200))
      .body.data as HubCard[];
    expect(bySubscribers.map((hub) => hub.id)).toEqual([bigger.hubId, big.hubId]);
    const newest = (
      await request(server()).get("/api/v1/discover/hubs?order=newest&limit=1").expect(200)
    ).body.data as HubCard[];
    expect(newest[0]?.id).toBe(bigger.hubId);
    await request(server()).get("/api/v1/discover/hubs?order=popular").expect(400);

    const overview = (await bigger.as("get", "/api/v1/discover/overview").expect(200)).body
      .data as DiscoverOverview;
    expect(overview.hubs.map((hub) => hub.id)).not.toContain(bigger.hubId);
    expect(overview.hubs[0]?.id).toBe(big.hubId);
    expect(overview.newest).toHaveLength(3);
    const signedOut = (await request(server()).get("/api/v1/discover/overview").expect(200)).body
      .data as DiscoverOverview;
    expect(signedOut.hubs[0]?.id).toBe(bigger.hubId);
    expect(signedOut.forYou).toEqual([]);
    await prisma.hub.updateMany({
      where: { id: { in: [big.hubId, bigger.hubId] } },
      data: { subscriberCount: 0 },
    });
  });

  it("counts readers' saves, says what the viewer saved, and orders a tag's list", async () => {
    const topic = word("tagword");
    const keeper = await person("Tag keeper");
    const reader = await person("Tag reader");
    const older = await keeper.create("Older tagged guide", [topic]);
    const newer = await keeper.create("Newer tagged guide", [topic]);
    await prisma.collection.update({
      where: { id: older },
      data: { publishedAt: new Date(Date.now() - 86_400_000) },
    });
    await save(keeper, older); // the hub's own save: not a reader's
    await save(reader, older);

    const popular = (
      await reader.as("get", `/api/v1/discover?tag=${topic}&order=popular`).expect(200)
    ).body.data as Collection[];
    expect(popular.map((c) => c.id)).toEqual([older, newer]);
    expect(popular[0]).toMatchObject({ saveCount: 1, viewer: { saved: true, yours: false } });
    expect(popular[1]).toMatchObject({ saveCount: 0, viewer: { saved: false, yours: false } });
    const newest = (
      await keeper.as("get", `/api/v1/discover?tag=${topic}&order=newest`).expect(200)
    ).body.data as Collection[];
    expect(newest.map((c) => c.id)).toEqual([newer, older]);
    expect(newest[0]?.viewer).toEqual({ saved: false, yours: true });
    const signedOut = (await request(server()).get(`/api/v1/discover?tag=${topic}`).expect(200))
      .body.data as Collection[];
    expect(signedOut[0]).not.toHaveProperty("viewer");
    // Paging through a ranked list, and a cursor that isn't one of its own.
    const first = await request(server()).get(`/api/v1/discover?tag=${topic}&limit=1`).expect(200);
    const second = await request(server())
      .get(`/api/v1/discover?tag=${topic}&limit=1&cursor=${first.body.meta.nextCursor}`)
      .expect(200);
    expect(second.body.data.map((c: Collection) => c.id)).toEqual([older]);
    expect(second.body.meta.nextCursor).toBeNull();
    expect(first.body.meta.total).toBe(2);
    const bad = Buffer.from(JSON.stringify({ o: -1 })).toString("base64url");
    const refused = await request(server()).get(`/api/v1/discover?cursor=${bad}`).expect(400);
    expect(refused.body.error.code).toBe("invalid_cursor");
  });

  it("picks For you from the tags of what the viewer saved, and says which save led there", async () => {
    const topic = word("foryou");
    const other = word("otherword");
    const keeper = await person("For you keeper");
    const viewer = await person("For you viewer");
    const saved = await keeper.create("Saved seed guide", [topic, other]);
    const both = await keeper.create("Shares both tags", [topic, other]);
    const one = await keeper.create("Shares one tag", [topic]);
    const own = await viewer.create("The viewer's own guide", [topic, other]);
    await save(viewer, saved);
    const overview = (await viewer.as("get", "/api/v1/discover/overview").expect(200)).body
      .data as DiscoverOverview;
    const picks = overview.forYou.map((pick) => pick.collection.id);
    expect(picks.slice(0, 2)).toEqual([both, one]);
    expect(picks).not.toContain(saved);
    expect(picks).not.toContain(own);
    expect(overview.forYou[0]?.because).toEqual({ collectionId: saved, title: "Saved seed guide" });
    // A saved collection that is no longer public shapes nothing: its tags stay its own.
    const hidden = word("hiddentag");
    const secret = await keeper.create("Turns private", [hidden]);
    const leak = await keeper.create("Would be suggested", [hidden]);
    await save(viewer, secret);
    await prisma.collection.update({ where: { id: secret }, data: { visibility: "private" } });
    const after = (await viewer.as("get", "/api/v1/discover/overview").expect(200)).body
      .data as DiscoverOverview;
    expect(after.forYou.map((pick) => pick.collection.id)).not.toContain(leak);
  });

  it("finds a collection by a link's title, says why each matched, and previews 3 hubs", async () => {
    const term = word("linkword");
    const keeper = await person(`${term} hub`);
    const byLink = await keeper.create("Plain guide");
    await prisma.resource.create({
      data: {
        collectionId: byLink,
        kind: ResourceKind.EXTERNAL_LINK,
        url: `https://example.com/${term}`,
        titleOverride: `All about ${term}`,
        position: 1,
      },
    });
    const byTag = await keeper.create("Tagged guide", [term]);
    const byTitle = await keeper.create(`${term} in the title`);
    const byDescription = await keeper.create("Described guide", [], `It covers ${term}.`);
    for (const n of [2, 3, 4]) {
      const more = await person(`${term} hub ${n}`);
      await more.create(`Guide ${n}`);
    }

    const found = (await request(server()).get(`/api/v1/discover/search?q=${term}`).expect(200))
      .body.data as {
      hubs: HubCard[];
      hubTotal: number;
      collections: CollectionSearchHit[];
    };
    const why = new Map(found.collections.map((hit) => [hit.collection.id, hit.why]));
    expect(why.get(byTitle)).toEqual({ kind: "title" });
    expect(why.get(byTag)).toEqual({ kind: "tag", tag: term });
    expect(why.get(byDescription)).toEqual({ kind: "description" });
    expect(why.get(byLink)).toEqual({
      kind: "link",
      title: `All about ${searchMarkStart}${term}${searchMarkEnd}`,
    });
    expect(found.collections.at(-1)?.collection.id).toBe(byLink);
    expect(found.hubs).toHaveLength(3);
    expect(found.hubTotal).toBe(4);
    const all = (
      await request(server()).get(`/api/v1/discover/search?q=${term}&scope=hubs`).expect(200)
    ).body.data as { hubs: HubCard[] };
    expect(all.hubs).toHaveLength(4);
  });
});
