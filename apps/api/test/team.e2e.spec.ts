import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { TeamRole, TeamView } from "@ntumie/types";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { RequestBudgetMaintenance } from "../src/common/request-budget-maintenance";
import { PrismaService } from "../src/database/prisma.service";
import { joinTeam } from "./fixtures/operator";
import { signIn, withSession } from "./fixtures/sign-in";

type Member = { id: string; token: string };

// Manage › Team by rank: admins and managers read it; an admin invites managers and moderators, a
// manager moderators; each acts only below their own role; only the admin changes a role. Every
// refusal is audited, and nobody acts on themselves.
describe("team", () => {
  let app: INestApplication, prisma: PrismaService;
  const server = () => app.getHttpServer();
  const member = async (role: TeamRole | null, name: string): Promise<Member> => {
    const signedIn = await signIn(
      server(),
      { email: `${name}-${randomUUID()}@example.com`, name: `${name} Person` },
      { authenticator: true },
    );
    if (role) await joinTeam(prisma, signedIn.id, role);
    return { id: signedIn.id, token: signedIn.token };
  };
  const as = (who: Member) => ({
    get: (path: string) => request(server()).get(path).set(withSession(who.token)),
    post: (path: string, body: object) =>
      request(server())
        .post(path)
        .set(withSession(who.token))
        .send({ operationId: randomUUID(), ...body }),
    patch: (path: string, body: object) =>
      request(server())
        .patch(path)
        .set(withSession(who.token))
        .send({ operationId: randomUUID(), ...body }),
  });
  const version = async (userId: string) =>
    (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).operationsVersion;
  const refusals = (userId: string) =>
    prisma.auditLog.count({
      where: { actorUserId: userId, action: { in: ["access.denied", "action.denied"] } },
    });
  const team = "/api/v1/operations/team";

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    await prisma.requestBudget.deleteMany();
  });
  afterAll(async () => {
    await app.close();
  });
  // Each case signs several people in; sign-ins have a budget per address range.
  beforeEach(async () => {
    await prisma.requestBudget.deleteMany();
  });

  it("lets admins and managers read Team, with each row's actions by rank", async () => {
    const admin = await member("admin", "admin");
    const manager = await member("manager", "manager");
    const moderator = await member("moderator", "moderator");
    const outsider = await member(null, "outsider");

    for (const who of [moderator, outsider]) {
      const before = await refusals(who.id);
      await as(who).get(team).expect(403);
      expect(await refusals(who.id)).toBe(before + 1);
    }

    const byAdmin = (await as(admin).get(team).expect(200)).body.data as TeamView;
    expect(byAdmin.role).toBe("admin");
    const row = (view: TeamView, id: string) => view.people.find((p) => p.userId === id);
    expect(row(byAdmin, admin.id)?.actions).toEqual([]);
    expect(row(byAdmin, manager.id)?.actions).toEqual(["role", "remove"]);
    expect(row(byAdmin, moderator.id)?.actions).toEqual(["role", "remove"]);
    // The admin comes first, then managers, then moderators.
    expect(byAdmin.people[0].role).toBe("admin");

    const byManager = (await as(manager).get(team).expect(200)).body.data as TeamView;
    expect(row(byManager, admin.id)?.actions).toEqual([]);
    expect(row(byManager, manager.id)?.actions).toEqual([]);
    expect(row(byManager, moderator.id)?.actions).toEqual(["remove"]);
  });

  it("invites by rank and says when an address is already on the team or invited", async () => {
    const admin = await member("admin", "admin");
    const manager = await member("manager", "manager");
    const moderator = await member("moderator", "moderator");
    const fresh = () => `invitee-${randomUUID()}@example.com`;

    await as(admin).post(`${team}/invitations`, { email: fresh(), role: "manager" }).expect(201);
    const sent = fresh();
    const byManager = await as(manager)
      .post(`${team}/invitations`, { email: sent, role: "moderator" })
      .expect(201);

    const before = await refusals(manager.id);
    await as(manager).post(`${team}/invitations`, { email: fresh(), role: "manager" }).expect(403);
    expect(await refusals(manager.id)).toBe(before + 1);
    await as(moderator)
      .post(`${team}/invitations`, { email: fresh(), role: "moderator" })
      .expect(403);
    // Nobody is made the admin here.
    await as(admin).post(`${team}/invitations`, { email: fresh(), role: "admin" }).expect(400);

    const again = await as(admin)
      .post(`${team}/invitations`, { email: sent, role: "moderator" })
      .expect(409);
    expect(again.body.error.code).toBe("already_invited");
    const onTeam = await prisma.user.findUniqueOrThrow({ where: { id: moderator.id } });
    const already = await as(admin)
      .post(`${team}/invitations`, { email: onTeam.email, role: "manager" })
      .expect(409);
    expect(already.body.error.code).toBe("already_on_team");

    // The manager's invitation: its sender, and the admin above it, resend it; listed for both.
    const invitation = byManager.body.data as { id: string; version: number };
    const view = (await as(admin).get(team).expect(200)).body.data as TeamView;
    expect(view.invitations.find((v) => v.id === invitation.id)?.actions).toEqual([
      "resend",
      "revoke",
    ]);
    await as(admin)
      .post(`${team}/invitations/${invitation.id}`, { action: "resend", version: 1 })
      .expect(201);
    await as(manager)
      .post(`${team}/invitations/${invitation.id}`, { action: "cancel", version: 2 })
      .expect(201);
    // Revoked, it stays listed (30 days) with Resend only, and isn't revoked twice.
    const listed = (await as(admin).get(team).expect(200)).body.data as TeamView;
    const revoked = listed.invitations.find((v) => v.id === invitation.id);
    expect([revoked?.state, revoked?.actions]).toEqual(["revoked", ["resend"]]);
    expect(revoked?.revokedAt).not.toBeNull();
    await as(manager)
      .post(`${team}/invitations/${invitation.id}`, { action: "cancel", version: 3 })
      .expect(404);
    // Sent again, it waits once more.
    await as(manager)
      .post(`${team}/invitations/${invitation.id}`, { action: "resend", version: 3 })
      .expect(201);
    const resent = ((await as(admin).get(team).expect(200)).body.data as TeamView).invitations;
    expect(resent.find((v) => v.id === invitation.id)?.state).toBe("waiting");
    // 30 days after a revoke it leaves the list; a new invitation to the address replaces it.
    await as(manager)
      .post(`${team}/invitations/${invitation.id}`, { action: "cancel", version: 4 })
      .expect(201);
    await prisma.serviceInvitation.update({
      where: { id: invitation.id },
      data: { revokedAt: new Date(Date.now() - 31 * 86_400_000) },
    });
    const gone = ((await as(admin).get(team).expect(200)).body.data as TeamView).invitations;
    expect(gone.some((v) => v.id === invitation.id)).toBe(false);
    // Then the sweep deletes it, with the address it was sent to.
    await app.get(RequestBudgetMaintenance).prune();
    expect(await prisma.serviceInvitation.count({ where: { id: invitation.id } })).toBe(0);
  });

  it("lets only the admin change a role, between Moderator and Manager", async () => {
    const admin = await member("admin", "admin");
    const manager = await member("manager", "manager");
    const moderator = await member("moderator", "moderator");

    await as(manager)
      .patch(`${team}/${moderator.id}`, { role: "manager", version: await version(moderator.id) })
      .expect(403);
    await as(admin)
      .patch(`${team}/${admin.id}`, { role: "manager", version: await version(admin.id) })
      .expect(403);

    // A manager demoted keeps the moderators' invitations they sent; an offer made to them goes,
    // so it can't bring back the role they lost.
    const sent = await as(manager)
      .post(`${team}/invitations`, { email: `m-${randomUUID()}@example.com`, role: "moderator" })
      .expect(201);
    const { email: managerEmail } = await prisma.user.findUniqueOrThrow({
      where: { id: manager.id },
    });
    const offered = await prisma.serviceInvitation.create({
      data: {
        role: "manager",
        email: managerEmail.toLowerCase(),
        invitedById: admin.id,
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    await as(admin)
      .patch(`${team}/${manager.id}`, { role: "moderator", version: await version(manager.id) })
      .expect(200);
    expect(
      (await prisma.teamMember.findUniqueOrThrow({ where: { userId: manager.id } })).role,
    ).toBe("moderator");
    expect(
      (await prisma.serviceInvitation.findUniqueOrThrow({ where: { id: sent.body.data.id } }))
        .state,
    ).toBe("pending");
    expect(
      (await prisma.serviceInvitation.findUniqueOrThrow({ where: { id: offered.id } })).state,
    ).toBe("cancelled");
    // A stale version is refused.
    await as(admin).patch(`${team}/${moderator.id}`, { role: "manager", version: 0 }).expect(409);
  });

  it("removes only below the reader's role, never themselves, and keeps the reason", async () => {
    const admin = await member("admin", "admin");
    const manager = await member("manager", "manager");
    const peer = await member("manager", "peer");
    const moderator = await member("moderator", "moderator");
    const remove = async (
      who: Member,
      target: Member,
      status: number,
      reason = "No longer on the rota",
    ) => {
      const v = await version(target.id);
      await as(who).post(`${team}/${target.id}/remove`, { version: v, reason }).expect(status);
    };

    await remove(manager, peer, 403);
    await remove(manager, admin, 403);
    await remove(manager, manager, 403);
    await remove(admin, admin, 403);
    await remove(admin, moderator, 400, "   ");

    // Removing someone from the team never touches their account: they stay a reader, even
    // with no hub of their own, and stay signed in.
    await remove(manager, moderator, 201);
    expect(await prisma.teamMember.count({ where: { userId: moderator.id } })).toBe(0);
    const kept = await prisma.user.findUniqueOrThrow({ where: { id: moderator.id } });
    expect(kept).toMatchObject({ accountState: "active", deletionScheduledFor: null });
    expect(await prisma.userSession.count({ where: { userId: moderator.id } })).toBeGreaterThan(0);
    expect(
      await prisma.auditLog.findFirstOrThrow({
        where: { action: "team.remove", targetUserId: moderator.id },
        select: { reason: true, actorUserId: true },
      }),
    ).toEqual({ reason: "No longer on the rota", actorUserId: manager.id });

    // Removed, Team is no longer theirs.
    await remove(admin, peer, 201);
    await as(peer).get(team).expect(403);
  });
});
