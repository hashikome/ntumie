import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { ensurePersonalHub } from "../src/modules/hubs/hub-onboarding";
import { CHANGE_FLOW, seal } from "../src/sessions/sessions";
import { signIn, withSession } from "./fixtures/sign-in";
import { totpCode } from "./fixtures/signin-fake";

// Settings › Sign-in and security and leaving (slice 4, step 5), on the stand-in for auth: a change
// rides on a recent proof (a sign-in with the authenticator, or Confirm it's you), and leaving
// deletes Ntumie's data, then the account at auth.
describe("sign-in settings", () => {
  let app: INestApplication, prisma: PrismaService;
  const server = () => app.getHttpServer();
  const address = (name: string) => `${name}-${randomUUID()}@example.com`;
  const as = (token: string) => ({
    get: (path: string) => request(server()).get(`/api/v1/me/${path}`).set(withSession(token)),
    post: (path: string, body: object = {}) =>
      request(server()).post(`/api/v1/me/${path}`).set(withSession(token)).send(body),
  });
  const mailTo = async (to: string) =>
    (await (
      await fetch(`${process.env.SIGNIN_URL}/_fake/mail?to=${encodeURIComponent(to)}`)
    ).json()) as { kind: string; value: string }[];
  // The stand-in's account again: the same address answers its authenticator's secret.
  const secretOf = async (email: string) =>
    (
      (await (
        await fetch(`${process.env.SIGNIN_URL}/_fake/accounts`, {
          method: "POST",
          body: JSON.stringify({ email }),
        })
      ).json()) as { totpSecret: string | null }
    ).totpSecret as string;
  const lastCode = async (to: string) =>
    (await mailTo(to)).findLast((m) => m.kind === "code")?.value as string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    await prisma.requestBudget.deleteMany();
  });
  // Each test signs several people in from one address: the per-visitor budget starts afresh.
  beforeEach(async () => {
    await prisma.requestBudget.deleteMany();
  });
  afterAll(async () => {
    await app.close();
  });

  it("changes the full name at once after an authenticator sign-in, and shows the ways in", async () => {
    const email = address("amina");
    const amina = await signIn(server(), { email, name: "Amina Hassan" }, { authenticator: true });
    const view = await as(amina.token).get("sign-in").expect(200);
    expect(view.body.data).toMatchObject({
      givenName: "Amina",
      familyName: "Hassan",
      email,
      password: { set: true },
      authenticator: true,
    });
    expect(view.body.data.changesUntil).not.toBeNull();
    await as(amina.token)
      .post("sign-in/name", { givenName: "Amina", familyName: "Hassan-Ali" })
      .expect(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: amina.id } });
    expect(user).toMatchObject({ givenName: "Amina", familyName: "Hassan-Ali" });
    expect(
      await prisma.auditLog.count({
        where: { actorUserId: amina.id, action: "security.name_changed" },
      }),
    ).toBe(1);
  });

  it("asks a password sign-in to confirm first: the password, then an emailed code", async () => {
    const email = address("juma");
    const juma = await signIn(server(), { email, name: "Juma Otieno" });
    const other = await signIn(server(), { email, name: "Juma Otieno" });
    const view = await as(juma.token).get("sign-in").expect(200);
    expect(view.body.data.changesUntil).toBeNull();
    const refused = await as(juma.token).post("sign-in/password", {
      password: "a brand new password",
    });
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe("confirm_required");

    const started = await as(juma.token).post("sign-in/confirm/start").expect(200);
    expect(started.body.data).toMatchObject({ step: "choose", ways: ["password"] });
    const password = await as(juma.token)
      .post("sign-in/confirm/password", { password: "a fixture password, long enough" })
      .expect(200);
    expect(password.body.data.step).toBe("email-code");
    expect(password.body.data.sent).not.toBeNull();
    const wrong = await as(juma.token).post("sign-in/confirm/code", { code: "000000" });
    expect(wrong.body.error.code).toBe("sign_in_wrong_code");
    const confirmed = await as(juma.token)
      .post("sign-in/confirm/code", { code: await lastCode(email) })
      .expect(200);
    expect(confirmed.body.data.step).toBe("confirmed");
    // Juma has two sessions; this one, and only this one, was confirmed.
    const sessions = await prisma.userSession.findMany({ where: { userId: juma.id } });
    const confirmedOnes = sessions.filter((row) => row.verifiedAt);
    expect(sessions).toHaveLength(2);
    expect(confirmedOnes).toHaveLength(1);
    const [session] = confirmedOnes;
    expect(session.changesUntil?.getTime()).toBeGreaterThan(Date.now());

    await as(juma.token).post("sign-in/password", { password: "a brand new password" }).expect(200);
    // The change ended the person's other session, and kept this one.
    await as(other.token).get("sign-in").expect(401);
    await as(juma.token).get("sign-in").expect(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: juma.id } });
    expect(user.passwordChangedAt).not.toBeNull();
    expect(
      await prisma.auditLog.count({
        where: { actorUserId: juma.id, action: "security.password_changed" },
      }),
    ).toBe(1);
  });

  it("changes the email with a code sent to the new address, never to one another person holds", async () => {
    const email = address("neema");
    const neema = await signIn(server(), { email, name: "Neema Mushi" }, { authenticator: true });
    const same = await as(neema.token).post("sign-in/email", { email });
    expect(same.body.error.code).toBe("sign_in_same_email");

    // An address another Ntumie person holds: sent as any address is, and no code is right.
    const held = await signIn(server(), { email: address("held"), name: "Held Person" });
    const other = await signIn(server(), { email, name: "Neema Mushi" });
    await as(neema.token).post("sign-in/email", { email: held.email }).expect(200);
    const never = await as(neema.token).post("sign-in/email/confirm", {
      email: held.email,
      code: "123456",
    });
    expect(never.body.error.code).toBe("sign_in_wrong_code");

    const next = address("neema-new");
    await as(neema.token).post("sign-in/email", { email: next }).expect(200);
    const changed = await as(neema.token)
      .post("sign-in/email/confirm", { email: next, code: await lastCode(next) })
      .expect(200);
    expect(changed.body.data.email).toBe(next);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: neema.id } })).email).toBe(next);
    await as(other.token).get("sign-in").expect(401);
  });

  it("adds and removes passkeys, keeps the last way in, and turns the authenticator off with a passkey", async () => {
    const email = address("wanjiru");
    const wanjiru = await signIn(
      server(),
      { email, name: "Wanjiru Kamau" },
      { authenticator: true },
    );
    const other = await signIn(server(), { email, name: "Wanjiru Kamau" });
    const off = await as(wanjiru.token).post("sign-in/authenticator/remove");
    expect(off.body.error.code).toBe("sign_in_needs_passkey");

    const options = await as(wanjiru.token).post("sign-in/passkeys/options").expect(200);
    expect(options.body.data.passkey).toBeTruthy();
    await as(wanjiru.token)
      .post("sign-in/passkeys", { credential: { id: "cred-phone" }, name: "Pixel 9" })
      .expect(200);
    // A new way in ends the person's other sessions.
    await as(other.token).get("sign-in").expect(401);
    const view = await as(wanjiru.token).get("sign-in").expect(200);
    expect(view.body.data.passkeys).toEqual([
      expect.objectContaining({ name: "Pixel 9", lastUsedAt: null }),
    ]);
    const passkeyId = view.body.data.passkeys[0].id as string;

    // A Confirm it's you with the passkey may turn the authenticator off.
    await as(wanjiru.token).post("sign-in/confirm/start").expect(200);
    await as(wanjiru.token).post("sign-in/confirm/passkey/options").expect(200);
    const proved = await as(wanjiru.token)
      .post("sign-in/confirm/passkey", { credential: { id: "cred-phone" } })
      .expect(200);
    expect(proved.body.data.step).toBe("confirmed");
    const used = await as(wanjiru.token).get("sign-in").expect(200);
    expect(used.body.data.passkeys[0].lastUsedAt).not.toBeNull();
    await as(wanjiru.token).post("sign-in/authenticator/remove").expect(200);
    expect((await as(wanjiru.token).get("sign-in")).body.data.authenticator).toBe(false);

    // The password and the passkey are left; removing the password isn't offered, so the passkey
    // goes, and with the password alone nothing more may go.
    await as(wanjiru.token).post("sign-in/passkeys/remove", { id: passkeyId }).expect(200);
    expect((await as(wanjiru.token).get("sign-in")).body.data.passkeys).toEqual([]);
    expect(
      await prisma.auditLog.count({
        where: {
          actorUserId: wanjiru.id,
          action: {
            in: [
              "security.passkey_added",
              "security.passkey_removed",
              "security.authenticator_off",
            ],
          },
        },
      }),
    ).toBe(3);
  });

  it("refuses removing the only way in", async () => {
    const email = address("tumaini");
    const tumaini = await signIn(
      server(),
      { email, name: "Tumaini Joseph" },
      { authenticator: true },
    );
    await as(tumaini.token).post("sign-in/passkeys/options").expect(200);
    await as(tumaini.token)
      .post("sign-in/passkeys", { credential: { id: "cred-only" }, name: "Laptop" })
      .expect(200);
    // Auth holds a password too: drop it there, so the passkey is the only way in.
    await fetch(`${process.env.SIGNIN_URL}/_fake/accounts`, {
      method: "POST",
      body: JSON.stringify({ email, password: null }),
    });
    const { passkeys } = (await as(tumaini.token).get("sign-in")).body.data;
    const last = await as(tumaini.token).post("sign-in/passkeys/remove", { id: passkeys[0].id });
    expect(last.status).toBe(409);
    expect(last.body.error.code).toBe("sign_in_last_way_in");
  });

  it("replaces the authenticator with the current app's code", async () => {
    const email = address("rehema");
    const rehema = await signIn(server(), { email, name: "Rehema Said" }, { authenticator: true });
    const other = await signIn(server(), { email, name: "Rehema Said" });
    const wrong = await as(rehema.token).post("sign-in/authenticator/options", {
      currentCode: "000000",
    });
    expect(wrong.body.error.code).toBe("sign_in_wrong_code");
    const setup = await as(rehema.token)
      .post("sign-in/authenticator/options", { currentCode: totpCode(await secretOf(email)) })
      .expect(200);
    expect(setup.body.data.uri).toStartWith("otpauth://");
    await as(rehema.token)
      .post("sign-in/authenticator", { code: totpCode(setup.body.data.secret) })
      .expect(200);
    await as(other.token).get("sign-in").expect(401);
    expect(
      await prisma.auditLog.count({
        where: { actorUserId: rehema.id, action: "security.authenticator_replaced" },
      }),
    ).toBe(1);
  });

  it("asks to confirm again once auth has let the flow go, and signs out when the refresh is refused", async () => {
    const email = address("musa");
    const musa = await signIn(server(), { email, name: "Musa Kibwana" }, { authenticator: true });
    // Auth no longer knows the flow Ntumie still holds as fresh.
    await prisma.userSession.updateMany({
      where: { userId: musa.id },
      data: { changeFlow: seal(CHANGE_FLOW, "a-flow-auth-let-go") },
    });
    const stale = await as(musa.token).post("sign-in/name", {
      givenName: "Musa",
      familyName: "K",
    });
    expect(stale.body.error.code).toBe("confirm_required");
    const cleared = await prisma.userSession.findFirstOrThrow({ where: { userId: musa.id } });
    expect(cleared.changeFlow).toBeNull();

    // A refresh token auth refuses: the session ends, and the person signs in again.
    await prisma.userSession.updateMany({
      where: { userId: musa.id },
      data: { refreshToken: "not-a-sealed-token" },
    });
    await as(musa.token).post("sign-in/confirm/start").expect(401);
    expect(await prisma.userSession.count({ where: { userId: musa.id } })).toBe(0);
  });

  it("leaves only once every hub is handed over or deleted, then waits 30 days the person can cancel", async () => {
    const zawadi = await signIn(
      server(),
      { email: address("zawadi"), name: "Zawadi Ali" },
      { authenticator: true },
    );
    const hub = await ensurePersonalHub(prisma, zawadi.id);
    // A hub with nobody else in it blocks too: its one owner deletes it first.
    const blockers = await as(zawadi.token).get("leave").expect(200);
    expect(blockers.body.data.hubs).toHaveLength(1);
    const refused = await as(zawadi.token).post("leave");
    expect(refused.body.error.code).toBe("hand_over_required");

    await prisma.hub.update({
      where: { id: hub.id },
      data: { deletedAt: new Date(), deleteAfter: new Date(Date.now() + 30 * 86_400_000) },
    });
    // An invitation she sent, and one sent to her.
    const invitation = (data: { email: string; invitedById: string }) =>
      prisma.serviceInvitation.create({
        data: { role: "moderator", ...data, expiresAt: new Date(Date.now() + 86_400_000) },
      });
    const sent = await invitation({ email: address("sent"), invitedById: zawadi.id });
    const teammate = await signIn(server(), { email: address("teammate"), name: "Neema" });
    const received = await invitation({
      email: zawadi.email.toLowerCase(),
      invitedById: teammate.id,
    });
    await as(zawadi.token).post("leave").expect(200);
    // What she sent stands, as she may still cancel her leaving; what she was sent is withdrawn.
    const state = async (id: string) =>
      (await prisma.serviceInvitation.findUniqueOrThrow({ where: { id } })).state;
    expect(await state(sent.id)).toBe("pending");
    expect(await state(received.id)).toBe("cancelled");
    const left = await prisma.user.findUniqueOrThrow({ where: { id: zawadi.id } });
    expect(left).toMatchObject({ accountState: "inactive", selfDeactivated: true });
    const days = ((left.deletionScheduledFor?.getTime() ?? 0) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(await prisma.userSession.count({ where: { userId: zawadi.id } })).toBe(0);
    await as(zawadi.token).get("sign-in").expect(401);
    // Nothing at auth yet: the account there waits for the deletion.
    expect(await mailTo(zawadi.email)).not.toContainEqual(
      expect.objectContaining({ kind: "changed", value: "left" }),
    );
    expect(
      await prisma.auditLog.count({ where: { targetUserId: zawadi.id, action: "account.left" } }),
    ).toBe(1);

    // Signing in again lands on the scheduled deletion; the session opens nothing else.
    const back = await signIn(server(), { email: zawadi.email, name: "Zawadi Ali" });
    expect(back.leaving).toBe(true);
    const deletion = await request(server())
      .get("/api/v1/auth/deletion")
      .set(withSession(back.token))
      .expect(200);
    expect(deletion.body.data.deletionOn).toBe(left.deletionScheduledFor?.toISOString());
    await as(back.token).get("sign-in").expect(401);
    await request(server()).get("/api/v1/session").set(withSession(back.token)).expect(401);

    await request(server())
      .post("/api/v1/auth/deletion/cancel")
      .set(withSession(back.token))
      .expect(200);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: zawadi.id } })).toMatchObject({
      accountState: "active",
      selfDeactivated: false,
      deletionScheduledFor: null,
    });
    await request(server()).get("/api/v1/session").set(withSession(back.token)).expect(200);
    await request(server()).get("/api/v1/auth/deletion").set(withSession(back.token)).expect(401);
  });

  it("asks a password sign-in to confirm before leaving", async () => {
    const baraka = await signIn(server(), { email: address("baraka"), name: "Baraka Mosi" });
    const refused = await as(baraka.token).post("leave");
    expect(refused.body.error.code).toBe("confirm_required");
    expect(await prisma.user.findUnique({ where: { id: baraka.id } })).not.toBeNull();
  });
});
