import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { App } from "supertest/types";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { signInHubOwner } from "./fixtures/sign-in";

// Locks hub-handle rules: a reserved word is never issued at sign-up (the
// auto-generated handle) and never accepted on rename.
describe("Hub handles (e2e)", () => {
  let app: INestApplication<App>;
  const sfx = Date.now().toString(36);

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication<INestApplication<App>>({ bodyParser: false });
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  // A hub's handle, name and description are changed on the hub (Manage › Hub › Profile).
  const hubOf = (userId: string) =>
    app.get(PrismaService).hub.findFirstOrThrow({ where: { ownerUserId: userId } });
  const patchHub = (token: string, hubId: string, body: object) =>
    request(app.getHttpServer())
      .patch(`/api/v1/hubs/${hubId}`)
      .auth(token, { type: "bearer" })
      .send(body);
  const availability = (token: string, hubId: string, handle: string) =>
    request(app.getHttpServer())
      .get(`/api/v1/hubs/${hubId}/handle-availability`)
      .query({ handle })
      .auth(token, { type: "bearer" });

  it("enforces a 30-day cooldown and permanently retires every previous spelling", async () => {
    const login = await signInHubOwner(app.getHttpServer(), {
      email: `claim-${crypto.randomUUID()}@example.com`,
    });
    const token = login.headers["set-auth-token"];
    const handle = `claimed-${crypto.randomUUID().slice(0, 8)}`;
    const prisma = app.get(PrismaService);
    const original = await hubOf(login.body.user.id);
    const patch = (body: object) => patchHub(token, original.id, body);
    const saved = await patch({ handle }).expect(200);
    expect(saved.body.data.id).toBe(original.id);
    expect(saved.body.data).not.toHaveProperty("handleClaimedAt");
    expect(Date.parse(saved.body.data.handleChangeAvailableAt)).toBeGreaterThan(
      Date.now() + 29 * 86400000,
    );
    for (const field of ["handleChangedAt", "handleChangeAvailableAt"]) {
      await patch({ handle: `${handle}-bypass`, [field]: null }).expect(400);
    }
    const changed = await prisma.hub.findUniqueOrThrow({ where: { id: original.id } });
    const early = await patch({ handle: `${handle}-early`, name: "Must not change" }).expect(409);
    expect(early.body.error.code).toBe("handle_change_cooldown");
    expect((await prisma.hub.findUniqueOrThrow({ where: { id: original.id } })).name).toBe(
      original.name,
    );
    await expect(
      Promise.resolve(
        prisma.hub.update({ where: { id: original.id }, data: { handle: `${handle}-raw` } }),
      ),
    ).rejects.toThrow();
    expect(
      await prisma.hubHandleReservation.findUnique({ where: { handle: `${handle}-raw` } }),
    ).toBeNull();
    await patch({ handle, name: "An evolving purpose" }).expect(200);
    expect(
      (await prisma.hub.findUniqueOrThrow({ where: { id: original.id } })).handleChangedAt,
    ).toEqual(changed.handleChangedAt);
    // Advance only this synthetic hub's clock to just before and after eligibility.
    await prisma.hub.update({
      where: { id: original.id },
      data: { handleChangedAt: new Date(Date.now() - 30 * 86400000 + 60000) },
    });
    await patch({ handle: `${handle}-new` }).expect(409);
    await prisma.hub.update({
      where: { id: original.id },
      data: { handleChangedAt: new Date(Date.now() - 30 * 86400000 - 60000) },
    });
    await patch({ handle: `${handle}-new` }).expect(200);
    // A hub with no public collection still opens (decision Q4).
    const hub = await request(app.getHttpServer())
      .get(`/api/v1/hubs/${original.id}`)
      .auth(token, { type: "bearer" })
      .expect(200);
    expect(hub.body.data.hub).toMatchObject({
      id: original.id,
      handle: `${handle}-new`,
      name: "An evolving purpose",
    });
    await prisma.hub.update({
      where: { id: original.id },
      data: { handleChangedAt: new Date(Date.now() - 31 * 86400000) },
    });
    const eligible = await prisma.hub.findUniqueOrThrow({ where: { id: original.id } });
    for (const retired of [original.handle, handle]) {
      const available = await availability(token, original.id, retired).expect(200);
      expect(available.body.data.status).toBe("retired");
      const result = await patch({ handle: retired }).expect(400);
      expect(result.body.error.code).toBe("handle_unavailable");
      await expect(
        Promise.resolve(
          prisma.hub.update({ where: { id: original.id }, data: { handle: retired } }),
        ),
      ).rejects.toThrow();
    }
    expect(
      (await prisma.hub.findUniqueOrThrow({ where: { id: original.id } })).handleChangedAt,
    ).toEqual(eligible.handleChangedAt);
    const audits = await prisma.auditLog.count({
      where: { hubId: original.id, action: "hub.handle_changed" },
    });
    await patch({ handle: `${handle}-new` }).expect(200);
    expect(
      await prisma.auditLog.count({ where: { hubId: original.id, action: "hub.handle_changed" } }),
    ).toBe(audits);
    expect(audits).toBe(2);
    const competing = await Promise.all([
      patch({ handle: `${handle}-race-a` }),
      patch({ handle: `${handle}-race-b` }),
    ]);
    expect(competing.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(competing.find((result) => result.status === 409)?.body.error.code).toBe(
      "handle_change_cooldown",
    );
    await patch({ name: "A new display name" }).expect(200);
    await prisma.user.delete({ where: { id: login.body.user.id } });
    const other = await signInHubOwner(app.getHttpServer(), {
      email: `claim-other-${crypto.randomUUID()}@example.com`,
    });
    const otherHub = await hubOf(other.body.user.id);
    const check = await availability(other.headers["set-auth-token"], otherHub.id, handle).expect(
      200,
    );
    expect(check.body.data.status).toBe("retired");
    await patchHub(other.headers["set-auth-token"], otherHub.id, { handle }).expect(400);
    await expect(
      Promise.resolve(
        prisma.hub.updateMany({ where: { ownerUserId: other.body.user.id }, data: { handle } }),
      ),
    ).rejects.toThrow();
  });

  it("gives email-only accounts readable unique handles without exposing the email", async () => {
    const handles: string[] = [];
    for (const name of [undefined, "李", "ab"]) {
      const email = `private-mailbox-${crypto.randomUUID()}@example.com`;
      const signUp = await signInHubOwner(app.getHttpServer(), { email, name });
      const { handle } = await hubOf(signUp.body.user.id);
      expect(handle).toMatch(/^[a-z]+-[a-z]+-[a-f0-9]{4}$/);
      expect(handle).not.toContain("private-mailbox");
      handles.push(handle);
    }
    expect(new Set(handles).size).toBe(handles.length);
  });

  it("never auto-issues a reserved handle at sign-up", async () => {
    // "Explore" slugifies to the reserved handle "explore".
    const signUp = await signInHubOwner(app.getHttpServer(), {
      email: `explore_${sfx}@example.com`,
      name: "Explore",
    });
    const { handle } = await hubOf(signUp.body.user.id);

    expect(handle).not.toBe("explore");
    expect(handle.startsWith("explore")).toBe(true);
  });

  it("rejects renaming to a reserved handle", async () => {
    const signUp = await signInHubOwner(app.getHttpServer(), {
      email: `hname_${sfx}@example.com`,
      name: `hname ${sfx}`,
    });
    const hub = await hubOf(signUp.body.user.id);
    await patchHub(signUp.headers["set-auth-token"], hub.id, { handle: "api" }).expect(400);
  });

  it("checks availability for the hub's owner without exposing account details", async () => {
    const signUp = await signInHubOwner(app.getHttpServer(), {
      email: `availability_${sfx}@example.com`,
      name: `availability ${sfx}`,
    });
    const bearer = signUp.headers["set-auth-token"];
    const hub = await hubOf(signUp.body.user.id);
    const endpoint = `/api/v1/hubs/${hub.id}/handle-availability`;
    await request(app.getHttpServer()).get(`${endpoint}?handle=example`).expect(401);
    // Someone else's hub is not theirs to ask about.
    const stranger = await signInHubOwner(app.getHttpServer(), {
      email: `availability-other-${crypto.randomUUID()}@example.com`,
    });
    await availability(stranger.headers["set-auth-token"], hub.id, "example").expect(403);
    for (const [handle, status] of [
      [hub.handle, "current"],
      [(await hubOf(stranger.body.user.id)).handle, "taken"],
      [`free-${sfx}`, "available"],
      ["api", "reserved"],
      ["ab", "invalid"],
      ["has--gap", "invalid"],
    ]) {
      const response = await request(app.getHttpServer())
        .get(endpoint)
        .query({ handle })
        .auth(bearer, { type: "bearer" })
        .expect(200);
      expect(response.body).toEqual({ data: { handle, status } });
      expect(response.headers["cache-control"]).toContain("no-store");
    }
    for (const query of [{}, { handle: "x".repeat(61) }, { handle: ["one", "two"] }]) {
      await request(app.getHttpServer())
        .get(endpoint)
        .query(query)
        .auth(bearer, { type: "bearer" })
        .expect(400);
    }
  });

  it("treats availability as advisory and allows only one concurrent handle claim", async () => {
    const owners: { token: string; hubId: string }[] = [];
    for (const n of [1, 2]) {
      const response = await signInHubOwner(app.getHttpServer(), {
        email: `claim-${n}-${sfx}@example.com`,
        name: `Claim ${n} ${sfx}`,
      });
      owners.push({
        token: response.headers["set-auth-token"],
        hubId: (await hubOf(response.body.user.id)).id,
      });
    }
    const handle = `claimed-${sfx}`;
    for (const { token, hubId } of owners) {
      const response = await availability(token, hubId, handle).expect(200);
      expect(response.body.data.status).toBe("available");
    }
    const claims = await Promise.all(
      owners.map(({ token, hubId }) => patchHub(token, hubId, { handle })),
    );
    expect(claims.map((r) => r.status).sort()).toEqual([200, 400]);
    const loser = claims.findIndex((r) => r.status === 400);
    expect(claims[loser].body.error.code).toBe("handle_unavailable");
    const response = await availability(owners[loser].token, owners[loser].hubId, handle).expect(
      200,
    );
    expect(response.body).toEqual({ data: { handle, status: "taken" } });
  });
  it("reports public totals across pages without counting private or held collections", async () => {
    const signed = await signInHubOwner(app.getHttpServer(), {
      email: `hub-metadata-${crypto.randomUUID()}@example.com`,
    });
    const prisma = app.get(PrismaService);
    const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: signed.body.user.id } });
    for (const title of ["first", "second", "private", "held"]) {
      const item = await prisma.collection.create({
        data: { hubId: hub.id, title, visibility: title === "private" ? "private" : "public" },
      });
      if (title === "held")
        await prisma.collectionHold.create({
          data: { collectionId: item.id, actorUserId: signed.body.user.id, reason: "spam" },
        });
    }
    for (const path of [`/api/v1/hubs/${hub.id}`, `/api/v1/hubs/by-handle/${hub.handle}`]) {
      const first = await request(app.getHttpServer()).get(`${path}?limit=1`).expect(200);
      expect(first.body.data.collections).toHaveLength(1);
      expect(first.body.data.hub).toMatchObject({
        publicCollectionCount: 2,
        createdAt: hub.createdAt.toISOString(),
        updatedAt: hub.updatedAt.toISOString(),
      });
      const second = await request(app.getHttpServer())
        .get(`${path}?limit=1&cursor=${encodeURIComponent(first.body.meta.nextCursor)}`)
        .expect(200);
      expect(second.body.data.hub.publicCollectionCount).toBe(2);
      expect(second.body.data.collections).toHaveLength(1);
      expect(second.body.meta.nextCursor).toBeNull();
    }
  });

  it("keeps hub names independent of owner identity and resolves the same hub by ID and handle", async () => {
    const email = `hub-identity-${crypto.randomUUID()}@example.com`;
    const signed = await signInHubOwner(app.getHttpServer(), { email, name: "First Owner" });
    const token = signed.headers["set-auth-token"];
    const { id } = await hubOf(signed.body.user.id);
    const handle = `independent-${crypto.randomUUID().slice(0, 8)}`;
    await patchHub(token, id, {
      name: "Field Notes",
      description: " A home for curious readers. ",
      handle,
    }).expect(200);
    await request(app.getHttpServer())
      .patch("/api/v1/profile")
      .auth(token, { type: "bearer" })
      .send({ displayName: "Owner Full Name" })
      .expect(200);
    const collection = await request(app.getHttpServer())
      .post("/api/v1/collections")
      .auth(token, { type: "bearer" })
      .send({
        title: "Useful references",
        description: "A focused reading list",
        visibility: "public",
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/collections/${collection.body.data.id}/resources/external`)
      .auth(token, { type: "bearer" })
      .send({ url: "https://fixture-links.dev/hub-tags", position: 0, tags: ["reading"] })
      .expect(201);
    for (const path of [`/api/v1/hubs/${id}`, `/api/v1/hubs/by-handle/${handle}`]) {
      const result = await request(app.getHttpServer()).get(path).expect(200);
      expect(result.body.data.hub).toMatchObject({
        id,
        handle,
        name: "Field Notes",
        description: "A home for curious readers.",
      });
      // A public hub never names its owner (prototype: its name and @handle only).
      expect(result.body.data.hub.ownerName).toBeUndefined();
      expect(result.body.data.hub.owner).toBeUndefined();
      expect(result.body.data.collections[0]).toMatchObject({
        description: "A focused reading list",
        tags: ["reading"],
        hub: { name: "Field Notes" },
      });
      expect(result.body.data.collections[0].hub.ownerName).toBeUndefined();
      expect(JSON.stringify(result.body)).not.toContain(email);
      expect(JSON.stringify(result.body)).not.toContain("Owner Full Name");
    }
    await request(app.getHttpServer())
      .patch("/api/v1/profile")
      .auth(token, { type: "bearer" })
      .send({ displayName: "Changed Owner" })
      .expect(200);
    await patchHub(token, id, { name: "   " }).expect(400);
    await patchHub(token, id, { description: "x".repeat(501) }).expect(400);
    const prisma = app.get(PrismaService);
    await prisma.user.update({
      where: { id: signed.body.user.id },
      data: { email: `changed-${crypto.randomUUID()}@example.com` },
    });
    expect((await prisma.hub.findUniqueOrThrow({ where: { id } })).name).toBe("Field Notes");
    const second = await signInHubOwner(app.getHttpServer(), {
      email: `new-owner-${crypto.randomUUID()}@example.com`,
      name: "Next Owner",
    });
    // The hub becomes the next owner's only hub.
    await prisma.hub.deleteMany({ where: { ownerUserId: second.body.user.id } });
    await prisma.hub.update({ where: { id }, data: { ownerUserId: second.body.user.id } });
    const stable = await request(app.getHttpServer()).get(`/api/v1/hubs/${id}`).expect(200);
    expect(stable.body.data.hub).toMatchObject({
      id,
      handle,
      name: "Field Notes",
      description: "A home for curious readers.",
    });
    const discover = await request(app.getHttpServer())
      .get("/api/v1/discover?limit=100")
      .expect(200);
    expect(
      discover.body.data.find((item: { id: string }) => item.id === collection.body.data.id).hub,
    ).toEqual({ id, handle, name: "Field Notes" }); // the owner's name is only on the hub page
    await patchHub(token, id, { description: "Former owner cannot change this" }).expect(403);
    const cleared = await patchHub(second.headers["set-auth-token"], id, {
      description: "   ",
    }).expect(200);
    expect(cleared.body.data.description).toBeNull();
    expect((await prisma.hub.findUniqueOrThrow({ where: { id } })).description).toBeNull();
  });
  it("keeps the owner's name and account out of every public hub response", async () => {
    const signed = await signInHubOwner(app.getHttpServer(), {
      email: `attribution-${crypto.randomUUID()}@example.com`,
      name: "Owner Attribution",
    });
    const token = signed.headers["set-auth-token"];
    const userId = signed.body.user.id;
    const { id: hubId, handle } = await hubOf(userId);
    const created = await request(app.getHttpServer())
      .post("/api/v1/collections")
      .auth(token, { type: "bearer" })
      .send({ title: "Attribution references", visibility: "public" })
      .expect(201);
    await patchHub(token, hubId, { name: "Independent Hub" }).expect(200);
    const discover = await request(app.getHttpServer())
      .get("/api/v1/discover?limit=100")
      .expect(200);
    const hubs = await request(app.getHttpServer())
      .get("/api/v1/discover/hubs?limit=48&order=newest")
      .expect(200);
    for (const path of [`/api/v1/hubs/${hubId}`, `/api/v1/hubs/by-handle/${handle}`]) {
      const result = await request(app.getHttpServer()).get(path).expect(200);
      expect(result.body.data.hub).toMatchObject({ name: "Independent Hub", handle });
      for (const body of [result.body, discover.body, hubs.body]) {
        expect(JSON.stringify(body)).not.toContain("Owner Attribution");
        expect(JSON.stringify(body)).not.toContain(userId);
      }
    }
    expect(
      discover.body.data.some((item: { id: string }) => item.id === created.body.data.id),
    ).toBe(true);
  });
});
