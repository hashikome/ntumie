import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { SignInClient, SignInRefused, SignInUnavailable } from "../src/signin/client";
import { Oidc } from "../src/signin/oidc";
import { type SignInFake, startSignInFake, totpCode } from "./fixtures/signin-fake";

// The sign-in client and the OIDC checks against the contract's stand-in, over HTTP: the same code
// the routes use, so a change to either side of the contract shows here first.
const settings = {
  key: "test-signin-key-at-least-32-characters",
  clientId: "test-client",
  clientSecret: "test-client-secret",
  redirectUri: "http://localhost:4004/api/v1/auth/callback",
};
const visitor = { ip: "203.0.113.9", agent: "signin-client-test" };
let fake: SignInFake;
let client: SignInClient;
let oidc: Oidc;

beforeAll(async () => {
  fake = await startSignInFake(settings);
  client = new SignInClient({ serviceUrl: fake.url, key: settings.key });
  oidc = new Oidc({ ...settings, issuer: fake.url });
});
afterAll(() => fake.stop());

/** The code and state `done` sends the browser back with. */
function callback(url: string | null) {
  if (!url || !oidc.isOwnCallback(url)) throw new Error(`Not the product's callback: ${url}`);
  const query = new URL(url).searchParams;
  return { code: query.get("code") ?? "", state: query.get("state") ?? "" };
}

