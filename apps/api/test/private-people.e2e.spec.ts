import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { Visibility } from "@ntumie/types";
import request from "supertest";
import { App } from "supertest/types";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { signInHubOwner, signInWithCode } from "./fixtures/sign-in";
import { setVisibility } from "./fixtures/visibility";

// A private collection is free for up to 3 people, the owner included; public and link-only
// collections have no cap, and there is no limit on how many private collections a person keeps.
// The backend checks every way of reaching a fourth person, and concurrent adds never exceed it.
describe("Private collection people (e2e)", () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication<INestApplication<App>>({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });
  // Each test signs several people in from one address; start each with a fresh budget.
  beforeEach(async () => {
    await prisma.requestBudget.deleteMany();
  });
  afterAll(async () => {
    await app.close();
  });

  const account = async (name: string, hub = false) => {
    const email = `${name}-${randomUUID()}@example.com`;
    const login = await (hub ? signInHubOwner : signInWithCode)(app.getHttpServer(), { email });
    return { email, id: login.body.user.id as string, token: login.headers["set-auth-token"] };
  };
  const api = (token: string) => ({
    post: (path: string, body: object = {}) =>
      request(app.getHttpServer()).post(path).auth(token, { type: "bearer" }).send(body),
    delete: (path: string) =>
      request(app.getHttpServer()).delete(path).auth(token, { type: "bearer" }),
  });
  const create = async (token: string, visibility: Visibility) =>
    (
      await api(token)
        .post("/api/v1/collections", { title: `C ${randomUUID()}`, visibility })
        .expect(201)
    ).body.data as { id: string };
  const add = (token: string, id: string, email: string, role = "viewer") =>
    api(token).post(`/api/v1/collections/${id}/shares`, { emails: [email], role });

  it("adds two people to a private collection and refuses a third", async () => {
    const me = await account("people-owner", true);
    const [a, b, c] = await Promise.all(["one", "two", "three"].map((n) => account(n)));
    const room = await create(me.token, "private");
    await add(me.token, room.id, a.email).expect(201);
    await add(me.token, room.id, b.email, "contributor").expect(201);
    const refused = await add(me.token, room.id, c.email).expect(409);
    expect(refused.body.error.code).toBe("private_people_limit");
    expect(await prisma.collectionShare.count({ where: { collectionId: room.id } })).toBe(2);
    // Changing the role of someone already added is not a new person.
    await add(me.token, room.id, a.email, "contributor").expect(201);
    // Removing someone makes room again.
    await api(me.token).delete(`/api/v1/collections/${room.id}/shares/${a.id}`).expect(200);
    await add(me.token, room.id, c.email).expect(201);
  });

  it("has no cap on public or link-only collections, but refuses to make a full one private", async () => {
    const me = await account("people-open", true);
    const people = await Promise.all(["p1", "p2", "p3", "p4"].map((n) => account(n)));
    for (const visibility of ["public", "link"] as const) {
      const open = await create(me.token, visibility);
      for (const person of people) await add(me.token, open.id, person.email).expect(201);
      const refused = await setVisibility(app.getHttpServer(), me.token, open.id, "private", 409);
      expect(refused.body.error.code).toBe("private_people_limit");
      expect(
        (await prisma.collection.findUniqueOrThrow({ where: { id: open.id } })).visibility,
      ).toBe(visibility);
      // Down to two people besides the owner, it can be private.
      for (const person of people.slice(0, 2))
        await api(me.token)
          .delete(`/api/v1/collections/${open.id}/shares/${person.id}`)
          .expect(200);
      await setVisibility(app.getHttpServer(), me.token, open.id, "private");
      const full = await add(me.token, open.id, people[0].email).expect(409);
      expect(full.body.error.code).toBe("private_people_limit");
    }
  });

  it("refuses to make a collection with exactly three people besides the owner private", async () => {
    const me = await account("people-boundary", true);
    const people = await Promise.all(["b1", "b2", "b3"].map((n) => account(n)));
    const open = await create(me.token, "link");
    for (const person of people) await add(me.token, open.id, person.email).expect(201);
    const refused = await setVisibility(app.getHttpServer(), me.token, open.id, "private", 409);
    expect(refused.body.error.code).toBe("private_people_limit");
    await api(me.token).delete(`/api/v1/collections/${open.id}/shares/${people[2].id}`).expect(200);
    await setVisibility(app.getHttpServer(), me.token, open.id, "private");
  });

  it("keeps a transferred private collection within three people", async () => {
    const me = await account("people-from", true);
    const [next, other] = await Promise.all([account("people-to", true), account("people-other")]);
    const room = await create(me.token, "private");
    await add(me.token, room.id, next.email, "contributor").expect(201);
    await add(me.token, room.id, other.email).expect(201);
    await api(me.token)
      .post(`/api/v1/collections/${room.id}/transfer`, { email: next.email })
      .expect(201);
    // The new owner leaves the shares; the previous owner joins them: still owner + 2.
    const shares = await prisma.collectionShare.findMany({ where: { collectionId: room.id } });
    expect(shares.map((share) => share.userId).sort()).toEqual([me.id, other.id].sort());
    expect((await prisma.collection.findUniqueOrThrow({ where: { id: room.id } })).visibility).toBe(
      "private",
    );
  });

  it("keeps as many private collections as a person wants, on every path", async () => {
    const me = await account("people-many", true);
    for (let i = 0; i < 5; i++) await create(me.token, "private");
    const open = await create(me.token, "public");
    await setVisibility(app.getHttpServer(), me.token, open.id, "private");
    await api(me.token)
      .post("/api/v1/capture", {
        operationId: randomUUID(),
        link: { url: `https://fixture-links.dev/${randomUUID()}` },
        destination: "new",
        collectionTitle: "Seventh private",
        visibility: "private",
        startedAt: Date.now(),
      })
      .expect(201);
    const hub = await prisma.hub.findUniqueOrThrow({ where: { ownerUserId: me.id } });
    expect(await prisma.collection.count({ where: { hubId: hub.id, visibility: "private" } })).toBe(
      7,
    );
  });

  it("never lets concurrent adds exceed the cap", async () => {
    const me = await account("people-race", true);
    const people = await Promise.all(["r1", "r2", "r3"].map((n) => account(n)));
    const room = await create(me.token, "private");
    await add(me.token, room.id, people[0].email).expect(201);
    const replies = await Promise.all(
      people.slice(1).map((person) => add(me.token, room.id, person.email)),
    );
    expect(replies.map((reply) => reply.status).sort()).toEqual([201, 409]);
    expect(await prisma.collectionShare.count({ where: { collectionId: room.id } })).toBe(2);
    // A setting change racing an add still ends within the cap.
    const open = await create(me.token, "public");
    await add(me.token, open.id, people[0].email).expect(201);
    await add(me.token, open.id, people[1].email).expect(201);
    await Promise.all([
      setVisibility(app.getHttpServer(), me.token, open.id, "private").catch(() => undefined),
      add(me.token, open.id, people[2].email),
    ]);
    const after = await prisma.collection.findUniqueOrThrow({
      where: { id: open.id },
      include: { _count: { select: { shares: true } } },
    });
    if (after.visibility === "private") expect(after._count.shares).toBeLessThanOrEqual(2);
  });
});
