import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { joinTeam } from "./fixtures/operator";
import { sessionFrom, withSession } from "./fixtures/sign-in";
import { totpCode } from "./fixtures/signin-fake";

// Signing in, creating an account and signing out through Ntumie's routes, against the stand-in for
// auth's sign-in service: the session, the link to the account at auth, the audit and the refusals.
describe("sign-in routes", () => {
  let app: INestApplication, prisma: PrismaService;
  const server = () => app.getHttpServer();
  const password = "a long enough password for tests";
  const address = (label: string) => `${label}-${randomUUID()}@example.com`;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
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

  /** An account at auth, as the stand-in holds it; returns its subject. */
  async function account(email: string, names = { givenName: "Asha", familyName: "Mrema" }) {
    const added = await fetch(`${process.env.SIGNIN_URL}/_fake/accounts`, {
      method: "POST",
      body: JSON.stringify({ email, password, ...names }),
    });
    return ((await added.json()) as { sub: string }).sub;
  }
  function flowCookie(response: { headers: Record<string, unknown> }) {
    const found = ((response.headers["set-cookie"] ?? []) as string[]).find((c) =>
      c.startsWith("signin="),
    );
    return found?.split(";")[0] ?? null;
  }
  async function startSignIn(email: string) {
    const started = await request(server())
      .post("/api/v1/auth/sign-in")
      .send({ email })
      .expect(200);
    expect(started.body.data.step).toBe("choose");
    const flow = flowCookie(started);
    if (!flow) throw new Error("Expected a flow cookie");
    return flow;
  }
  const withPassword = (flow: string, value = password) =>
    request(server()).post("/api/v1/auth/password").set("Cookie", flow).send({ password: value });

  it("signs in with a password: the session cookie, the audit row and the last sign-in", async () => {
    const email = address("password");
    const sub = await account(email);
    const done = await withPassword(await startSignIn(email)).expect(200);
    expect(done.body.data).toMatchObject({ step: "done", done: { created: true } });
    const cookies = done.headers["set-cookie"] as unknown as string[];
    expect(cookies.some((c) => /^signin=;.*Max-Age=0/.test(c))).toBe(true);
    const token = sessionFrom(done);
    expect(token).toBeTruthy();
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user).toMatchObject({ authSubject: sub, givenName: "Asha", familyName: "Mrema" });
    expect(user.name).toBe("Asha Mrema");
    expect(user.lastLoginAt).not.toBeNull();
    const session = await prisma.userSession.findFirstOrThrow({ where: { userId: user.id } });
    expect(session).toMatchObject({ method: "password", verifiedAt: null });
    expect(session.tokenHash).not.toBe(token);
    expect(
      await prisma.auditLog.findMany({
        where: { category: "authentication", actorUserId: user.id },
        select: { action: true, actorKind: true },
      }),
    ).toEqual([{ action: "security.sign_up", actorKind: "user" }]);
    await request(server())
      .get("/api/v1/session")
      .set(withSession(token as string))
      .expect(200);

    // A second sign-in finds the person by their account at auth, and is a sign-in.
    const again = await withPassword(await startSignIn(email)).expect(200);
    expect(again.body.data.done).toEqual({ userId: user.id, created: false, leaving: false });
    expect(
      await prisma.auditLog.count({
        where: { actorUserId: user.id, action: "security.sign_in.password" },
      }),
    ).toBe(1);
  });

  it("ends the person's other sessions when a password reset signs them in", async () => {
    const email = address("reset");
    await account(email);
    const first = sessionFrom(await withPassword(await startSignIn(email)).expect(200)) as string;
    const second = sessionFrom(await withPassword(await startSignIn(email)).expect(200)) as string;
    await request(server()).post("/api/v1/auth/reset").send({ email }).expect(200);
    const mail = (await (
      await fetch(`${process.env.SIGNIN_URL}/_fake/mail?to=${encodeURIComponent(email)}`)
    ).json()) as { kind: string; value: string }[];
    const token = mail.findLast((m) => m.kind === "reset")?.value as string;
    const reset = await request(server())
      .post("/api/v1/auth/reset/complete")
      .send({ token, password: "another long enough password" })
      .expect(200);
    expect(reset.body.data.step).toBe("done");
    const fresh = sessionFrom(reset) as string;
    for (const old of [first, second])
      await request(server()).get("/api/v1/session").set(withSession(old)).expect(401);
    await request(server()).get("/api/v1/session").set(withSession(fresh)).expect(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(await prisma.userSession.count({ where: { userId: user.id } })).toBe(1);

    // With an authenticator, the reset ends them as soon as auth has the new password, even if the
    // person never finishes the second step.
    const guarded = address("reset-totp");
    const added = await fetch(`${process.env.SIGNIN_URL}/_fake/accounts`, {
      method: "POST",
      body: JSON.stringify({
        email: guarded,
        password,
        givenName: "Asha",
        familyName: "Mrema",
        totp: true,
      }),
    });
    const { totpSecret } = (await added.json()) as { totpSecret: string };
    const asked = await withPassword(await startSignIn(guarded)).expect(200);
    expect(asked.body.data.step).toBe("totp");
    const signedIn = sessionFrom(
      await request(server())
        .post("/api/v1/auth/totp")
        .set("Cookie", flowCookie(asked) as string)
        .send({ code: totpCode(totpSecret) })
        .expect(200),
    );
    expect(signedIn).toBeTruthy();
    await request(server()).post("/api/v1/auth/reset").send({ email: guarded }).expect(200);
    const sent = (await (
      await fetch(`${process.env.SIGNIN_URL}/_fake/mail?to=${encodeURIComponent(guarded)}`)
    ).json()) as { kind: string; value: string }[];
    const halfway = await request(server())
      .post("/api/v1/auth/reset/complete")
      .send({
        token: sent.findLast((m) => m.kind === "reset")?.value,
        password: "another long enough password",
      })
      .expect(200);
    expect(halfway.body.data.step).toBe("totp");
    await request(server())
      .get("/api/v1/session")
      .set(withSession(signedIn as string))
      .expect(401);
    // A session started elsewhere meanwhile ends when the reset's own sign-in finishes, found by the
    // person's ID rather than their address.
    const elsewhereAsked = await withPassword(
      await startSignIn(guarded),
      "another long enough password",
    ).expect(200);
    const elsewhere = sessionFrom(
      await request(server())
        .post("/api/v1/auth/totp")
        .set("Cookie", flowCookie(elsewhereAsked) as string)
        .send({ code: totpCode(totpSecret) })
        .expect(200),
    ) as string;
    const finished = await request(server())
      .post("/api/v1/auth/totp")
      .set("Cookie", flowCookie(halfway) as string)
      .send({ code: totpCode(totpSecret) })
      .expect(200);
    await request(server()).get("/api/v1/session").set(withSession(elsewhere)).expect(401);
    await request(server())
      .get("/api/v1/session")
      .set(withSession(sessionFrom(finished) as string))
      .expect(200);
  });

  it("ends sessions after a reset by the account at auth, never another person's holding its address", async () => {
    // A person linked to one account at auth who still holds, in Ntumie, the address another
    // account at auth now has.
    const own = address("holder");
    await account(own);
    const kept = sessionFrom(await withPassword(await startSignIn(own)).expect(200)) as string;
    const shared = address("shared");
    await prisma.user.update({ where: { email: own }, data: { email: shared } });
    await account(shared);
    await request(server()).post("/api/v1/auth/reset").send({ email: shared }).expect(200);
    const mail = (await (
      await fetch(`${process.env.SIGNIN_URL}/_fake/mail?to=${encodeURIComponent(shared)}`)
    ).json()) as { kind: string; value: string }[];
    await request(server())
      .post("/api/v1/auth/reset/complete")
      .send({
        token: mail.findLast((m) => m.kind === "reset")?.value,
        password: "another long enough password",
      })
      .expect(409);
    await request(server()).get("/api/v1/session").set(withSession(kept)).expect(200);
  });

  it("creates an account with a code and both names", async () => {
    const email = address("new");
    const started = await request(server())
      .post("/api/v1/auth/sign-up")
      .send({ email })
      .expect(200);
    expect(started.body.data).toMatchObject({ step: "confirm-email" });
    let flow = flowCookie(started) as string;
    const mail = (await (
      await fetch(`${process.env.SIGNIN_URL}/_fake/mail?to=${encodeURIComponent(email)}`)
    ).json()) as { kind: string; value: string }[];
    const code = mail.findLast((m) => m.kind === "code")?.value as string;
    const confirmed = await request(server())
      .post("/api/v1/auth/code")
      .set("Cookie", flow)
      .send({ code })
      .expect(200);
    expect(confirmed.body.data).toMatchObject({ step: "set-up", waiting: false });
    flow = flowCookie(confirmed) as string;
    // The names are required at set-up.
    const unnamed = await request(server())
      .post("/api/v1/auth/setup/password")
      .set("Cookie", flow)
      .send({ password, givenName: " ", familyName: "Juma" });
    expect(unnamed.status).toBe(400);
    const done = await request(server())
      .post("/api/v1/auth/setup/password")
      .set("Cookie", flow)
      .send({ password, givenName: "Neema", familyName: "Juma" })
      .expect(200);
    expect(done.body.data.done.created).toBe(true);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user).toMatchObject({ givenName: "Neema", familyName: "Juma", name: "Neema Juma" });
    expect(
      await prisma.auditLog.count({ where: { actorUserId: user.id, action: "security.sign_up" } }),
    ).toBe(1);
    const created = await prisma.userSession.findFirstOrThrow({ where: { userId: user.id } });
    expect(created.method).toBe("new-account");
    // Set-up proved its person: the actions that ask Confirm it's you don't, for 10 minutes.
    expect(created.verifiedAt).not.toBeNull();
  });

  it("links an account kept at the address, and set-up says its hub is waiting", async () => {
    // An account with no sign-in yet (kept through a rebuild), owning a hub with a collection.
    const email = address("kept");
    const kept = await prisma.user.create({
      data: {
        email,
        name: "Old Name",
        username: `u${randomUUID().slice(0, 12).replace(/-/g, "")}`,
      },
    });
    const hub = await prisma.hub.create({
      data: { ownerUserId: kept.id, handle: `kept-${randomUUID().slice(0, 8)}` },
    });
    await prisma.collection.create({ data: { hubId: hub.id, title: "Cyber security basics" } });
    const started = await request(server())
      .post("/api/v1/auth/sign-up")
      .send({ email })
      .expect(200);
    // Before the code proves the address, nothing says an account waits there.
    expect(started.body.data).toMatchObject({ step: "confirm-email", waiting: false });
    const mail = (await (
      await fetch(`${process.env.SIGNIN_URL}/_fake/mail?to=${encodeURIComponent(email)}`)
    ).json()) as { kind: string; value: string }[];
    const confirmed = await request(server())
      .post("/api/v1/auth/code")
      .set("Cookie", flowCookie(started) as string)
      .send({ code: mail.findLast((m) => m.kind === "code")?.value })
      .expect(200);
    expect(confirmed.body.data).toMatchObject({ step: "set-up", waiting: true });
    const done = await request(server())
      .post("/api/v1/auth/setup/password")
      .set("Cookie", flowCookie(confirmed) as string)
      .send({ password, givenName: "Asha", familyName: "Kweka" })
      .expect(200);
    // The kept account is linked, not made again: its hub and collection are the person's.
    expect(done.body.data.done).toMatchObject({ userId: kept.id, created: false });
    expect(await prisma.user.findUniqueOrThrow({ where: { id: kept.id } })).toMatchObject({
      authSubject: expect.any(String),
      givenName: "Asha",
    });
    expect(await prisma.hub.count({ where: { ownerUserId: kept.id } })).toBe(1);
    expect(await prisma.collection.count({ where: { hubId: hub.id } })).toBe(1);
  });

  it("keeps names given before the code, so set-up doesn't ask again", async () => {
    const email = address("invited");
    const started = await request(server())
      .post("/api/v1/auth/sign-up")
      .send({ email, givenName: " Grace ", familyName: "Mushi" })
      .expect(200);
    const mail = (await (
      await fetch(`${process.env.SIGNIN_URL}/_fake/mail?to=${encodeURIComponent(email)}`)
    ).json()) as { kind: string; value: string }[];
    const confirmed = await request(server())
      .post("/api/v1/auth/code")
      .set("Cookie", flowCookie(started) as string)
      .send({ code: mail.findLast((m) => m.kind === "code")?.value })
      .expect(200);
    await request(server())
      .post("/api/v1/auth/setup/password")
      .set("Cookie", flowCookie(confirmed) as string)
      .send({ password })
      .expect(200);
    expect(await prisma.user.findUniqueOrThrow({ where: { email } })).toMatchObject({
      givenName: "Grace",
      familyName: "Mushi",
    });
  });

  it("links a Ntumie person by their proved address, and their grants don't come across", async () => {
    const email = address("existing");
    const existing = await prisma.user.create({
      data: {
        email,
        name: "Old Name",
        username: `u${randomUUID().slice(0, 12).replace(/-/g, "")}`,
      },
    });
    await joinTeam(prisma, existing.id, "manager");
    const sub = await account(email);
    const done = await withPassword(await startSignIn(email)).expect(200);
    expect(done.body.data.done).toEqual({ userId: existing.id, created: false, leaving: false });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: existing.id } })).authSubject).toBe(
      sub,
    );
    expect(await prisma.teamMember.findUnique({ where: { userId: existing.id } })).toBeNull();
  });

  it("never moves a link to another account at auth", async () => {
    const email = address("taken");
    const user = await prisma.user.create({
      data: {
        email,
        name: "Linked",
        username: `u${randomUUID().slice(0, 12).replace(/-/g, "")}`,
        authSubject: "999999999999",
      },
    });
    await account(email);
    const refused = await withPassword(await startSignIn(email));
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe("email_conflict");
    expect(sessionFrom(refused)).toBeNull();
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).authSubject).toBe(
      "999999999999",
    );
  });

  it("gives a suspended person no session", async () => {
    const email = address("suspended");
    await account(email);
    await withPassword(await startSignIn(email)).expect(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    await prisma.userSession.deleteMany({ where: { userId: user.id } });
    await prisma.user.update({
      where: { id: user.id },
      data: { accountState: "suspended", suspendedAt: new Date(), stateReason: "abuse" },
    });
    const refused = await withPassword(await startSignIn(email));
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe("sign_in_suspended");
    expect(await prisma.userSession.count({ where: { userId: user.id } })).toBe(0);
  });

  it("gives a person the admin deactivated no session, and says so", async () => {
    const email = address("deactivated");
    await account(email);
    await withPassword(await startSignIn(email)).expect(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    await prisma.userSession.deleteMany({ where: { userId: user.id } });
    await prisma.user.update({
      where: { id: user.id },
      data: { accountState: "inactive", deletionScheduledFor: new Date(Date.now() + 86_400_000) },
    });
    const refused = await withPassword(await startSignIn(email));
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe("sign_in_deactivated");
    expect(await prisma.userSession.count({ where: { userId: user.id } })).toBe(0);
  });

  it("refuses a wrong password and a missing or forged flow", async () => {
    const email = address("wrong");
    await account(email);
    const wrong = await withPassword(await startSignIn(email), "not the password at all");
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe("sign_in_not_recognised");
    for (const cookie of [undefined, "signin=forged.value"]) {
      const call = request(server()).post("/api/v1/auth/password");
      const refused = await (cookie ? call.set("Cookie", cookie) : call).send({ password });
      expect(refused.status).toBe(410);
      expect(refused.body.error.code).toBe("sign_in_flow_expired");
    }
  });

  it("ends the session at sign-out, and a person who isn't active is signed out", async () => {
    const email = address("signout");
    await account(email);
    const token = sessionFrom(await withPassword(await startSignIn(email)).expect(200)) as string;
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    await request(server()).post("/api/v1/auth/sign-out").set(withSession(token)).expect(200);
    expect(await prisma.userSession.count({ where: { userId: user.id } })).toBe(0);
    await request(server()).get("/api/v1/session").set(withSession(token)).expect(401);

    const next = sessionFrom(await withPassword(await startSignIn(email)).expect(200)) as string;
    await prisma.user.update({ where: { id: user.id }, data: { accountState: "inactive" } });
    await request(server()).get("/api/v1/session").set(withSession(next)).expect(401);
  });

  it("renews a session once a day while it is used, the row deciding and not the cookie", async () => {
    const email = address("renew");
    await account(email);
    const signedIn = await withPassword(await startSignIn(email)).expect(200);
    const token = sessionFrom(signedIn) as string;
    // The cookie outlives the row: a renewal mostly happens on the web server's reads, whose
    // answers never reach the browser, so the browser must keep the cookie past 7 days.
    const set = [signedIn.headers["set-cookie"] ?? []].flat().find((c) => c.includes(token));
    expect(Number(/Max-Age=(\d+)/.exec(set ?? "")?.[1])).toBeGreaterThan(7 * 86_400);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    const aged = new Date(Date.now() + 5 * 86_400_000);
    await prisma.userSession.updateMany({ where: { userId: user.id }, data: { expiresAt: aged } });
    await request(server()).get("/api/v1/session").set(withSession(token)).expect(200);
    const row = await prisma.userSession.findFirstOrThrow({ where: { userId: user.id } });
    expect(row.expiresAt.getTime()).toBeGreaterThan(aged.getTime());
    await prisma.userSession.updateMany({
      where: { userId: user.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await request(server()).get("/api/v1/session").set(withSession(token)).expect(401);
  });
});
