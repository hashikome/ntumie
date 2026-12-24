import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { emailConfig } from "../src/email/config";
import { unseal } from "../src/email/outbox";
import { prepareAdminInvitation, queueInvitation } from "../src/operations/invitations";
import { joinTeam } from "./fixtures/operator";
import { signIn, withSession } from "./fixtures/sign-in";

// The team's invitations (slice 4): an admin's to a moderator and the admin's own startup one, each
// read by the card at `/invitations/accept` and accepted by the invited address's own session.
describe("team invitations", () => {
  let app: INestApplication, prisma: PrismaService;
  const server = () => app.getHttpServer();
  const address = (name: string) => `${name}-${randomUUID()}@example.com`;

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

  // The token travels only in the email's link.
  const tokenOf = async (invitationId: string) => {
    const row = await prisma.serviceInvitation.findUniqueOrThrow({ where: { id: invitationId } });
    if (!row.deliveryId) throw new Error("No email queued");
    const outbox = await prisma.emailOutbox.findUniqueOrThrow({ where: { id: row.deliveryId } });
    const mail = unseal(outbox.payload as string, emailConfig().secret);
    const token = mail.text.match(/\/invitations\/accept#token=([A-Za-z0-9_-]{43})/)?.[1];
    if (!token) throw new Error("Missing invitation token in the email");
    return { token, mail };
  };
  const preview = (token: string) =>
    request(server()).post("/api/v1/invitations/preview").send({ token });
  const accept = (session: string | null, token: string) => {
    const call = request(server()).post("/api/v1/invitations/team/accept");
    return (session ? call.set(withSession(session)) : call).send({ token });
  };
  const admin = async () => {
    const user = await prisma.user.create({
      data: {
        name: "Neema",
        username: `n${randomUUID().slice(0, 12).replaceAll("-", "")}`,
        email: address("neema"),
        emailVerified: true,
      },
    });
    await joinTeam(prisma, user.id, "admin");
    return user;
  };
  const inviteModerator = async (
    invitedById: string,
    email: string,
    role: "manager" | "moderator" = "moderator",
  ) =>
    queueInvitation(
      prisma,
      await prisma.serviceInvitation.create({
        data: {
          role,
          email,
          invitedById,
          expiresAt: new Date(Date.now() + 7 * 86_400_000),
        },
      }),
    );

  it("lets the invited address's own session join as a moderator, once", async () => {
    const neema = await admin();
    const email = address("grace");
    const invite = await inviteModerator(neema.id, email);
    const { token, mail } = await tokenOf(invite.id);
    expect(mail.subject).toBe("Join the Ntumie team as a moderator");
    expect(mail.text).toContain("Neema, Ntumie's admin, invited you");

    // A new address: the card asks for names before the code.
    expect((await preview(token).expect(200)).body.data).toEqual({
      kind: "team",
      email,
      role: "moderator",
      invitedBy: "Neema",
      hub: null,
      account: false,
      locksPrivate: false,
    });
    await preview("x".repeat(43)).expect(404);

    // Signed out it asks for a session; another account's is not found.
    await accept(null, token).expect(401);
    const other = await signIn(server(), { email: address("other"), name: "Other Person" });
    await accept(other.token, token).expect(404);

    const grace = await signIn(server(), { email, name: "Grace Mushi" });
    expect((await preview(token).expect(200)).body.data.account).toBe(true);
    expect((await accept(grace.token, token).expect(200)).body.data).toEqual({ role: "moderator" });
    expect(await prisma.teamMember.findUnique({ where: { userId: grace.id } })).toMatchObject({
      role: "moderator",
      invitationId: invite.id,
    });
    expect(
      await prisma.serviceInvitation.findUniqueOrThrow({ where: { id: invite.id } }),
    ).toMatchObject({ state: "accepted", acceptedById: grace.id });
    expect(
      await prisma.auditLog.count({
        where: { invitationId: invite.id, action: "invitation.accepted", actorUserId: grace.id },
      }),
    ).toBe(1);

    // Spent: the card says it was accepted, and a second accept doesn't know it.
    expect((await preview(token).expect(410)).body.error.code).toBe("invitation_accepted");
    await accept(grace.token, token).expect(404);
  });

  it("joins a manager in the manager's words", async () => {
    const neema = await admin();
    const email = address("zawadi");
    const invite = await inviteModerator(neema.id, email, "manager");
    const { token, mail } = await tokenOf(invite.id);
    expect(mail.subject).toBe("Join the Ntumie team as a manager");
    const zawadi = await signIn(server(), { email, name: "Zawadi Said" });
    expect((await accept(zawadi.token, token).expect(200)).body.data).toEqual({ role: "manager" });
    expect(await prisma.teamMember.findUnique({ where: { userId: zawadi.id } })).toMatchObject({
      role: "manager",
    });
  });

  it("answers no longer for one that lapsed, and still takes one whose sender left", async () => {
    const neema = await admin();
    const lapsed = await inviteModerator(neema.id, address("late"));
    const late = await tokenOf(lapsed.id);
    await prisma.serviceInvitation.update({
      where: { id: lapsed.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await preview(late.token).expect(404);

    const email = address("juma");
    const orphan = await inviteModerator(neema.id, email);
    const { token } = await tokenOf(orphan.id);
    await preview(token).expect(200);
    // The sender leaves Ntumie as Leave does (off the team, inactive, deletion waiting): what they
    // sent stands, as they could still cancel their leaving.
    await prisma.teamMember.delete({ where: { userId: neema.id } });
    await prisma.user.update({
      where: { id: neema.id },
      data: {
        accountState: "inactive",
        selfDeactivated: true,
        deletionScheduledFor: new Date(Date.now() + 30 * 86_400_000),
      },
    });
    await preview(token).expect(200);
    const juma = await signIn(server(), { email, name: "Juma Ali" });
    expect((await accept(juma.token, token).expect(200)).body.data).toEqual({ role: "moderator" });
  });

  it("invites the first admin from bootstrap-admin, re-sends it when run again, and refuses once claimed", async () => {
    // Start with no admin and no waiting invitation.
    await prisma.teamMember.deleteMany({ where: { role: "admin" } });
    await prisma.serviceInvitation.updateMany({
      where: { role: "admin", state: "pending" },
      data: { state: "cancelled" },
    });
    const email = address("admin");

    const first = await prepareAdminInvitation(prisma, email, "ops@server");
    expect(first.created).toBe(true);
    const row = await prisma.serviceInvitation.findUniqueOrThrow({ where: { id: first.id ?? "" } });
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBeGreaterThan(
      7 * 86_400_000 - 5000,
    );
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBeLessThanOrEqual(7 * 86_400_000);
    const old = await tokenOf(row.id);
    expect(old.mail.subject).toBe("Set up your sign-in: you're Ntumie's admin");
    expect(
      await prisma.auditLog.findFirst({
        where: { invitationId: row.id, action: "admin.bootstrap_invited" },
        select: { actorKind: true, authority: true },
      }),
    ).toEqual({ actorKind: "deployment", authority: "ops@server" });

    // Run again: a new link with a new 7 days, and the old one stops working.
    const again = await prepareAdminInvitation(prisma, email, "ops@server");
    expect(again.created).toBe(true);
    expect(again.id).not.toBe(row.id);
    await preview(old.token).expect(404);

    const { token } = await tokenOf(again.id ?? "");
    expect((await preview(token).expect(200)).body.data).toMatchObject({
      kind: "team",
      role: "admin",
      invitedBy: null,
    });
    const person = await signIn(server(), { email, name: "Ntumie Admin" });
    expect((await accept(person.token, token).expect(200)).body.data).toEqual({ role: "admin" });
    expect(await prisma.teamMember.count({ where: { userId: person.id, role: "admin" } })).toBe(1);
    // Joining, the team role is recorded with who acted.
    expect(
      await prisma.auditLog.count({
        where: { action: "invitation.accepted", actorUserId: person.id, actorTeamRole: "admin" },
      }),
    ).toBe(1);
    // Spent: its link says it was accepted; with an admin, the command refuses.
    await preview(token).expect(410);
    await expect(prepareAdminInvitation(prisma, address("later"), "ops@server")).rejects.toThrow();
  });

  it("replaces an admin invitation waiting for another address, and stands only while no one is admin", async () => {
    await prisma.teamMember.deleteMany({ where: { role: "admin" } });
    const earlier = await prepareAdminInvitation(prisma, address("earlier"), "ops@server");
    const stale = await tokenOf(earlier.id ?? "");
    const email = address("official");
    const fresh = await prepareAdminInvitation(prisma, email, "ops@server");
    expect(fresh.created).toBe(true);
    await preview(stale.token).expect(404);
    const { token } = await tokenOf(fresh.id ?? "");

    // Someone else became the admin meanwhile: the invitation no longer stands.
    const neema = await admin();
    await preview(token).expect(404);
    await prisma.teamMember.delete({ where: { userId: neema.id } });

    await preview(token).expect(200);
    const person = await signIn(server(), { email, name: "Ntumie Official" });
    expect((await accept(person.token, token).expect(200)).body.data).toEqual({ role: "admin" });
  });
});
