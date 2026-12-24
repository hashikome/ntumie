import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { Visibility } from "@ntumie/types";
import request from "supertest";
import { App } from "supertest/types";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { requestBudgetKey } from "../src/common/middleware/request-budget";
import { serverSecret } from "../src/config/secret";
import { PrismaService } from "../src/database/prisma.service";
import { emailConfig } from "../src/email/config";
import { emailKey, unseal } from "../src/email/outbox";
import { serviceAdmin } from "./fixtures/operator";
import { signIn, signInHubOwner, withSession } from "./fixtures/sign-in";
import { setVisibility } from "./fixtures/visibility";

// Manage access adds people by email: an address with an account is added at once, any other
// address is invited (7 days) and becomes a share when that address's own session accepts the
// link in its email. A premium private collection takes any number of people.
describe("Collection invitations (e2e)", () => {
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

  type Person = { email: string; id: string; token: string };
  const address = (name: string) => `${name}-${randomUUID()}@example.com`;
  const login = async (email: string, hub = false): Promise<Person> => {
    const login = await (hub ? signInHubOwner : signIn)(
      app.getHttpServer(),
      { email },
      { plan: "premium", proved: true },
    );
    return { email, id: login.id as string, token: login.token };
  };
  const account = (name: string, hub = false) => login(address(name), hub);
  const as = (token: string) => ({
    get: (path: string) => request(app.getHttpServer()).get(path).set(withSession(token)),
    post: (path: string, body: object = {}) =>
      request(app.getHttpServer()).post(path).set(withSession(token)).send(body),
    patch: (path: string, body: object = {}) =>
      request(app.getHttpServer()).patch(path).set(withSession(token)).send(body),
    delete: (path: string) => request(app.getHttpServer()).delete(path).set(withSession(token)),
  });
  const create = async (token: string, visibility: Visibility = "private") =>
    (
      await as(token)
        .post("/api/v1/collections", { title: `Invite ${randomUUID()}`, visibility })
        .expect(201)
    ).body.data.id as string;
  const share = (token: string, id: string, body: object) =>
    as(token).post(`/api/v1/collections/${id}/shares`, body);
  const list = async (token: string, id: string) =>
    (await as(token).get(`/api/v1/collections/${id}/shares`).expect(200)).body.data as {
      people: { userId: string; email: string; role: string }[];
      invitations: { id: string; email: string; role: string; expiresAt: string }[];
    };
  const accept = (token: string, invitationToken: string) =>
    as(token).post("/api/v1/collections/invitations/accept", { token: invitationToken });
  // The outbox rows one email identifier produced (the payload is sealed; the challenge key is not).
  const mail = (identifier: string) =>
    prisma.emailOutbox.findMany({
      where: { challengeKey: emailKey(emailConfig().secret, "challenge", identifier) },
      orderBy: { createdAt: "asc" },
    });
  const recipient = (email: string) =>
    emailKey(emailConfig().suppressionSecret, "recipient", email.toLowerCase());
  const invitationOf = (collectionId: string, email: string) =>
    prisma.collectionInvitation.findUniqueOrThrow({
      where: { collectionId_email: { collectionId, email } },
    });
  // The token travels only in the email's link.
  const tokenFor = async (invitationId: string) => {
    const pending = (await mail(`collection-invitation:${invitationId}`)).filter(
      (row) => row.state === "pending",
    );
    expect(pending).toHaveLength(1);
    const text = unseal(pending[0].payload as string, emailConfig().secret).text;
    const token = text.match(/\/c\/invite#token=([A-Za-z0-9_-]{43})/)?.[1];
    if (!token) throw new Error("Missing invitation token in the email");
    return token;
  };

  it("cancels the invitations a suspended manager sent last, and no one else's", async () => {
    const operate = await serviceAdmin(app.getHttpServer(), prisma);
    const owner = await account("inv-owner", true);
    const manager = await account("inv-manager");
    const id = await create(owner.token);
    const { hubId } = await prisma.collection.findUniqueOrThrow({ where: { id } });
    await prisma.hubMember.create({ data: { hubId, userId: manager.id, role: "manager" } });
    const [theirs, resent, changed, owners] = ["theirs", "resent", "changed", "owners"].map(
      (name) => address(`inv-${name}`),
    );
    await share(manager.token, id, { emails: [theirs, resent, changed] }).expect(201);
    await share(owner.token, id, { emails: [owners] }).expect(201);
    // Sent again by the owner, or with a role the owner changed before it went, it is the owner's.
    await share(owner.token, id, { emails: [resent] }).expect(201);
    await as(owner.token)
      .patch(`/api/v1/collections/${id}/invitations/${(await invitationOf(id, changed)).id}`, {
        role: "contributor",
      })
      .expect(200);
    const sent = await invitationOf(id, theirs);
    const token = await tokenFor(sent.id);
    await operate("account.suspend", manager.id);

    const invited = await login(theirs);
    await accept(invited.token, token).expect(404);
    await as(invited.token).get(`/api/v1/collections/${id}`).expect(404);
    expect((await mail(`collection-invitation:${sent.id}`)).map((row) => row.state)).toEqual([
      "cancelled",
    ]);
    for (const email of [resent, changed, owners]) {
      const kept = await tokenFor((await invitationOf(id, email)).id);
      await accept((await login(email)).token, kept).expect(201);
    }
  });

  it("adds an account, invites a new address, skips the owner and mails each once", async () => {
    const owner = await account("inv-owner", true);
    const friend = await account("inv-friend");
    const stranger = address("inv-new");
    const id = await create(owner.token);
    const result = await share(owner.token, id, {
      emails: [friend.email.toUpperCase(), stranger, owner.email],
      role: "contributor",
      message: "Have a look",
    }).expect(201);
    expect(result.body.data).toEqual({
      collectionId: id,
      added: [friend.email],
      invited: [stranger],
    });
    const access = await list(owner.token, id);
    expect(access.people.map((p) => [p.userId, p.email, p.role])).toEqual([
      [friend.id, friend.email, "contributor"],
    ]);
    expect(access.invitations.map((i) => [i.email, i.role])).toEqual([[stranger, "contributor"]]);
    const invitation = await invitationOf(id, stranger);
    expect(access.invitations[0].id).toBe(invitation.id);
    expect(invitation.message).toBe("Have a look");
    const lifetime = invitation.expiresAt.getTime() - Date.now();
    expect(lifetime).toBeGreaterThan(6 * 86_400_000);
    expect(lifetime).toBeLessThanOrEqual(7 * 86_400_000);
    // Both get the email through the outbox; the owner's own address gets nothing.
    const shareMail = await mail(`collection-share:${id}:${friend.id}`);
    expect(shareMail.map((row) => [row.state, row.recipientKey])).toEqual([
      ["pending", recipient(friend.email)],
    ]);
    const shareText = unseal(shareMail[0].payload as string, emailConfig().secret).text;
    expect(shareText).toContain(`/c/${id}`);
    expect(shareText).toContain("Have a look");
    const inviteMail = await mail(`collection-invitation:${invitation.id}`);
    expect(inviteMail.map((row) => [row.state, row.recipientKey])).toEqual([
      ["pending", recipient(stranger)],
    ]);
    expect(await prisma.collectionShare.count({ where: { collectionId: id } })).toBe(1);
    expect(
      await prisma.collectionInvitation.count({ where: { collectionId: id, email: owner.email } }),
    ).toBe(0);
    // Adding an account again with the role it already holds sends nothing new.
    const again = await share(owner.token, id, {
      emails: [friend.email],
      role: "contributor",
    }).expect(201);
    expect(again.body.data).toEqual({ collectionId: id, added: [friend.email], invited: [] });
    expect((await mail(`collection-share:${id}:${friend.id}`)).map((row) => row.state)).toEqual([
      "pending",
    ]);
    // Audit: the grant has its effect; the invitation names no address.
    const rows = await prisma.auditLog.findMany({ where: { collectionId: id } });
    expect(rows.filter((row) => row.action === "share.granted")).toHaveLength(2);
    expect(rows.filter((row) => row.action === "share.invited")).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(stranger);
  });

  it("lets only the invited address's own session accept", async () => {
    const owner = await account("inv-accept-owner", true);
    const invitee = address("inv-accept");
    const id = await create(owner.token);
    await share(owner.token, id, { emails: [invitee] }).expect(201);
    const invitation = await invitationOf(id, invitee);
    const token = await tokenFor(invitation.id);
    // Another account and an unknown token answer not found; no session is unauthorised.
    const other = await account("inv-accept-other");
    const wrong = await accept(other.token, token).expect(404);
    expect(wrong.body.error.code).toBe("not_found");
    const unknown = await accept(other.token, "x".repeat(43)).expect(404);
    expect(unknown.body.error.code).toBe("not_found");
    await request(app.getHttpServer())
      .post("/api/v1/collections/invitations/accept")
      .send({ token })
      .expect(401);
    expect(await prisma.collectionInvitation.count({ where: { id: invitation.id } })).toBe(1);
    // The invited address signs up and accepts: the invitation becomes a share and is gone.
    const person = await login(invitee);
    const accepted = await accept(person.token, token).expect(201);
    expect(accepted.body.data).toEqual({ collectionId: id });
    const access = await list(owner.token, id);
    expect(access.people.map((p) => [p.userId, p.role])).toEqual([[person.id, "viewer"]]);
    expect(access.invitations).toEqual([]);
    expect(await prisma.collectionInvitation.count({ where: { id: invitation.id } })).toBe(0);
    const shared = await as(person.token).get("/api/v1/me/shared").expect(200);
    expect(shared.body.data.map((c: { id: string }) => c.id)).toContain(id);
    await as(person.token).get(`/api/v1/collections/${id}`).expect(200);
    // The token is spent.
    expect((await accept(person.token, token).expect(404)).body.error.code).toBe("not_found");
  });

  it("refuses an expired invitation", async () => {
    const owner = await account("inv-expired-owner", true);
    const invitee = address("inv-expired");
    const id = await create(owner.token);
    await share(owner.token, id, { emails: [invitee] }).expect(201);
    const invitation = await invitationOf(id, invitee);
    const token = await tokenFor(invitation.id);
    await prisma.collectionInvitation.update({
      where: { id: invitation.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    // An expired invitation is no longer listed, and its token answers not found.
    expect((await list(owner.token, id)).invitations).toEqual([]);
    const person = await login(invitee);
    expect((await accept(person.token, token).expect(404)).body.error.code).toBe("not_found");
    expect(await prisma.collectionShare.count({ where: { collectionId: id } })).toBe(0);
  });

  it("accepts an invitation row stored with a known token's hash", async () => {
    const owner = await account("inv-row-owner", true);
    const person = await account("inv-row");
    const id = await create(owner.token);
    const token = randomUUID();
    await prisma.collectionInvitation.create({
      data: {
        collectionId: id,
        email: person.email,
        role: "contributor",
        tokenHash: createHash("sha256").update(token).digest("hex"),
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    await accept(person.token, token).expect(201);
    const access = await list(owner.token, id);
    expect(access.people.map((p) => [p.userId, p.role])).toEqual([[person.id, "contributor"]]);
  });

  it("never lets an old invitation bring a removed person back", async () => {
    const owner = await account("inv-stale-owner", true);
    const person = await account("inv-stale");
    const id = await create(owner.token, "link");
    const invite = async () => {
      const token = randomUUID();
      await prisma.collectionInvitation.create({
        data: {
          collectionId: id,
          email: person.email,
          role: "contributor",
          tokenHash: createHash("sha256").update(token).digest("hex"),
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      });
      return token;
    };
    // Invited before the account existed, then added directly: the share replaces the invitation.
    const first = await invite();
    await share(owner.token, id, { emails: [person.email], role: "viewer" }).expect(201);
    expect(await prisma.collectionInvitation.count({ where: { collectionId: id } })).toBe(0);
    await accept(person.token, first).expect(404);
    // An invitation still open when the person is removed goes with them.
    const second = await invite();
    await as(owner.token).delete(`/api/v1/collections/${id}/shares/${person.id}`).expect(200);
    expect(await prisma.collectionInvitation.count({ where: { collectionId: id } })).toBe(0);
    await accept(person.token, second).expect(404);
    expect((await list(owner.token, id)).people).toEqual([]);
  });

  it("refreshes an invitation when the address is invited again, and invalidates the old token", async () => {
    const owner = await account("inv-again-owner", true);
    const invitee = address("inv-again");
    const id = await create(owner.token);
    await share(owner.token, id, { emails: [invitee] }).expect(201);
    const first = await invitationOf(id, invitee);
    const oldToken = await tokenFor(first.id);
    await prisma.collectionInvitation.update({
      where: { id: first.id },
      data: { expiresAt: new Date(Date.now() + 86_400_000) },
    });
    const again = await share(owner.token, id, {
      emails: [invitee],
      role: "contributor",
    }).expect(201);
    expect(again.body.data).toEqual({ collectionId: id, added: [], invited: [invitee] });
    const refreshed = await invitationOf(id, invitee);
    expect(refreshed.id).toBe(first.id);
    expect(refreshed.role).toBe("contributor");
    expect(refreshed.tokenHash).not.toBe(first.tokenHash);
    expect(refreshed.expiresAt.getTime() - Date.now()).toBeGreaterThan(6 * 86_400_000);
    // The first email is withdrawn; the new one carries the new token.
    expect((await mail(`collection-invitation:${first.id}`)).map((row) => row.state)).toEqual([
      "cancelled",
      "pending",
    ]);
    const newToken = await tokenFor(first.id);
    expect(newToken).not.toBe(oldToken);
    const person = await login(invitee);
    expect((await accept(person.token, oldToken).expect(404)).body.error.code).toBe("not_found");
    await accept(person.token, newToken).expect(201);
    expect((await list(owner.token, id)).people.map((p) => p.role)).toEqual(["contributor"]);
  });

  it("changes and removes an invitation, and changes a share's role", async () => {
    const owner = await account("inv-edit-owner", true);
    const friend = await account("inv-edit-friend");
    const invitee = address("inv-edit");
    const id = await create(owner.token);
    await share(owner.token, id, { emails: [friend.email, invitee] }).expect(201);
    const invitation = await invitationOf(id, invitee);
    const changed = await as(owner.token)
      .patch(`/api/v1/collections/${id}/invitations/${invitation.id}`, { role: "contributor" })
      .expect(200);
    expect(changed.body.data).toEqual({
      collectionId: id,
      invitationId: invitation.id,
      role: "contributor",
    });
    expect((await list(owner.token, id)).invitations.map((i) => i.role)).toEqual(["contributor"]);
    await as(owner.token)
      .patch(`/api/v1/collections/${id}/invitations/${randomUUID()}`, { role: "viewer" })
      .expect(404);
    await as(owner.token)
      .patch(`/api/v1/collections/${id}/invitations/${invitation.id}`, { role: "owner" })
      .expect(400);
    // A share's role changes in place; someone not shared with answers not found.
    const role = await as(owner.token)
      .patch(`/api/v1/collections/${id}/shares/${friend.id}`, { role: "contributor" })
      .expect(200);
    expect(role.body.data).toEqual({ collectionId: id, userId: friend.id, role: "contributor" });
    expect((await list(owner.token, id)).people.map((p) => p.role)).toEqual(["contributor"]);
    await as(owner.token)
      .patch(`/api/v1/collections/${id}/shares/${randomUUID()}`, { role: "viewer" })
      .expect(404);
    const granted = await prisma.auditLog.findFirstOrThrow({
      where: { collectionId: id, action: "share.granted", targetUserId: friend.id },
      orderBy: { createdAt: "desc" },
    });
    expect(granted).toMatchObject({
      beforeState: "direct_viewer",
      afterState: "direct_contributor",
      outcome: "success",
    });
    // Removing an unknown invitation answers not found and records nothing.
    const revokedBefore = await prisma.auditLog.count({
      where: { collectionId: id, action: "share.invitation_revoked" },
    });
    await as(owner.token)
      .delete(`/api/v1/collections/${id}/invitations/${randomUUID()}`)
      .expect(404);
    expect(
      await prisma.auditLog.count({
        where: { collectionId: id, action: "share.invitation_revoked" },
      }),
    ).toBe(revokedBefore);
    // Removing the invitation withdraws it; its token no longer works.
    const token = await tokenFor(invitation.id);
    await as(owner.token)
      .delete(`/api/v1/collections/${id}/invitations/${invitation.id}`)
      .expect(200);
    expect((await list(owner.token, id)).invitations).toEqual([]);
    const person = await login(invitee);
    expect((await accept(person.token, token).expect(404)).body.error.code).toBe("not_found");
    const actions = (
      await prisma.auditLog.findMany({ where: { collectionId: id }, select: { action: true } })
    ).map((row) => row.action);
    expect(actions).toContain("share.invitation_changed");
    expect(actions).toContain("share.invitation_revoked");
    const stored = JSON.stringify(await prisma.auditLog.findMany({ where: { collectionId: id } }));
    expect(stored).not.toContain(invitee);
  });

  it("accepts one token once when two accepts race: one share, never a server error", async () => {
    const owner = await account("inv-race-owner", true);
    const invitee = address("inv-race");
    const id = await create(owner.token);
    await share(owner.token, id, { emails: [invitee] }).expect(201);
    const token = await tokenFor((await invitationOf(id, invitee)).id);
    const person = await login(invitee);
    const answers = await Promise.all(Array.from({ length: 4 }, () => accept(person.token, token)));
    for (const answer of answers) expect([200, 201, 404]).toContain(answer.status);
    expect(answers.some((answer) => answer.status < 300)).toBe(true);
    expect(await prisma.collectionShare.count({ where: { collectionId: id } })).toBe(1);
    expect(await prisma.collectionInvitation.count({ where: { collectionId: id } })).toBe(0);
  });

  it("cancels an invitation's unsent email when it is withdrawn, and replaces it on a role change", async () => {
    const owner = await account("inv-cancel-owner", true);
    const id = await create(owner.token);
    const pendingFor = async (invitationId: string) =>
      (await mail(`collection-invitation:${invitationId}`)).map((row) => row.state);
    // Removing the invitation cancels its queued email.
    const removed = address("inv-cancel-removed");
    await share(owner.token, id, { emails: [removed] }).expect(201);
    const first = await invitationOf(id, removed);
    expect(await pendingFor(first.id)).toEqual(["pending"]);
    await as(owner.token).delete(`/api/v1/collections/${id}/invitations/${first.id}`).expect(200);
    expect(await pendingFor(first.id)).toEqual(["cancelled"]);
    // A role change cancels the queued email (it names the old role) and queues one with the new
    // role, whose token works; the old one doesn't.
    const changed = address("inv-cancel-changed");
    await share(owner.token, id, { emails: [changed] }).expect(201);
    const second = await invitationOf(id, changed);
    const oldToken = await tokenFor(second.id);
    await as(owner.token)
      .patch(`/api/v1/collections/${id}/invitations/${second.id}`, { role: "contributor" })
      .expect(200);
    expect(await pendingFor(second.id)).toEqual(["cancelled", "pending"]);
    const newToken = await tokenFor(second.id);
    const pending = (await mail(`collection-invitation:${second.id}`)).at(-1);
    expect(unseal(pending?.payload as string, emailConfig().secret).text).toContain(
      "invited you to add to a collection",
    );
    const person = await login(changed);
    await accept(person.token, oldToken).expect(404);
    await accept(person.token, newToken).expect((response) => expect(response.status).toBe(201));
    expect(
      (
        await prisma.collectionShare.findUniqueOrThrow({
          where: { collectionId_userId: { collectionId: id, userId: person.id } },
        })
      ).role,
    ).toBe("contributor");
    // Removing a person whose address also holds an open invitation cancels its queued email.
    const friend = await account("inv-cancel-friend");
    await share(owner.token, id, { emails: [friend.email] }).expect(201);
    const leftover = await prisma.collectionInvitation.create({
      data: {
        collectionId: id,
        email: friend.email,
        role: "viewer",
        invitedById: owner.id,
        tokenHash: createHash("sha256").update(randomUUID()).digest("hex"),
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const queued = await prisma.emailOutbox.create({
      data: {
        challengeKey: emailKey(
          emailConfig().secret,
          "challenge",
          `collection-invitation:${leftover.id}`,
        ),
        recipientKey: recipient(friend.email),
        payload: "sealed",
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    await as(owner.token).delete(`/api/v1/collections/${id}/shares/${friend.id}`).expect(200);
    expect((await prisma.emailOutbox.findUniqueOrThrow({ where: { id: queued.id } })).state).toBe(
      "cancelled",
    );
  });

  it("shares a premium private collection with any number of people, invitations included", async () => {
    const owner = await account("inv-many-owner", true);
    const people = await Promise.all(["one", "two", "three"].map((n) => account(`inv-many-${n}`)));
    const room = await create(owner.token);
    await share(owner.token, room, {
      emails: [...people.map((p) => p.email), address("inv-many-new")],
    }).expect(201);
    await share(owner.token, room, { emails: [address("inv-many-more")] }).expect(201);
    expect(await prisma.collectionShare.count({ where: { collectionId: room } })).toBe(3);
    expect(await prisma.collectionInvitation.count({ where: { collectionId: room } })).toBe(2);
    // A crowded link-only collection can be made private too.
    const link = await create(owner.token, "link");
    await share(owner.token, link, { emails: people.map((p) => p.email) }).expect(201);
    await setVisibility(app.getHttpServer(), owner.token, link, "private");
  });

  it("refuses to add people to a held collection", async () => {
    const owner = await account("inv-held-owner", true);
    const id = await create(owner.token, "public");
    await prisma.collectionHold.create({
      data: {
        collectionId: id,
        reason: "legal",
        actorUserId: owner.id,
        title: "Held collection",
        hubHandle: "held-hub",
        links: 0,
      },
    });
    const held = await share(owner.token, id, { emails: [address("inv-held")] }).expect(403);
    expect(held.body.error.code).toBe("collection_held");
    expect(await prisma.collectionInvitation.count({ where: { collectionId: id } })).toBe(0);
  });

  it("refuses to accept an invitation to a held collection, and keeps the invitation", async () => {
    const owner = await account("inv-held-accept-owner", true);
    const invitee = address("inv-held-accept");
    const id = await create(owner.token);
    await share(owner.token, id, { emails: [invitee] }).expect(201);
    const invitation = await invitationOf(id, invitee);
    const token = await tokenFor(invitation.id);
    await prisma.collectionHold.create({
      data: {
        collectionId: id,
        reason: "legal",
        actorUserId: owner.id,
        title: "Held collection",
        hubHandle: "held-hub",
        links: 0,
      },
    });
    const person = await login(invitee);
    const held = await accept(person.token, token).expect(403);
    expect(held.body.error.code).toBe("collection_held");
    expect(await prisma.collectionShare.count({ where: { collectionId: id } })).toBe(0);
    expect(await prisma.collectionInvitation.count({ where: { id: invitation.id } })).toBe(1);
    // Changing a role stays allowed under a hold: it adds nobody.
    await as(owner.token)
      .patch(`/api/v1/collections/${id}/invitations/${invitation.id}`, { role: "contributor" })
      .expect(200);
  });

  it("forbids every sharing route to anyone but the owner", async () => {
    const owner = await account("inv-403-owner", true);
    const contributor = await account("inv-403-contributor");
    const invitee = address("inv-403");
    const id = await create(owner.token);
    await share(owner.token, id, {
      emails: [contributor.email, invitee],
      role: "contributor",
    }).expect(201);
    const invitation = await invitationOf(id, invitee);
    const them = as(contributor.token);
    const base = `/api/v1/collections/${id}`;
    await them.post(`${base}/shares`, { emails: [address("inv-403-x")] }).expect(403);
    await them.get(`${base}/shares`).expect(403);
    await them.patch(`${base}/shares/${contributor.id}`, { role: "viewer" }).expect(403);
    await them.delete(`${base}/shares/${contributor.id}`).expect(403);
    await them.patch(`${base}/invitations/${invitation.id}`, { role: "viewer" }).expect(403);
    await them.delete(`${base}/invitations/${invitation.id}`).expect(403);
    const after = await list(owner.token, id);
    expect(after.people.map((p) => p.role)).toEqual(["contributor"]);
    expect(after.invitations.map((i) => i.role)).toEqual(["contributor"]);
  });

  it("validates the request: a long message, too many or no addresses", async () => {
    const owner = await account("inv-400-owner", true);
    const id = await create(owner.token, "public");
    await share(owner.token, id, {
      emails: [address("inv-400")],
      message: "m".repeat(1001),
    }).expect(400);
    await share(owner.token, id, {
      emails: Array.from({ length: 21 }, (_, i) => address(`inv-400-${i}`)),
    }).expect(400);
    await share(owner.token, id, { emails: [] }).expect(400);
    await share(owner.token, id, { emails: ["not-an-address"] }).expect(400);
    await share(owner.token, id, { email: address("inv-400-old") }).expect(400);
    expect(await prisma.collectionInvitation.count({ where: { collectionId: id } })).toBe(0);
    // The limits themselves pass validation: 20 addresses reach the daily email allowance (429),
    // and a 1000-character message is accepted.
    const many = await share(owner.token, id, {
      emails: Array.from({ length: 20 }, (_, i) => address(`inv-ok-${i}`)),
    }).expect(429);
    expect(many.body.error.code).toBe("invitation_limit");
    await share(owner.token, id, {
      emails: [address("inv-ok-message")],
      message: "m".repeat(1000),
    }).expect(201);
    expect(await prisma.collectionInvitation.count({ where: { collectionId: id } })).toBe(1);
  });

  describe("daily invitation emails", () => {
    const today = () => new Date().toISOString().slice(0, 10);
    const budgetKey = (userId: string, day = today()) =>
      requestBudgetKey("invitation-emails", `${userId}:${day}`, serverSecret()).slice(0, 80);
    const budget = (userId: string, day = today()) =>
      prisma.requestBudget.findUnique({ where: { key: budgetKey(userId, day) } });

    it("sends 10 a day and refuses the 11th; free re-adds and the owner's address count nothing", async () => {
      const owner = await account("inv-budget-owner", true);
      const friend = await account("inv-budget-friend");
      const id = await create(owner.token, "public");
      // 1 for the account, 8 invitations: 9.
      await share(owner.token, id, {
        emails: [friend.email, ...Array.from({ length: 8 }, (_, i) => address(`inv-b-${i}`))],
      }).expect(201);
      expect((await budget(owner.id))?.count).toBe(9);
      // The same role again and the owner's own address are free.
      await share(owner.token, id, { emails: [friend.email, owner.email] }).expect(201);
      expect((await budget(owner.id))?.count).toBe(9);
      // A role change is an email: the 10th goes through.
      await share(owner.token, id, { emails: [friend.email], role: "contributor" }).expect(201);
      expect((await budget(owner.id))?.count).toBe(10);
      const eleventh = address("inv-b-11");
      const refused = await share(owner.token, id, { emails: [eleventh] }).expect(429);
      expect(refused.body.error.code).toBe("invitation_limit");
      expect(
        await prisma.collectionInvitation.count({ where: { collectionId: id, email: eleventh } }),
      ).toBe(0);
      expect(await prisma.emailOutbox.count({ where: { recipientKey: recipient(eleventh) } })).toBe(
        0,
      );
      // A refused batch counts nothing.
      expect((await budget(owner.id))?.count).toBe(10);
      // Free requests still go through at the limit.
      await share(owner.token, id, { emails: [friend.email], role: "contributor" }).expect(201);
    });

    it("rolls a refused batch back whole: no shares, invitations or emails", async () => {
      const owner = await account("inv-batch-owner", true);
      const [one, two] = await Promise.all([account("inv-batch-one"), account("inv-batch-two")]);
      const id = await create(owner.token, "public");
      await share(owner.token, id, {
        emails: Array.from({ length: 8 }, (_, i) => address(`inv-r-${i}`)),
      }).expect(201);
      // 8 spent; this batch of 3 (2 accounts, 1 address) would make 11.
      const newcomer = address("inv-r-new");
      const refused = await share(owner.token, id, {
        emails: [one.email, two.email, newcomer],
      }).expect(429);
      expect(refused.body.error.code).toBe("invitation_limit");
      expect(await prisma.collectionShare.count({ where: { collectionId: id } })).toBe(0);
      expect(await prisma.collectionInvitation.count({ where: { collectionId: id } })).toBe(8);
      expect(
        await prisma.collectionInvitation.count({ where: { collectionId: id, email: newcomer } }),
      ).toBe(0);
      for (const person of [one, two])
        expect(await mail(`collection-share:${id}:${person.id}`)).toEqual([]);
      expect(await prisma.emailOutbox.count({ where: { recipientKey: recipient(newcomer) } })).toBe(
        0,
      );
      expect((await budget(owner.id))?.count).toBe(8);
      // Two still fit.
      await share(owner.token, id, { emails: [one.email, two.email] }).expect(201);
      expect((await budget(owner.id))?.count).toBe(10);
    });

    it("counts by the UTC day: tomorrow, as the popup says, starts afresh", async () => {
      const owner = await account("inv-window-owner", true);
      const id = await create(owner.token, "public");
      await share(owner.token, id, {
        emails: Array.from({ length: 10 }, (_, i) => address(`inv-w-${i}`)),
      }).expect(201);
      await share(owner.token, id, { emails: [address("inv-w-late")] }).expect(429);
      // The day's counter lasts until the end of the next UTC day.
      const midnight = new Date(`${today()}T00:00:00.000Z`).getTime();
      expect((await budget(owner.id))?.expiresAt.getTime()).toBe(midnight + 2 * 86_400_000);
      // Make today's spending yesterday's: the new UTC day has its own counter.
      const yesterday = new Date(midnight - 86_400_000).toISOString().slice(0, 10);
      await prisma.requestBudget.update({
        where: { key: budgetKey(owner.id) },
        data: { key: budgetKey(owner.id, yesterday) },
      });
      await share(owner.token, id, { emails: [address("inv-w-next")] }).expect(201);
      expect((await budget(owner.id))?.count).toBe(1);
      expect((await budget(owner.id, yesterday))?.count).toBe(10);
    });
  });
});
