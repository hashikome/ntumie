import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { publicOrigins } from "@ntumie/config/public-origins";
import type { CaptureDestination } from "@ntumie/types";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { signInWithCode } from "./fixtures/sign-in";

describe("atomic link capture", () => {
  let app: INestApplication, prisma: PrismaService;
  let owner: { id: string; token: string }, other: { id: string; token: string };
  const send = (body: object, token = owner.token) =>
    request(app.getHttpServer()).post("/api/v1/capture").auth(token, { type: "bearer" }).send(body);
  const input = (destination = "first") => ({
    operationId: randomUUID(),
    link: { url: `https://fixture-links.dev/${randomUUID()}` },
    destination,
    startedAt: Date.now(),
  });
  const link = (url: string) => ({ link: { url } });
  const login = async () => {
    const r = await signInWithCode(
      app.getHttpServer(),
      {
        email: `capture-${randomUUID()}@example.com`,
      },
      { plan: "premium" },
    );
    return { id: r.body.user.id as string, token: r.headers["set-auth-token"] as string };
  };
  const destinationsOf = async (token: string, here?: string) =>
    (
      await request(app.getHttpServer())
        .get(`/api/v1/capture/destinations${here ? `?here=${here}` : ""}`)
        .auth(token, { type: "bearer" })
        .expect(200)
    ).body.data as CaptureDestination[];
  const order = async (collectionId: string) =>
    (
      await prisma.resource.findMany({
        where: { collectionId },
        orderBy: { position: "asc" },
        select: { id: true },
      })
    ).map((row) => row.id);
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    owner = await login();
    other = await login();
  });
  beforeEach(async () => {
    await prisma.requestBudget.deleteMany();
  });
  afterAll(async () => {
    await app.close();
  });
  it("concurrent first saves create one public collection and replay creates no duplicates", async () => {
    const a = input(),
      b = input();
    const [one, two] = await Promise.all([send(a).expect(201), send(b).expect(201)]);
    expect(one.body.data.collectionId).toBe(two.body.data.collectionId);
    const hub = await prisma.hub.findUniqueOrThrow({ where: { ownerUserId: owner.id } });
    expect(await prisma.collection.count({ where: { hubId: hub.id } })).toBe(1);
    const collection = await prisma.collection.findUniqueOrThrow({
      where: { id: one.body.data.collectionId },
    });
    expect(collection.visibility).toBe("public");
    expect(collection.linkNonce).toBeNull();
    const replay = await send(a).expect(201);
    expect(replay.body.data).toEqual(one.body.data);
    await send({ ...a, ...link("https://different.fixture-links.dev") }).expect(409);
    expect(await prisma.resource.count({ where: { collectionId: collection.id } })).toBe(2);
    await request(app.getHttpServer()).get(`/api/v1/collections/${collection.id}`).expect(200);
    await send({ ...input(collection.id) }, other.token).expect(403);
  });
  it("requires a choice for returning owners and deduplicates canonical URLs in an explicit destination", async () => {
    await send(input()).expect(409);
    const a = input("new"),
      created = await send(a).expect(201);
    const id = created.body.data.collectionId;
    expect(created.body.data.alreadySaved).toBeUndefined();
    const before = await order(id);
    const again = await send({
      ...input(id),
      ...link(`${a.link.url}?utm_source=test`),
    }).expect(201);
    // A link already in the collection says so, and nothing is added or moved.
    expect(again.body.data).toEqual({
      collectionId: id,
      resourceId: created.body.data.resourceId,
      alreadySaved: true,
    });
    expect(await order(id)).toEqual(before);
    // Even with a new section asked for: no heading is made for a link already there.
    const sectioned = await send({
      ...input(id),
      ...link(a.link.url),
      newSectionTitle: "Never made",
    }).expect(201);
    expect(sectioned.body.data.alreadySaved).toBe(true);
    expect(await order(id)).toEqual(before);
    await prisma.collection.update({ where: { id }, data: { visibility: "public" } });
    await send({
      ...input(id),
      ...link("https://fixture-links.dev/explicit-public-choice"),
    }).expect(201);
  });
  it("rolls back new collection and resource when receipt persistence fails, then permits retry", async () => {
    const hub = await prisma.hub.findUniqueOrThrow({ where: { ownerUserId: owner.id } });
    const before = await prisma.collection.count({ where: { hubId: hub.id } }),
      body = input("new");
    await prisma.$executeRawUnsafe(
      `ALTER TABLE capture_receipts ADD CONSTRAINT capture_test_failure CHECK (operation_id <> '${body.operationId}'::uuid)`,
    );
    try {
      await send(body).expect(500);
    } finally {
      await prisma.$executeRawUnsafe(
        "ALTER TABLE capture_receipts DROP CONSTRAINT capture_test_failure",
      );
    }
    expect(await prisma.collection.count({ where: { hubId: hub.id } })).toBe(before);
    await send(body).expect(201);
    expect(await prisma.collection.count({ where: { hubId: hub.id } })).toBe(before + 1);
  });
  it("saves one link with tags and a note, ignores typed titles, and names new collections", async () => {
    const url = `https://fixture-links.dev/${randomUUID()}`;
    const body = {
      ...input("new"),
      link: { url, tags: ["Guide", "guide"], note: " Read first " },
    };
    // A collection description is no longer part of a save: an unknown field is refused.
    await send({ ...body, collectionDescription: "Links worth keeping" }).expect(400);
    const saved = await send(body).expect(201);
    const { collectionId, resourceId } = saved.body.data;
    const row = await prisma.resource.findUniqueOrThrow({
      where: { id: resourceId },
      include: { tags: { include: { tag: true } } },
    });
    expect([row.url, row.titleOverride, row.tags.map(({ tag }) => tag.name)]).toEqual([
      url,
      null,
      ["guide"],
    ]);
    // The address has a pending metadata lookup, requested in the same save.
    expect((await prisma.linkMetadata.findUniqueOrThrow({ where: { url } })).state).toBe("pending");
    expect((await send(body).expect(201)).body.data).toEqual(saved.body.data);
    // A title is never an input; it is resolved from the page.
    await send({ ...input("new"), link: { url, title: "Typed" } }).expect(400);

    // A default name never repeats one already in the hub; a typed name is kept.
    // The default is dated in en-GB, UTC: "Saved links, 13 Dec", then "(2)" and so on.
    const fresh = await login();
    const today = `Saved links, ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date())}`;
    expect(today).toMatch(/^Saved links, \d{1,2} [A-Z][a-z]{2,3}$/);
    const titles: string[] = [];
    for (let n = 0; n < 3; n++) {
      const made = (await send(input("new"), fresh.token).expect(201)).body.data.collectionId;
      titles.push((await prisma.collection.findUniqueOrThrow({ where: { id: made } })).title);
    }
    expect(titles).toEqual([today, `${today} (2)`, `${today} (3)`]);
    const first = await prisma.collection.findUniqueOrThrow({ where: { id: collectionId } });
    expect(first.title).toMatch(/^Saved links, \d{1,2} [A-Z][a-z]{2,3}(?: \(\d+\))?$/);
    const second = await send(input("new")).expect(201);
    const next = await prisma.collection.findUniqueOrThrow({
      where: { id: second.body.data.collectionId },
    });
    expect(next.title).not.toBe(first.title);
    // The suggested-name endpoint is gone.
    await request(app.getHttpServer())
      .get("/api/v1/capture/suggested-name")
      .auth(owner.token, { type: "bearer" })
      .expect(404);
    const named = await send({ ...input("new"), collectionTitle: " Reading list " }).expect(201);
    expect(
      (await prisma.collection.findUniqueOrThrow({ where: { id: named.body.data.collectionId } }))
        .title,
    ).toBe("Reading list");
    await send({ ...input("new"), link: undefined }).expect(400);
    await send({
      ...input("new"),
      link: undefined,
      links: [{ url: `https://fixture-links.dev/${randomUUID()}` }],
    }).expect(400);
  });
  it("places a link at the end of its section, or before the first one, and refuses sections from elsewhere", async () => {
    const first = (await send(input("new")).expect(201)).body.data;
    const id = first.collectionId;
    const second = (await send(input(id)).expect(201)).body.data;
    const heading = async (title: string, itemId: string) => {
      const item = await prisma.resource.findUniqueOrThrow({ where: { id: itemId } });
      return (
        await request(app.getHttpServer())
          .post(`/api/v1/collections/${id}/resources/heading`)
          .auth(owner.token, { type: "bearer" })
          .send({ title, firstItemId: item.id, firstItemVersion: Number(item.version) })
          .expect(201)
      ).body.data.id as string;
    };
    const one = await heading("One", first.resourceId);
    const two = await heading("Two", second.resourceId);
    const order = async () =>
      (
        await prisma.resource.findMany({
          where: { collectionId: id },
          orderBy: { position: "asc" },
          select: { id: true },
        })
      ).map((row) => row.id);
    const versions = async () =>
      (
        await prisma.resource.findMany({
          where: { collectionId: id },
          select: { id: true, version: true },
        })
      )
        .map((row) => `${row.id}:${row.version}`)
        .sort();
    const before = await versions();
    const inOne = (await send({ ...input(id), sectionId: one }).expect(201)).body.data.resourceId;
    // Saving into a section moves no other item: no version changes, no reorder.
    expect((await versions()).filter((row) => !row.startsWith(inOne))).toEqual(before);
    expect(
      await prisma.auditLog.count({ where: { collectionId: id, action: "items.reordered" } }),
    ).toBe(0);
    const inTwo = (await send({ ...input(id), sectionId: two }).expect(201)).body.data.resourceId;
    // Without a section it joins the links before the first section.
    const loose = (await send(input(id)).expect(201)).body.data.resourceId;
    expect(await order()).toEqual([
      loose,
      one,
      first.resourceId,
      inOne,
      two,
      second.resourceId,
      inTwo,
    ]);
    // A section is one of this collection's headings, never a link or another collection's.
    const missing = await send({ ...input(id), sectionId: first.resourceId }).expect(409);
    expect(missing.body.error.code).toBe("capture_section_missing");
    const elsewhere = (await send(input("new")).expect(201)).body.data;
    await send({ ...input(elsewhere.collectionId), sectionId: one }).expect(409);
    await send({ ...input(id), sectionId: "not-an-id" }).expect(400);
  });
  it("lists where a link can be saved: own collections, most recent first, with here first of all", async () => {
    await request(app.getHttpServer()).get("/api/v1/capture/destinations").expect(401);
    const older = (await send(input("new")).expect(201)).body.data.collectionId;
    const newer = (await send(input("new")).expect(201)).body.data.collectionId;
    const listed = await destinationsOf(owner.token);
    expect(listed.findIndex((row) => row.id === newer)).toBeLessThan(
      listed.findIndex((row) => row.id === older),
    );
    const pinned = await destinationsOf(owner.token, older);
    expect(pinned[0]).toMatchObject({ id: older, here: true, sections: [] });
    expect(pinned.filter((row) => row.here)).toHaveLength(1);
    // Someone else's collection, not shared: never offered, even when named.
    const theirs = (await send(input("new"), other.token).expect(201)).body.data.collectionId;
    const refused = await destinationsOf(owner.token, theirs);
    expect(refused.some((row) => row.id === theirs)).toBe(false);
    expect((await destinationsOf(owner.token, "not-an-id")).some((row) => row.here)).toBe(false);
  });

  it("offers collections shared as a contributor, never as a reader or while held", async () => {
    const sharer = await login(),
      me = await login();
    const make = async () =>
      (await send(input("new"), sharer.token).expect(201)).body.data.collectionId as string;
    const contributed = await make(),
      read = await make(),
      held = await make(),
      unshared = await make();
    await prisma.collectionShare.createMany({
      data: [
        { collectionId: contributed, userId: me.id, role: "contributor" },
        { collectionId: read, userId: me.id, role: "viewer" },
        { collectionId: held, userId: me.id, role: "contributor" },
      ],
    });
    await prisma.collectionHold.create({
      data: { collectionId: held, reason: "legal", actorUserId: sharer.id },
    });
    const mine = (await send(input("new"), me.token).expect(201)).body.data.collectionId;
    // Offered without `here`: a contributor's share is a place to save.
    const ids = (await destinationsOf(me.token)).map((row) => row.id);
    expect(ids).toContain(contributed);
    expect(ids).toContain(mine);
    for (const absent of [read, held, unshared]) expect(ids).not.toContain(absent);
    // Naming a reader's or held share as here does not make it a destination.
    for (const absent of [read, held])
      expect((await destinationsOf(me.token, absent)).map((row) => row.id)).not.toContain(absent);
    expect((await destinationsOf(me.token, contributed))[0]).toMatchObject({
      id: contributed,
      here: true,
    });
    // The sharer still sees the held collection: their own holds don't hide it from them.
    expect((await destinationsOf(sharer.token)).map((row) => row.id)).toContain(held);
    // And a contributor can save into the one offered.
    const saved = (await send(input(contributed), me.token).expect(201)).body.data;
    expect(saved.collectionId).toBe(contributed);
    expect((await destinationsOf(me.token)).find((row) => row.id === contributed)).toMatchObject({
      lastUsed: true,
      lastSection: "above",
      links: 2,
    });
  });

  it("says which collection was used last, where in it the last save went, and how many links each holds", async () => {
    const me = await login();
    const save = async (body: object) =>
      (await send(body, me.token).expect(201)).body.data as {
        collectionId: string;
        resourceId: string;
      };
    const entry = async (id: string) =>
      (await destinationsOf(me.token)).find((row) => row.id === id) as CaptureDestination;
    // A collection with no capture into it: never saved there.
    const made = (
      await request(app.getHttpServer())
        .post("/api/v1/collections")
        .auth(me.token, { type: "bearer" })
        .send({ title: "Made by hand" })
        .expect(201)
    ).body.data.id as string;
    expect(await entry(made)).toMatchObject({
      lastUsed: false,
      lastSection: null,
      links: 0,
      sections: [],
    });

    const first = await save(input("new"));
    const id = first.collectionId;
    expect(await entry(id)).toMatchObject({
      lastUsed: true,
      lastSection: "above",
      links: 1,
      sections: [],
    });
    expect((await entry(made)).lastUsed).toBe(false);

    // A new section goes after the last item and holds the link.
    const second = await save({ ...input(id), newSectionTitle: "  Later  " });
    const heading = await prisma.resource.findFirstOrThrow({
      where: { collectionId: id, kind: "heading" },
    });
    expect(heading.titleOverride).toBe("Later");
    expect(heading.addedByUserId).toBe(me.id);
    expect(await order(id)).toEqual([first.resourceId, heading.id, second.resourceId]);
    expect(
      await prisma.auditLog.findMany({
        where: { collectionId: id, action: "item.section_added" },
        select: { resourceId: true, actorUserId: true },
      }),
    ).toEqual([{ resourceId: heading.id, actorUserId: me.id }]);
    expect(await entry(id)).toMatchObject({
      lastSection: heading.id,
      links: 2,
      sections: [{ id: heading.id, title: "Later", links: 1 }],
    });

    // A second new section goes after that one, again at the end.
    const third = await save({ ...input(id), newSectionTitle: "Last" });
    const last = await prisma.resource.findFirstOrThrow({
      where: { collectionId: id, kind: "heading", titleOverride: "Last" },
    });
    expect(await order(id)).toEqual([
      first.resourceId,
      heading.id,
      second.resourceId,
      last.id,
      third.resourceId,
    ]);

    // Saved into a section: that section; saved without one: above the sections.
    await save({ ...input(id), sectionId: heading.id });
    expect(await entry(id)).toMatchObject({
      lastSection: heading.id,
      links: 4,
      sections: [
        { id: heading.id, title: "Later", links: 2 },
        { id: last.id, title: "Last", links: 1 },
      ],
    });
    await save(input(id));
    expect(await entry(id)).toMatchObject({ lastSection: "above", links: 5 });

    // The newest save moves lastUsed; the earlier collection keeps where it was saved into.
    const elsewhere = (await save(input("new"))).collectionId;
    const listed = await destinationsOf(me.token);
    expect(listed.filter((row) => row.lastUsed).map((row) => row.id)).toEqual([elsewhere]);
    expect(listed.find((row) => row.id === id)).toMatchObject({
      lastUsed: false,
      lastSection: "above",
    });
  });

  it("refuses a new section with a section chosen or a blank title, and keys replays on its title", async () => {
    const id = (await send(input("new")).expect(201)).body.data.collectionId;
    const sectioned = (await send({ ...input(id), newSectionTitle: "Reading" }).expect(201)).body
      .data;
    const headingId = (await order(id))[1];
    const headings = () => prisma.resource.count({ where: { collectionId: id, kind: "heading" } });
    await send({ ...input(id), newSectionTitle: "Another", sectionId: headingId }).expect(400);
    await send({ ...input(id), newSectionTitle: "   " }).expect(400);
    await send({ ...input(id), newSectionTitle: "x".repeat(256) }).expect(400);
    expect(await headings()).toBe(1);
    expect(sectioned.collectionId).toBe(id);

    // The section title is part of the receipt: the same operation replays, a different title conflicts.
    const body = { ...input(id), newSectionTitle: "Watch later" };
    const saved = (await send(body).expect(201)).body.data;
    expect(await headings()).toBe(2);
    expect((await send(body).expect(201)).body.data).toEqual(saved);
    expect(await headings()).toBe(2);
    const conflict = await send({ ...body, newSectionTitle: "Watch soon" }).expect(409);
    expect(conflict.body.error.code).toBe("conflict");
    expect(await headings()).toBe(2);
  });

  it("caps a link's tags at eight when capturing and when editing", async () => {
    const tags = (count: number) => Array.from({ length: count }, (_, n) => `cap-${n}`);
    const refused = await send({
      ...input("new"),
      link: { url: `https://fixture-links.dev/${randomUUID()}`, tags: tags(9) },
    }).expect(400);
    expect(refused.body.error).toBeDefined();
    const saved = (
      await send({
        ...input("new"),
        link: { url: `https://fixture-links.dev/${randomUUID()}`, tags: tags(8) },
      }).expect(201)
    ).body.data;
    const tagged = async () =>
      (
        await prisma.resource.findUniqueOrThrow({
          where: { id: saved.resourceId },
          include: { tags: { include: { tag: true } } },
        })
      ).tags
        .map(({ tag }) => tag.name)
        .sort();
    expect(await tagged()).toEqual(tags(8).sort());
    const patch = async (body: object, status: number) => {
      const item = await prisma.resource.findUniqueOrThrow({ where: { id: saved.resourceId } });
      await request(app.getHttpServer())
        .patch(`/api/v1/collections/${saved.collectionId}/resources/${saved.resourceId}`)
        .auth(owner.token, { type: "bearer" })
        .send({ version: Number(item.version), ...body })
        .expect(status);
    };
    await patch({ tags: [...tags(8), "one-too-many"] }, 400);
    expect(await tagged()).toEqual(tags(8).sort());
    await patch({ tags: ["edited", ...tags(7)] }, 200);
    expect(await tagged()).toEqual(["edited", ...tags(7)].sort());
  });
  it("validates usable public links before sign-in and still requires a session to save", async () => {
    const preview = (url: string) =>
      request(app.getHttpServer()).get(`/api/v1/link-preview?${new URLSearchParams({ url })}`);
    await preview("https://fixture-links.dev/a").expect(200);
    await request(app.getHttpServer()).post("/api/v1/capture").send(input()).expect(401);
    for (const url of ["javascript:alert(1)", "https://user:pass@example.com", "not a url"])
      await preview(url).expect(400);
    const ok = await preview("https://fixture-links.dev/a?utm_source=x")
      .auth(owner.token, { type: "bearer" })
      .expect(200);
    // Lookups are disabled under test; the address still comes back canonical.
    expect(ok.body.data).toEqual({
      url: "https://fixture-links.dev/a",
      title: null,
      status: "untitled",
    });
    // Addresses others can't open are refused before any lookup.
    for (const url of [
      "http://localhost:8085/notebook/",
      "https://example.com/",
      "http://10.0.0.8/",
    ]) {
      const refused = await preview(url).expect(400);
      expect(refused.body.error.code).toBe("link_not_public");
    }
  });
  it("returns a stored title anonymously without creating an account and bounds public lookups", async () => {
    const url = `https://fixture-links.dev/preview-${randomUUID()}`;
    await prisma.linkMetadata.create({ data: { url, title: "A useful notebook", state: "ready" } });
    const users = await prisma.user.count();
    const hubs = await prisma.hub.count();
    const titles = process.env.LINK_TITLES;
    process.env.LINK_TITLES = "on";
    try {
      for (let n = 0; n < 30; n++) {
        const path = n % 2 ? "/api/v1/link-preview" : "/API/v1/link-preview/";
        const response = await request(app.getHttpServer()).get(path).query({ url }).expect(200);
        expect(response.body.data).toEqual({ url, title: "A useful notebook", status: "found" });
      }
      const limited = await request(app.getHttpServer())
        .get("/api/v1/link-preview/")
        .query({ url })
        .expect(429);
      expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
      expect(await prisma.user.count()).toBe(users);
      expect(await prisma.hub.count()).toBe(hubs);
    } finally {
      if (titles === undefined) delete process.env.LINK_TITLES;
      else process.env.LINK_TITLES = titles;
    }
  });
  it("refuses links that only work locally or are examples", async () => {
    for (const url of [
      "http://localhost:8085/a",
      "http://127.0.0.1/a",
      "https://www.example.org/a",
      "https://printer.local/",
    ]) {
      const refused = await send({ ...input("new"), ...link(url) }).expect(400);
      expect(refused.body.error.code).toBe("link_not_public");
    }
  });
  it("replays saved reference IDs after title and handle changes, but rejects deleted receipts", async () => {
    const target = (await send(input("new")).expect(201)).body.data;
    const collection = await prisma.collection.findUniqueOrThrow({
      where: { id: target.collectionId },
      include: { hub: true },
    });
    const body = {
      ...input("new"),
      link: {
        url: `${publicOrigins(process.env).webOrigin}/c/${collection.id}?view=compact`,
      },
    };
    const saved = (await send(body).expect(201)).body.data;
    await prisma.collection.update({
      where: { id: collection.id },
      data: { title: "Renamed collection" },
    });
    expect((await send(body).expect(201)).body.data).toEqual(saved);
    await prisma.hub.update({
      where: { id: collection.hubId },
      data: { handle: `renamed-${randomUUID()}` },
    });
    expect((await send(body).expect(201)).body.data).toEqual(saved);
    await prisma.resource.delete({ where: { id: saved.resourceId } });
    await send(body).expect(404);
  });
  it("replays pre-removal reference receipts without accepting retired URLs for new saves", async () => {
    const target = (await send(input("new")).expect(201)).body.data;
    const body = {
      ...input("new"),
      link: { url: `${publicOrigins(process.env).webOrigin}/c/${target.collectionId}` },
    };
    const saved = (await send(body).expect(201)).body.data;
    const oldBody = {
      ...body,
      link: { url: `${publicOrigins(process.env).webOrigin}/@retired/old-guide` },
    };
    // Simulate an already-completed pre-removal operation. Its saved IDs are the
    // authority for replay, not a new lookup of the retired address.
    const fingerprint = createHash("sha256")
      .update(JSON.stringify([{ url: oldBody.link.url, tags: [] }, "new", null, null, null]))
      .digest("hex");
    await prisma.captureReceipt.update({
      where: { userId_operationId: { userId: owner.id, operationId: body.operationId } },
      data: { fingerprint },
    });
    expect((await send(oldBody).expect(201)).body.data).toEqual(saved);
    await send({ ...oldBody, operationId: randomUUID() }).expect(400);
    await prisma.resource.delete({ where: { id: saved.resourceId } });
    await send(oldBody).expect(404);
  });

  it("rejects malicious URLs, missing sessions and replay after deletion", async () => {
    for (const url of [
      "javascript:alert(1)",
      "ftp://fixture-links.dev",
      "https://user:pass@example.com",
    ])
      await send({ ...input("new"), ...link(url) }).expect(400);
    await request(app.getHttpServer()).post("/api/v1/capture").send(input()).expect(401);
    const body = input("new"),
      result = await send(body).expect(201);
    await prisma.collection.delete({ where: { id: result.body.data.collectionId } });
    await send(body).expect(404);
  });
});