describe("sign-in client against the contract", () => {
  it("creates an account with both names from sign-up, then signs in with the password", async () => {
    const { authorize, verifier } = oidc.authorize();
    const started = await client.signUpStart(visitor, authorize, "Neema@Example.com", {
      givenName: "Neema",
      familyName: "Juma",
    });
    expect(started).toMatchObject({ next: "confirm-email", sent: true, expiresIn: 600 });
    const proved = await client.confirmEmail(visitor, started.flow, fake.last("neema@example.com"));
    expect(proved.next).toBe("set-up");
    const done = await client.setupPassword(visitor, proved.flow, "a long enough password", null);
    expect(done?.next).toBe("done");
    expect(done?.session).toBeTruthy();
    const back = callback(done?.callbackUrl ?? null);
    expect(back.state).toBe(authorize.state);
    const signedIn = await oidc.exchange(back.code, verifier);
    expect(signedIn).toMatchObject({
      email: "neema@example.com",
      names: { givenName: "Neema", familyName: "Juma" },
    });
    expect(signedIn.sub).toMatch(/^\d+$/);

    const again = oidc.authorize();
    const start = await client.start(visitor, again.authorize);
    expect(start).toMatchObject({ next: "email", app: "Ntumie" });
    const chosen = await client.identify(visitor, start.flow, "neema@example.com");
    expect(chosen.next).toBe("choose");
    const finished = await client.password(visitor, chosen.flow, "a long enough password");
    expect(finished.next).toBe("done");
    expect((await oidc.exchange(callback(finished.callbackUrl).code, again.verifier)).sub).toBe(
      signedIn.sub,
    );
  });

  it("makes no account without both names", async () => {
    const { authorize } = oidc.authorize();
    const started = await client.signUpStart(visitor, authorize, "nameless@example.com", null);
    const proved = await client.confirmEmail(
      visitor,
      started.flow,
      fake.last("nameless@example.com"),
    );
    const refused = await client.setupPasskeyBegin(visitor, proved.flow, null).catch((e) => e);
    expect(refused).toBeInstanceOf(SignInRefused);
    expect(refused.reason).toBe("name-required");
    expect(fake.account("nameless@example.com")).toBeUndefined();
    const options = await client.setupPasskeyBegin(visitor, proved.flow, {
      givenName: "Asha",
      familyName: "Mrema",
    });
    expect(options.publicKey).toMatchObject({
      authenticatorSelection: { residentKey: "required" },
    });
  });

  it("asks for the authenticator after a password, then refuses a wrong code", async () => {
    const account = fake.addAccount({
      email: "totp@example.com",
      givenName: "Tumaini",
      familyName: "Ali",
      password: "a long enough password",
      totp: true,
    });
    const { authorize } = oidc.authorize();
    const start = await client.start(visitor, authorize);
    await client.identify(visitor, start.flow, "totp@example.com");
    const second = await client.password(visitor, start.flow, "a long enough password");
    expect(second.next).toBe("totp");
    const wrong = await client.totp(visitor, start.flow, "000000").catch((e) => e);
    expect(wrong.reason).toBe("wrong-code");
    const done = await client.totp(visitor, start.flow, totpCode(account.totpSecret ?? ""));
    expect(done.next).toBe("done");
  });

  it("reads an older account's '-' names as no names", async () => {
    fake.addAccount({ email: "older@example.com", password: "a long enough password" });
    const { authorize, verifier } = oidc.authorize();
    const start = await client.start(visitor, authorize);
    await client.identify(visitor, start.flow, "older@example.com");
    const done = await client.password(visitor, start.flow, "a long enough password");
    expect((await oidc.exchange(callback(done.callbackUrl).code, verifier)).names).toBeNull();
  });

  it("confirms it's you with a refreshed ID token, then changes the name", async () => {
    const { authorize, verifier } = oidc.authorize();
    const account = fake.addAccount({
      email: "confirm@example.com",
      givenName: "Old",
      familyName: "Name",
      password: "a long enough password",
    });
    const start = await client.start(visitor, authorize);
    await client.identify(visitor, start.flow, account.email);
    const done = await client.password(visitor, start.flow, "a long enough password");
    const signedIn = await oidc.exchange(callback(done.callbackUrl).code, verifier);
    const refreshed = await oidc.refresh(signedIn.refreshToken);
    if (!refreshed) throw new Error("Expected a refresh");
    const confirm = await client.confirmStart(visitor, refreshed.idToken);
    expect(confirm).toMatchObject({ next: "choose", ways: ["password"] });
    // A password-only sign-in can't change the account; the password and an emailed code can.
    const changeTooSoon = await client.methods(visitor, done.flow).catch((e) => e);
    expect(changeTooSoon.reason).toBe("flow-expired");
    const codeNext = await client.password(visitor, confirm.flow, "a long enough password");
    expect(codeNext).toMatchObject({ next: "email-code", sent: true });
    const confirmed = await client.confirmEmail(visitor, confirm.flow, fake.last(account.email));
    expect(confirmed.next).toBe("confirmed");
    await client.setName(visitor, confirm.flow, { givenName: "New", familyName: "Name" });
    expect((await client.person(visitor, signedIn.sub)).givenName).toBe("New");
    expect((await client.methods(visitor, confirm.flow)).password.set).toBe(true);
  });

  it("refuses a stale or foreign ID token for Confirm it's you", async () => {
    const account = fake.addAccount({ email: "stale@example.com", password: "x".repeat(12) });
    const stale = await fake.idToken(account.sub, Math.floor(Date.now() / 1000) - 600);
    expect((await client.confirmStart(visitor, stale).catch((e) => e)).reason).toBe("not-allowed");
  });

  it("removes one of the product's people, and answers the same for anyone already gone", async () => {
    const account = fake.addAccount({ email: "removed@example.com", password: "x".repeat(12) });
    await client.removePerson(visitor, account.sub);
    expect(fake.account("removed@example.com")).toBeUndefined();
    expect(fake.last("removed@example.com", "changed")).toBe("removed");
    await client.removePerson(visitor, account.sub);
    expect((await client.removePerson(visitor, "not-a-sub").catch((e) => e)).reason).toBe(
      "invalid",
    );
  });

  it("refuses another product's application and a wrong key", async () => {
    const { authorize } = oidc.authorize();
    const foreign = await client
      .start(visitor, { ...authorize, client_id: "someone-else" })
      .catch((e) => e);
    expect(foreign.reason).toBe("not-yours");
    const wrongKey = new SignInClient({ serviceUrl: fake.url, key: "w".repeat(32) });
    expect(await wrongKey.start(visitor, authorize).catch((e) => e)).toBeInstanceOf(
      SignInUnavailable,
    );
  });

  it("refuses a code exchanged without its verifier, and a callback that isn't the product's", async () => {
    fake.addAccount({ email: "verifier@example.com", password: "a long enough password" });
    const { authorize } = oidc.authorize();
    const start = await client.start(visitor, authorize);
    await client.identify(visitor, start.flow, "verifier@example.com");
    const done = await client.password(visitor, start.flow, "a long enough password");
    await expect(
      oidc.exchange(callback(done.callbackUrl).code, "wrong-verifier"),
    ).rejects.toBeInstanceOf(SignInUnavailable);
    expect(oidc.isOwnCallback("https://elsewhere.example/api/v1/auth/callback?code=x")).toBe(false);
    expect(oidc.isOwnCallback("not a url")).toBe(false);
  });
});
