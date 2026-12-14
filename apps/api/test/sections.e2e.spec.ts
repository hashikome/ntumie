import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { signInWithCode } from "./fixtures/sign-in";
import { setVisibility } from "./fixtures/visibility";

describe("editing a collection in place: details, sections and membership", () => {
  let app: INestApplication, db: PrismaService;
  const api = () => request(app.getHttpServer());
  async function person() {
    const email = `sections-${randomUUID()}@example.com`;
    const signed = await signInWithCode(
      app.getHttpServer(),
      { email, name: "Section reader" },
      { plan: "premium" },
    );
    return {
      email,
      token: signed.headers["set-auth-token"] as string,
      id: signed.body.user.id as string,
    };
  }
  async function collection(token: string) {
    return (
      await api()
        .post("/api/v1/collections")
        .auth(token, { type: "bearer" })
        .send({ title: "A sectioned guide", visibility: "public" })
        .expect(201)
    ).body.data;
  }
  async function link(id: string, token: string, position: number) {
    return (
      await api()
        .post(`/api/v1/collections/${id}/resources/external`)
        .auth(token, { type: "bearer" })
        .send({ url: `https://fixture-links.dev/section-${randomUUID()}`, position })
        .expect(201)
    ).body.data;
  }
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
  });
  beforeEach(async () => {
    await db.requestBudget.deleteMany();
  });
  afterAll(async () => {
    await app.close();
  });

  it("authors bounded plain-text section context with collection permissions and versions", async () => {
    const owner = await person(),
      contributor = await person(),
      viewer = await person();
    const c = await collection(owner.token),
      first = await link(c.id, owner.token, 0);
    for (const [actor, role] of [
      [contributor, "contributor"],
      [viewer, "viewer"],
    ] as const)
      await api()
        .post(`/api/v1/collections/${c.id}/shares`)
        .auth(owner.token, { type: "bearer" })
        .send({ emails: [actor.email], role })
        .expect(201);
    const body = {
      title: "  Start here  ",
      description: "  Read <carefully>.\nThen explore.  ",
      firstItemId: first.id,
      firstItemVersion: first.version,
    };
    const create = (token: string, value: object) =>
      api()
        .post(`/api/v1/collections/${c.id}/resources/heading`)
        .auth(token, { type: "bearer" })
        .send(value);
    await create(viewer.token, body).expect(403);
    const section = (await create(contributor.token, body).expect(201)).body.data;
    expect(section).toMatchObject({
      title: "Start here",
      description: "Read <carefully>.\nThen explore.",
      position: 0,
      kind: "heading",
    });
    expect(await db.hub.count({ where: { ownerUserId: contributor.id } })).toBe(0);
    const moved = await db.resource.findUniqueOrThrow({ where: { id: first.id } });
    expect(moved.position).toBe(1);
    expect(Number(moved.version)).toBe(2);
    const patch = (token: string, id: string, value: object) =>
      api()
        .patch(`/api/v1/collections/${c.id}/resources/${id}`)
        .auth(token, { type: "bearer" })
        .send(value);
    await patch(viewer.token, section.id, { version: 1, description: "No" }).expect(403);
    for (const description of ["x".repeat(501), null, 42])
      await patch(contributor.token, section.id, { version: 1, description }).expect(400);
    await patch(owner.token, first.id, { version: 2, description: "Not link metadata" }).expect(
      400,
    );
    const saved = await patch(contributor.token, section.id, {
      version: 1,
      description: "x".repeat(500),
    }).expect(200);
    expect(saved.body.data.description).toHaveLength(500);
    await patch(owner.token, section.id, { version: 1, description: "Stale" }).expect(409);
    const cleared = await patch(owner.token, section.id, {
      version: saved.body.data.version,
      description: " \n ",
    }).expect(200);
    expect(cleared.body.data.description).toBeNull();
    // A section's title is editable (trimmed); a link has none to change.
    for (const title of ["", "   ", "x".repeat(256), 42, null])
      await patch(contributor.token, section.id, {
        version: cleared.body.data.version,
        title,
      }).expect(400);
    await patch(viewer.token, section.id, {
      version: cleared.body.data.version,
      title: "No",
    }).expect(403);
    const renamed = await patch(contributor.token, section.id, {
      version: cleared.body.data.version,
      title: "  Changed  ",
    }).expect(200);
    expect(renamed.body.data).toMatchObject({ title: "Changed", kind: "heading" });
    await patch(owner.token, first.id, { version: 2, title: "Not a section" }).expect(400);
  });

  it("allows empty sections: added at the end, kept when their links go, and a deleted section's links stay", async () => {
    const owner = await person(),
      c = await collection(owner.token);
    const base = `/api/v1/collections/${c.id}/resources`;
    const create = (value: object) =>
      api().post(`${base}/heading`).auth(owner.token, { type: "bearer" }).send(value);
    const snapshot = async () =>
      (
        await db.resource.findMany({ where: { collectionId: c.id }, orderBy: { position: "asc" } })
      ).map((row) => row.id);
    // An empty collection takes an empty section at the end, with no first item.
    const empty = (await create({ title: "Empty" }).expect(201)).body.data;
    expect(empty).toMatchObject({ kind: "heading", position: 0 });
    // Both or neither of firstItemId and firstItemVersion; an unknown item is refused.
    await create({ title: "Half", firstItemId: randomUUID() }).expect(400);
    await create({ title: "Half", firstItemVersion: 1 }).expect(400);
    await create({ title: "Null", firstItemId: null, firstItemVersion: null }).expect(400);
    await create({ title: "Unknown", firstItemId: randomUUID(), firstItemVersion: 1 }).expect(400);
    const first = await link(c.id, owner.token, 1);
    // A second empty section goes after the link.
    const last = (await create({ title: "Last" }).expect(201)).body.data;
    expect(last.position).toBe(2);
    expect(await snapshot()).toEqual([empty.id, first.id, last.id]);
    // A section may start at another section (empty before it), with the version checked.
    await create({ title: "Stale", firstItemId: last.id, firstItemVersion: 9 }).expect(409);
    const before = (
      await create({ title: "Before last", firstItemId: last.id, firstItemVersion: 1 }).expect(201)
    ).body.data;
    expect(await snapshot()).toEqual([empty.id, first.id, before.id, last.id]);
    // Removing a section's only link leaves the section, empty.
    await api().delete(`${base}/${first.id}`).auth(owner.token, { type: "bearer" }).expect(200);
    expect(await snapshot()).toEqual([empty.id, before.id, last.id]);
    // Deleting a section keeps its links; they join the section above.
    const kept = await link(c.id, owner.token, 10);
    const moved = await db.resource.findUniqueOrThrow({ where: { id: kept.id } });
    expect(moved.position).toBe(10);
    await api().delete(`${base}/${last.id}`).auth(owner.token, { type: "bearer" }).expect(200);
    expect(await snapshot()).toEqual([empty.id, before.id, kept.id]);
    // Moving and reordering may leave a section empty.
    const reordered = await db.resource.findMany({
      where: { collectionId: c.id },
      orderBy: { position: "asc" },
    });
    await api()
      .patch(`${base}/reorder`)
      .auth(owner.token, { type: "bearer" })
      .send({
        items: [kept.id, empty.id, before.id].map((id, position) => ({
          resourceId: id,
          position,
          version: Number(reordered.find((row) => row.id === id)?.version),
        })),
      })
      .expect(200);
    expect(await snapshot()).toEqual([kept.id, empty.id, before.id]);
  });

  it("lets contributors change the title and description, but only the owner the read setting", async () => {
    const owner = await person(),
      contributor = await person(),
      viewer = await person();
    const c = await collection(owner.token);
    for (const [actor, role] of [
      [contributor, "contributor"],
      [viewer, "viewer"],
    ] as const)
      await api()
        .post(`/api/v1/collections/${c.id}/shares`)
        .auth(owner.token, { type: "bearer" })
        .send({ emails: [actor.email], role })
        .expect(201);
    const patch = (token: string, value: object) =>
      api().patch(`/api/v1/collections/${c.id}`).auth(token, { type: "bearer" }).send(value);
    await patch(viewer.token, { version: c.version, title: "Viewer's" }).expect(403);
    const edited = await patch(contributor.token, {
      version: c.version,
      title: "Renamed by a contributor",
      description: "What it is for",
    }).expect(200);
    expect(edited.body.data).toMatchObject({
      title: "Renamed by a contributor",
      description: "What it is for",
      visibility: "public",
    });
    const refused = await patch(contributor.token, {
      version: edited.body.data.version,
      visibility: "private",
    }).expect(403);
    expect(refused.body.error.code).toBe("forbidden");
    const row = await db.collection.findUniqueOrThrow({ where: { id: c.id } });
    expect(row.visibility).toBe("public");
    expect(
      await db.auditLog.count({
        where: { collectionId: c.id, action: "collection.updated", actorUserId: contributor.id },
      }),
    ).toBe(1);
  });

  it("hides empty sections from the reader's outline, and Save a link lists them all", async () => {
    const owner = await person(),
      c = await collection(owner.token);
    const base = `/api/v1/collections/${c.id}/resources`;
    const heading = async (title: string) =>
      (
        await api()
          .post(`${base}/heading`)
          .auth(owner.token, { type: "bearer" })
          .send({ title })
          .expect(201)
      ).body.data;
    const empty = await heading("Empty");
    const full = await heading("Full");
    await link(c.id, owner.token, 2);
    const trailing = await heading("Trailing");
    const outline = await api().get(`/api/v1/collections/${c.id}/outline`).expect(200);
    expect(outline.body.data.sections).toEqual([{ id: full.id, title: "Full" }]);
    // Counts are of what readers see: one section, one link.
    const read = await api()
      .get(`/api/v1/collections/${c.id}`)
      .auth(owner.token, { type: "bearer" })
      .expect(200);
    expect([read.body.data.sectionCount, read.body.data.resourceCount]).toEqual([1, 1]);
    // Listings count the same way: headings are never links.
    const listed = await api()
      .get(`/api/v1/hubs/${c.hubId}/collections`)
      .auth(owner.token, { type: "bearer" })
      .expect(200);
    const row = listed.body.data.find((item: { id: string }) => item.id === c.id);
    expect([row.sectionCount, row.resourceCount]).toEqual([1, 1]);
    const destinations = await api()
      .get("/api/v1/capture/destinations")
      .auth(owner.token, { type: "bearer" })
      .query({ here: c.id })
      .expect(200);
    const here = destinations.body.data.find((row: { id: string }) => row.id === c.id);
    expect(here.sections).toEqual([
      { id: empty.id, title: "Empty", links: 0 },
      { id: full.id, title: "Full", links: 1 },
      { id: trailing.id, title: "Trailing", links: 0 },
    ]);
  });

  it("adds a link between two lines, moving the rest down", async () => {
    const owner = await person(),
      c = await collection(owner.token);
    const one = await link(c.id, owner.token, 0),
      two = await link(c.id, owner.token, 1);
    const between = await link(c.id, owner.token, 1);
    const top = await link(c.id, owner.token, 0);
    const rows = await db.resource.findMany({
      where: { collectionId: c.id },
      orderBy: { position: "asc" },
    });
    expect(rows.map((row) => [row.id, row.position])).toEqual([
      [top.id, 0],
      [one.id, 1],
      [between.id, 2],
      [two.id, 3],
    ]);
  });

  it("carries section context through item pagination without repeating resources", async () => {
    const owner = await person(),
      c = await collection(owner.token);
    const one = await link(c.id, owner.token, 0),
      two = await link(c.id, owner.token, 1);
    const section = (
      await api()
        .post(`/api/v1/collections/${c.id}/resources/heading`)
        .auth(owner.token, { type: "bearer" })
        .send({
          title: "Context",
          description: "Always available",
          firstItemId: one.id,
          firstItemVersion: 1,
        })
        .expect(201)
    ).body.data;
    const path = `/api/v1/collections/${c.id}/resources`;
    let page = await api().get(path).query({ limit: 1 }).expect(200);
    expect(page.body.data.map((row: { id: string }) => row.id)).toEqual([section.id]);
    expect(page.body.meta.section).toBeUndefined();
    for (const item of [one, two]) {
      page = await api()
        .get(path)
        .query({ limit: 1, cursor: page.body.meta.nextCursor })
        .expect(200);
      expect(page.body.data.map((row: { id: string }) => row.id)).toEqual([item.id]);
      expect(page.body.meta.section).toMatchObject({
        id: section.id,
        title: "Context",
        description: "Always available",
      });
    }
    expect(page.body.meta.nextCursor).toBeNull();
    await setVisibility(app.getHttpServer(), owner.token, c.id, "private");
    await api().get(path).expect(404);
  });
  it("reorders sparse positions, advances versions, and rejects stale full snapshots", async () => {
    const owner = await person(),
      c = await collection(owner.token);
    const one = await link(c.id, owner.token, 1026),
      two = await link(c.id, owner.token, 9000);
    const body = {
      items: [
        { resourceId: two.id, position: 0, version: 1 },
        { resourceId: one.id, position: 1, version: 1 },
      ],
    };
    const reorder = () =>
      api()
        .patch(`/api/v1/collections/${c.id}/resources/reorder`)
        .auth(owner.token, { type: "bearer" })
        .send(body);
    await reorder().expect(200);
    const rows = await db.resource.findMany({
      where: { collectionId: c.id },
      orderBy: { position: "asc" },
    });
    expect(rows.map((row) => [row.id, row.position, Number(row.version)])).toEqual([
      [two.id, 0, 2],
      [one.id, 1, 2],
    ]);
    await reorder().expect(409);
  });

  it("moves section blocks and individual items with permission and version checks", async () => {
    const owner = await person(),
      contributor = await person(),
      viewer = await person();
    const c = await collection(owner.token),
      base = `/api/v1/collections/${c.id}/resources`;
    const one = await link(c.id, owner.token, 0),
      two = await link(c.id, owner.token, 1),
      three = await link(c.id, owner.token, 2);
    const heading = (title: string, firstItemId: string, firstItemVersion: number) =>
      api()
        .post(`${base}/heading`)
        .auth(owner.token, { type: "bearer" })
        .send({ title, firstItemId, firstItemVersion })
        .expect(201);
    const first = (await heading("First", one.id, 1)).body.data;
    const second = (await heading("Second", three.id, 2)).body.data;
    for (const [actor, role] of [
      [contributor, "contributor"],
      [viewer, "viewer"],
    ] as const)
      await api()
        .post(`/api/v1/collections/${c.id}/shares`)
        .auth(owner.token, { type: "bearer" })
        .send({ emails: [actor.email], role })
        .expect(201);
    const rows = () =>
      db.resource.findMany({ where: { collectionId: c.id }, orderBy: { position: "asc" } });
    const move = (token: string, id: string, body: object) =>
      api().patch(`${base}/${id}/move`).auth(token, { type: "bearer" }).send(body);
    await move(viewer.token, first.id, { version: 1, direction: "down" }).expect(403);
    await move(contributor.token, first.id, { version: 1, direction: "down" }).expect(200);
    expect((await rows()).map((row) => row.id)).toEqual([
      second.id,
      three.id,
      first.id,
      one.id,
      two.id,
    ]);
    await move(owner.token, first.id, { version: 1, direction: "up" }).expect(409);
    const before = await rows();
    const source = before.find((row) => row.id === three.id);
    if (!source) throw new Error("Missing source");
    // Moving a section's last link out leaves the section empty, which is allowed.
    await move(owner.token, three.id, {
      version: Number(source.version),
      beforeId: two.id,
      beforeVersion: Number(before.find((row) => row.id === two.id)?.version),
    }).expect(200);
    expect((await rows()).map((row) => row.id)).toEqual([
      second.id,
      first.id,
      one.id,
      three.id,
      two.id,
    ]);
    const after = await rows();
    const version = (id: string) => Number(after.find((row) => row.id === id)?.version);
    await move(contributor.token, two.id, {
      version: version(two.id),
      beforeId: first.id,
      beforeVersion: version(first.id),
    }).expect(200);
    expect((await rows()).map((row) => row.id)).toEqual([
      second.id,
      two.id,
      first.id,
      one.id,
      three.id,
    ]);
    const current = (await rows()).find((row) => row.id === one.id);
    if (!current) throw new Error("Missing current item");
    await move(owner.token, one.id, {
      version: Number(current.version),
      beforeId: randomUUID(),
      beforeVersion: 1,
    }).expect(400);
    await move(owner.token, one.id, {
      version: Number(current.version),
      direction: "up",
      beforeId: two.id,
      beforeVersion: 1,
    }).expect(400);
    await move(owner.token, one.id, { version: Number(current.version), beforeId: two.id }).expect(
      400,
    );
    await move(owner.token, randomUUID(), { version: 1, direction: "up" }).expect(404);
  });
});
