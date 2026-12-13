import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { signInHubOwner } from "./fixtures/sign-in";

describe("bounded audit evidence (HTTP)", () => {
  let app: INestApplication, prisma: PrismaService;
  let token: string, recipientToken: string, actorId: string, recipientId: string, hubId: string;
  const email = `audit-effects-${randomUUID()}@example.com`;
  const as = (method: "get" | "post" | "put" | "delete" | "patch", path: string, auth = token) =>
    request(app.getHttpServer())[method](path).auth(auth, { type: "bearer" });
  async function create() {
    const result = await as("post", "/api/v1/collections")
      .send({
        visibility: "private",
        title: "Private title never captured",
      })
      .expect(201);
    return result.body.data;
  }
  async function latest(collectionId: string, action: string) {
    const result = await as(
      "get",
      `/api/v1/manage/audit?${new URLSearchParams({ targetId: collectionId, action, limit: "1" })}`,
    ).expect(200);
    return result.body.data[0];
  }
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    const owner = await signInHubOwner(app.getHttpServer(), {
      email: `audit-owner-${randomUUID()}@example.com`,
      name: "Audit Owner",
    });
    token = owner.headers["set-auth-token"];
    actorId = owner.body.user.id;
    hubId = (await prisma.hub.findUniqueOrThrow({ where: { ownerUserId: actorId } })).id;
    const recipient = await signInHubOwner(app.getHttpServer(), { email, name: "Audit Recipient" });
    recipientToken = recipient.headers["set-auth-token"];
    recipientId = recipient.body.user.id;
  });
  afterAll(async () => {
    await app?.close();
  });

  async function setVisibility(collectionId: string, visibility: string, status = 200) {
    const current = await prisma.collection.findUniqueOrThrow({ where: { id: collectionId } });
    return as("patch", `/api/v1/collections/${collectionId}`)
      .send({ visibility, version: Number(current.version) })
      .expect(status);
  }

  it("records actual states, no-ops and source changes without capturing content or tokens", async () => {
    const c = await create();
    await setVisibility(c.id, "public");
    expect(await latest(c.id, "collection.visibility_changed")).toMatchObject({
      beforeState: "private",
      afterState: "public",
      outcome: "success",
    });
    // The same setting again is no change and records nothing.
    const before = await prisma.auditLog.count({ where: { collectionId: c.id } });
    await setVisibility(c.id, "public");
    expect(await prisma.auditLog.count({ where: { collectionId: c.id } })).toBe(before);
    await setVisibility(c.id, "link");
    expect(await latest(c.id, "collection.visibility_changed")).toMatchObject({
      beforeState: "public",
      afterState: "link",
      outcome: "success",
    });
    const first = await as("get", `/api/v1/collections/${c.id}`).expect(200);
    const reset = await as("post", `/api/v1/collections/${c.id}/link/reset`).expect(201);
    expect(reset.body.data.linkKey).not.toBe(first.body.data.linkKey);
    expect((await latest(c.id, "link.reset")).action).toBe("link.reset");
    await setVisibility(c.id, "private");
    expect((await latest(c.id, "collection.visibility_changed")).beforeState).toBe("link");
    // Changing the setting no longer records the old publish actions.
    expect(
      await prisma.auditLog.count({
        where: {
          collectionId: c.id,
          action: { in: ["collection.published", "collection.unpublished"] },
        },
      }),
    ).toBe(0);
    await as("post", `/api/v1/collections/${c.id}/shares`)
      .send({ emails: [email], role: "viewer" })
      .expect(201);
    expect(await latest(c.id, "share.granted")).toMatchObject({
      beforeState: "none",
      afterState: "direct_viewer",
      outcome: "success",
    });
    await as("post", `/api/v1/collections/${c.id}/shares`)
      .send({ emails: [email], role: "viewer" })
      .expect(201);
    expect((await latest(c.id, "share.granted")).outcome).toBe("no_change");
    await as("post", `/api/v1/collections/${c.id}/shares`)
      .send({ emails: [email], role: "contributor" })
      .expect(201);
    expect(await latest(c.id, "share.granted")).toMatchObject({
      beforeState: "direct_viewer",
      afterState: "direct_contributor",
      outcome: "success",
    });
    await as("delete", `/api/v1/collections/${c.id}/shares/${recipientId}`).expect(200);
    expect(await latest(c.id, "share.revoked")).toMatchObject({
      beforeState: "direct_contributor",
      afterState: "none",
      outcome: "success",
    });
    await as("delete", `/api/v1/collections/${c.id}/shares/${recipientId}`).expect(200);
    expect((await latest(c.id, "share.revoked")).outcome).toBe("no_change");
    const rows = await prisma.auditLog.findMany({ where: { collectionId: c.id } });
    const stored = JSON.stringify(rows);
    expect(stored).not.toContain(c.title);
    expect(stored).not.toContain(first.body.data.linkKey);
    expect(stored).not.toContain(reset.body.data.linkKey);
    expect(stored).not.toContain(email);
  });

  it("retains the transfer evidence in both hubs without following later ownership", async () => {
    const c = await create();
    await as("post", `/api/v1/collections/${c.id}/shares`)
      .send({ emails: [email], role: "contributor" })
      .expect(201);
    await as("post", `/api/v1/collections/${c.id}/transfer`).send({ email }).expect(201);
    const destination = await prisma.hub.findUniqueOrThrow({ where: { ownerUserId: recipientId } });
    const outgoing = await latest(c.id, "collection.transferred_out");
    const incoming = await as(
      "get",
      `/api/v1/manage/audit?targetId=${c.id}&action=collection.transferred_in`,
      recipientToken,
    ).expect(200);
    expect(outgoing).toMatchObject({
      beforeState: hubId,
      afterState: destination.id,
      outcome: "success",
    });
    expect(incoming.body.data[0]).toMatchObject({
      beforeState: outgoing.beforeState,
      afterState: outgoing.afterState,
      outcome: outgoing.outcome,
    });
    const before = await prisma.auditLog.count({ where: { collectionId: c.id } });
    await setVisibility(c.id, "public", 403);
    expect(await prisma.auditLog.count({ where: { collectionId: c.id } })).toBe(before);
  });

  it("rolls back changes when audit persistence fails and never fabricates old effects", async () => {
    const c = await create();
    expect(await latest(c.id, "collection.created")).toMatchObject({
      beforeState: null,
      afterState: null,
      outcome: null,
    });
    await prisma.$executeRawUnsafe(
      `CREATE FUNCTION test_fail_hub_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic audit failure'; END $$`,
    );
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER test_fail_hub_audit BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION test_fail_hub_audit()`,
    );
    try {
      await setVisibility(c.id, "public", 500);
    } finally {
      await prisma.$executeRawUnsafe("DROP TRIGGER test_fail_hub_audit ON audit_logs");
      await prisma.$executeRawUnsafe("DROP FUNCTION test_fail_hub_audit()");
    }
    expect((await prisma.collection.findUniqueOrThrow({ where: { id: c.id } })).visibility).toBe(
      "private",
    );
    expect(
      await prisma.auditLog.count({
        where: { collectionId: c.id, action: "collection.visibility_changed" },
      }),
    ).toBe(0);
  });

  it("filters reads before paging, records the read and binds the view to the cursor", async () => {
    await create();
    await create();
    await prisma.auditLog.createMany({
      data: Array.from({ length: 25 }, () => ({
        hubId,
        actorUserId: actorId,
        action: "audit.read",
      })),
    });
    const before = await prisma.auditLog.count({ where: { hubId, action: "audit.read" } });
    const first = await as("get", "/api/v1/manage/audit?limit=1").expect(200);
    expect(first.body.data[0].action).not.toBe("audit.read");
    expect(await prisma.auditLog.count({ where: { hubId, action: "audit.read" } })).toBe(
      before + 1,
    );
    const query = new URLSearchParams({
      ...first.body.meta.auditFilters,
      limit: "1",
      cursor: first.body.meta.nextCursor,
    });
    const next = await as("get", `/api/v1/manage/audit?${query}`).expect(200);
    expect(next.body.data[0].id).not.toBe(first.body.data[0].id);
    query.set("include", "reads");
    await as("get", `/api/v1/manage/audit?${query}`).expect(400);
    const all = await as("get", "/api/v1/manage/audit?include=reads&limit=1").expect(200);
    expect(all.body.data[0].action).toBe("audit.read");
    expect(all.body.meta.auditFilters.include).toBe("reads");
    const explicit = await as("get", "/api/v1/manage/audit?action=audit.read").expect(200);
    expect(explicit.body.data[0].action).toBe("audit.read");
    await as("get", "/api/v1/manage/audit?include=invalid").expect(400);
    await as("get", "/api/v1/manage/audit?view=all").expect(400);
    const foreign = await as("get", `/api/v1/manage/audit?hub=${hubId}`, recipientToken).expect(
      200,
    );
    expect(foreign.body.data).toEqual([]);
  });

  it("searches displayed audit content before pagination and binds search to the cursor", async () => {
    const c = await create();
    await setVisibility(c.id, "public");
    const actor = await prisma.user.findUniqueOrThrow({ where: { id: actorId } });
    const first = await as("get", `/api/v1/manage/audit?limit=1&q=${actor.username}`).expect(200);
    expect(first.body.meta.auditFilters.q).toBe(actor.username);
    const query = new URLSearchParams({
      ...first.body.meta.auditFilters,
      limit: "1",
      cursor: first.body.meta.nextCursor,
    });
    const next = await as("get", `/api/v1/manage/audit?${query}`).expect(200);
    expect(next.body.data[0].actorUserId).toBe(actorId);
    query.set("q", recipientId);
    await as("get", `/api/v1/manage/audit?${query}`).expect(400);
    const target = await as("get", `/api/v1/manage/audit?q=${c.id}`).expect(200);
    expect(
      target.body.data.every((row: { collectionId: string }) => row.collectionId === c.id),
    ).toBe(true);
    for (const term of [
      "Change who can read",
      "Succeeded",
      "Only people with access → Public",
      c.id.split("-").at(-1) ?? c.id,
    ]) {
      const found = await as("get", `/api/v1/manage/audit?q=${encodeURIComponent(term)}`).expect(
        200,
      );
      expect(
        found.body.data.some((row: { collectionId: string }) => row.collectionId === c.id),
      ).toBe(true);
    }
    for (const term of ["%", "' OR 1=1 --", "missing-audit-person"]) {
      const empty = await as("get", `/api/v1/manage/audit?q=${encodeURIComponent(term)}`).expect(
        200,
      );
      expect(empty.body.data).toEqual([]);
    }
    const unmatched = await as("get", "/api/v1/manage/audit?q=missing-audit-person").expect(200);
    expect(unmatched.body.data).toEqual([]);
    const privateSearch = await as("get", `/api/v1/manage/audit?q=${c.id}`, recipientToken).expect(
      200,
    );
    expect(privateSearch.body.data).toEqual([]);
  });
});
