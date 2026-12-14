import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { CollectionAccessList, HubPeople, SessionView } from "@ntumie/types";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { emailConfig } from "../src/email/config";
import { emailKey, unseal } from "../src/email/outbox";
import { currentHub, hubsOf } from "../src/modules/hubs/current-hub";
import { signInHubOwner, signInWithCode } from "./fixtures/sign-in";

// A hub's people (ADR-0079): its owner, managers and editors, joined by an emailed invitation that
// the invited address's own session accepts. The owner runs everything; managers run the hub with
// the owner but invite, remove and re-send for editors only; editors read and edit every collection
// and delete their own; the hub owner's plan decides whether its collections can be private.
describe("Hub people and roles (e2e)", () => {
  let app: INestApplication, prisma: PrismaService;
  type Person = { id: string; email: string; token: string };
  const server = () => app.getHttpServer();
  const address = (name: string) => `${name}-${randomUUID()}@example.com`;
  const person = async (
    name: string,
    { hub = true, plan = "premium" as "free" | "premium", email = address(name) } = {},
  ): Promise<Person> => {
    const r = await (hub ? signInHubOwner : signInWithCode)(server(), { email, name }, { plan });
    return { id: r.body.user.id, email, token: r.headers["set-auth-token"] as string };
  };
  const as = (who: Person) => ({
    get: (path: string) => request(server()).get(path).set("Authorization", `Bearer ${who.token}`),
    post: (path: string, body: object = {}) =>
      request(server()).post(path).set("Authorization", `Bearer ${who.token}`).send(body),
    patch: (path: string, body: object = {}) =>
      request(server()).patch(path).set("Authorization", `Bearer ${who.token}`).send(body),
    delete: (path: string) =>
      request(server()).delete(path).set("Authorization", `Bearer ${who.token}`),
  });
  const hubOf = (owner: Person) =>
    prisma.hub.findFirstOrThrow({ where: { ownerUserId: owner.id } });
  const invite = (who: Person, hubId: string, email: string, role: "manager" | "editor") =>
    as(who).post(`/api/v1/hubs/${hubId}/invitations`, { email, role });
  const invitation = (hubId: string, email: string) =>
    prisma.hubInvitation.findUniqueOrThrow({
      where: { hubId_email: { hubId, email: email.toLowerCase() } },
    });
  // The token travels only in the email's link.
  const tokenFor = async (invitationId: string) => {
    const pending = await prisma.emailOutbox.findMany({
      where: {
        challengeKey: emailKey(emailConfig().secret, "challenge", `hub-invitation:${invitationId}`),
        state: "pending",
      },
    });
    expect(pending).toHaveLength(1);
    const mail = unseal(pending[0].payload as string, emailConfig().secret);
    const token = mail.text.match(/\/invitations\/accept#token=([A-Za-z0-9_-]{43})/)?.[1];
    if (!token) throw new Error("Missing invitation token in the email");
    return { token, mail };
  };
  const accept = (who: Person, token: string) =>
    as(who).post("/api/v1/hubs/invitations/accept", { token });
  // Invite and accept: the person joins the hub with that role.
  const join = async (owner: Person, hubId: string, who: Person, role: "manager" | "editor") => {
    await invite(owner, hubId, who.email, role).expect(201);
    const { token } = await tokenFor((await invitation(hubId, who.email)).id);
    await accept(who, token).expect(201);
  };
  const people = async (who: Person, hubId: string) =>
    (await as(who).get(`/api/v1/hubs/${hubId}/people`).expect(200)).body.data as HubPeople;
  const session = async (who: Person) =>
    (await as(who).get("/api/v1/session").expect(200)).body.data as SessionView;
  const create = async (who: Person, title: string, visibility = "private") =>
    (await as(who).post("/api/v1/collections", { title, visibility }).expect(201)).body.data as {
      id: string;
      hubId: string;
      version: number;
    };
  const version = async (who: Person, id: string) =>
    (await as(who).get(`/api/v1/collections/${id}`).expect(200)).body.data.version as number;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication({ bodyParser: false });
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

  it("invites by email, and the invited address accepts signed in or after signing up", async () => {
    const amina = await person("amina");
    const hub = await hubOf(amina);
    const wanjiru = await person("wanjiru", { hub: false });
    const newcomer = address("peter");

    await invite(amina, hub.id, wanjiru.email.toUpperCase(), "manager").expect(201);
    await invite(amina, hub.id, newcomer, "editor").expect(201);
    const sent = await invitation(hub.id, wanjiru.email);
    expect(sent.expiresAt.getTime() - sent.sentAt.getTime()).toBe(30 * 86_400_000);
    const { token, mail } = await tokenFor(sent.id);
    expect(mail.subject).toBe(`You're invited to manage ${hub.name}`);
    expect(mail.text).toContain("Managers run it with the owner");
    // Only a hash of the token is stored.
    expect(JSON.stringify(sent)).not.toContain(token);

    // The accept page asks whether a token is a hub invitation's; nothing else is said.
    await request(server()).post("/api/v1/hubs/invitations/check").send({ token }).expect(200);
    await request(server())
      .post("/api/v1/hubs/invitations/check")
      .send({ token: "x".repeat(43) })
      .expect(404);

    // Another account's session can't accept it; signed out it asks for a session.
    const other = await person("other", { hub: false });
    await accept(other, token).expect(404);
    await request(server()).post("/api/v1/hubs/invitations/accept").send({ token }).expect(401);
    const accepted = await accept(wanjiru, token).expect(201);
    expect(accepted.body.data).toEqual({ hubId: hub.id });
    // Used once.
    await accept(wanjiru, token).expect(404);
    const view = await session(wanjiru);
    expect(view.currentHubId).toBe(hub.id);
    expect(view.hubs.map((h) => [h.id, h.role])).toEqual([[hub.id, "manager"]]);

    // An address with no account accepts once it has one (sign-up with that address).
    const editorToken = (await tokenFor((await invitation(hub.id, newcomer)).id)).token;
    const peter = await person("peter", { hub: false, email: newcomer });
    await accept(peter, editorToken).expect(201);

    const list = await people(wanjiru, hub.id);
    expect(list.role).toBe("manager");
    expect(list.people.map((p) => [p.userId, p.role])).toEqual([
      [amina.id, "owner"],
      [wanjiru.id, "manager"],
      [peter.id, "editor"],
    ]);
    expect(list.invitations).toEqual([]);
    // Editors read People too; strangers don't.
    expect((await people(peter, hub.id)).role).toBe("editor");
    await as(other).get(`/api/v1/hubs/${hub.id}/people`).expect(403);

    const events = await prisma.auditLog.findMany({
      where: { hubId: hub.id, action: { startsWith: "hub.member_" } },
      orderBy: { createdAt: "asc" },
    });
    expect(events.map((e) => [e.action, e.actorUserId, e.role])).toEqual([
      ["hub.member_invited", amina.id, "manager"],
      ["hub.member_invited", amina.id, "editor"],
      ["hub.member_joined", wanjiru.id, "manager"],
      ["hub.member_joined", peter.id, "editor"],
    ]);
  });

  it("lets the owner invite anyone, a manager editors only, and nobody else", async () => {
    const amina = await person("amina");
    const hub = await hubOf(amina);
    const manager = await person("manager", { hub: false });
    const editor = await person("editor", { hub: false });
    const stranger = await person("stranger");
    await join(amina, hub.id, manager, "manager");
    await join(amina, hub.id, editor, "editor");

    await invite(manager, hub.id, address("m2"), "manager").expect(403);
    await invite(manager, hub.id, address("e2"), "editor").expect(201);
    await invite(editor, hub.id, address("e3"), "editor").expect(403);
    await invite(stranger, hub.id, address("e4"), "editor").expect(403);
    // Someone already in the hub, or already invited, is refused.
    const already = await invite(amina, hub.id, editor.email, "manager").expect(409);
    expect(already.body.error.code).toBe("already_in_hub");
    await invite(amina, hub.id, amina.email, "editor").expect(409);
    const twice = address("twice");
    await invite(amina, hub.id, twice, "editor").expect(201);
    expect((await invite(amina, hub.id, twice, "editor").expect(409)).body.error.code).toBe(
      "already_invited",
    );
  });

  it("takes in no one new while the owner's account isn't active", async () => {
    const amina = await person("amina");
    const hub = await hubOf(amina);
    const manager = await person("manager", { hub: false });
    await join(amina, hub.id, manager, "manager");
    const invited = await person("invited", { hub: false });
    await invite(manager, hub.id, invited.email, "editor").expect(201);
    const pending = await invitation(hub.id, invited.email);
    const { token } = await tokenFor(pending.id);
    await prisma.user.update({ where: { id: amina.id }, data: { accountState: "suspended" } });
    // The hub's people keep working, but nobody new is invited, re-sent a link or let in.
    await invite(manager, hub.id, address("e2"), "editor").expect(403);
    await as(manager).post(`/api/v1/hubs/${hub.id}/invitations/${pending.id}/resend`).expect(403);
    await accept(invited, token).expect(404);
    expect(
      await prisma.hubMember.findMany({ where: { hubId: hub.id, userId: invited.id } }),
    ).toHaveLength(0);
    await prisma.user.update({ where: { id: amina.id }, data: { accountState: "active" } });
    await accept(invited, token).expect(201);
  });

  it("counts invitations and resends against the day's sharing emails", async () => {
    const amina = await person("amina");
    const hub = await hubOf(amina);
    for (let n = 0; n < 9; n++) await invite(amina, hub.id, address(`b${n}`), "editor").expect(201);
    const last = address("last");
    await invite(amina, hub.id, last, "editor").expect(201);
    const refused = await invite(amina, hub.id, address("over"), "editor").expect(429);
    expect(refused.body.error.code).toBe("invitation_limit");
    const row = await invitation(hub.id, last);
    await as(amina).post(`/api/v1/hubs/${hub.id}/invitations/${row.id}/resend`).expect(429);
  });

  it("resends with a new link for 30 more days and revokes, the old links stopping", async () => {
    const amina = await person("amina");
    const hub = await hubOf(amina);
    const manager = await person("manager", { hub: false });
    await join(amina, hub.id, manager, "manager");
    const invitee = await person("invitee", { hub: false });
    await invite(amina, hub.id, invitee.email, "manager").expect(201);
    const first = await invitation(hub.id, invitee.email);
    const old = (await tokenFor(first.id)).token;
    await prisma.hubInvitation.update({
      where: { id: first.id },
      data: { sentAt: new Date(Date.now() - 20 * 86_400_000) },
    });
    // A manager doesn't resend or revoke a manager's invitation.
    await as(manager).post(`/api/v1/hubs/${hub.id}/invitations/${first.id}/resend`).expect(403);
    await as(manager).delete(`/api/v1/hubs/${hub.id}/invitations/${first.id}`).expect(403);
    await as(amina).post(`/api/v1/hubs/${hub.id}/invitations/${first.id}/resend`).expect(200);
    const again = await invitation(hub.id, invitee.email);
    expect(again.sentAt.getTime()).toBeGreaterThan(first.sentAt.getTime());
    expect(again.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    const fresh = (await tokenFor(first.id)).token;
    expect(fresh).not.toBe(old);
    await accept(invitee, old).expect(404);

    // Revoked: the link stops working; lapsed: so does it.
    await as(amina).delete(`/api/v1/hubs/${hub.id}/invitations/${first.id}`).expect(200);
    await accept(invitee, fresh).expect(404);
    const late = await person("late", { hub: false });
    await invite(manager, hub.id, late.email, "editor").expect(201);
    const lapsing = await invitation(hub.id, late.email);
    const lapsedToken = (await tokenFor(lapsing.id)).token;
    await prisma.hubInvitation.update({
      where: { id: lapsing.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await accept(late, lapsedToken).expect(404);
    // Still listed (lapsed) until it's revoked or sent again.
    expect((await people(amina, hub.id)).invitations.map((i) => i.email)).toEqual([late.email]);
    const events = await prisma.auditLog.findMany({
      where: {
        hubId: hub.id,
        action: { in: ["hub.member_invitation_resent", "hub.member_invitation_revoked"] },
      },
      orderBy: { createdAt: "asc" },
    });
    expect(events.map((e) => e.action)).toEqual([
      "hub.member_invitation_resent",
      "hub.member_invitation_revoked",
    ]);
  });

  it("gives each role its powers over the hub's collections and settings", async () => {
    const amina = await person("amina");
    const hub = await hubOf(amina);
    const manager = await person("manager", { hub: false });
    const editor = await person("editor", { hub: false });
    const stranger = await person("stranger");
    await join(amina, hub.id, manager, "manager");
    await join(amina, hub.id, editor, "editor");
    const own = await create(amina, "Owner's private");
    // Editors make collections in their current hub, the one they joined.
    const editors = await create(editor, "Editor's own");
    expect(editors.hubId).toBe(hub.id);
    const managers = await create(manager, "Manager's own");
    expect(managers.hubId).toBe(hub.id);

    // Read every collection, private included.
    for (const who of [amina, manager, editor])
      await as(who).get(`/api/v1/collections/${own.id}`).expect(200);
    await as(stranger).get(`/api/v1/collections/${own.id}`).expect(404);
    // Edit.
    for (const who of [manager, editor])
      await as(who)
        .patch(`/api/v1/collections/${own.id}`, {
          title: `Edited by ${who.id}`,
          version: await version(amina, own.id),
        })
        .expect(200);
    // Capabilities as the screens see them.
    const caps = async (who: Person, id: string) =>
      (await as(who).get(`/api/v1/collections/${id}`).expect(200)).body.data.capabilities;
    expect(await caps(manager, own.id)).toEqual({
      canManage: true,
      canDelete: true,
      canEdit: true,
      premiumHub: true,
    });
    expect(await caps(editor, own.id)).toEqual({
      canManage: false,
      canDelete: false,
      canEdit: true,
    });
    expect(await caps(editor, editors.id)).toMatchObject({ canManage: false, canDelete: true });
    // Settings and Manage access are for those who run the hub.
    await as(editor)
      .patch(`/api/v1/collections/${own.id}`, {
        visibility: "public",
        version: await version(amina, own.id),
      })
      .expect(403);
    await as(editor).get(`/api/v1/collections/${own.id}/shares`).expect(403);
    await as(manager).get(`/api/v1/collections/${own.id}/shares`).expect(200);
    await as(stranger).get(`/api/v1/collections/${own.id}/shares`).expect(403);
    await as(editor).post(`/api/v1/collections/${own.id}/link/reset`).expect(403);
    // The hub's profile: managers but not editors; the handle is the owner's.
    await as(manager).patch(`/api/v1/hubs/${hub.id}`, { name: "Run by two" }).expect(200);
    await as(editor).patch(`/api/v1/hubs/${hub.id}`, { name: "Edited" }).expect(403);
    await as(manager)
      .patch(`/api/v1/hubs/${hub.id}`, { handle: `m-${randomUUID().slice(0, 8)}` })
      .expect(403);
    // Imports are for those who run the hub (the import goes into the current hub).
    const upload = (who: Person) =>
      request(server())
        .post("/api/v1/imports")
        .set("Authorization", `Bearer ${who.token}`)
        .field("sourceKind", "text")
        .attach("file", Buffer.from("https://fixture-links.dev/import"), "links.txt");
    await upload(editor).expect(403);
    await upload(manager).expect(201);
    // Delete: an editor deletes only what they made; a manager deletes any.
    await as(editor).delete(`/api/v1/collections/${own.id}`).expect(403);
    await as(editor).delete(`/api/v1/collections/${managers.id}`).expect(403);
    await as(editor).delete(`/api/v1/collections/${editors.id}`).expect(200);
    await as(manager).delete(`/api/v1/collections/${managers.id}`).expect(200);
    await as(stranger).delete(`/api/v1/collections/${own.id}`).expect(403);

    // The discussion and Manage access show each role.
    await as(editor)
      .post(`/api/v1/collections/${own.id}/comments`, { body: "Editor here" })
      .expect(201);
    await as(manager)
      .post(`/api/v1/collections/${own.id}/comments`, { body: "Manager here" })
      .expect(201);
    const thread = (await as(amina).get(`/api/v1/collections/${own.id}/comments`).expect(200)).body
      .data.comments as { author: { userId: string; role: string; hubId: string | null } }[];
    const roles = new Map(thread.map((c) => [c.author.userId, c.author]));
    expect(roles.get(editor.id)).toMatchObject({ role: "editor", hubId: null });
    expect(roles.get(manager.id)).toMatchObject({ role: "manager", hubId: null });
    const access = (await as(manager).get(`/api/v1/collections/${own.id}/shares`).expect(200)).body
      .data as CollectionAccessList;
    expect(access.hubPeople.map((p) => [p.userId, p.role])).toEqual([
      [amina.id, "owner"],
      [manager.id, "manager"],
      [editor.id, "editor"],
    ]);
    const keepers = (await as(stranger).get(`/api/v1/collections/${own.id}`).expect(404)).body;
    expect(keepers.data).toBeUndefined();
    const read = (await as(editor).get(`/api/v1/collections/${own.id}`).expect(200)).body.data;
    expect(
      read.keepers.map((k: { userId: string; role: string; hubId: string | null }) => [
        k.userId,
        k.role,
        k.hubId,
      ]),
    ).toEqual([
      [amina.id, "owner", hub.id],
      [manager.id, "manager", null],
      [editor.id, "editor", null],
    ]);

    // An editor's Audit log holds their own events in the hub; the owner's, everyone's.
    const audit = async (who: Person) =>
      (
        (await as(who).get("/api/v1/manage/audit").expect(200)).body.data as {
          actorUserId: string | null;
          hubId: string | null;
        }[]
      ).filter((e) => e.hubId === hub.id);
    const editorsLog = await audit(editor);
    expect(editorsLog.length).toBeGreaterThan(0);
    expect(editorsLog.every((e) => e.actorUserId === editor.id)).toBe(true);
    expect(new Set((await audit(amina)).map((e) => e.actorUserId))).toEqual(
      new Set([amina.id, manager.id, editor.id]),
    );
  });

  it("lets only the owner change roles, and managers remove editors only", async () => {
    const amina = await person("amina");
    const hub = await hubOf(amina);
    const manager = await person("manager", { hub: false });
    const editor = await person("editor", { hub: false });
    const second = await person("second", { hub: false });
    await join(amina, hub.id, manager, "manager");
    await join(amina, hub.id, editor, "editor");
    await join(amina, hub.id, second, "editor");
    const path = (who: Person) => `/api/v1/hubs/${hub.id}/people/${who.id}`;

    await as(manager).patch(path(editor), { role: "manager" }).expect(403);
    const before = await prisma.hubMember.findUniqueOrThrow({
      where: { hubId_userId: { hubId: hub.id, userId: editor.id } },
    });
    await as(amina).patch(path(editor), { role: "manager" }).expect(200);
    const after = await prisma.hubMember.findUniqueOrThrow({
      where: { hubId_userId: { hubId: hub.id, userId: editor.id } },
    });
    expect(after.role).toBe("manager");
    expect(after.since.getTime()).toBeGreaterThan(before.since.getTime());
    const changed = await prisma.auditLog.findFirstOrThrow({
      where: { hubId: hub.id, action: "hub.member_role_changed" },
    });
    expect([changed.targetUserId, changed.beforeState, changed.afterState]).toEqual([
      editor.id,
      "editor",
      "manager",
    ]);
    await as(amina).patch(path(editor), { role: "editor" }).expect(200);
    // The owner's role isn't a member's.
    await as(amina).patch(path(amina), { role: "editor" }).expect(404);

    await as(manager).delete(path(manager)).expect(400);
    await as(editor).delete(path(second)).expect(403);
    await as(manager).delete(path(editor)).expect(200);
    await join(amina, hub.id, editor, "editor");
    const peer = await person("peer", { hub: false });
    await join(amina, hub.id, peer, "manager");
    await as(manager).delete(path(peer)).expect(403);
    await as(amina).delete(path(peer)).expect(200);
    await as(amina).delete(path(amina)).expect(400);
    expect((await people(amina, hub.id)).people.map((p) => p.userId)).toEqual([
      amina.id,
      manager.id,
      second.id,
      editor.id,
    ]);
  });

  it("removes and lets people leave: what they made stays, and they lose the hub at once", async () => {
    const amina = await person("amina");
    const hub = await hubOf(amina);
    const editor = await person("editor");
    const ownHub = await hubOf(editor);
    await join(amina, hub.id, editor, "editor");
    expect((await session(editor)).currentHubId).toBe(hub.id);
    const made = await create(editor, "Stays behind");
    const secret = await create(amina, "Private plans");
    await as(amina).delete(`/api/v1/hubs/${hub.id}/people/${editor.id}`).expect(200);
    await as(editor).get(`/api/v1/collections/${secret.id}`).expect(404);
    await as(editor).get(`/api/v1/collections/${made.id}`).expect(404);
    expect((await prisma.collection.findUniqueOrThrow({ where: { id: made.id } })).hubId).toBe(
      hub.id,
    );
    // Their current hub falls back to their own.
    expect((await session(editor)).currentHubId).toBe(ownHub.id);
    await as(editor).get(`/api/v1/hubs/${hub.id}/people`).expect(403);

    const manager = await person("manager", { hub: false });
    await join(amina, hub.id, manager, "manager");
    await as(amina).post(`/api/v1/hubs/${hub.id}/leave`).expect(403);
    await as(manager).post(`/api/v1/hubs/${hub.id}/leave`).expect(200);
    const view = await session(manager);
    expect([view.currentHubId, view.hubs]).toEqual([null, []]);
    const left = await prisma.auditLog.findFirstOrThrow({
      where: { hubId: hub.id, action: "hub.member_left" },
    });
    expect([left.actorUserId, left.role]).toEqual([manager.id, "manager"]);
  });

  it("keeps direct shares when someone joins, hidden while the role covers them (Q11)", async () => {
    const amina = await person("amina");
    const hub = await hubOf(amina);
    const baraka = await person("baraka", { hub: false });
    const room = await create(amina, "Shared before");
    await as(amina)
      .post(`/api/v1/collections/${room.id}/shares`, { emails: [baraka.email], role: "viewer" })
      .expect(201);
    await join(amina, hub.id, baraka, "editor");
    const listed = (await as(amina).get(`/api/v1/collections/${room.id}/shares`).expect(200)).body
      .data as CollectionAccessList;
    expect(listed.people).toEqual([]);
    expect(listed.hubPeople.map((p) => p.userId)).toContain(baraka.id);
    // Adding someone who is in the hub adds nobody.
    const again = await as(amina)
      .post(`/api/v1/collections/${room.id}/shares`, {
        emails: [baraka.email],
        role: "contributor",
      })
      .expect(201);
    expect(again.body.data).toMatchObject({ added: [], invited: [] });
    expect(
      await prisma.collectionShare.findUniqueOrThrow({
        where: { collectionId_userId: { collectionId: room.id, userId: baraka.id } },
      }),
    ).toMatchObject({ role: "viewer" });
    // As an editor they edit it; once they leave, the share counts again: read only.
    const caps = async () =>
      (await as(baraka).get(`/api/v1/collections/${room.id}`).expect(200)).body.data.capabilities;
    expect((await caps()).canEdit).toBe(true);
    await as(baraka).post(`/api/v1/hubs/${hub.id}/leave`).expect(200);
    expect(await caps()).toMatchObject({ canEdit: false, canManage: false });
    const after = (await as(amina).get(`/api/v1/collections/${room.id}/shares`).expect(200)).body
      .data as CollectionAccessList;
    expect(after.people.map((p) => [p.userId, p.role])).toEqual([[baraka.id, "viewer"]]);
  });

  it("decides private by the hub owner's plan, whoever chooses it (Q1)", async () => {
    const free = await person("free-owner", { plan: "free" });
    const freeHub = await hubOf(free);
    const premiumManager = await person("premium-manager", { hub: false, plan: "premium" });
    await join(free, freeHub.id, premiumManager, "manager");
    const refused = await as(premiumManager)
      .post("/api/v1/collections", { title: "Private?", visibility: "private" })
      .expect(403);
    expect(refused.body.error.code).toBe("premium_required");
    const open = await create(premiumManager, "Open", "public");
    await as(premiumManager)
      .patch(`/api/v1/collections/${open.id}`, { visibility: "private", version: open.version })
      .expect(403);

    const rich = await person("premium-owner", { plan: "premium" });
    const richHub = await hubOf(rich);
    const freeManager = await person("free-manager", { hub: false, plan: "free" });
    await join(rich, richHub.id, freeManager, "manager");
    const made = await create(freeManager, "Private, on the owner's plan");
    expect(made.hubId).toBe(richHub.id);
    expect(
      (await as(freeManager).get(`/api/v1/collections/${made.id}`).expect(200)).body.data
        .capabilities,
    ).toMatchObject({ canEdit: true, premiumHub: true });
    // The session says, per hub, whether its owner's plan allows private collections.
    expect((await session(premiumManager)).hubs.map((h) => [h.id, h.premium])).toEqual([
      [freeHub.id, false],
    ]);
  });

  it("lists every hub a person has a role in, owned first, and falls back through them", async () => {
    const amina = await person("amina");
    const own = await hubOf(amina);
    const juma = await person("juma");
    const jumas = await hubOf(juma);
    const neema = await person("neema");
    const neemas = await hubOf(neema);
    await join(juma, jumas.id, amina, "editor");
    await join(neema, neemas.id, amina, "manager");
    const hubs = await hubsOf(prisma, amina.id);
    expect(hubs.map((h) => [h.id, h.role])).toEqual([
      [own.id, "owner"],
      [jumas.id, "editor"],
      [neemas.id, "manager"],
    ]);
    // Accepting made the last hub current; leaving it falls back to the first of hubsOf.
    expect((await currentHub(prisma, amina.id))?.id).toBe(neemas.id);
    await as(amina).post(`/api/v1/hubs/${neemas.id}/leave`).expect(200);
    expect((await currentHub(prisma, amina.id))?.id).toBe(own.id);
    // Save a link offers collections in every hub the person edits.
    const there = await create(juma, "Juma's notes", "public");
    const destinations = (await as(amina).get("/api/v1/capture/destinations").expect(200)).body
      .data as { id: string }[];
    expect(destinations.map((d) => d.id)).toContain(there.id);
  });
});
