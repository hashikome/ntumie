import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { CollectionAccessList, HubComments, HubPeople, SessionView } from "@ntumie/types";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { RequestBudgetMaintenance } from "../src/common/request-budget-maintenance";
import { PrismaService } from "../src/database/prisma.service";
import { emailConfig } from "../src/email/config";
import { emailKey, unseal } from "../src/email/outbox";
import { currentHub, hubsOf } from "../src/modules/hubs/current-hub";
import { serviceAdmin } from "./fixtures/operator";
import { signIn, signInHubOwner, withSession } from "./fixtures/sign-in";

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
    const r = await (hub ? signInHubOwner : signIn)(
      server(),
      { email, name },
      { plan, proved: true },
    );
    return { id: r.id, email, token: r.token as string };
  };
  const as = (who: Person) => ({
    get: (path: string) => request(server()).get(path).set(withSession(who.token)),
    post: (path: string, body: object = {}) =>
      request(server()).post(path).set(withSession(who.token)).send(body),
    patch: (path: string, body: object = {}) =>
      request(server()).patch(path).set(withSession(who.token)).send(body),
    delete: (path: string) => request(server()).delete(path).set(withSession(who.token)),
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
  const save = (who: Person, destination: string) =>
    as(who).post("/api/v1/capture", {
      operationId: randomUUID(),
      destination,
      startedAt: Date.now(),
      link: { url: `https://fixture-links.dev/${randomUUID()}` },
    });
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
    expect(sent.expiresAt.getTime() - sent.sentAt.getTime()).toBe(7 * 86_400_000);
    const { token, mail } = await tokenFor(sent.id);
    expect(mail.subject).toBe(`You're invited to manage ${hub.name}`);
    expect(mail.text).toContain("Managers run it with the owner");
    // Only a hash of the token is stored.
    expect(JSON.stringify(sent)).not.toContain(token);

    // The invitation's card reads what it is; any other token is not found.
    expect(
      (await request(server()).post("/api/v1/invitations/preview").send({ token }).expect(200)).body
        .data,
    ).toEqual({
      kind: "hub",
      email: wanjiru.email,
      role: "manager",
      invitedBy: "amina",
      hub: hub.name,
      account: true,
      locksPrivate: false,
    });
    const fresh = await tokenFor((await invitation(hub.id, newcomer)).id);
    expect(
      (await request(server()).post("/api/v1/invitations/preview").send({ token: fresh.token }))
        .body.data,
    ).toMatchObject({ kind: "hub", role: "editor", account: false });
    await request(server())
      .post("/api/v1/invitations/preview")
      .send({ token: "x".repeat(43) })
      .expect(404);

    // Another account's session can't accept it; signed out it asks for a session.
    const other = await person("other", { hub: false });
    await accept(other, token).expect(404);
    await request(server()).post("/api/v1/hubs/invitations/accept").send({ token }).expect(401);
    const accepted = await accept(wanjiru, token).expect(201);
    expect(accepted.body.data).toEqual({ hubId: hub.id });
    // Used once: the card says it was accepted, and keeps no address.
    await accept(wanjiru, token).expect(404);
    expect(
      (await request(server()).post("/api/v1/invitations/preview").send({ token }).expect(410)).body
        .error.code,
    ).toBe("invitation_accepted");
    expect(
      JSON.stringify(await prisma.acceptedInvitation.findMany({ where: { hubId: hub.id } })),
    ).not.toContain(wanjiru.email);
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

  it("resends with a new link for 7 more days and revokes, the old links stopping", async () => {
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
    expect(again.expiresAt.getTime()).toBeGreaterThan(Date.now() + 6 * 86_400_000);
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
    // Revoked and expired both stay listed, Resend only; a revoked one isn't revoked twice.
    const listed = (await people(amina, hub.id)).invitations;
    expect(listed.map((i) => [i.email, i.state, i.actions])).toEqual([
      [invitee.email, "revoked", ["resend"]],
      [late.email, "expired", ["resend"]],
    ]);
    expect(listed[0].revokedAt).not.toBeNull();
    await as(amina).delete(`/api/v1/hubs/${hub.id}/invitations/${first.id}`).expect(404);
    // 30 days after it expired or was revoked, it leaves the list.
    await prisma.hubInvitation.update({
      where: { id: first.id },
      data: { revokedAt: new Date(Date.now() - 31 * 86_400_000) },
    });
    await prisma.hubInvitation.update({
      where: { id: lapsing.id },
      data: { expiresAt: new Date(Date.now() - 31 * 86_400_000) },
    });
    expect((await people(amina, hub.id)).invitations).toEqual([]);
    // Sent again, a revoked one waits once more and its new link works.
    await as(amina).post(`/api/v1/hubs/${hub.id}/invitations/${first.id}/resend`).expect(200);
    const revived = (await people(amina, hub.id)).invitations;
    expect(revived.map((i) => [i.email, i.state])).toEqual([[invitee.email, "waiting"]]);
    await accept(invitee, (await tokenFor(first.id)).token).expect(201);
    // Off the list, the sweep deletes it and the address it was sent to; one revoked yesterday stays.
    const recent = await prisma.hubInvitation.create({
      data: {
        hubId: hub.id,
        email: `recent-${randomUUID()}@example.com`,
        role: "editor",
        tokenHash: randomUUID().replaceAll("-", ""),
        expiresAt: new Date(Date.now() + 86_400_000),
        revokedAt: new Date(Date.now() - 86_400_000),
      },
    });
    await app.get(RequestBudgetMaintenance).prune();
    expect(await prisma.hubInvitation.count({ where: { id: lapsing.id } })).toBe(0);
    expect(await prisma.hubInvitation.count({ where: { id: recent.id } })).toBe(1);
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
      "hub.member_invitation_resent",
    ]);
    // Who invited them is kept with the membership.
    const joined = (await people(amina, hub.id)).people.find((p) => p.userId === invitee.id);
    expect(joined?.invitedBy?.name).toBe("amina");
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
    // Imports are for those who run the hub they fill.
    const upload = (who: Person) =>
      request(server())
        .post("/api/v1/imports")
        .set(withSession(who.token))
        .field("hubId", hub.id)
        .attach("file", Buffer.from("url\nhttps://fixture-links.dev/import\n"), "links.csv");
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

  it("keeps direct shares when someone joins, hidden while the role covers them", async () => {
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

  it("decides private by the hub owner's plan, whoever chooses it", async () => {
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

  it("shows those who run the hub its inactive people, to remove them, and nobody else", async () => {
    const operate = await serviceAdmin(server(), prisma);
    const amina = await person("amina");
    const hub = await hubOf(amina);
    const notes = await create(amina, "Public notes", "public");
    const manager = await person("manager", { hub: false });
    const gone = await person("gone", { hub: false });
    const editor = await person("editor", { hub: false });
    await join(amina, hub.id, manager, "manager");
    await join(amina, hub.id, gone, "manager");
    await join(amina, hub.id, editor, "editor");
    await prisma.hubMember.updateMany({
      where: { hubId: hub.id, role: "manager" },
      data: { since: new Date(Date.now() - 8 * 86_400_000) },
    });
    await operate("account.suspend", gone.id);

    for (const who of [amina, manager]) {
      const list = await people(who, hub.id);
      expect(list.people.map((p) => [p.userId, p.active])).toEqual([
        [amina.id, true],
        ...[manager.id, gone.id].sort().map((id) => [id, id !== gone.id]),
        [editor.id, true],
      ]);
      // Why they are inactive is never said.
      expect(JSON.stringify(list)).not.toMatch(/suspend|deactivat|deletion/i);
    }
    expect((await people(editor, hub.id)).people.map((p) => p.userId)).not.toContain(gone.id);
    const again = await invite(amina, hub.id, gone.email, "editor").expect(409);
    expect(again.body.error.code).toBe("already_in_hub");
    expect(
      (await as(amina).post(`/api/v1/hubs/${hub.id}/transfer`, { toUserId: gone.id }).expect(409))
        .body.error.code,
    ).toBe("transfer_unavailable");

    // The bar's people and the public collection still leave them out; adding them adds nobody.
    const access = (await as(amina).get(`/api/v1/collections/${notes.id}/shares`).expect(200)).body
      .data as CollectionAccessList;
    expect(access.hubPeople.map((p) => p.userId)).not.toContain(gone.id);
    // A direct share kept from before stays unlisted while the role covers it, here and in Access.
    await prisma.collectionShare.create({
      data: { collectionId: notes.id, userId: gone.id, role: "viewer" },
    });
    for (const path of [`collections/${notes.id}/shares`, `hubs/${hub.id}/manage/access`])
      expect(
        JSON.stringify((await as(amina).get(`/api/v1/${path}`).expect(200)).body.data),
      ).not.toContain(gone.id);
    const read = (await request(server()).get(`/api/v1/collections/${notes.id}`).expect(200)).body
      .data as { keepers: { userId: string }[] };
    expect(read.keepers.map((k) => k.userId)).not.toContain(gone.id);
    expect(
      (
        await as(amina)
          .post(`/api/v1/collections/${notes.id}/shares`, { emails: [gone.email], role: "viewer" })
          .expect(201)
      ).body.data,
    ).toMatchObject({ added: [], invited: [] });

    await as(amina).delete(`/api/v1/hubs/${hub.id}/people/${gone.id}`).expect(200);
    expect((await people(amina, hub.id)).people.map((p) => p.userId)).not.toContain(gone.id);
  });

  it("cancels the invitations an account sent, and their emails, when it is stopped", async () => {
    const operate = await serviceAdmin(server(), prisma);
    const amina = await person("amina");
    const hub = await hubOf(amina);
    const manager = await person("manager", { hub: false });
    await join(amina, hub.id, manager, "manager");
    const [theirs, resent, owners] = await Promise.all(
      ["theirs", "resent", "owners"].map((name) => person(name, { hub: false })),
    );
    await invite(manager, hub.id, theirs.email, "editor").expect(201);
    await invite(manager, hub.id, resent.email, "editor").expect(201);
    await invite(amina, hub.id, owners.email, "editor").expect(201);
    // Sent again by the owner, it is the owner's invitation now.
    const passed = await invitation(hub.id, resent.email);
    await as(amina).post(`/api/v1/hubs/${hub.id}/invitations/${passed.id}/resend`).expect(200);
    const sent = await invitation(hub.id, theirs.email);
    const { token } = await tokenFor(sent.id);
    await operate("account.suspend", manager.id);

    await accept(theirs, token).expect(404);
    expect(await prisma.hubMember.count({ where: { hubId: hub.id, userId: theirs.id } })).toBe(0);
    expect(await prisma.hubInvitation.findUnique({ where: { id: sent.id } })).toBeNull();
    expect(
      await prisma.emailOutbox.count({
        where: {
          challengeKey: emailKey(emailConfig().secret, "challenge", `hub-invitation:${sent.id}`),
          state: "pending",
        },
      }),
    ).toBe(0);
    for (const who of [resent, owners])
      await accept(who, (await tokenFor((await invitation(hub.id, who.email)).id)).token).expect(
        201,
      );
  });

  it("keeps a held collection from those who join after the hold, until it is released", async () => {
    const operate = await serviceAdmin(server(), prisma);
    const amina = await person("amina");
    const hub = await hubOf(amina);
    const early = await person("early", { hub: false });
    const manager = await person("manager", { hub: false });
    const editor = await person("editor", { hub: false });
    await join(amina, hub.id, early, "manager");
    const open = await create(amina, "Sunny patch", "public");
    const held = await create(amina, "Gloomy marsh", "public");
    const unique = `fixture-${randomUUID().slice(0, 8)}`;
    for (const { id } of [open, held])
      await as(amina)
        .post(`/api/v1/collections/${id}/resources/external`, {
          url: `https://fixture-links.dev/${unique}/${id}`,
          position: 0,
        })
        .expect(201);
    // The held one links the open one, so what deleting the open one changes would name it.
    await as(amina)
      .post(`/api/v1/collections/${held.id}/resources/collection`, {
        linkedCollectionId: open.id,
        position: 1,
      })
      .expect(201);
    for (const { id } of [open, held])
      await as(early)
        .post(`/api/v1/collections/${id}/comments`, { body: "Which soil first?" })
        .expect(201);
    // A direct share from before doesn't open it either.
    await as(amina)
      .post(`/api/v1/collections/${held.id}/shares`, {
        emails: [editor.email],
        role: "contributor",
      })
      .expect(201);
    await operate("collection.hold", held.id);
    await join(amina, hub.id, manager, "manager");
    await join(amina, hub.id, editor, "editor");

    const opens = async (who: Person, id: string) => {
      const { status } = await as(who).get(`/api/v1/collections/${id}`);
      return status === 200;
    };
    const manage = async <T>(who: Person, path: string) =>
      (await as(who).get(`/api/v1/hubs/${hub.id}/manage/${path}`).expect(200)).body.data as T;
    const exportOf = (who: Person, id: string) =>
      as(who).post("/api/v1/exports", { format: "markdown", collectionId: id });
    /** Everything someone in the hub reads, and whether the held collection is named in each. */
    const sees = async (who: Person, runs: boolean) => {
      const lists = [
        await manage(who, "collections"),
        (await as(who).get(`/api/v1/hubs/${hub.id}/collections`).expect(200)).body.data,
        (await as(who).get("/api/v1/capture/destinations").expect(200)).body.data,
        (await as(who).get(`/api/v1/hubs/${hub.id}/search?q=${unique}`).expect(200)).body.data,
        (await as(who).get(`/api/v1/hubs/${hub.id}/search?q=gloomy`).expect(200)).body.data,
        (await as(who).get(`/api/v1/collections/${open.id}/outline`).expect(200)).body.data,
        (await as(who).get("/api/v1/manage/audit").expect(200)).body.data,
        ...(runs
          ? [
              await manage(who, "overview"),
              await manage(who, "comments"),
              await manage(who, "access"),
              (await as(who).get(`/api/v1/collections/${open.id}/impact`).expect(200)).body.data,
            ]
          : []),
      ].map((list) => JSON.stringify(list));
      return lists.map((list) => list.includes("marsh"));
    };
    for (const [who, runs] of [
      [manager, true],
      [editor, false],
    ] as const) {
      expect(await opens(who, held.id)).toBe(false);
      expect(await opens(who, open.id)).toBe(true);
      const listed = await manage<{ total: number; collections: { id: string }[] }>(
        who,
        "collections",
      );
      expect(listed.total).toBe(1);
      expect(listed.collections.map((c) => c.id)).toEqual([open.id]);
      expect(JSON.stringify(await manage(who, "collections"))).not.toContain(held.id);
      await as(who)
        .patch(`/api/v1/collections/${held.id}`, { title: "Changed", version: held.version })
        .expect(403);
      await as(who).delete(`/api/v1/collections/${held.id}`).expect(403);
      await save(who, held.id).expect(404);
      await save(who, open.id).expect(201);
      await exportOf(who, held.id).expect(404);
      await exportOf(who, open.id).expect(201);
      await as(who)
        .get(`/api/v1/share/analytics?scope=resource&kind=collection&resourceId=${held.id}`)
        .expect(404);
      await as(who).get(`/api/v1/collections/${held.id}/comments`).expect(404);
      if (runs) {
        const comments = await manage<HubComments>(who, "comments");
        expect(comments.counts.all).toBe(1);
        expect(comments.collections.map((c) => c.id)).toEqual([open.id]);
        expect(await manage(who, "overview")).toMatchObject({ questionsWaiting: 1 });
        for (const page of ["comments", "access"])
          await as(who)
            .get(`/api/v1/hubs/${hub.id}/manage/${page}?collectionId=${held.id}`)
            .expect(404);
        // Searching the Audit log by its title finds nothing.
        expect((await as(who).get("/api/v1/manage/audit?q=gloomy").expect(200)).body.data).toEqual(
          [],
        );
        expect(
          (await as(who).get(`/api/v1/hubs/${hub.id}/profile`).expect(200)).body.data
            .collectionCount,
        ).toBe(1);
      }
    }
    for (const who of [manager, editor])
      expect(await sees(who, who === manager)).not.toContain(true);
    // Those in the hub when it was held keep it, whatever their role becomes; newcomers don't gain it.
    await as(amina)
      .patch(`/api/v1/hubs/${hub.id}/people/${early.id}`, { role: "editor" })
      .expect(200);
    await as(amina)
      .patch(`/api/v1/hubs/${hub.id}/people/${editor.id}`, { role: "manager" })
      .expect(200);
    expect(await opens(early, held.id)).toBe(true);
    expect(await opens(amina, held.id)).toBe(true);
    expect(await sees(amina, true)).not.toContain(false);
    expect(await opens(editor, held.id)).toBe(false);

    await operate("collection.release", held.id);
    for (const who of [manager, editor]) {
      expect(await opens(who, held.id)).toBe(true);
      await save(who, held.id).expect(201);
      expect((await manage<{ total: number }>(who, "collections")).total).toBe(2);
    }
    // Held again, those now in the hub keep it; someone who leaves and comes back is new.
    await operate("collection.hold", held.id);
    expect(await opens(manager, held.id)).toBe(true);
    await as(manager).post(`/api/v1/hubs/${hub.id}/leave`).expect(200);
    await join(amina, hub.id, manager, "manager");
    expect(await opens(manager, held.id)).toBe(false);
  });
});
