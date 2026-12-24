import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { Visibility } from "@ntumie/types";
import request from "supertest";
import type { App } from "supertest/types";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { signIn, signInHubOwner, withSession } from "./fixtures/sign-in";
import { setVisibility } from "./fixtures/visibility";

// Three read settings (slice 2): public (anyone can find and read it), link (anyone with its link,
// ?k=<key>) and private (only you and the people you add). The access matrix crosses each setting
// with every kind of reader and checks what they can do.
describe("read settings (e2e)", () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  type Person = { id: string; email: string; token: string };
  let owner: Person, viewer: Person, contributor: Person, keyHolder: Person, stranger: Person;
  let hubId: string;
  const server = () => app.getHttpServer();
  const person = async (name: string, hub = false): Promise<Person> => {
    const email = `${name}-${randomUUID()}@example.com`;
    const r = await (hub ? signInHubOwner : signIn)(
      server(),
      { email, name },
      { plan: "premium", proved: true },
    );
    return { id: r.id, email, token: r.token as string };
  };
  const as = (r: request.Test, who?: Person, key?: string) => {
    if (who) r.set(withSession(who.token));
    if (key) r.set("x-link-key", key);
    return r;
  };
  const create = async (visibility: Visibility, who = owner) =>
    (
      await as(request(server()).post("/api/v1/collections"), who)
        .send({ title: `Setting ${visibility} ${randomUUID()}`, visibility })
        .expect(201)
    ).body.data as { id: string; version: number; linkKey: string | null; visibility: Visibility };
  const resetLink = async (id: string, who = owner) =>
    (await as(request(server()).post(`/api/v1/collections/${id}/link/reset`), who).expect(201)).body
      .data as { collectionId: string; linkKey: string };
  const read = (id: string, who?: Person, key?: string) =>
    as(request(server()).get(`/api/v1/collections/${id}`), who, key);
  const share = (id: string, email: string, role: "viewer" | "contributor") =>
    as(request(server()).post(`/api/v1/collections/${id}/shares`), owner)
      .send({ emails: [email], role })
      .expect(201);

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication<INestApplication<App>>({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    owner = await person("settings-owner", true);
    viewer = await person("settings-viewer");
    contributor = await person("settings-contributor");
    keyHolder = await person("settings-key-holder");
    stranger = await person("settings-stranger");
    hubId = (await prisma.hub.findFirstOrThrow({ where: { ownerUserId: owner.id } })).id;
  });
  // The matrix makes many requests from one address; each test starts with a fresh budget.
  beforeEach(async () => {
    await prisma.requestBudget.deleteMany();
  });
  afterAll(async () => {
    await app.close();
  });

  it("gives each kind of reader exactly what each setting allows", async () => {
    const settings: Visibility[] = ["public", "link", "private"];
    // Each collection starts link-only, so there is a key to present, and is reset once, so there
    // is a stale key too; then it takes its setting. Owner + 2 people fits a private collection.
    const subjects = new Map<Visibility, { id: string; key: string; stale: string }>();
    for (const setting of settings) {
      const made = await create("link");
      const stale = made.linkKey as string;
      const { linkKey: key } = await resetLink(made.id);
      await share(made.id, viewer.email, "viewer");
      await share(made.id, contributor.email, "contributor");
      await setVisibility(server(), owner.token, made.id, setting);
      subjects.set(setting, { id: made.id, key, stale });
    }
    const actors = {
      owner: { who: owner, key: false, stale: false },
      viewer: { who: viewer, key: false, stale: false },
      contributor: { who: contributor, key: false, stale: false },
      keyHolder: { who: keyHolder, key: true, stale: false },
      keyHolderSignedOut: { who: undefined, key: true, stale: false },
      stranger: { who: stranger, key: false, stale: false },
      strangerSignedOut: { who: undefined, key: false, stale: false },
      staleKey: { who: keyHolder, key: false, stale: true },
    } as const;
    type Cell = { read: boolean; hub: boolean; discover: boolean; comment: boolean; save: boolean };
    const got: Record<string, Record<string, Cell>> = {};
    for (const setting of settings) {
      const subject = subjects.get(setting);
      if (!subject) throw new Error("missing subject");
      got[setting] = {};
      await prisma.requestBudget.deleteMany();
      for (const [name, actor] of Object.entries(actors)) {
        const key = actor.key ? subject.key : actor.stale ? subject.stale : undefined;
        const who = actor.who;
        const opened = await read(subject.id, who, key);
        expect([200, 404]).toContain(opened.status);
        const canRead = opened.status === 200;
        // Listed: on the hub page and in Discover, whatever key the reader holds.
        const hub = await as(request(server()).get(`/api/v1/hubs/${hubId}?limit=100`), who, key);
        const discover = await as(request(server()).get("/api/v1/discover?limit=100"), who, key);
        const ids = (rows: Array<{ id: string }>) => rows.map((row) => row.id);
        expect(hub.status).toBe(200);
        expect(discover.status).toBe(200);
        const onHub = ids(hub.body.data.collections).includes(subject.id);
        const inDiscover = ids(discover.body.data).includes(subject.id);
        // Comment: what the discussion says, and what posting answers.
        const threads = await as(
          request(server()).get(`/api/v1/collections/${subject.id}/comments`),
          who,
          key,
        );
        const canComment = threads.status === 200 && threads.body.data.canComment === true;
        const posted = await as(
          request(server()).post(`/api/v1/collections/${subject.id}/comments`),
          who,
          key,
        ).send({ body: `From ${name}` });
        const refusal = !who ? 401 : !canRead ? 404 : 403;
        expect({ cell: `${setting}/${name}`, status: posted.status }).toEqual({
          cell: `${setting}/${name}`,
          status: canComment ? 201 : refusal,
        });
        if (posted.status === 403) expect(posted.body.error.code).toBe("comment_needs_access");
        // Save: anyone signed in who can read it.
        const saved = await as(
          request(server()).post(`/api/v1/collections/${subject.id}/save`),
          who,
          key,
        );
        expect({ cell: `${setting}/${name}`, status: saved.status }).toEqual({
          cell: `${setting}/${name}`,
          status: !who ? 401 : canRead ? 201 : 404,
        });
        got[setting][name] = {
          read: canRead,
          hub: onHub,
          discover: inDiscover,
          comment: canComment,
          save: saved.status === 201,
        };
      }
    }
    // Listed means both the hub page and Discover; each is checked on its own.
    const cell = (read: boolean, listed: boolean, comment: boolean, save: boolean): Cell => ({
      read,
      hub: listed,
      discover: listed,
      comment,
      save,
    });
    const added = cell(true, false, true, true);
    const none = cell(false, false, false, false);
    expect(got).toEqual({
      public: {
        owner: cell(true, true, true, true),
        viewer: cell(true, true, true, true),
        contributor: cell(true, true, true, true),
        keyHolder: cell(true, true, true, true),
        keyHolderSignedOut: cell(true, true, false, false),
        stranger: cell(true, true, true, true),
        strangerSignedOut: cell(true, true, false, false),
        staleKey: cell(true, true, true, true),
      },
      link: {
        owner: added,
        viewer: added,
        contributor: added,
        // A key holder who wasn't added reads and saves, but doesn't comment.
        keyHolder: cell(true, false, false, true),
        keyHolderSignedOut: cell(true, false, false, false),
        stranger: none,
        strangerSignedOut: none,
        staleKey: none,
      },
      private: {
        owner: added,
        viewer: added,
        contributor: added,
        keyHolder: none,
        keyHolderSignedOut: none,
        stranger: none,
        strangerSignedOut: none,
        staleKey: none,
      },
    });
    // The wire shows the key only to readers of a link-only collection.
    const link = subjects.get("link");
    if (!link) throw new Error("missing link subject");
    for (const who of [owner, viewer, contributor])
      expect((await read(link.id, who).expect(200)).body.data.linkKey).toBe(link.key);
    expect((await read(link.id, keyHolder, link.key).expect(200)).body.data.linkKey).toBe(link.key);
    for (const setting of ["public", "private"] as const) {
      const subject = subjects.get(setting);
      if (!subject) throw new Error("missing subject");
      expect((await read(subject.id, owner).expect(200)).body.data.linkKey).toBeNull();
    }
    // Opening a link never adds anyone; Shared with me lists only people added.
    const shared = await as(request(server()).get("/api/v1/me/shared"), keyHolder).expect(200);
    expect(shared.body.data).toEqual([]);
    expect(
      await prisma.collectionShare.count({
        where: { collectionId: { in: [...subjects.values()].map((s) => s.id) } },
      }),
    ).toBe(6);
  });

  it("refuses an old key once a collection is private and restores the same link on undo", async () => {
    const made = await create("link");
    const key = made.linkKey as string;
    expect(key).toEqual(expect.any(String));
    await read(made.id, undefined, key).expect(200);
    await read(made.id).expect(404);
    await request(server()).get(`/api/v1/collections/${made.id}?k=${key}`).expect(200);

    const closed = await setVisibility(server(), owner.token, made.id, "private");
    expect(closed.body.data).toMatchObject({ visibility: "private", linkKey: null });
    for (const who of [undefined, keyHolder]) await read(made.id, who, key).expect(404);
    await request(server()).get(`/api/v1/collections/${made.id}?k=${key}`).expect(404);

    // Undo: back to link-only restores the same key, and the old link works again.
    const reopened = await setVisibility(server(), owner.token, made.id, "link");
    expect(reopened.body.data.linkKey).toBe(key);
    await read(made.id, undefined, key).expect(200);
    // Through public and back keeps it too.
    await setVisibility(server(), owner.token, made.id, "public");
    expect((await setVisibility(server(), owner.token, made.id, "link")).body.data.linkKey).toBe(
      key,
    );
  });

  it("gives a new key on Reset link and the old one stops working", async () => {
    const made = await create("link");
    const old = made.linkKey as string;
    const reset = await resetLink(made.id);
    expect(reset.collectionId).toBe(made.id);
    expect(typeof reset.linkKey).toBe("string");
    expect(reset.linkKey).not.toBe(old);
    await read(made.id, undefined, old).expect(404);
    await read(made.id, keyHolder, old).expect(404);
    await read(made.id, undefined, reset.linkKey).expect(200);
    expect((await read(made.id, owner).expect(200)).body.data.linkKey).toBe(reset.linkKey);
    // Only the owner resets, and the reset is recorded without the key.
    await as(request(server()).post(`/api/v1/collections/${made.id}/link/reset`), keyHolder)
      .set("x-link-key", reset.linkKey)
      .expect(403);
    const rows = await prisma.auditLog.findMany({
      where: { collectionId: made.id, action: "link.reset" },
    });
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(reset.linkKey);
    expect(JSON.stringify(rows)).not.toContain(old);
  });

  it("keeps a save made through a link open only while that link works", async () => {
    const saver = await person("settings-saver");
    const made = await create("link");
    const key = made.linkKey as string;
    await share(made.id, viewer.email, "viewer");
    await as(request(server()).post(`/api/v1/collections/${made.id}/save`), saver, key).expect(201);
    await as(request(server()).post(`/api/v1/collections/${made.id}/save`), viewer).expect(201);
    const saved = async (who: Person) => {
      const rows = (await as(request(server()).get("/api/v1/me/saved"), who).expect(200)).body
        .data as Array<{ id: string; available: boolean; linkKey: string | null }>;
      const row = rows.find((r) => r.id === made.id);
      if (!row) throw new Error("save not listed");
      return { available: row.available, linkKey: row.linkKey ?? null };
    };
    expect(await saved(saver)).toEqual({ available: true, linkKey: key });
    // Private closes it; back to link-only (the same nonce) opens it again.
    await setVisibility(server(), owner.token, made.id, "private");
    expect(await saved(saver)).toEqual({ available: false, linkKey: null });
    expect((await saved(viewer)).available).toBe(true);
    await setVisibility(server(), owner.token, made.id, "link");
    expect(await saved(saver)).toEqual({ available: true, linkKey: key });
    // Reset link retires the saved link for good; the person added still reads it.
    const { linkKey: fresh } = await resetLink(made.id);
    expect(await saved(saver)).toEqual({ available: false, linkKey: null });
    expect(await saved(viewer)).toEqual({ available: true, linkKey: fresh });
    // Saving again with the new key revives it; a hold closes it.
    await as(request(server()).post(`/api/v1/collections/${made.id}/save`), saver, fresh).expect(
      201,
    );
    expect(await saved(saver)).toEqual({ available: true, linkKey: fresh });
    await prisma.collectionHold.create({
      data: {
        collectionId: made.id,
        actorUserId: owner.id,
        reason: "spam",
        title: "Held collection",
        hubHandle: "held-hub",
        links: 0,
      },
    });
    expect(await saved(saver)).toEqual({ available: false, linkKey: null });
    // A save of a public collection follows the policy as before.
    await prisma.collectionHold.delete({ where: { collectionId: made.id } });
    await setVisibility(server(), owner.token, made.id, "public");
    expect(await saved(saver)).toEqual({ available: true, linkKey: null });
  });

  it("shows a revoked saver only the title they last saw, nothing live", async () => {
    const saver = await person("settings-revoked");
    const made = await create("private");
    await share(made.id, saver.email, "viewer");
    await as(request(server()).post(`/api/v1/collections/${made.id}/save`), saver).expect(201);
    const row = async () =>
      (
        (await as(request(server()).get("/api/v1/me/saved"), saver).expect(200)).body.data as Array<
          Record<string, unknown>
        >
      ).find((r) => r.id === made.id);
    const seen = (await row())?.title;
    // Removed, then renamed and edited behind them.
    await as(request(server()).delete(`/api/v1/collections/${made.id}/shares/${saver.id}`), owner)
      .send({})
      .expect(200);
    const current = await prisma.collection.findUniqueOrThrow({ where: { id: made.id } });
    await as(request(server()).patch(`/api/v1/collections/${made.id}`), owner)
      .send({ title: "Renamed after removal", version: Number(current.version) })
      .expect(200);
    expect(Object.keys((await row()) ?? {}).sort()).toEqual([
      "available",
      "id",
      "savedAt",
      "title",
    ]);
    expect(await row()).toMatchObject({ available: false, title: seen });
  });

  it("counts only public collections on the hub, on every change of setting", async () => {
    const curator = await person("settings-counts", true);
    const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: curator.id } });
    const made = await create("private", curator);
    const counts = async () => {
      const row = await prisma.hub.findUniqueOrThrow({ where: { id: hub.id } });
      const page = await as(request(server()).get(`/api/v1/hubs/${hub.id}`), curator).expect(200);
      expect(page.body.data.hub.publicCollectionCount).toBe(row.publicCollectionCount);
      return { total: row.collectionCount, public: row.publicCollectionCount };
    };
    expect(await counts()).toEqual({ total: 1, public: 0 });
    for (const [setting, expected] of [
      ["link", 0],
      ["public", 1],
      ["link", 0],
      ["private", 0],
      ["public", 1],
      ["private", 0],
    ] as const) {
      await setVisibility(server(), curator.token, made.id, setting);
      expect({ setting, counts: await counts() }).toEqual({
        setting,
        counts: { total: 1, public: expected },
      });
      // The hub opens for everyone either way; a link-only collection never counts as public.
      const visitor = await request(server()).get(`/api/v1/hubs/${hub.id}`).expect(200);
      expect(visitor.body.data.collections).toHaveLength(expected);
    }
  });

  it("keeps the search and listing indexes on the read setting", async () => {
    const rows = await prisma.$queryRaw<Array<{ indexname: string; indexdef: string }>>`
      SELECT indexname, indexdef FROM pg_indexes
       WHERE schemaname = 'public' AND tablename = 'collections'
         AND indexname IN ('idx_collections_search', 'idx_collections_title_trgm',
                           'idx_collections_visibility_updated_at')`;
    const byName = new Map(rows.map((row) => [row.indexname, row.indexdef]));
    expect([...byName.keys()].sort()).toEqual([
      "idx_collections_search",
      "idx_collections_title_trgm",
      "idx_collections_visibility_updated_at",
    ]);
    for (const name of ["idx_collections_search", "idx_collections_title_trgm"])
      expect(byName.get(name)).toContain("WHERE ((visibility)::text = 'public'::text)");
    expect(byName.get("idx_collections_visibility_updated_at")).toContain(
      "(visibility, updated_at DESC)",
    );
  });

  it("never opens a held collection to more readers, but lets its owner make it private", async () => {
    const made = await create("private");
    await prisma.collectionHold.create({
      data: {
        collectionId: made.id,
        actorUserId: owner.id,
        reason: "spam",
        title: "Held collection",
        hubHandle: "held-hub",
        links: 0,
      },
    });
    for (const setting of ["public", "link"] as const) {
      const refused = await setVisibility(server(), owner.token, made.id, setting, 403);
      expect(refused.body.error.code).toBe("collection_held");
    }
    expect(await prisma.collection.findUniqueOrThrow({ where: { id: made.id } })).toMatchObject({
      visibility: "private",
    });
    const held = await create("public");
    await prisma.collectionHold.create({
      data: {
        collectionId: held.id,
        actorUserId: owner.id,
        reason: "spam",
        title: "Held collection",
        hubHandle: "held-hub",
        links: 0,
      },
    });
    const closed = await setVisibility(server(), owner.token, held.id, "private");
    expect(closed.body.data.visibility).toBe("private");
    const linked = await create("link");
    await prisma.collectionHold.create({
      data: {
        collectionId: linked.id,
        actorUserId: owner.id,
        reason: "spam",
        title: "Held collection",
        hubHandle: "held-hub",
        links: 0,
      },
    });
    expect(
      (
        await as(
          request(server()).post(`/api/v1/collections/${linked.id}/link/reset`),
          owner,
        ).expect(403)
      ).body.error.code,
    ).toBe("collection_held");
    await read(linked.id, undefined, linked.linkKey as string).expect(404);
    await setVisibility(server(), owner.token, linked.id, "private");
  });
});
