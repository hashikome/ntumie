import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { App } from "supertest/types";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { joinTeam } from "./fixtures/operator";
import { signIn, withSession } from "./fixtures/sign-in";
import { setVisibility } from "./fixtures/visibility";

describe("collaborators and single-item reads", () => {
  let app: INestApplication<App>;
  let db: PrismaService;
  let owner: { token: string; id: string; email: string };
  let viewer: typeof owner;
  let contributor: typeof owner;
  let source: string;
  let target: string;
  let item: string;
  let reference: string;
  const api = () => request(app.getHttpServer());
  const path = () => `/api/v1/collections/${source}`;
  const read = (id = item) => api().get(`${path()}/resources/${id}`);
  const grant = (email: string, role?: string) =>
    api()
      .post(`${path()}/shares`)
      .set(withSession(owner.token))
      .send({ emails: [email], ...(role ? { role } : {}) });
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication<INestApplication<App>>({ bodyParser: false });
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    const login = async (name: string) => {
      const email = `item-${name}-${crypto.randomUUID()}@example.com`;
      const response = await signIn(
        app.getHttpServer(),
        { email, name },
        { plan: "premium", proved: true },
      );
      return {
        token: response.token as string,
        id: response.id as string,
        email,
      };
    };
    owner = await login("owner");
    viewer = await login("viewer");
    contributor = await login("contributor");
    const create = async (title: string) =>
      (
        await api()
          .post("/api/v1/collections")
          .set(withSession(owner.token))
          .send({ visibility: "private", title })
          .expect(201)
      ).body.data.id as string;
    source = await create("source-items");
    target = await create("secret-target");
    await db.resource.createMany({
      data: Array.from({ length: 22 }, (_, position) => ({
        collectionId: source,
        kind: "heading",
        titleOverride: `Section ${position}`,
        position,
        addedByUserId: owner.id,
      })),
    });
    item = (
      await db.resource.findUniqueOrThrow({
        where: { collectionId_position: { collectionId: source, position: 21 } },
      })
    ).id;
    reference = (
      await api()
        .post(`${path()}/resources/collection`)
        .set(withSession(owner.token))
        .send({ linkedCollectionId: target, position: 22 })
        .expect(201)
    ).body.data.id;
  });
  beforeEach(async () => {
    await db.requestBudget.deleteMany();
  });
  afterAll(async () => {
    await app.close();
  });

  it("defaults to viewer, accepts contributor and refuses retired role identifiers", async () => {
    for (const role of ["reader", "editor", "owner", "admin"])
      await grant(viewer.email, role).expect(400);
    expect((await grant(viewer.email).expect(201)).body.data.added).toEqual([viewer.email]);
    expect((await grant(contributor.email, "contributor").expect(201)).body.data.added).toEqual([
      contributor.email,
    ]);
    const shares = (await api().get(`${path()}/shares`).set(withSession(owner.token)).expect(200))
      .body.data.people;
    expect(shares.map((s: { role: string }) => s.role).sort()).toEqual(["contributor", "viewer"]);
    expect(
      await db.hub.count({ where: { ownerUserId: { in: [viewer.id, contributor.id] } } }),
    ).toBe(0);
    await read().set(withSession(viewer.token)).expect(200);
    await api()
      .patch(`${path()}/resources/${item}`)
      .set(withSession(viewer.token))
      .send({ version: 1, tags: ["denied"] })
      .expect(403);
    await api()
      .patch(`${path()}/resources/${item}`)
      .set(withSession(contributor.token))
      .send({ version: 1, tags: ["allowed"] })
      .expect(200);
    for (const visibility of ["public", "link"])
      await api()
        .patch(path())
        .set(withSession(contributor.token))
        .send({ visibility, version: 1 })
        .expect(403);
    await api().post(`${path()}/link/reset`).set(withSession(contributor.token)).expect(403);
    await api()
      .post(`${path()}/shares`)
      .set(withSession(contributor.token))
      .send({ emails: [viewer.email], role: "contributor" })
      .expect(403);
    await api().delete(path()).set(withSession(contributor.token)).expect(403);
    await api()
      .get(`/api/v1/collections/${target}`)
      .set(withSession(contributor.token))
      .expect(404);
    const effect = await db.auditLog.findFirstOrThrow({
      where: { collectionId: source, action: "share.granted", targetUserId: contributor.id },
    });
    expect(effect.role).toBe("contributor");
    expect(effect.afterState).toBe("direct_contributor");
  });

  it("reads beyond pagination and hides foreign, missing and inaccessible items", async () => {
    const first = (await api().get(`${path()}/resources`).set(withSession(owner.token)).expect(200))
      .body.data;
    expect(first.map((r: { id: string }) => r.id)).not.toContain(item);
    const data = (await read().set(withSession(owner.token)).expect(200)).body.data;
    expect(data.title).toBe("Section 21");
    expect(data.addedBy.userId).toBe(owner.id);
    await read().expect(404);
    await read(crypto.randomUUID()).set(withSession(owner.token)).expect(404);
    await read("bad-id").set(withSession(owner.token)).expect(400);
    await api()
      .get(`/api/v1/collections/${target}/resources/${item}`)
      .set(withSession(owner.token))
      .expect(404);
    await joinTeam(db, viewer.id, "moderator");
    await api().delete(`${path()}/shares/${viewer.id}`).set(withSession(owner.token)).expect(200);
    await read().set(withSession(viewer.token)).expect(404);
  });

  it("rechecks link reset, the read setting, holds and target access independently", async () => {
    const token = (await setVisibility(app.getHttpServer(), owner.token, source, "link")).body.data
      .linkKey as string;
    await read().query({ k: token }).expect(200);
    const hidden = (await read(reference).set("x-link-key", token).expect(200)).body.data;
    expect(hidden.title).toBeNull();
    expect(hidden.linkedCollectionId).toBeNull();
    expect(hidden.linkedCollection).toBeNull();
    expect(
      (await read(reference).set(withSession(owner.token)).expect(200)).body.data.linkedCollection
        .id,
    ).toBe(target);
    const reset = await api()
      .post(`${path()}/link/reset`)
      .set(withSession(owner.token))
      .expect(201);
    await read().query({ k: token }).expect(404);
    await read().query({ k: reset.body.data.linkKey }).expect(200);
    await setVisibility(app.getHttpServer(), owner.token, source, "public");
    await read().expect(200);
    await db.collectionHold.create({
      data: {
        collectionId: source,
        actorUserId: viewer.id,
        reason: "spam",
        title: "Held collection",
        hubHandle: "held-hub",
        links: 0,
      },
    });
    await read().expect(404);
    await read().set(withSession(contributor.token)).expect(404);
    await read().set(withSession(owner.token)).expect(200);
    await db.collectionHold.delete({ where: { collectionId: source } });
    await db.resource.delete({ where: { id: item } });
    await read().expect(404);
    await db.user.update({ where: { id: owner.id }, data: { accountState: "inactive" } });
    await read(reference).expect(404);
  });
});