it("accepts a private or link-only creation choice while ordinary creation defaults to public", async () => {
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = module.createNestApplication({ bodyParser: false });
  configureApp(app);
  await app.init();
  try {
    const signed = await signInWithCode(
      app.getHttpServer(),
      {
        email: `publication-${randomUUID()}@example.com`,
      },
      { plan: "premium" },
    );
    const token = signed.headers["set-auth-token"] as string;
    const api = () => request(app.getHttpServer());
    const first = (
      await api()
        .post("/api/v1/capture")
        .auth(token, { type: "bearer" })
        .send({
          operationId: randomUUID(),
          startedAt: Date.now(),
          destination: "first",
          visibility: "private",
          link: { url: `https://fixture-links.dev/${randomUUID()}` },
        })
        .expect(201)
    ).body.data;
    await api().get(`/api/v1/collections/${first.collectionId}`).expect(404);
    const linked = (
      await api()
        .post("/api/v1/capture")
        .auth(token, { type: "bearer" })
        .send({
          operationId: randomUUID(),
          startedAt: Date.now(),
          destination: "new",
          visibility: "link",
          link: { url: `https://fixture-links.dev/${randomUUID()}` },
        })
        .expect(201)
    ).body.data;
    await api().get(`/api/v1/collections/${linked.collectionId}`).expect(404);
    const own = (
      await api()
        .get(`/api/v1/collections/${linked.collectionId}`)
        .auth(token, { type: "bearer" })
        .expect(200)
    ).body.data;
    // Asserted field by field: toMatchObject would write the matcher into `own`.
    expect(own.visibility).toBe("link");
    expect(typeof own.linkKey).toBe("string");
    await api().get(`/api/v1/collections/${linked.collectionId}?k=${own.linkKey}`).expect(200);
    const created = (
      await api()
        .post("/api/v1/collections")
        .auth(token, { type: "bearer" })
        .send({ title: "Default public" })
        .expect(201)
    ).body.data;
    expect(created).toMatchObject({ visibility: "public", linkKey: null });
    await api().get(`/api/v1/collections/${created.id}`).expect(200);
  } finally {
    await app.close();
  }
});
