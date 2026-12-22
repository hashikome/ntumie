import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { randomBytes } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { transferAdmin } from "../src/operations/admin-transfer";
import { invitationDigest } from "../src/operations/invitations";
import { officialGuides, officialIds } from "../src/operations/official-guides";
import { ensureOfficialHub } from "../src/operations/official-hub";
import { acceptTeamInvitation } from "../src/operations/team-invitations";
import { joinTeam } from "./fixtures/operator";
import { signIn, signInHubOwner, withSession } from "./fixtures/sign-in";

// The ntumie. hub goes with the admin role: made for the admin when missing, and moved with the
// role by transfer-admin, at the server only.
describe("the ntumie. hub and the admin role", () => {
  let app: INestApplication, prisma: PrismaService;
  let adminId: string;
  const origin = "https://ntumie.link";
  const person = (name: string) =>
    signIn(app.getHttpServer(), { email: `${name}-${crypto.randomUUID()}@example.com`, name });
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    await prisma.requestBudget.deleteMany();
    // Earlier files may have made it; start from none, and no admin.
    // Items first: the tag triggers can't follow a cascade from the hub.
    await prisma.resource.deleteMany({ where: { collection: { hubId: officialIds.hub } } });
    await prisma.collection.deleteMany({ where: { hubId: officialIds.hub } });
    await prisma.hub.deleteMany({ where: { id: officialIds.hub } });
    await prisma.hubHandleReservation.deleteMany({ where: { handle: "ntumie" } });
    await prisma.teamMember.deleteMany({ where: { role: "admin" } });
  });
  afterAll(async () => {
    await app.close();
  });

  it("waits for an admin, and skips a handle someone else holds", async () => {
    expect(await ensureOfficialHub(prisma, origin)).toBe("no_admin");
    const status = await request(app.getHttpServer()).get("/api/v1/status").expect(200);
    expect(status.body.data).toMatchObject({
      admin: "missing",
      adminHint: "no admin: run bootstrap-admin EMAIL",
    });
    adminId = (await person("admin")).id;
    await joinTeam(prisma, adminId, "admin");
    expect((await request(app.getHttpServer()).get("/api/v1/status")).body.data.admin).toBe(
      "present",
    );
    // A handle reserved by a hub that's gone (even an earlier official one) isn't taken back.
    const reservation = await prisma.hubHandleReservation.create({
      data: { handle: "ntumie", hubId: crypto.randomUUID() },
    });
    expect(await ensureOfficialHub(prisma, origin)).toBe("conflict");
    await prisma.hubHandleReservation.delete({ where: { id: reservation.id } });
    expect(await prisma.hub.count({ where: { id: officialIds.hub } })).toBe(0);
  });

  it("makes the hub and five guides once for the admin, however often it starts", async () => {
    const runs = await Promise.all([
      ensureOfficialHub(prisma, origin),
      ensureOfficialHub(prisma, origin),
    ]);
    expect(runs.sort()).toEqual(["created", "present"]);
    expect(await ensureOfficialHub(prisma, origin)).toBe("present");
    const hub = await prisma.hub.findUniqueOrThrow({ where: { id: officialIds.hub } });
    expect([hub.handle, hub.ownerUserId]).toEqual(["ntumie", adminId]);
    const guides = await prisma.collection.findMany({
      where: { hubId: officialIds.hub },
      include: { resources: { orderBy: { position: "asc" } } },
      orderBy: { id: "asc" },
    });
    expect(guides.map((g) => g.title)).toEqual(officialGuides.map((g) => g.title));
    expect(guides.every((g) => g.visibility === "public" && g.creatorUserId === adminId)).toBe(
      true,
    );
    // Published as they are made: a later edit tells no subscriber they're new.
    expect(guides.every((g) => g.publishedAt !== null)).toBe(true);
    const first = guides[0].resources;
    expect(first[0]).toMatchObject({ kind: "heading", titleOverride: "Your first collection" });
    expect(first[1]).toMatchObject({
      kind: "external_link",
      url: "https://ntumie.link/help/start",
      titleOverride: "Start a collection",
      note: "Start with the link you'd send a friend first.",
    });
    const meta = await prisma.linkMetadata.findUniqueOrThrow({
      where: { url: "https://ntumie.link/help/start" },
    });
    expect(meta).toMatchObject({ state: "ready", siteName: "Ntumie Help" });
  });

  it("moves the role and the hub to someone on the team whose sign-in is set up", async () => {
    const refused = (email: string, reason: RegExp) =>
      expect(transferAdmin(prisma, email, "ops@server")).rejects.toThrow(reason);
    await refused(`nobody-${crypto.randomUUID()}@example.com`, /No account uses/);
    const outsider = await person("outsider");
    await refused(outsider.email as string, /isn't on the team/);
    const gone = await person("gone");
    await joinTeam(prisma, gone.id, "moderator");
    await prisma.user.update({ where: { id: gone.id }, data: { accountState: "suspended" } });
    await refused(gone.email as string, /isn't active/);
    const next = await person("next");
    await joinTeam(prisma, next.id, "manager");
    const { authSubject } = await prisma.user.findUniqueOrThrow({ where: { id: next.id } });
    await prisma.user.update({ where: { id: next.id }, data: { authSubject: null } });
    // No sign-in set up yet: refused.
    await refused(next.email as string, /hasn't set up their sign-in/);
    await prisma.user.update({ where: { id: next.id }, data: { authSubject } });
    await prisma.hubMember.create({
      data: { hubId: officialIds.hub, userId: next.id, role: "editor" },
    });
    // Invitations the admin sent: a manager's and a moderator's.
    const token = randomBytes(32).toString("base64url");
    const invitee = await person("invited-manager");
    const managerInvite = (
      await prisma.serviceInvitation.create({
        data: {
          role: "manager",
          email: (invitee.email as string).toLowerCase(),
          invitedById: adminId,
          tokenHash: invitationDigest(token),
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      })
    ).id;
    // The next admin subscribed to the ntumie. hub; owning it ends that.
    await prisma.hubSubscription.create({ data: { hubId: officialIds.hub, userId: next.id } });
    const before = await prisma.userSession.count({ where: { userId: adminId } });
    expect(before).toBeGreaterThan(0);
    expect(await transferAdmin(prisma, next.email as string, "ops@server")).toEqual({
      from: adminId,
      to: next.id,
    });
    expect(await prisma.teamMember.findUnique({ where: { userId: next.id } })).toMatchObject({
      role: "admin",
    });
    // The old admin stays on the team as a manager, signed out everywhere.
    expect(await prisma.teamMember.findUnique({ where: { userId: adminId } })).toMatchObject({
      role: "manager",
    });
    expect(await prisma.userSession.count({ where: { userId: adminId } })).toBe(0);
    expect(
      await prisma.hubSubscription.count({ where: { hubId: officialIds.hub, userId: next.id } }),
    ).toBe(0);
    // The manager's invitation they sent as the admin still stands, and is accepted.
    expect(await acceptTeamInvitation(prisma, invitee.id, token)).toMatchObject({
      role: "manager",
    });
    expect(
      (await prisma.serviceInvitation.findUniqueOrThrow({ where: { id: managerInvite } })).state,
    ).toBe("accepted");
    const hub = await prisma.hub.findUniqueOrThrow({ where: { id: officialIds.hub } });
    expect(hub.ownerUserId).toBe(next.id);
    expect(await prisma.hubMember.count({ where: { hubId: hub.id, userId: next.id } })).toBe(0);
    expect(
      await prisma.auditLog.findFirst({
        where: { action: "admin.transferred", targetUserId: next.id },
        select: { actorKind: true, authority: true, beforeState: true, afterState: true },
      }),
    ).toEqual({
      actorKind: "deployment",
      authority: "ops@server",
      beforeState: adminId,
      afterState: next.id,
    });
    // Already the admin: nothing changes.
    expect(await transferAdmin(prisma, next.email as string, "ops@server")).toBeNull();
    adminId = next.id;
    // With no admin at all, it refuses and points at bootstrap-admin; nothing moves.
    await prisma.teamMember.update({ where: { userId: next.id }, data: { role: "manager" } });
    await refused(next.email as string, /no admin yet: run bootstrap-admin/);
    await prisma.teamMember.update({ where: { userId: next.id }, data: { role: "admin" } });
  });

  it("keeps an edited guide as the admin left it", async () => {
    const [guide] = officialGuides;
    await prisma.collection.update({ where: { id: guide.id }, data: { title: "Start here" } });
    expect(await ensureOfficialHub(prisma, origin)).toBe("present");
    expect((await prisma.collection.findUniqueOrThrow({ where: { id: guide.id } })).title).toBe(
      "Start here",
    );
  });

  it("reserves ntumie for everyone else's username and hub handle", async () => {
    const r = await signInHubOwner(app.getHttpServer(), {
      email: `someone-${crypto.randomUUID()}@example.com`,
      name: "Someone",
    });
    const token = r.token as string;
    const { currentHubId } = (
      await request(app.getHttpServer()).get("/api/v1/session").set(withSession(token)).expect(200)
    ).body.data;
    for (const username of ["ntumie", "ntu-mie"]) {
      const res = await request(app.getHttpServer())
        .patch("/api/v1/profile")
        .set(withSession(token))
        .send({ username });
      expect(res.body.error?.code, username).toBe("username_reserved");
    }
    const handle = await request(app.getHttpServer())
      .get(`/api/v1/hubs/${currentHubId}/handle-availability?handle=ntumie`)
      .set(withSession(token))
      .expect(200);
    expect(handle.body.data.status).toBe("reserved");
  });
});
