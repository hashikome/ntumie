import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { AuditLogEntry, OperationAction } from "@ntumie/types";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { RequestBudgetMaintenance } from "../src/common/request-budget-maintenance";
import { PrismaService } from "../src/database/prisma.service";
import { ensurePersonalHub } from "../src/modules/hubs/hub-onboarding";
import { joinTeam } from "./fixtures/operator";
import { lapsed, signIn } from "./fixtures/sign-in";

describe("service operator authority (HTTP)", () => {
  let app: INestApplication, prisma: PrismaService;
  type Actor = { id: string; cookie: string; token: string; email: string };
  let operator: Actor, owner: Actor, reader: Actor;
  const origin = process.env.API_PUBLIC_ORIGIN ?? "http://localhost:4004";
  const server = () => app.getHttpServer();
  async function login(name: string): Promise<Actor> {
    const email = `ops-${name}-${randomUUID()}@example.com`;
    // The authenticator as the second step: operator writes need a recently proved session.
    const response = await signIn(
      server(),
      { email, name },
      { plan: "premium", authenticator: true },
    );
    return {
      id: response.id,
      email,
      token: response.token,
      cookie: `session=${response.token}`,
    };
  }
  const as = (method: "get" | "post" | "patch" | "delete", path: string, actor = operator) =>
    request(server())[method](path).set("Cookie", actor.cookie).set("Origin", origin);
  async function create(isPublic = true) {
    const r = await as("post", "/api/v1/collections", owner)
      .send({ title: "Operator public fixture", visibility: isPublic ? "public" : "private" })
      .expect(201);
    return r.body.data;
  }
  async function setVisibility(id: string, visibility: string, status = 200, actor = owner) {
    const current = await as("get", `/api/v1/collections/${id}`, actor);
    return as("patch", `/api/v1/collections/${id}`, actor)
      .send({ visibility, version: current.body.data?.version ?? 1 })
      .expect(status);
  }
  function command(
    action: OperationAction,
    targetId: string,
    version: number,
    extra: Record<string, unknown> = {},
    actor = operator,
  ) {
    const reason = `${action} for the test, in the team member's words`;
    return as("post", "/api/v1/operations/commands", actor).send({
      action,
      targetId,
      version,
      reason,
      operationId: randomUUID(),
      ...extra,
    });
  }
  const holdsView = (q = "", actor = operator) =>
    as("get", `/api/v1/operations/holds${q ? `?${new URLSearchParams({ q })}` : ""}`, actor);
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    operator = await login("operator");
    await joinTeam(prisma, operator.id, "admin");
    owner = await login("owner");
    reader = await login("reader");
  });
  beforeEach(async () => {
    await prisma.requestBudget.deleteMany();
  });
  afterAll(async () => {
    await app?.close();
  });

  it("pages the held list across submillisecond and identical hold times", async () => {
    const ids: string[] = [];
    // Newer than every other hold, so they are the list's first pages.
    const ms = new Date(Date.now() - 1000).toISOString().slice(0, 23);
    for (const at of [`${ms}900Z`, `${ms}800Z`, `${ms}800Z`]) {
      const c = await create();
      ids.push(c.id);
      await prisma.$executeRaw`INSERT INTO collection_holds
        (collection_id, reason, title, hub_handle, links, actor_user_id, updated_at)
        VALUES (${c.id}::uuid, 'Spam', 'Held collection', 'held-hub', 0, ${operator.id}::uuid,
          ${at}::timestamptz)`;
    }
    const expected = [ids[0], ...ids.slice(1).sort().reverse()];
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await as("get", "/api/v1/operations/holds")
        .query({ limit: 1, ...(cursor ? { cursor } : {}) })
        .expect(200);
      seen.push(...page.body.data.held.map((row: { id: string }) => row.id));
      cursor = page.body.meta.nextCursor;
    } while (cursor && seen.length < expected.length);
    expect(seen).toEqual(expected);
    // A cursor whose hold was released since is refused, not silently skipped.
    const first = await as("get", "/api/v1/operations/holds").query({ limit: 1 }).expect(200);
    await command("collection.release", expected[0], 1).expect(201);
    const stale = await as("get", "/api/v1/operations/holds")
      .query({ limit: 1, cursor: first.body.meta.nextCursor })
      .expect(400);
    expect(stale.body.error.code).toBe("invalid_cursor");
    await holdsView("", reader).expect(403);
  });
  it("narrows the held list by its words, and finds a pasted public collection to hold", async () => {
    const c = await create();
    await prisma.$executeRaw`INSERT INTO collection_holds
      (collection_id, reason, title, hub_handle, links, actor_user_id)
      VALUES (${c.id}::uuid, 'Spam: loan links', 'Quick loans zq7', 'loans-hub', 0, ${operator.id}::uuid)`;
    for (const q of ["zq7", "loans-hub zq7", "loan links zq7"]) {
      const view = (await holdsView(q).expect(200)).body.data;
      expect(view.held.map((row: { id: string }) => row.id)).toEqual([c.id]);
      expect(view.matching).toBe(1);
      expect(view.total).toBeGreaterThanOrEqual(1);
      expect(view.found).toBeNull();
    }
    // A pasted ID of a held collection lists its held row, never a second "found" one.
    const byId = (await holdsView(c.id).expect(200)).body.data;
    expect(byId.held.map((row: { id: string }) => row.id)).toEqual([c.id]);
    expect(byId.found).toBeNull();
    // Words that match nothing leave nothing, and a % is a character, not a wildcard.
    expect((await holdsView("100%zz").expect(200)).body.data.matching).toBe(0);
    await prisma.collectionHold.update({ where: { collectionId: c.id }, data: { active: false } });
  });
  it("commits managed audit denials before returning cursor errors", async () => {
    for (const role of ["moderator", "manager"] as const) {
      const actor = await login(`audit-denial-${role}`);
      await joinTeam(prisma, actor.id, role);
      const evidence = () =>
        prisma.auditLog.findMany({
          where: { actorUserId: actor.id, category: "operation" },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { action: true, outcome: true },
        });
      const invalid = await as("get", "/api/v1/manage/audit?cursor=invalid", actor).expect(400);
      expect(invalid.body.error.code).toBe("invalid_cursor");
      expect(await evidence()).toEqual([{ action: "action.denied", outcome: "denied" }]);
      await as("get", "/api/v1/manage/audit", actor).expect(200);
      expect(await evidence()).toEqual([
        { action: "action.denied", outcome: "denied" },
        { action: "audit.read", outcome: "success" },
      ]);
    }
  });

  it("suspends and lifts by rank; only the admin deactivates and reactivates, with the reason kept", async () => {
    const target = await login("lifecycle");
    const foreign = await create();
    await prisma.collectionComment.create({
      data: { collectionId: foreign.id, authorUserId: target.id, body: "Kept under my name" },
    });
    const manager = await login("limited-operator");
    await joinTeam(prisma, manager.id, "manager");
    const read = async (actor = operator) =>
      (await as("get", `/api/v1/operations/accounts/${target.id}`, actor).expect(200)).body.data;
    expect((await read()).availableActions).toEqual([
      "sessions.revoke",
      "account.suspend",
      "account.deactivate",
    ]);
    expect((await read(manager)).availableActions).toEqual(["sessions.revoke", "account.suspend"]);
    let version = (await read()).version;
    await command("account.deactivate", target.id, version, {}, manager).expect(403);
    await command("account.suspend", manager.id, 1, {}, manager).expect(403);
    await command("account.suspend", target.id, version, { reason: "   " }, manager).expect(400);
    await command(
      "account.suspend",
      target.id,
      version,
      { reason: "x".repeat(501) },
      manager,
    ).expect(400);
    await command(
      "account.suspend",
      target.id,
      version,
      { reason: "Spam: loan links in two days" },
      manager,
    ).expect(201);
    expect(await read()).toMatchObject({
      state: "suspended",
      stateReason: "Spam: loan links in two days",
      sessions: 0,
      availableActions: ["account.unsuspend", "account.deactivate"],
    });
    expect(
      (
        await prisma.auditLog.findFirstOrThrow({
          where: { targetUserId: target.id, action: "account.suspend" },
        })
      ).reason,
    ).toBe("Spam: loan links in two days");
    await as("get", "/api/v1/session", target).expect(401);
    version = (await read()).version;
    await command("account.unsuspend", target.id, version, {}, manager).expect(201);
    expect(await read()).toMatchObject({ state: "active", stateReason: null });

    // An invitation they sent: Deactivate withdraws it, and Reactivate doesn't bring it back.
    const sent = await prisma.serviceInvitation.create({
      data: {
        role: "moderator",
        email: `sent-${randomUUID()}@example.com`,
        invitedById: target.id,
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const sentState = async () =>
      (await prisma.serviceInvitation.findUniqueOrThrow({ where: { id: sent.id } })).state;
    version = (await read()).version;
    await command("account.deactivate", target.id, version, {
      reason: "Asked by the person, from their address",
    }).expect(201);
    expect(await sentState()).toBe("cancelled");
    // What they wrote in others' hubs keeps their name, marked Deactivated.
    const comments = await request(server()).get(`/api/v1/collections/${foreign.id}/comments`);
    const authors: unknown[] = [];
    JSON.stringify(comments.body, (key, value) => {
      if (key === "author" && value?.userId === target.id) authors.push(value);
      return value;
    });
    expect(authors[0]).toMatchObject({ deactivated: true, hubId: null });
    const deactivated = await read();
    expect(deactivated).toMatchObject({
      state: "deactivated",
      stateReason: "Asked by the person, from their address",
      availableActions: ["account.reactivate"],
    });
    const days = (Date.parse(deactivated.deletionOn) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);
    expect((await read(manager)).availableActions).toEqual([]);
    await command("account.reactivate", target.id, deactivated.version, {}, manager).expect(403);
    await command("account.unsuspend", target.id, deactivated.version, {}, manager).expect(409);
    await command("account.reactivate", target.id, deactivated.version).expect(201);
    expect(await read()).toMatchObject({ state: "active", deletionOn: null, stateReason: null });
    expect(await sentState()).toBe("cancelled");
    expect(await prisma.userSession.count({ where: { userId: target.id } })).toBe(0);
  });

  it("waits for every hub the person owns before Deactivate, and leaves someone leaving alone", async () => {
    const target = await login("hub-owner");
    const own = await as("post", "/api/v1/collections", target)
      .send({ title: "Makes a hub" })
      .expect(201);
    const hubId = own.body.data.hubId as string;
    const profile = (await as("get", `/api/v1/operations/accounts/${target.id}`).expect(200)).body
      .data;
    expect(profile.hubs).toEqual([expect.objectContaining({ id: hubId, role: "owner" })]);
    expect(profile.handOver).toEqual([expect.objectContaining({ id: hubId })]);
    await command("account.deactivate", target.id, profile.version).expect(409);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: target.id } })).accountState).toBe(
      "active",
    );

    // Someone leaving: no team action reaches them.
    await prisma.user.update({
      where: { id: target.id },
      data: {
        accountState: "inactive",
        selfDeactivated: true,
        deletionScheduledFor: new Date(Date.now() + 86_400_000),
      },
    });
    const leaving = (await as("get", `/api/v1/operations/accounts/${target.id}`).expect(200)).body
      .data;
    expect(leaving).toMatchObject({ state: "leaving", availableActions: [] });
    await command("account.reactivate", target.id, leaving.version).expect(409);
    await command("account.suspend", target.id, leaving.version).expect(409);
  });

  it("finds only a public, open collection, and keeps what the public saw when it was held", async () => {
    const hidden = await create(false),
      publicCollection = await create(true);
    expect((await holdsView(hidden.id).expect(200)).body.data.found).toBeNull();
    await holdsView(hidden.id, owner).expect(403);
    const found = (
      await holdsView(`https://example.com/c/${publicCollection.id}?k=ignored`).expect(200)
    ).body.data.found;
    expect(found).toMatchObject({
      id: publicCollection.id,
      title: "Operator public fixture",
      links: 0,
      version: 0,
    });
    await command("collection.hold", publicCollection.id, 0).expect(201);
    // Held, it isn't found again; renamed or made private, its row keeps the public's view.
    expect((await holdsView(publicCollection.id).expect(200)).body.data.found).toBeNull();
    await setVisibility(publicCollection.id, "private");
    const row = (await holdsView().expect(200)).body.data.held.find(
      (h: { id: string }) => h.id === publicCollection.id,
    );
    expect(row).toMatchObject({
      title: "Operator public fixture",
      reason: "collection.hold for the test, in the team member's words",
      heldBy: expect.any(String),
      version: 1,
    });
    await as("delete", `/api/v1/collections/${hidden.id}`).expect(403);
    await as("get", `/api/v1/collections/${publicCollection.id}`).expect(404);
  });
  it("opens an account with its hubs, devices and how it signs in, never its credentials", async () => {
    const target = await login("profile");
    const now = new Date();
    const secret = `session-secret-${randomUUID()}`;
    const row = (label: string) => ({
      userId: target.id,
      tokenHash: createHash("sha256").update(`${secret}-${label}`).digest("hex"),
      method: "password",
      authSession: `${secret}-auth-${label}`,
      refreshToken: `${secret}-refresh-${label}`,
    });
    await prisma.userSession.createMany({
      data: [
        { ...row("live"), expiresAt: new Date(now.getTime() + 3600000) },
        { ...row("expired"), expiresAt: new Date(now.getTime() - 1000) },
      ],
    });
    const profile = (await as("get", `/api/v1/operations/accounts/${target.id}`).expect(200)).body
      .data;
    expect(profile).toMatchObject({
      lastLoginAt: (
        await prisma.user.findUniqueOrThrow({ where: { id: target.id } })
      ).lastLoginAt?.toISOString(),
      state: "active",
      stateReason: null,
      deletionOn: null,
      hubs: [],
      teamRole: null,
      sessions: 2,
      signsInWith: { passkeys: 0, password: true, authenticator: true },
    });
    for (const excluded of [secret, "refreshToken", "authSession", "activeSessions"])
      expect(JSON.stringify(profile)).not.toContain(excluded);
    await as("get", `/api/v1/operations/accounts/${target.id}`, target).expect(403);
    const audit = await prisma.auditLog.findFirst({
      where: { targetUserId: target.id, action: "account.read" },
      orderBy: { createdAt: "desc" },
    });
    expect(audit?.outcome).toBe("success");
  });

  it("requires an explicit live grant, cookie authority, exact Origin and a recently proved session", async () => {
    await as("get", "/api/v1/operations/accounts", owner).expect(403);
    // Operator commands carry cookie authority only with the exact Origin.
    await request(server())
      .post("/api/v1/operations/commands")
      .set("Cookie", operator.cookie)
      .send({
        action: "sessions.revoke",
        targetId: owner.id,
        version: 1,
        reason: "account_compromise",
        operationId: randomUUID(),
      })
      .expect(403);
    const lookup = await as(
      "get",
      `/api/v1/operations/accounts?q=${encodeURIComponent(owner.email.toUpperCase())}`,
    ).expect(200);
    expect(lookup.body.data.accounts.map((a: { id: string }) => a.id)).toEqual([owner.id]);
    expect(JSON.stringify(lookup.body)).not.toContain("token");
    const byId = await as("get", `/api/v1/operations/accounts?q=${owner.id.toUpperCase()}`).expect(
      200,
    );
    expect(byId.body.data.accounts.map((a: { id: string }) => a.id)).toEqual([owner.id]);
    const storedOwner = await prisma.user.findUniqueOrThrow({ where: { id: owner.id } });
    expect(byId.body.data.accounts[0].username).toBe(storedOwner.username);
    expect(byId.body.data.accounts[0].sessions).toBe(
      await prisma.userSession.count({
        where: { userId: owner.id, expiresAt: { gt: new Date() } },
      }),
    );
    expect(
      (await as("get", `/api/v1/operations/accounts?q=${randomUUID()}`).expect(200)).body.data,
    ).toEqual({ accounts: [], invitations: [] });
    // An invitation waiting on a private collection never shows its title to the team.
    const ownHub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: owner.id } });
    const secret = await prisma.collection.create({
      data: {
        hubId: ownHub.id,
        title: "Clinic rota, not for sharing",
        visibility: "private",
        creatorUserId: owner.id,
      },
    });
    const invitee = `waiting-${randomUUID()}@example.com`;
    await prisma.collectionInvitation.create({
      data: {
        collectionId: secret.id,
        email: invitee,
        role: "viewer",
        invitedById: owner.id,
        tokenHash: createHash("sha256").update(randomUUID()).digest("hex"),
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const waitingFor = await as("get", `/api/v1/operations/accounts?q=${invitee}`).expect(200);
    expect(waitingFor.body.data.invitations).toEqual([
      expect.objectContaining({
        kind: "collection",
        to: { id: secret.id, name: "A private collection" },
      }),
    ]);
    expect(JSON.stringify(waitingFor.body)).not.toContain("Clinic rota");
    await prisma.userSession.updateMany({
      where: { userId: operator.id },
      data: { verifiedAt: lapsed() },
    });
    const stale = await command("sessions.revoke", reader.id, 1).expect(403);
    expect(stale.body.error.code).toBe("confirm_required");
    await prisma.userSession.updateMany({
      where: { userId: operator.id },
      data: { verifiedAt: new Date() },
    });
  });
  it("filters accounts by team role and state, and counts what the filters leave", async () => {
    const suspended = await login("filtered-suspended");
    await prisma.user.update({ where: { id: suspended.id }, data: { accountState: "suspended" } });
    const ids = async (query: string) => {
      const r = await as("get", `/api/v1/operations/accounts?${query}&limit=100`).expect(200);
      return {
        ids: r.body.data.accounts.map((a: { id: string }) => a.id) as string[],
        meta: r.body.meta as { total: number; matching: number },
      };
    };
    const admins = await ids("role=admin");
    expect(admins.ids).toEqual([operator.id]);
    expect(admins.meta.matching).toBe(1);
    expect(admins.meta.total).toBe(await prisma.user.count());
    const outside = await ids("role=none");
    expect(outside.ids).toContain(owner.id);
    expect(outside.ids).not.toContain(operator.id);
    const held = await ids("state=suspended");
    expect(held.ids).toContain(suspended.id);
    expect(held.ids).not.toContain(owner.id);
    expect(held.meta.matching).toBe(held.ids.length);
    await as("get", "/api/v1/operations/accounts?role=owner").expect(400);
  });

  it("does not inspect private collections or turn operator status into a content grant", async () => {
    const c = await create(false);
    expect((await holdsView(c.id).expect(200)).body.data.found).toBeNull();
    await as("get", `/api/v1/collections/${c.id}`).expect(404);
    await command("collection.hold", c.id, 0).expect(404);
  });
  it("holds only the destination, redacts reference metadata and permits owner correction", async () => {
    const source = await create(),
      target = await create();
    await as("post", `/api/v1/collections/${source.id}/resources/collection`, owner)
      .send({ linkedCollectionId: target.id, position: 0 })
      .expect(201);
    await as("post", `/api/v1/collections/${target.id}/shares`, owner)
      .send({ emails: [reader.email], role: "contributor" })
      .expect(201);
    await as("post", `/api/v1/collections/${target.id}/save`, reader).expect(201);
    const token = await as("post", `/api/v1/collections/${target.id}/resources/external`, owner)
      .send({ url: "https://fixture-links.dev/held-secret", position: 0 })
      .expect(201);
    expect(token.body.data.id).toBeDefined();
    await command("collection.hold", target.id, 0).expect(201);
    await request(server()).get(`/api/v1/collections/${target.id}`).expect(404);
    await as("get", `/api/v1/collections/${target.id}`, reader).expect(404);
    const resources = await request(server())
      .get(`/api/v1/collections/${source.id}/resources`)
      .expect(200);
    expect(resources.body.data[0].linkedCollection).toBeNull();
    // Exporting is a keeper's: the reader contributes to the source, never to the held target.
    await as("post", `/api/v1/collections/${source.id}/shares`, owner)
      .send({ emails: [reader.email], role: "contributor" })
      .expect(201);
    const file = await as("post", "/api/v1/exports", reader)
      .send({ collectionId: source.id, format: "markdown" })
      .expect(201);
    expect(file.text).not.toContain("held-secret");
    const own = await as("get", `/api/v1/collections/${target.id}`, owner).expect(200);
    expect(own.body.data.restriction.reason).toBe(
      "collection.hold for the test, in the team member's words",
    );
    await as("patch", `/api/v1/collections/${target.id}`, owner)
      .send({ version: own.body.data.version, title: "Corrected" })
      .expect(200);
    const refused = await setVisibility(target.id, "link", 403);
    expect(refused.body.error.code).toBe("collection_held");
    await as("delete", `/api/v1/collections/${source.id}`, owner).expect(200);
    const saved = await as("get", "/api/v1/me/saved", reader).expect(200);
    expect(saved.body.data.find((s: { id: string }) => s.id === target.id).available).toBe(false);
    await command("collection.release", target.id, 1).expect(201);
    await request(server()).get(`/api/v1/collections/${target.id}`).expect(200);
  });
  it("keeps held collections excluded through public pagination but visible to their owner", async () => {
    const older = await create();
    const held = await create();
    const newer = await create();
    await command("collection.hold", held.id, 0).expect(201);
    const hubId = held.hubId;
    const publicPath = `/api/v1/hubs/${hubId}/collections?limit=1`;
    const first = await request(server()).get(publicPath).expect(200);
    expect(first.body.data[0].id).toBe(newer.id);
    const second = await request(server())
      .get(`${publicPath}&cursor=${encodeURIComponent(first.body.meta.nextCursor)}`)
      .expect(200);
    expect(second.body.data[0].id).toBe(older.id);
    const own = await as("get", `/api/v1/hubs/${hubId}/collections?limit=100`, owner).expect(200);
    expect(own.body.data.some((c: { id: string }) => c.id === held.id)).toBe(true);
  });
  it("suspends sessions and distribution atomically; reactivation requires fresh sign-in", async () => {
    const target = await login("suspended");
    await joinTeam(prisma, target.id, "moderator");
    const c = await as("post", "/api/v1/collections", target)
      .send({ title: "Suspended fixture", visibility: "public" })
      .expect(201);
    const account = await as("get", `/api/v1/operations/accounts/${target.id}`).expect(200);
    await command("account.suspend", target.id, account.body.data.version).expect(201);
    expect(await prisma.teamMember.findUnique({ where: { userId: target.id } })).toBeNull();
    await as("get", "/api/v1/profile", target).expect(401);
    await request(server()).get(`/api/v1/collections/${c.body.data.id}`).expect(404);
    await command("account.unsuspend", target.id, account.body.data.version + 1).expect(201);
    await as("get", "/api/v1/profile", target).expect(401);
    expect(await prisma.teamMember.findUnique({ where: { userId: target.id } })).toBeNull();
    await request(server()).get(`/api/v1/collections/${c.body.data.id}`).expect(200);
  });
  it("deduplicates action retries, rejects stale/conflicting submissions and protects self suspension", async () => {
    const c = await create();
    const operationId = randomUUID();
    const first = await command("collection.hold", c.id, 0, { operationId }).expect(201);
    const again = await command("collection.hold", c.id, 0, { operationId }).expect(201);
    expect(again.body.data).toEqual(first.body.data);
    await command("collection.release", c.id, 0, { operationId }).expect(409);
    await command("collection.release", c.id, 0).expect(409);
    expect(await prisma.auditLog.count({ where: { operationId } })).toBe(1);
    const account = await as("get", `/api/v1/operations/accounts/${operator.id}`).expect(200);
    await command("account.suspend", operator.id, account.body.data.version).expect(403);
  });
  it("retires split audit and held-only collection list routes", async () => {
    await as("get", "/api/v1/me/audit").expect(404);
    await as("get", "/api/v1/operations/audit").expect(404);
    await as("get", "/api/v1/operations/collections").expect(404);
    await as("get", `/api/v1/operations/collections/${randomUUID()}`).expect(404);
    await as("get", "/api/v1/manage/collections").expect(404);
  });
  it("lists held collections and finds a collection from its pasted link", async () => {
    const c = await create();
    const hub = await prisma.hub.findUniqueOrThrow({ where: { id: c.hubId } });
    for (const link of [
      `http://localhost:3004/c/${c.id}`,
      `/c/${c.id}`,
      `https://app.example.test/c/${c.id}`,
    ]) {
      const found = (await holdsView(link).expect(200)).body.data.found;
      expect(found).toMatchObject({ id: c.id, hubHandle: hub.handle });
    }
    expect((await holdsView("not a link").expect(200)).body.data.found).toBeNull();
    await command("collection.hold", c.id, 0).expect(201);
    const held = (await holdsView().expect(200)).body.data.held;
    expect(held[0]).toMatchObject({ id: c.id, hubHandle: hub.handle });
    await command("collection.release", c.id, 1).expect(201);
    const after = await holdsView(c.id).expect(200);
    expect(after.body.data.found).toMatchObject({ id: c.id, version: 2 });
    expect(after.body.data.held.some((h: { id: string }) => h.id === c.id)).toBe(false);
  });
  it("rolls back restrictions if audit persistence fails", async () => {
    const c = await create();
    // A database trigger exercises the actual transaction client, not a mock
    // on a different Prisma delegate.
    await prisma.$executeRawUnsafe(
      `CREATE FUNCTION test_fail_audit_logs() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic audit failure'; END $$`,
    );
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER test_fail_audit_logs BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION test_fail_audit_logs()`,
    );
    try {
      await command("collection.hold", c.id, 0).expect(500);
    } finally {
      await prisma.$executeRawUnsafe("DROP TRIGGER test_fail_audit_logs ON audit_logs");
      await prisma.$executeRawUnsafe("DROP FUNCTION test_fail_audit_logs()");
    }
    expect(await prisma.collectionHold.findUnique({ where: { collectionId: c.id } })).toBeNull();
  });
  it("audits lookup without its email and cleans history without lifting restrictions", async () => {
    await as("get", `/api/v1/operations/accounts?q=${encodeURIComponent(owner.email)}`).expect(200);
    const audit = await as(
      "get",
      `/api/v1/manage/audit?${new URLSearchParams({ targetId: owner.id, action: "accounts.lookup", limit: "1" })}`,
    ).expect(200);
    expect(audit.body.data).toHaveLength(1);
    expect(JSON.stringify(audit.body)).not.toContain(owner.email);
    const person = await prisma.user.findUniqueOrThrow({ where: { id: owner.id } });
    const actor = await prisma.user.findUniqueOrThrow({ where: { id: operator.id } });
    const byUsername = await as(
      "get",
      `/api/v1/manage/audit?${new URLSearchParams({ actor: actor.username, targetId: owner.id, action: "accounts.lookup", limit: "1" })}`,
    ).expect(200);
    expect(byUsername.body.data[0].id).toBe(audit.body.data[0].id);
    expect(byUsername.body.data[0].targetUsername).toBe(person.username);

    const c = await create();
    await command("collection.hold", c.id, 0).expect(201);
    await prisma.auditLog.updateMany({
      where: { collectionId: c.id },
      data: { createdAt: new Date(Date.now() - 731 * 86400000) },
    });
    await app.get(RequestBudgetMaintenance).prune();
    expect(
      await prisma.auditLog.count({ where: { collectionId: c.id, category: "operation" } }),
    ).toBe(0);
    expect(
      await prisma.auditLog.count({ where: { collectionId: c.id, category: "content" } }),
    ).toBeGreaterThan(0);
    expect(
      (await prisma.collectionHold.findUniqueOrThrow({ where: { collectionId: c.id } })).active,
    ).toBe(true);
  });
  it("uses one audit model and timeline with permission-scoped search and stable pagination", async () => {
    const c = await create(false);
    const owned = await as("post", "/api/v1/collections")
      .send({
        visibility: "private",
        title: "Operator own private collection",
      })
      .expect(201);
    // Keep the one-millisecond fixture window away from events written by
    // preceding tests; "one second ago" can overlap their live timestamps.
    const at = new Date(Date.now() - 86400000);
    const events: { id: string }[] = [];
    for (const data of [
      {
        category: "content",
        hubId: owned.body.data.hubId,
        collectionId: owned.body.data.id,
        action: "collection.updated",
      },
      { category: "operation", action: "account.read", outcome: "denied" },
      {
        category: "authentication",
        targetUserId: operator.id,
        action: "security.sign_in.email",
        outcome: "success",
      },
    ])
      events.push(
        await prisma.auditLog.create({
          data: { ...data, actorUserId: operator.id, createdAt: at },
        }),
      );
    for (const event of events)
      await prisma.$executeRaw`
      UPDATE audit_logs SET created_at = created_at + interval '100 microseconds' WHERE id = ${event.id}::uuid`;
    const q = new URLSearchParams({
      actor: operator.id,
      from: at.toISOString(),
      to: new Date(at.getTime() + 1).toISOString(),
      limit: "1",
    });
    const found: string[] = [];
    for (let i = 0; i < 3; i++) {
      const page = await as("get", `/api/v1/manage/audit?${q}`).expect(200);
      expect(page.body.data).toHaveLength(1);
      found.push(page.body.data[0].id);
      if (i < 2) {
        expect(page.body.meta.nextCursor).toBeString();
        q.set("cursor", page.body.meta.nextCursor);
      } else expect(page.body.meta.nextCursor).toBeNull();
    }
    expect(found).toEqual(
      events
        .map((e) => e.id)
        .sort()
        .reverse(),
    );
    const searchWindow = new URLSearchParams({
      from: at.toISOString(),
      to: new Date(at.getTime() + 1).toISOString(),
      action: "security.sign_in.email",
    });
    const searched = await as(
      "get",
      `/api/v1/manage/audit?q=${operator.id}&${searchWindow}`,
    ).expect(200);
    expect(searched.body.data.some((e: { id: string }) => e.id === events[2].id)).toBe(true);
    const byLabel = await as(
      "get",
      `/api/v1/manage/audit?q=Sign%20in%20with%20email&${searchWindow}`,
    ).expect(200);
    expect(byLabel.body.data.some((e: { id: string }) => e.id === events[2].id)).toBe(true);
    const hidden = await as("get", `/api/v1/manage/audit?targetId=${c.id}`).expect(200);
    expect(hidden.body.data).toEqual([]);
    const own = await as("get", `/api/v1/manage/audit?targetId=${c.id}`, owner).expect(200);
    expect(own.body.data.some((e: { action: string }) => e.action === "collection.created")).toBe(
      true,
    );
    const stranger = await as("get", `/api/v1/manage/audit?q=${c.id}`, reader).expect(200);
    expect(stranger.body.data).toEqual([]);
    const noService = await as("get", "/api/v1/manage/audit?action=account.read", owner).expect(
      200,
    );
    expect(noService.body.data).toEqual([]);
    const changedScope = await as("get", `/api/v1/manage/audit?${q}`, owner).expect(400);
    expect(changedScope.body.error.code).toBe("invalid_cursor");
    expect(JSON.stringify(searched.body.data)).not.toContain("payloadHash");
    expect(
      await prisma.$queryRaw<
        { tablename: string }[]
      >`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename IN ('audit_records', 'operator_audit', 'auth_audit')`,
    ).toEqual([]);
  });
  it("keeps audit filters bound to IDs across renames, hub moves and scope changes", async () => {
    const c = await create();
    const hub = await prisma.hub.findUniqueOrThrow({ where: { id: c.hubId } });
    const actor = await prisma.user.findUniqueOrThrow({ where: { id: operator.id } });
    await command("collection.hold", c.id, 0).expect(201);
    await command("collection.release", c.id, 1).expect(201);
    const filter = new URLSearchParams({
      actor: actor.username,
      hub: `@${hub.handle}`,
      targetId: c.id,
      limit: "1",
    });
    const first = await as("get", `/api/v1/manage/audit?${filter}`).expect(200);
    expect(first.body.data[0].hubId).toBe(hub.id);
    expect(first.body.data[0].actorUsername).toBe(actor.username);
    // The team's event names the actor's role on the team as it was then.
    const role = (await prisma.teamMember.findUniqueOrThrow({ where: { userId: operator.id } }))
      .role;
    expect(first.body.data[0].actorTeamRole).toBe(role);
    expect(first.body.meta.auditFilters).toMatchObject({
      actor: operator.id,
      hub: hub.id,
      targetId: c.id,
    });
    expect(first.body.meta.nextCursor).toBeString();
    const canonical = new URLSearchParams({
      ...first.body.meta.auditFilters,
      cursor: first.body.meta.nextCursor,
      limit: "1",
    });
    const nextName = `renamed-${randomUUID().slice(-8)}`;
    await prisma.user.update({ where: { id: operator.id }, data: { username: nextName } });
    await prisma.hub.update({
      where: { id: hub.id },
      data: { handle: `renamed-${randomUUID().slice(-8)}` },
    });
    // The collection moving hubs after an event cannot change that event's recorded hub.
    await prisma.$transaction((tx) => ensurePersonalHub(tx, reader.id));
    const recipientHub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: reader.id } });
    await prisma.collection.update({ where: { id: c.id }, data: { hubId: recipientHub.id } });
    const next = await as("get", `/api/v1/manage/audit?${canonical}`).expect(200);
    expect(next.body.data).toHaveLength(1);
    expect(next.body.data[0].id).not.toBe(first.body.data[0].id);
    expect(next.body.data[0].actorUsername).toBe(nextName);
    expect(next.body.data[0].hubId).toBe(hub.id);
    canonical.set("actor", owner.id);
    await as("get", `/api/v1/manage/audit?${canonical}`).expect(400);
    await as("get", `/api/v1/manage/audit?actor=${owner.email}`).expect(400);
    await as("get", `/api/v1/manage/audit?targetId=${c.id.slice(-8)}`).expect(400);
    const noMatch = await as("get", "/api/v1/manage/audit?actor=nobody-exists-fixture").expect(200);
    expect(noMatch.body.data).toEqual([]);
    // Neither service authority nor an explicit hub ID grants another hub's trail.
    expect(
      (await as("get", `/api/v1/manage/audit?hub=${hub.id}`, reader).expect(200)).body.data,
    ).toEqual([]);
    // The owner reads their own events with who did them, and the team's on their collection as
    // the Ntumie team's: who on the team acted is never sent.
    const ownerEvents = (
      await as("get", `/api/v1/manage/audit?targetId=${c.id}`, owner).expect(200)
    ).body.data as AuditLogEntry[];
    const own = ownerEvents.find((e) => e.actorUserId === owner.id);
    expect(own?.actorUsername).toBeString();
    const team = ownerEvents.filter((e) => e.byTeam);
    expect(team.length).toBeGreaterThan(0);
    expect(
      team.every((e) => e.actorUserId === null && e.actorUsername === null && !e.actorTeamRole),
    ).toBe(true);
    expect(JSON.stringify(ownerEvents)).not.toContain(operator.id);
    const foreign = await as("get", `/api/v1/manage/audit?targetId=${c.id}`, reader).expect(200);
    expect(foreign.body.data).toEqual([]);
    // Deleted/unavailable identities retain the immutable reference without a fake name.
    const missingUser = randomUUID();
    await prisma.auditLog.create({
      data: {
        hubId: hub.id,
        actorUserId: missingUser,
        action: "collection.updated",
        collectionId: c.id,
      },
    });
    const absent = await as("get", `/api/v1/manage/audit?actor=${missingUser}`, owner).expect(200);
    expect(absent.body.data[0].actorUserId).toBe(missingUser);
    expect(absent.body.data[0].actorUsername).toBeNull();
    const legacy = await prisma.auditLog.create({
      data: {
        category: "operation",
        actorKind: "user",
        actorUserId: operator.id,
        collectionId: c.id,
        action: "collection.inspect",
        outcome: "success",
      },
    });
    const history = await as("get", `/api/v1/manage/audit?targetId=${c.id}&include=reads`).expect(
      200,
    );
    expect(history.body.data.find((r: { id: string }) => r.id === legacy.id).hubId).toBeNull();
  });
  it("keeps changes and denials visible while paging past routine service reads", async () => {
    const c = await create();
    await command("collection.hold", c.id, 0).expect(201);
    await prisma.auditLog.createMany({
      data: Array.from({ length: 25 }, () => ({
        category: "operation",
        actorKind: "user",
        actorUserId: operator.id,
        action: "accounts.list",
        outcome: "success",
      })),
    });
    await prisma.auditLog.create({
      data: {
        category: "operation",
        actorKind: "user",
        actorUserId: operator.id,
        action: "account.read",
        outcome: "denied",
      },
    });
    const first = await as("get", "/api/v1/manage/audit?limit=1").expect(200);
    expect(first.body.data[0].outcome).toBe("denied");
    const query = new URLSearchParams({
      ...first.body.meta.auditFilters,
      limit: "1",
      cursor: first.body.meta.nextCursor,
    });
    const next = await as("get", `/api/v1/manage/audit?${query}`).expect(200);
    expect(next.body.data[0]).toMatchObject({
      action: "collection.hold",
      beforeState: "clear",
      afterState: "held",
      outcome: "success",
    });
    query.set("include", "reads");
    await as("get", `/api/v1/manage/audit?${query}`).expect(400);
    const reads = await as("get", "/api/v1/manage/audit?action=accounts.list&limit=1").expect(200);
    expect(reads.body.data[0].action).toBe("accounts.list");
    const byTarget = await as("get", `/api/v1/manage/audit?q=${c.id}`).expect(200);
    expect(byTarget.body.data[0].collectionId).toBe(c.id);
    const held = await as("get", "/api/v1/manage/audit?q=No%20hold%20Held").expect(200);
    expect(held.body.data[0].collectionId).toBe(c.id);
    const denied = await as("get", "/api/v1/manage/audit?q=Denied").expect(200);
    expect(denied.body.data.length).toBeGreaterThan(0);
    expect(denied.body.data.every((row: { outcome: string }) => row.outcome === "denied")).toBe(
      true,
    );
  });
  it("composes suspension with a retained collection hold", async () => {
    const target = await login("proof-revocation");
    const c = await as("post", "/api/v1/collections", target)
      .send({ title: "Held through reactivation", visibility: "public" })
      .expect(201);
    await command("collection.hold", c.body.data.id, 0).expect(201);
    await command("account.suspend", target.id, 1).expect(201);
    await command("account.unsuspend", target.id, 2).expect(201);
    await request(server()).get(`/api/v1/collections/${c.body.data.id}`).expect(404);
    await command("collection.release", c.body.data.id, 1).expect(201);
    await request(server()).get(`/api/v1/collections/${c.body.data.id}`).expect(200);
  });
  it("serializes competing operator actions without propagating holds through references", async () => {
    const a = await login("race-a"),
      b = await login("race-b");
    for (const actor of [a, b]) await joinTeam(prisma, actor.id, "manager");
    const responses = await Promise.all([
      command("account.suspend", b.id, 2, {}, a),
      command("account.suspend", a.id, 2, {}, b),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([403, 403]);
    const source = await create(),
      target = await create();
    const [hold, reference] = await Promise.all([
      command("collection.hold", source.id, 0),
      as("post", `/api/v1/collections/${source.id}/resources/collection`, owner).send({
        linkedCollectionId: target.id,
        position: 0,
      }),
    ]);
    expect(hold.status).toBe(201);
    expect(reference.status).toBe(201);
    await request(server()).get(`/api/v1/collections/${target.id}`).expect(200);
  });
  it("paginates active holds without duplicates or private content and rejects unrelated cursors", async () => {
    const collection = await create();
    // Newest holds, so its three pages are read rather than the entire shared test DB.
    const seeded = await prisma.collection.createManyAndReturn({
      data: Array.from({ length: 5 }, (_, i) => ({
        hubId: collection.hubId,
        title: `Private held title ${i}`,
      })),
    });
    const heldAt = new Date();
    await prisma.collectionHold.createMany({
      data: seeded.map((c) => ({
        collectionId: c.id,
        actorUserId: operator.id,
        reason: "Spam",
        title: "Held collection",
        hubHandle: "held-hub",
        links: 0,
        updatedAt: heldAt,
      })),
    });
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let pageIndex = 0; pageIndex < Math.ceil(seeded.length / 2); pageIndex++) {
      const page = await as(
        "get",
        `/api/v1/operations/holds?${new URLSearchParams({ limit: "2", ...(cursor ? { cursor } : {}) })}`,
      ).expect(200);
      expect(page.body.data.held.length).toBeLessThanOrEqual(2);
      expect(JSON.stringify(page.body.data)).not.toContain("Private held title");
      seen.push(...page.body.data.held.map((c: { id: string }) => c.id));
      cursor = page.body.meta.nextCursor;
      if (!cursor) break;
    }
    expect(new Set(seen).size).toBe(seen.length);
    for (const c of seeded) expect(seen).toContain(c.id);
    const accounts = await as("get", "/api/v1/operations/accounts?limit=1").expect(200);
    expect(accounts.body.meta.nextCursor).toBeTruthy();
    const wrong = await as(
      "get",
      `/api/v1/operations/holds?cursor=${encodeURIComponent(accounts.body.meta.nextCursor)}`,
    ).expect(400);
    expect(wrong.body.error.code).toBe("invalid_cursor");
    await as("get", "/api/v1/operations/holds?limit=100", reader).expect(403);
  });
});
