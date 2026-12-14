import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { Visibility } from "@ntumie/types";
import request from "supertest";
import { App } from "supertest/types";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { setPlan, signInHubOwner, signInWithCode } from "./fixtures/sign-in";
import { setVisibility } from "./fixtures/visibility";

// Only people with access (private) is premium, with no free allowance (Paul, 14 December 2026):
// a free account can't choose it anywhere, and a private collection its owner keeps on the free plan
// is read-only until it's made public or link-only.
describe("Private is premium (e2e)", () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication<INestApplication<App>>({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });
  beforeEach(async () => {
    await prisma.requestBudget.deleteMany();
  });
  afterAll(async () => {
    await app.close();
  });

  type Person = { email: string; id: string; token: string };
  const address = (name: string) => `${name}-${randomUUID()}@example.com`;
  const account = async (name: string, plan: "free" | "premium" = "free"): Promise<Person> => {
    const email = address(name);
    const login = await signInHubOwner(app.getHttpServer(), { email }, { plan });
    return { email, id: login.body.user.id as string, token: login.headers["set-auth-token"] };
  };
  const as = (token: string) => ({
    get: (path: string) => request(app.getHttpServer()).get(path).auth(token, { type: "bearer" }),
    post: (path: string, body: object = {}) =>
      request(app.getHttpServer()).post(path).auth(token, { type: "bearer" }).send(body),
    patch: (path: string, body: object = {}) =>
      request(app.getHttpServer()).patch(path).auth(token, { type: "bearer" }).send(body),
    delete: (path: string) =>
      request(app.getHttpServer()).delete(path).auth(token, { type: "bearer" }),
  });
  const create = (token: string, visibility: Visibility) =>
    as(token).post("/api/v1/collections", { title: `Plan ${randomUUID()}`, visibility });
  const read = async (token: string, id: string) =>
    (await as(token).get(`/api/v1/collections/${id}`).expect(200)).body.data;
  const capture = (token: string, destination: string, visibility?: Visibility) =>
    as(token).post("/api/v1/capture", {
      operationId: randomUUID(),
      link: { url: `https://fixture-links.dev/${randomUUID()}` },
      destination,
      startedAt: Date.now(),
      ...(visibility ? { visibility } : {}),
    });
  const code = (response: { body: { error?: { code?: string } } }) => response.body.error?.code;

  it("refuses a free account choosing private: create, update, capture and import", async () => {
    const free = await account("plan-free");
    expect(code(await create(free.token, "private").expect(403))).toBe("premium_required");
    // Public and link-only are free.
    const open = (await create(free.token, "public").expect(201)).body.data;
    await create(free.token, "link").expect(201);
    const toPrivate = await setVisibility(app.getHttpServer(), free.token, open.id, "private", 403);
    expect(code(toPrivate)).toBe("premium_required");
    expect((await read(free.token, open.id)).visibility).toBe("public");
    // Save a link into a new private collection: refused, nothing made, nothing remembered.
    const before = await prisma.collection.count({ where: { hub: { ownerUserId: free.id } } });
    expect(code(await capture(free.token, "new", "private").expect(403))).toBe("premium_required");
    expect(await prisma.collection.count({ where: { hub: { ownerUserId: free.id } } })).toBe(
      before,
    );
    // Import drafts: the read-setting choice and the queued import both refuse private.
    const created = (
      await request(app.getHttpServer())
        .post("/api/v1/imports")
        .auth(free.token, { type: "bearer" })
        .field("sourceKind", "text")
        .attach("file", Buffer.from(`https://fixture-links.dev/${randomUUID()}`), "links.txt")
        .expect(201)
    ).body.data;
    const draft = (
      await as(free.token)
        .patch(`/api/v1/imports/${created.id}/destination`, {
          version: created.version,
          collectionTitle: "Imported",
        })
        .expect(200)
    ).body.data;
    const folder = draft.collections[0].id as string;
    const choose = await as(free.token)
      .patch(`/api/v1/imports/${draft.id}/collections/${folder}`, {
        version: draft.version,
        visibility: "private",
      })
      .expect(403);
    expect(code(choose)).toBe("premium_required");
    const queue = await as(free.token)
      .post(`/api/v1/imports/${draft.id}/collections/${folder}/commit`, {
        version: draft.version,
        visibility: "private",
      })
      .expect(403);
    expect(code(queue)).toBe("premium_required");
    await as(free.token)
      .patch(`/api/v1/imports/${draft.id}/collections/${folder}`, {
        version: draft.version,
        visibility: "link",
      })
      .expect(200);
  });

  it("falls back to Public when a free account's remembered setting is private", async () => {
    const person = await account("plan-remember", "premium");
    const first = await capture(person.token, "new", "private").expect(201);
    expect((await read(person.token, first.body.data.collectionId)).visibility).toBe("private");
    let session = (await as(person.token).get("/api/v1/session").expect(200)).body.data;
    expect(session).toMatchObject({ plan: "premium", newCollectionVisibility: "private" });
    await setPlan(person.id, "free");
    session = (await as(person.token).get("/api/v1/session").expect(200)).body.data;
    expect(session).toMatchObject({ plan: "free", newCollectionVisibility: "public" });
    const next = await capture(person.token, "new").expect(201);
    expect((await read(person.token, next.body.data.collectionId)).visibility).toBe("public");
  });

  it("lets a premium account make collections private", async () => {
    const premium = await account("plan-premium", "premium");
    const room = (await create(premium.token, "private").expect(201)).body.data;
    expect(room.visibility).toBe("private");
    const open = (await create(premium.token, "public").expect(201)).body.data;
    await setVisibility(app.getHttpServer(), premium.token, open.id, "private");
    expect((await read(premium.token, room.id)).capabilities).toEqual({
      canManage: true,
      canDelete: true,
      canEdit: true,
      premiumHub: true,
    });
  });

  it("keeps a free owner's private collection readable and read-only until it opens", async () => {
    const owner = await account("plan-lapsed", "premium");
    const contributor = await account("plan-contributor");
    const reader = await account("plan-reader");
    const id = (await create(owner.token, "private").expect(201)).body.data.id as string;
    await as(owner.token)
      .post(`/api/v1/collections/${id}/shares`, {
        emails: [contributor.email],
        role: "contributor",
      })
      .expect(201);
    const invitee = address("plan-invitee");
    await as(owner.token)
      .post(`/api/v1/collections/${id}/shares`, { emails: [reader.email, invitee] })
      .expect(201);
    const link = await as(owner.token)
      .post(`/api/v1/collections/${id}/resources/external`, {
        url: "https://fixture-links.dev/kept",
        position: 0,
      })
      .expect(201);
    // The invitation's token is only in its email; store a known one's hash instead.
    const token = randomUUID().replaceAll("-", "").padEnd(43, "x");
    await prisma.collectionInvitation.update({
      where: { collectionId_email: { collectionId: id, email: invitee } },
      data: { tokenHash: createHash("sha256").update(token).digest("hex") },
    });
    const late = await account("plan-late");
    await prisma.collectionInvitation.update({
      where: { collectionId_email: { collectionId: id, email: invitee } },
      data: { email: late.email },
    });
    await setPlan(owner.id, "free");

    // Everyone added keeps reading (and commenting); those who keep it see it's read-only.
    expect((await read(owner.token, id)).capabilities).toEqual({
      canManage: true,
      canDelete: true,
      canEdit: false,
      readOnly: true,
      premiumHub: false,
    });
    expect((await read(contributor.token, id)).capabilities).toEqual({
      canManage: false,
      canDelete: false,
      canEdit: false,
      readOnly: true,
    });
    expect((await read(reader.token, id)).capabilities).toEqual({
      canManage: false,
      canDelete: false,
      canEdit: false,
    });
    await as(reader.token).get(`/api/v1/collections/${id}/resources`).expect(200);
    await as(reader.token)
      .post(`/api/v1/collections/${id}/comments`, { body: "Still here" })
      .expect(201);
    // Its keepers can still take it away.
    await as(owner.token)
      .post("/api/v1/exports", { format: "markdown", collectionIds: [id] })
      .expect(201);

    // No content changes, by the owner or a contributor.
    const version = (await read(owner.token, id)).version;
    const refusals = [
      as(owner.token).patch(`/api/v1/collections/${id}`, { title: "Renamed", version }),
      as(contributor.token).patch(`/api/v1/collections/${id}`, { description: "New", version }),
      as(owner.token).post(`/api/v1/collections/${id}/resources/external`, {
        url: "https://fixture-links.dev/new",
        position: 1,
      }),
      as(contributor.token).post(`/api/v1/collections/${id}/resources/heading`, {
        title: "Section",
      }),
      as(contributor.token).patch(`/api/v1/collections/${id}/resources/${link.body.data.id}`, {
        note: "Changed",
        version: link.body.data.version,
      }),
      as(owner.token).delete(`/api/v1/collections/${id}/resources/${link.body.data.id}`),
      capture(owner.token, id),
      capture(contributor.token, id),
      // No one new: neither added nor invited, nor joining through an open invitation.
      as(owner.token).post(`/api/v1/collections/${id}/shares`, { emails: [address("plan-new")] }),
      as(late.token).post("/api/v1/collections/invitations/accept", { token }),
    ];
    for (const refused of await Promise.all(refusals)) {
      expect(refused.status).toBe(403);
      expect(code(refused)).toBe("collection_read_only");
    }
    expect(await prisma.collectionInvitation.count({ where: { collectionId: id } })).toBe(1);
    // It's not offered as a place to save a link.
    for (const person of [owner, contributor]) {
      const destinations = (await as(person.token).get("/api/v1/capture/destinations").expect(200))
        .body.data as { id: string }[];
      expect(destinations.map((d) => d.id)).not.toContain(id);
    }

    // The owner still manages its people: roles change, people go.
    await as(owner.token)
      .patch(`/api/v1/collections/${id}/shares/${reader.id}`, { role: "contributor" })
      .expect(200);
    await as(owner.token).delete(`/api/v1/collections/${id}/shares/${reader.id}`).expect(200);

    // Link-only unlocks it: changes and new people work again.
    await setVisibility(app.getHttpServer(), owner.token, id, "link");
    expect((await read(owner.token, id)).capabilities).toEqual({
      canManage: true,
      canDelete: true,
      canEdit: true,
      premiumHub: false,
    });
    const fresh = (await read(owner.token, id)).version;
    await as(owner.token)
      .patch(`/api/v1/collections/${id}`, { title: "Open", version: fresh })
      .expect(200);
    await capture(contributor.token, id).expect(201);
    await as(late.token).post("/api/v1/collections/invitations/accept", { token }).expect(201);
    // Going back to private is premium.
    const back = await setVisibility(app.getHttpServer(), owner.token, id, "private", 403);
    expect(code(back)).toBe("premium_required");
  });

  it("lets a free owner delete a read-only collection, or open it with its details in one change", async () => {
    const owner = await account("plan-delete", "premium");
    const [gone, kept] = await Promise.all([
      create(owner.token, "private").expect(201),
      create(owner.token, "private").expect(201),
    ]);
    await setPlan(owner.id, "free");
    await as(owner.token).delete(`/api/v1/collections/${gone.body.data.id}`).expect(200);
    expect(await prisma.collection.count({ where: { id: gone.body.data.id } })).toBe(0);
    // Made public in the same change, it takes the new title: it ends unlocked.
    const opened = await as(owner.token)
      .patch(`/api/v1/collections/${kept.body.data.id}`, {
        title: "Public now",
        visibility: "public",
        version: kept.body.data.version,
      })
      .expect(200);
    expect(opened.body.data).toMatchObject({ title: "Public now", visibility: "public" });
  });

  it("is never set by the person through sign-up or the profile", async () => {
    const signed = await signInWithCode(app.getHttpServer(), { email: address("plan-default") });
    const row = await prisma.user.findUniqueOrThrow({ where: { id: signed.body.user.id } });
    expect(row.plan).toBe("free");
    await request(app.getHttpServer())
      .patch("/api/v1/profile")
      .auth(signed.headers["set-auth-token"], { type: "bearer" })
      .send({ plan: "premium" });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: row.id } })).plan).toBe("free");
  });
});
